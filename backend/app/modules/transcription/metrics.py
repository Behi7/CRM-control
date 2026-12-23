import re
from typing import Any, Dict, List, Optional, Tuple

_IVR_PATTERNS = (
    "kompaniyasiga qo'ng'iroq qildingiz",
    "qo'ng'iroq qildingiz",
    "mutaxassis javobini kuting",
    "operator javobini kuting",
    "suhbat yozib olinadi",
    "qo'ng'iroq yozib olinadi",
    "sifatni nazorat qilish",
    "liniyada qoling",
    "javobini kuting",
    "avtomatik javob beruvchi",
    "вы позвонили в",
    "позвонили в компанию",
    "оставайтесь на линии",
    "разговор записывается",
    "звонок записывается",
    "качество обслуживания",
    "ожидайте ответа",
    "первый освободившийся оператор",
    "ваш звонок очень важен",
    "соединяю с оператор",
    "автоответчик",
)

_MANAGER_HINTS = (
    "qayerdansiz",
    "ismingiz nima",
    "ismingiz",
    "bron qilib",
    "qayta bog'lanamiz",
    "yordam bera olaman",
    "nima bilan yordam",
    "eshitaman",
    "sizga qanday",
    "sizga qaysi",
    "menejer",
    "menedjer",
    "kompaniya",
    "filial",
    "telegram",
    "yuboraman",
    "чем могу помочь",
    "как вас зовут",
    "откуда вы",
    "забронир",
    "перезвон",
    "слушаю вас",
    "меня зовут",
    "отправлю вам",
    "телеграм",
    "подскажу",
    "оформим",
    "запишу вас",
    "наш офис",
    "наш филиал",
    "наша компания",
)

_CLIENT_HINTS = (
    "narxi qancha",
    "qancha turadi",
    "kerak edi",
    "bilmoqchi edim",
    "so'ramoqchi edim",
    "сколько стоит",
    "хотел узнать",
    "хотела узнать",
    "мне нужно",
    "подскажите пожалуйста",
    "интересует",
)

_SHORT_FILLERS = {
    "alo", "allo", "ало", "алло", "да", "ha", "xa", "yo'q", "нет", "ok", "okay", "угу", "ага", "mhm",
}


def _normalize_text(text: str) -> str:
    s = (text or "").lower()
    for ch in ("’", "‘", "`", "ʻ", "ʼ"):
        s = s.replace(ch, "'")
    return " ".join(s.split())


def _count_words(text: str) -> int:
    return len(re.findall(r"[^\s.,!?;:\-—()\"']+", text or ""))


def parse_offset_seconds(val: Any) -> float:
    """Parses protobuf duration strings like '1.040s', '7s', '01:02.5', or numeric values into float seconds."""
    if val is None or isinstance(val, bool):
        return 0.0
    if isinstance(val, (int, float)):
        return max(0.0, float(val))
    s = str(val).strip().lower()
    if not s:
        return 0.0
    if s.endswith("s"):
        s = s[:-1].strip()
    if ":" in s:
        parts = s.split(":")
        try:
            total = 0.0
            for p in parts:
                total = total * 60.0 + float(p)
            return max(0.0, total)
        except ValueError:
            return 0.0
    try:
        return max(0.0, float(s))
    except ValueError:
        return 0.0


def is_ivr_text(text: str) -> bool:
    """Returns True if text matches common RU/UZ telephony IVR greeting heuristics."""
    norm = _normalize_text(text)
    if not norm:
        return False
    return any(pat in norm for pat in _IVR_PATTERNS)


