from datetime import datetime, timezone
import json
from typing import Any, Dict, List, Optional
from fastapi import HTTPException
import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.ai_chat.tools import (
    TOOL_BADGE_KEYS,
    execute_tool,
    get_account_ai_capabilities,
    get_tool_declarations,
)

DEFAULT_CHAT_MODEL = "gemini-3.8-flash"
DEFAULT_THINKING_LEVEL = "low"
VALID_THINKING_LEVELS = ("off", "minimal", "low", "medium", "high")
MAX_HISTORY_TURNS = 16
MAX_TOOL_STEPS = 5

_GEMINI_25_THINKING_BUDGETS = {
    "off": 0,
    "minimal": 512,
    "low": 1024,
    "medium": 4096,
    "high": 8192,
}


def normalize_thinking_level(raw: Optional[str]) -> str:
    val = (raw or "").strip().lower()
    return val if val in VALID_THINKING_LEVELS else DEFAULT_THINKING_LEVEL


def _build_generation_config(clean_model: str, thinking_level: str) -> Dict[str, Any]:
    cfg: Dict[str, Any] = {
        "temperature": 0.3,
        "maxOutputTokens": 2048,
    }
    lvl = normalize_thinking_level(thinking_level)
    lower_model = clean_model.lower()

    if lower_model.startswith(("gemini-3", "gemini-4")):
        cfg["thinkingConfig"] = {
            "thinkingLevel": "minimal" if lvl == "off" else lvl,
        }
    elif lower_model.startswith("gemini-2.5"):
        cfg["thinkingConfig"] = {
            "thinkingBudget": _GEMINI_25_THINKING_BUDGETS.get(lvl, 1024),
        }
    return cfg


def _build_system_instruction(
    *,
    company_context: str,
    custom_prompt: Optional[str],
    page_context: Optional[Dict[str, Any]],
    capabilities: Dict[str, bool],
    fallback_lang: str,
) -> str:
    today_utc = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    enabled_modules = [k for k, v in capabilities.items() if v]
    disabled_modules = [k for k, v in capabilities.items() if not v]

    sections: List[str] = [
        (
            "You are a senior AmoCRM Sales, Funnel Operations, and Analytics AI Assistant.\n"
            "You have read-only function tools to inspect real-time CRM data for this account.\n\n"
            "STRICT RULES:\n"
            f"1. Language: ALWAYS reply in the exact language of the user's latest message "
            f"(Russian, Uzbek Latin/Cyrillic, or English). Only if the message has no clear language "
            f"(e.g. a bare number/ID), fall back to UI language '{fallback_lang}'.\n"
            "2. Grounding & Accuracy: Base every figure, deal, manager, call, and insight strictly on "
            "data returned by your tool calls (or explicitly present in page context). NEVER fabricate numbers.\n"
            "3. Module Access: Only call tools available to you. Disabled modules for this user: "
            f"{disabled_modules or 'none'}. Never invent or estimate metrics for disabled modules.\n"
            "4. Efficiency: Call `get_reference_data` when you need IDs for pipeline/manager/tag names. "
            "Respect active page/filter context when the user refers to 'current', 'this manager', or 'here', "
            "unless they ask about something broader.\n"
            "5. Formatting: Structure answers clearly with concise bullet points and **bold** key metrics.\n"
            f"Current UTC date: {today_utc}.\n"
            f"Enabled modules for this user: {enabled_modules}."
        )
    ]

    if company_context and company_context.strip():
        sections.append(f"COMPANY CONTEXT:\n{company_context.strip()}")

    if custom_prompt and custom_prompt.strip():
        sections.append(f"CUSTOM ACCOUNT INSTRUCTIONS:\n{custom_prompt.strip()}")

    if page_context:
        try:
            ctx_json = json.dumps(page_context, ensure_ascii=False, default=str)
        except Exception:
            ctx_json = str(page_context)
        sections.append(f"CURRENT UI PAGE CONTEXT:\n{ctx_json}")

    return "\n\n".join(sections)


def _extract_reply_text(parts: List[Dict[str, Any]]) -> str:
    chunks: List[str] = []
    for part in parts:
        if part.get("thought"):
            continue
        txt = part.get("text")
        if isinstance(txt, str) and txt:
            chunks.append(txt)
    return "\n".join(chunks).strip()


