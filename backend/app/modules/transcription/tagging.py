import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CallTranscript, CallTranscriptTag, SpeechTag
from app.modules.transcription.metrics import _normalize_text, parse_offset_seconds

# Word characters covering Latin, Cyrillic, Uzbek extensions, digits, and normalized apostrophe
_WORD_CHAR = r"a-zа-яёўқғҳ0-9'"
_START_BOUNDARY = rf"(?<![{_WORD_CHAR}])"
_END_BOUNDARY = rf"(?![{_WORD_CHAR}])"

_VALID_SPEAKER_ROLES = {"any", "manager", "client"}


def normalize_phrase_list(raw: Any, *, max_items: int = 100, max_len: int = 120) -> List[str]:
    """Cleans, deduplicates (case/apostrophe-insensitive), and caps a list of phrases."""
    if not isinstance(raw, list):
        return []
    out: List[str] = []
    seen: set[str] = set()
    for item in raw:
        text = str(item or "").strip()
        if not text:
            continue
        if len(text) > max_len:
            text = text[:max_len].strip()
        norm = _normalize_text(text)
        if not norm or norm in seen:
            continue
        seen.add(norm)
        out.append(text)
        if len(out) >= max_items:
            break
    return out


def _compile_phrase_pattern(phrase: str) -> Optional[Tuple[str, re.Pattern[str]]]:
    """
    Compiles a word-boundary-aware regex for RU/UZ normalized text.
    - Always enforces a leading word boundary to prevent mid-word false positives (e.g. 'цена' in 'сцена').
    - Short single tokens (<=3 chars, e.g. 'да', 'нет', 'ha') also enforce a trailing word boundary.
    - Longer words/phrases (e.g. 'скидк', 'narx', 'перезвон', 'не интересно') allow natural RU/UZ suffixes.
    """
    norm = _normalize_text(phrase)
    if not norm:
        return None
    escaped = re.escape(norm)
    escaped = re.sub(r"(?:\\\s|\s)+", r"\\s+", escaped)
    is_short_single = (" " not in norm) and (len(norm) <= 3)
    pattern_str = f"{_START_BOUNDARY}{escaped}{_END_BOUNDARY if is_short_single else ''}"
    try:
        return phrase.strip(), re.compile(pattern_str)
    except re.error:
        return None


def _tag_attr(tag: Any, key: str, default: Any = None) -> Any:
    if isinstance(tag, dict):
        return tag.get(key, default)
    return getattr(tag, key, default)