def map_speakers_to_roles(
    raw_segments: List[Dict[str, Any]],
    call_direction: Optional[str] = None,
    manager_speaker_override: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, str]]:
    """
    Maps raw speaker labels (spk:0, spk:1, ...) to 'ivr' | 'manager' | 'client'.
    Leading IVR greetings get role='ivr' without hijacking the speaker label for later turns.
    """
    if not raw_segments:
        return [], {}

    segments: List[Dict[str, Any]] = [
        {
            "speakerRaw": str(seg.get("speakerRaw") or "spk:0"),
            "role": seg.get("role"),
            "startSec": round(parse_offset_seconds(seg.get("startSec")), 3),
            "endSec": round(parse_offset_seconds(seg.get("endSec")), 3),
            "text": str(seg.get("text") or "").strip(),
            "words": list(seg.get("words") or []),
        }
        for seg in raw_segments
        if str(seg.get("text") or "").strip()
    ]
    if not segments:
        return [], {}

    # 1. Identify IVR segments cleanly at the start of the call (or exact IVR hits within first 30s)
    ivr_indices: set[int] = set()
    for idx, seg in enumerate(segments):
        if seg.get("role") == "ivr":
            ivr_indices.add(idx)
            continue
        if is_ivr_text(seg["text"]) and (idx <= 2 or seg["startSec"] <= 30.0):
            ivr_indices.add(idx)
        elif idx > 2 and seg["startSec"] > 30.0:
            break

    non_ivr_indices = [i for i in range(len(segments)) if i not in ivr_indices]
    if not non_ivr_indices:
        speaker_map = {seg["speakerRaw"]: "ivr" for seg in segments}
        for seg in segments:
            seg["role"] = "ivr"
        return segments, speaker_map

    # 2. If all non-IVR segments already carry valid manager/client roles (e.g. Flash prompt output)
    #    Skip this fast path when an explicit manager_speaker_override is requested.
    if not manager_speaker_override and all(
        segments[i].get("role") in ("manager", "client") for i in non_ivr_indices
    ):
        speaker_map: Dict[str, str] = {}
        for i in ivr_indices:
            segments[i]["role"] = "ivr"
            spk = segments[i]["speakerRaw"]
            speaker_map.setdefault(spk, "ivr")
        for i in non_ivr_indices:
            speaker_map[segments[i]["speakerRaw"]] = segments[i]["role"]
        return segments, speaker_map

    # 3. Handle tiny 1-word orphan speaker labels (e.g. spk:1: "Alo.")
    spk_stats: Dict[str, Dict[str, float]] = {}
    for i in non_ivr_indices:
        seg = segments[i]
        spk = seg["speakerRaw"]
        st = spk_stats.setdefault(spk, {"words": 0.0, "dur": 0.0, "count": 0.0, "first_idx": float(i)})
        st["words"] += _count_words(seg["text"])
        st["dur"] += max(0.0, seg["endSec"] - seg["startSec"])
        st["count"] += 1.0

    dir_norm = (call_direction or "").strip().lower()
    is_inbound = dir_norm.startswith("in")
    major_speakers = [s for s, st in spk_stats.items() if st["words"] > 1 or st["dur"] > 1.5]
    if len(major_speakers) >= 2:
        for i in non_ivr_indices:
            seg = segments[i]
            spk = seg["speakerRaw"]
            st = spk_stats[spk]
            norm_word = re.sub(r"[^a-zа-яё'ўқғҳ]", "", _normalize_text(seg["text"]))
            if spk not in major_speakers and (st["words"] <= 1 or norm_word in _SHORT_FILLERS):
                # Reassign orphan turn to nearest major speaker neighbor
                nearest_spk = None
                best_dist = 10**9
                for j in non_ivr_indices:
                    if segments[j]["speakerRaw"] in major_speakers:
                        dist = abs(j - i)
                        if dist < best_dist:
                            best_dist = dist
                            nearest_spk = segments[j]["speakerRaw"]
                if nearest_spk:
                    seg["speakerRaw"] = nearest_spk

    # Recompute stats after orphan merge
    ordered_speakers: List[str] = []
    for i in non_ivr_indices:
        spk = segments[i]["speakerRaw"]
        if spk not in ordered_speakers:
            ordered_speakers.append(spk)

    if manager_speaker_override and manager_speaker_override in ordered_speakers:
        manager_spk = manager_speaker_override
    else:
        # 4. Score non-IVR speakers for manager role
        scores: Dict[str, int] = {spk: 0 for spk in ordered_speakers}
        for i in non_ivr_indices:
            seg = segments[i]
            norm = _normalize_text(seg["text"])
            spk = seg["speakerRaw"]
            for hint in _MANAGER_HINTS:
                if hint in norm:
                    scores[spk] += 2
            for hint in _CLIENT_HINTS:
                if hint in norm:
                    scores[spk] -= 2
            # Greeting questions early in call suggest manager
            if "?" in seg["text"] and any(w in norm for w in ("qanday", "qaysi", "nima", "как", "чем", "какой")):
                scores[spk] += 1

        # Fallback / tie-break based on call_direction:
        # in -> first real answerer = manager; out -> first speaker = manager
        first_real_spk = ordered_speakers[0]
        best_score = max(scores.values())
        top_candidates = [spk for spk, sc in scores.items() if sc == best_score]

        if len(ordered_speakers) == 1:
            manager_spk = ordered_speakers[0]
        elif len(top_candidates) == 1 and best_score > 0:
            manager_spk = top_candidates[0]
        else:
            manager_spk = first_real_spk if (is_inbound or dir_norm.startswith("out") or not dir_norm) else first_real_spk

    speaker_map = {}
    for spk in ordered_speakers:
        speaker_map[spk] = "manager" if spk == manager_spk else "client"

    # Record IVR-only speaker labels as 'ivr'
    for i in ivr_indices:
        segments[i]["role"] = "ivr"
        spk = segments[i]["speakerRaw"]
        if spk not in speaker_map:
            speaker_map[spk] = "ivr"

    for i in non_ivr_indices:
        segments[i]["role"] = speaker_map[segments[i]["speakerRaw"]]

    return segments, speaker_map