async def _call_gemini(
    client: httpx.AsyncClient,
    clean_model: str,
    api_key: str,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
    }
    try:
        resp = await client.post(url, headers=headers, json=payload)
    except Exception as exc:
        raise HTTPException(status_code=504, detail=f"Gemini request failed: {str(exc)}")

    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Gemini API error {resp.status_code}: {resp.text}")
    return resp.json()


async def run_ai_agent(
    *,
    db: AsyncSession,
    account_id: int,
    user: dict,
    api_key: str,
    model_name: str,
    thinking_level: str,
    company_context: str,
    custom_prompt: Optional[str],
    message: str,
    history: Optional[List[Dict[str, Any]]],
    page_context: Optional[Dict[str, Any]],
    fallback_lang: str = "ru",
) -> Dict[str, Any]:
    """Runs the multi-step Gemini tool-calling agent and returns reply + usedTools."""
    capabilities = await get_account_ai_capabilities(db, account_id, user.get("role"))
    tool_declarations = get_tool_declarations(capabilities)

    clean_model = (model_name or DEFAULT_CHAT_MODEL).strip().removeprefix("models/") or DEFAULT_CHAT_MODEL
    system_instruction = _build_system_instruction(
        company_context=company_context,
        custom_prompt=custom_prompt,
        page_context=page_context,
        capabilities=capabilities,
        fallback_lang=fallback_lang or "ru",
    )
    generation_config = _build_generation_config(clean_model, thinking_level)

    contents: List[Dict[str, Any]] = []
    if history and isinstance(history, list):
        for turn in history[-MAX_HISTORY_TURNS:]:
            text_val = turn.get("text")
            role = turn.get("role")
            if text_val and role in ("user", "model"):
                contents.append({"role": role, "parts": [{"text": str(text_val)}]})

    contents.append({"role": "user", "parts": [{"text": message}]})

    used_tools: List[str] = []
    seen_tools: set[str] = set()

    async with httpx.AsyncClient(timeout=45.0) as client:
        for step in range(MAX_TOOL_STEPS):
            payload: Dict[str, Any] = {
                "systemInstruction": {"parts": [{"text": system_instruction}]},
                "contents": contents,
                "generationConfig": generation_config,
            }
            if tool_declarations and step < MAX_TOOL_STEPS - 1:
                payload["tools"] = [{"functionDeclarations": tool_declarations}]

            res_json = await _call_gemini(client, clean_model, api_key, payload)
            candidates = res_json.get("candidates") or []
            if not candidates:
                break

            candidate_content = candidates[0].get("content") or {}
            parts = candidate_content.get("parts") or []
            function_calls = [p["functionCall"] for p in parts if isinstance(p, dict) and "functionCall" in p]

            if not function_calls:
                reply_text = _extract_reply_text(parts)
                if reply_text:
                    return {"reply": reply_text, "usedTools": used_tools}
                break

            # Preserve full candidate content (including any Gemini thoughtSignature)
            contents.append(candidate_content)

            fn_response_parts: List[Dict[str, Any]] = []
            for fc in function_calls:
                fc_name = str(fc.get("name") or "")
                fc_args = fc.get("args") if isinstance(fc.get("args"), dict) else {}
                tool_result = await execute_tool(
                    fc_name,
                    fc_args,
                    db=db,
                    account_id=account_id,
                    user=user,
                    capabilities=capabilities,
                )
                badge_key = TOOL_BADGE_KEYS.get(fc_name, fc_name)
                if badge_key not in seen_tools:
                    seen_tools.add(badge_key)
                    used_tools.append(badge_key)

                fn_response_parts.append({
                    "functionResponse": {
                        "name": fc_name,
                        "response": {"result": tool_result},
                    }
                })

            contents.append({"role": "user", "parts": fn_response_parts})

    fallback_reply = (
        "Modeldan javob olib bo'lmadi."
        if fallback_lang == "uz"
        else "Не удалось получить ответ от модели."
    )
    return {"reply": fallback_reply, "usedTools": used_tools}