def match_tags_for_transcript(
    segments: Optional[List[Dict[str, Any]]],
    raw_text: Optional[str],
    tags: Sequence[Any],
) -> List[Dict[str, Any]]:
    """
    Matches active SpeechTag definitions against transcript segments (zero-LLM).
    - Filters segments by speaker_role ('any' | 'manager' | 'client'); always skips 'ivr'.
    - Falls back to raw_text when segments are empty and speaker_role == 'any'.
    - Exclusion rule: if any exclude_phrase matches a segment, include hits in that same segment are suppressed.
    Returns list of dicts: { tagId, name, color, category, speakerRole, hitCount, matchedPhrases, firstHitSec }.
    """
    if not tags:
        return []

    # Prepare normalized segments (skipping IVR)
    norm_segments: List[Tuple[str, Optional[float], str]] = []
    if isinstance(segments, list) and segments:
        for seg in segments:
            if not isinstance(seg, dict):
                continue
            role = str(seg.get("role") or "").strip().lower()
            if role == "ivr":
                continue
            text_norm = _normalize_text(str(seg.get("text") or ""))
            if not text_norm:
                continue
            start_raw = seg.get("startSec")
            start_sec = round(parse_offset_seconds(start_raw), 2) if start_raw is not None else None
            norm_segments.append((role, start_sec, text_norm))

    raw_text_norm = _normalize_text(raw_text or "") if not norm_segments else ""
    if not norm_segments and not raw_text_norm:
        return []

    matches: List[Dict[str, Any]] = []
    for tag in tags:
        if not bool(_tag_attr(tag, "is_active", True)):
            continue
        speaker_role = str(_tag_attr(tag, "speaker_role", "any") or "any").strip().lower()
        if speaker_role not in _VALID_SPEAKER_ROLES:
            speaker_role = "any"

        include_raw = _tag_attr(tag, "include_phrases", []) or []
        exclude_raw = _tag_attr(tag, "exclude_phrases", []) or []

        inc_compiled = [p for p in (_compile_phrase_pattern(str(x)) for x in include_raw) if p is not None]
        if not inc_compiled:
            continue
        exc_compiled = [p for p in (_compile_phrase_pattern(str(x)) for x in exclude_raw) if p is not None]

        hit_count = 0
        matched_phrases: List[str] = []
        matched_seen: set[str] = set()
        first_hit_sec: Optional[float] = None

        if norm_segments:
            for role, start_sec, seg_norm in norm_segments:
                if speaker_role != "any" and role != speaker_role:
                    continue
                if exc_compiled and any(pat.search(seg_norm) for _, pat in exc_compiled):
                    continue
                seg_hits = 0
                for orig_phrase, pat in inc_compiled:
                    found = pat.findall(seg_norm)
                    if found:
                        seg_hits += len(found)
                        norm_p = _normalize_text(orig_phrase)
                        if norm_p not in matched_seen:
                            matched_seen.add(norm_p)
                            matched_phrases.append(orig_phrase)
                if seg_hits > 0:
                    hit_count += seg_hits
                    if first_hit_sec is None and start_sec is not None:
                        first_hit_sec = start_sec
        elif raw_text_norm and speaker_role == "any":
            if exc_compiled and any(pat.search(raw_text_norm) for _, pat in exc_compiled):
                continue
            for orig_phrase, pat in inc_compiled:
                found = pat.findall(raw_text_norm)
                if found:
                    hit_count += len(found)
                    norm_p = _normalize_text(orig_phrase)
                    if norm_p not in matched_seen:
                        matched_seen.add(norm_p)
                        matched_phrases.append(orig_phrase)

        if hit_count > 0:
            matches.append({
                "tagId": int(_tag_attr(tag, "id")),
                "name": str(_tag_attr(tag, "name") or ""),
                "color": str(_tag_attr(tag, "color") or "indigo"),
                "category": str(_tag_attr(tag, "category") or "custom"),
                "speakerRole": speaker_role,
                "hitCount": hit_count,
                "matchedPhrases": matched_phrases[:20],
                "firstHitSec": first_hit_sec,
            })

    return matches


async def sync_transcript_tags(
    db: AsyncSession,
    account_id: int,
    transcript_id: int,
    segments: Optional[List[Dict[str, Any]]],
    raw_text: Optional[str],
    tags: Optional[Sequence[SpeechTag]] = None,
) -> List[Dict[str, Any]]:
    """
    Recomputes and persists CallTranscriptTag rows for a single transcript.
    Does NOT commit — caller controls transaction boundary.
    """
    if tags is None:
        tags = (
            await db.execute(
                select(SpeechTag)
                .where(SpeechTag.account_id == account_id, SpeechTag.is_active == True)
                .order_by(SpeechTag.id.asc())
            )
        ).scalars().all()

    matched = match_tags_for_transcript(segments, raw_text, tags)

    await db.execute(
        delete(CallTranscriptTag).where(CallTranscriptTag.transcript_id == transcript_id)
    )
    for m in matched:
        db.add(
            CallTranscriptTag(
                transcript_id=transcript_id,
                tag_id=m["tagId"],
                account_id=account_id,
                hit_count=m["hitCount"],
                matched_phrases=m["matchedPhrases"],
                first_hit_sec=m["firstHitSec"],
            )
        )
    return matched