def _merged_duration(intervals: List[Tuple[float, float]]) -> float:
    if not intervals:
        return 0.0
    sorted_iv = sorted((s, e) for s, e in intervals if e > s)
    if not sorted_iv:
        return 0.0
    cur_s, cur_e = sorted_iv[0]
    total = 0.0
    for s, e in sorted_iv[1:]:
        if s <= cur_e:
            cur_e = max(cur_e, e)
        else:
            total += cur_e - cur_s
            cur_s, cur_e = s, e
    total += cur_e - cur_s
    return total


def compute_speech_metrics(
    segments: List[Dict[str, Any]],
    total_duration_sec: Optional[float],
    diarization_skipped: bool = False,
) -> Dict[str, Any]:
    """Computes talk ratios, silence, pauses, overlaps, and speaking rate metrics."""
    max_seg_end = max((parse_offset_seconds(s.get("endSec")) for s in segments), default=0.0)
    duration = max(float(total_duration_sec or 0.0), max_seg_end)

    ivr_sec = 0.0
    mgr_sec = 0.0
    cli_sec = 0.0
    mgr_words = 0
    cli_words = 0
    non_ivr_segs: List[Dict[str, Any]] = []

    for seg in segments:
        start = parse_offset_seconds(seg.get("startSec"))
        end = max(start, parse_offset_seconds(seg.get("endSec")))
        seg_dur = end - start
        role = str(seg.get("role") or "")
        words = _count_words(str(seg.get("text") or ""))
        if role == "ivr":
            ivr_sec += seg_dur
        else:
            non_ivr_segs.append({"role": role, "start": start, "end": end})
            if role == "manager":
                mgr_sec += seg_dur
                mgr_words += words
            elif role == "client":
                cli_sec += seg_dur
                cli_words += words

    non_ivr_segs.sort(key=lambda x: (x["start"], x["end"]))
    pauses: List[float] = []
    overlap_count = 0
    overlap_sec = 0.0

    if non_ivr_segs:
        prev_end = non_ivr_segs[0]["end"]
        prev_role = non_ivr_segs[0]["role"]
        for cur in non_ivr_segs[1:]:
            gap = cur["start"] - prev_end
            if gap >= 1.0:
                pauses.append(gap)
            elif gap < -0.1 and cur["role"] != prev_role:
                overlap_count += 1
                overlap_sec += min(prev_end, cur["end"]) - cur["start"]
            if cur["end"] > prev_end:
                prev_end = cur["end"]
                prev_role = cur["role"]

    talk_denom = mgr_sec + cli_sec
    active_dur = max(0.0, duration - ivr_sec)
    covered_speech = _merged_duration([(s["start"], s["end"]) for s in non_ivr_segs])
    silence_sec = max(0.0, active_dur - covered_speech)

    pause_count = len(pauses)
    avg_pause = (sum(pauses) / pause_count) if pause_count else 0.0
    max_pause = max(pauses) if pauses else 0.0

    return {
        "durationSec": round(duration, 2),
        "ivrSec": round(ivr_sec, 2),
        "talkRatioManager": round(mgr_sec / talk_denom, 4) if talk_denom > 0 else 0.0,
        "talkRatioClient": round(cli_sec / talk_denom, 4) if talk_denom > 0 else 0.0,
        "silenceRatio": round(silence_sec / active_dur, 4) if active_dur > 0 else 0.0,
        "pauseCount": pause_count,
        "avgPauseSec": round(avg_pause, 2),
        "maxPauseSec": round(max_pause, 2),
        "overlapCount": overlap_count,
        "overlapSec": round(overlap_sec, 2),
        "wpsManager": round(mgr_words / mgr_sec, 2) if mgr_sec > 0 else 0.0,
        "wpsClient": round(cli_words / cli_sec, 2) if cli_sec > 0 else 0.0,
        "diarizationSkipped": bool(diarization_skipped),
    }


def format_transcript_text(segments: List[Dict[str, Any]]) -> str:
    """Formats segments into '[MM:SS] role: text' lines."""
    lines: List[str] = []
    for seg in segments:
        start = int(max(0.0, parse_offset_seconds(seg.get("startSec"))))
        mm, ss = divmod(start, 60)
        role = str(seg.get("role") or seg.get("speakerRaw") or "speaker")
        text = str(seg.get("text") or "").strip()
        if text:
            lines.append(f"[{mm:02d}:{ss:02d}] {role}: {text}")
    return "\n".join(lines)


def reassign_roles_and_metrics(
    segments: List[Dict[str, Any]],
    manager_spk: str,
    total_duration_sec: Optional[float],
    diarization_skipped: bool = False,
) -> Tuple[List[Dict[str, Any]], Dict[str, str], str, Dict[str, Any]]:
    """Re-applies speaker roles for an explicit manager speaker label and recomputes text & metrics."""
    updated_segments, speaker_map = map_speakers_to_roles(
        segments,
        call_direction=None,
        manager_speaker_override=manager_spk,
    )
    raw_text = format_transcript_text(updated_segments)
    speech_metrics = compute_speech_metrics(
        updated_segments,
        total_duration_sec,
        diarization_skipped=diarization_skipped,
    )
    return updated_segments, speaker_map, raw_text, speech_metrics