async def retag_account_transcripts(
    db: AsyncSession,
    account_id: int,
    *,
    batch_size: int = 500,
) -> Dict[str, int]:
    """Re-runs dictionary tagging over all completed transcripts of an account in batches."""
    tags = (
        await db.execute(
            select(SpeechTag)
            .where(SpeechTag.account_id == account_id, SpeechTag.is_active == True)
            .order_by(SpeechTag.id.asc())
        )
    ).scalars().all()

    # Clear existing tags once for clean rebuild when no active tags exist
    if not tags:
        del_res = await db.execute(
            delete(CallTranscriptTag).where(CallTranscriptTag.account_id == account_id)
        )
        await db.commit()
        return {"processed": 0, "tagged": 0, "linksCreated": 0, "linksRemoved": int(del_res.rowcount or 0)}

    processed = 0
    tagged = 0
    links_created = 0
    last_id = 0

    while True:
        rows = (
            await db.execute(
                select(CallTranscript.id, CallTranscript.segments, CallTranscript.raw_text)
                .where(
                    CallTranscript.account_id == account_id,
                    CallTranscript.status == "completed",
                    CallTranscript.id > last_id,
                )
                .order_by(CallTranscript.id.asc())
                .limit(batch_size)
            )
        ).all()
        if not rows:
            break

        batch_ids = [int(r[0]) for r in rows]
        await db.execute(
            delete(CallTranscriptTag).where(
                CallTranscriptTag.account_id == account_id,
                CallTranscriptTag.transcript_id.in_(batch_ids),
            )
        )

        new_links: List[CallTranscriptTag] = []
        for tr_id, segs, raw_text in rows:
            processed += 1
            matched = match_tags_for_transcript(segs, raw_text, tags)
            if matched:
                tagged += 1
                for m in matched:
                    new_links.append(
                        CallTranscriptTag(
                            transcript_id=int(tr_id),
                            tag_id=m["tagId"],
                            account_id=account_id,
                            hit_count=m["hitCount"],
                            matched_phrases=m["matchedPhrases"],
                            first_hit_sec=m["firstHitSec"],
                        )
                    )
        if new_links:
            db.add_all(new_links)
            links_created += len(new_links)

        last_id = batch_ids[-1]
        await db.flush()

    await db.commit()
    return {
        "processed": processed,
        "tagged": tagged,
        "linksCreated": links_created,
    }


async def fetch_matched_tags_by_transcript_ids(
    db: AsyncSession,
    transcript_ids: Sequence[int],
) -> Dict[int, List[Dict[str, Any]]]:
    """Batch-loads matched dictionary tags for the given transcript IDs."""
    clean_ids = sorted({int(tid) for tid in transcript_ids if tid is not None})
    if not clean_ids:
        return {}

    rows = (
        await db.execute(
            select(
                CallTranscriptTag.transcript_id,
                CallTranscriptTag.tag_id,
                CallTranscriptTag.hit_count,
                CallTranscriptTag.matched_phrases,
                CallTranscriptTag.first_hit_sec,
                SpeechTag.name,
                SpeechTag.color,
                SpeechTag.category,
                SpeechTag.speaker_role,
            )
            .join(SpeechTag, SpeechTag.id == CallTranscriptTag.tag_id)
            .where(CallTranscriptTag.transcript_id.in_(clean_ids))
            .order_by(SpeechTag.name.asc(), CallTranscriptTag.tag_id.asc())
        )
    ).all()

    out: Dict[int, List[Dict[str, Any]]] = {}
    for row in rows:
        out.setdefault(int(row.transcript_id), []).append({
            "tagId": int(row.tag_id),
            "name": row.name,
            "color": row.color or "indigo",
            "category": row.category or "custom",
            "speakerRole": row.speaker_role or "any",
            "hitCount": int(row.hit_count or 1),
            "matchedPhrases": list(row.matched_phrases or []),
            "firstHitSec": float(row.first_hit_sec) if row.first_hit_sec is not None else None,
        })
    return out
