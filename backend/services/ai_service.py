import json
import os
import time
from datetime import date
from pathlib import Path

import requests
from dotenv import load_dotenv

_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
_LAST_ENV_MTIME = _ENV_PATH.stat().st_mtime if _ENV_PATH.exists() else None


class AIServiceError(Exception):
    """Base exception for AI Daily Planner errors with HTTP status mapping."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


VALID_PROVIDERS = ("gemini", "groq", "grok")
VALID_MODES = ("deadline_first", "deep_work_first", "quick_wins_first")

PLAN_JSON_SCHEMA = {
    "type": "object",
    "properties": {
        "schedule_blocks": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "start_time": {"type": "string"},
                    "end_time": {"type": "string"},
                    "duration_minutes": {"type": "integer"},
                    "block_type": {"type": "string", "enum": ["task", "break"]},
                    "task_id": {"type": ["integer", "null"]},
                    "title": {"type": "string"},
                    "priority": {"type": ["string", "null"], "enum": ["low", "medium", "high", None]},
                    "reason": {"type": "string"},
                },
                "required": [
                    "start_time",
                    "end_time",
                    "duration_minutes",
                    "block_type",
                    "task_id",
                    "title",
                    "priority",
                    "reason",
                ],
            },
        },
        "deferred_tasks": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "task_id": {"type": "integer"},
                    "title": {"type": "string"},
                    "reason": {"type": "string"},
                },
                "required": ["task_id", "title", "reason"],
            },
        },
        "summary_tip": {"type": "string"},
        "total_scheduled_minutes": {"type": "integer"},
    },
    "required": [
        "schedule_blocks",
        "deferred_tasks",
        "summary_tip",
        "total_scheduled_minutes",
    ],
}

# Gemini Schema (using standard OpenAPI 3.0 subset without union type arrays)
GEMINI_RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "schedule_blocks": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "start_time": {"type": "STRING"},
                    "end_time": {"type": "STRING"},
                    "duration_minutes": {"type": "INTEGER"},
                    "block_type": {"type": "STRING", "enum": ["task", "break"]},
                    "task_id": {"type": "INTEGER", "nullable": True},
                    "title": {"type": "STRING"},
                    "priority": {
                        "type": "STRING",
                        "enum": ["low", "medium", "high"],
                        "nullable": True,
                    },
                    "reason": {"type": "STRING"},
                },
                "required": [
                    "start_time",
                    "end_time",
                    "duration_minutes",
                    "block_type",
                    "title",
                    "reason",
                ],
            },
        },
        "deferred_tasks": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "task_id": {"type": "INTEGER"},
                    "title": {"type": "STRING"},
                    "reason": {"type": "STRING"},
                },
                "required": ["task_id", "title", "reason"],
            },
        },
        "summary_tip": {"type": "STRING"},
        "total_scheduled_minutes": {"type": "INTEGER"},
    },
    "required": [
        "schedule_blocks",
        "deferred_tasks",
        "summary_tip",
        "total_scheduled_minutes",
    ],
}

SYSTEM_PROMPT = """You are an expert productivity and time-blocking AI Daily Planner.
Your job is to build a realistic, non-overlapping, time-blocked daily schedule using ONLY the user's existing pending tasks and their available free hours.

Rules:
1. Do NOT invent new tasks. Only schedule tasks provided in the input list (using their exact task_id, title, and priority).
2. Respect each task's estimated_minutes when provided (use it as the block's duration_minutes). If estimated_minutes is null, estimate a realistic duration based on complexity.
3. Respect priority_order when provided: a lower priority_order number (e.g., 1 before 2 before 3) indicates the user's explicit desired execution order and should be scheduled earlier unless constrained by scheduling_mode.
4. Respect the start_time (HH:MM 24-hour format) and total available time window (free_hours * 60 minutes).
5. Every block in schedule_blocks must have sequential, non-overlapping start_time and end_time in HH:MM format, and accurate integer duration_minutes.
6. Apply the requested scheduling_mode:
   - 'deadline_first': Prioritize overdue tasks and earliest due_date first, then priority_order and high priority.
   - 'deep_work_first': Group and front-load complex, high-priority, or demanding tasks into longer focus blocks (60-90 mins) while energy is highest.
   - 'quick_wins_first': Front-load shorter, lightweight, or lower-friction tasks (15-30 mins) to build rapid momentum before tackling larger tasks.
7. Automatically insert short recovery breaks (block_type: 'break', task_id: null, priority: null, 10-15 minutes) between long focus blocks (e.g. after 60-90 minutes of continuous work).
8. Any task from the input list that cannot fit within free_hours must be placed in deferred_tasks with its exact task_id, title, and a brief reason why it was deferred.
9. total_scheduled_minutes must equal the sum of duration_minutes across all schedule_blocks and must not exceed free_hours * 60.
10. Return strictly valid JSON matching the required schema with no markdown fences or extra commentary."""


def build_user_prompt(
    tasks: list[dict],
    today_str: str,
    start_time: str,
    free_hours: float,
    scheduling_mode: str,
) -> str:
    """Build the identical user prompt shared across all AI providers."""
    total_minutes = int(round(free_hours * 60))
    serialized_tasks = json.dumps(tasks, indent=2)
    return (
        f"Today's Date: {today_str}\n"
        f"Schedule Start Time: {start_time}\n"
        f"Available Free Hours: {free_hours} ({total_minutes} minutes max)\n"
        f"Scheduling Strategy: {scheduling_mode}\n\n"
        f"User's Incomplete Tasks:\n{serialized_tasks}\n\n"
        "Generate the time-blocked daily schedule JSON now."
    )


def _reload_env_if_changed() -> None:
    """Hot-reload backend/.env when the file is edited on disk."""
    global _LAST_ENV_MTIME
    if not _ENV_PATH.exists():
        return
    mtime = _ENV_PATH.stat().st_mtime
    if _LAST_ENV_MTIME != mtime:
        load_dotenv(_ENV_PATH, override=True)
        _LAST_ENV_MTIME = mtime


def _get_provider_config() -> tuple[str, str, str]:
    """Read AI_PROVIDER, model name, and API key from environment variables."""
    _reload_env_if_changed()
    provider = os.getenv("AI_PROVIDER", "gemini").strip().lower()
    if provider not in VALID_PROVIDERS:
        raise AIServiceError(
            f"Unsupported AI_PROVIDER '{provider}'. Must be one of: {', '.join(VALID_PROVIDERS)}.",
            status_code=400,
        )

    if provider == "gemini":
        api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
        model = (os.getenv("GEMINI_MODEL") or "gemini-3.1-flash-lite").strip()
        if not api_key:
            raise AIServiceError(
                "GEMINI_API_KEY is missing. Please configure it in backend/.env.",
                status_code=400,
            )
    elif provider == "groq":
        api_key = (os.getenv("GROQ_API_KEY") or "").strip()
        model = (os.getenv("GROQ_MODEL") or "openai/gpt-oss-20b").strip()
        if not api_key:
            raise AIServiceError(
                "GROQ_API_KEY is missing. Please configure it in backend/.env.",
                status_code=400,
            )
    else:  # grok
        api_key = (os.getenv("XAI_API_KEY") or "").strip()
        model = (os.getenv("GROK_MODEL") or "grok-3-mini").strip()
        if not api_key:
            raise AIServiceError(
                "XAI_API_KEY is missing. Please configure it in backend/.env.",
                status_code=400,
            )

    return provider, model, api_key


def _is_rate_limit_error(exc: Exception) -> bool:
    """Detect HTTP 429 / rate limit errors across SDKs and HTTP responses."""
    status = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if status == 429:
        return True
    msg = str(exc).lower()
    return "429" in msg or "rate limit" in msg or "resource exhausted" in msg or "quota" in msg


def _call_gemini(api_key: str, model: str, user_prompt: str) -> tuple[str, dict | None]:
    """Call Google Gemini via google-genai SDK (with REST fallback if DLL blocked)."""
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=model,
            contents=user_prompt,
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=GEMINI_RESPONSE_SCHEMA,
                temperature=0.3,
            ),
        )
        raw_text = response.text or ""
        token_usage = None
        usage = getattr(response, "usage_metadata", None)
        if usage:
            token_usage = {
                "prompt_tokens": getattr(usage, "prompt_token_count", None),
                "completion_tokens": getattr(usage, "candidates_token_count", None),
                "total_tokens": getattr(usage, "total_token_count", None),
            }
        return raw_text, token_usage
    except ImportError:
        # Fallback to official Gemini REST API if pydantic_core DLL is blocked
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        resp = requests.post(
            url,
            params={"key": api_key},
            json={
                "system_instruction": {"parts": [{"text": SYSTEM_PROMPT}]},
                "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                "generationConfig": {
                    "responseMimeType": "application/json",
                    "responseSchema": GEMINI_RESPONSE_SCHEMA,
                    "temperature": 0.3,
                },
            },
            timeout=45,
        )
        if resp.status_code == 429:
            raise AIServiceError("Gemini API rate limit exceeded. Please try again shortly.", 429)
        if not resp.ok:
            raise AIServiceError(f"Gemini API error ({resp.status_code}): {resp.text[:300]}", 502)
        payload = resp.json()
        candidates = payload.get("candidates") or []
        if not candidates:
            raise AIServiceError("Gemini returned no candidates.", 502)
        parts = candidates[0].get("content", {}).get("parts", [])
        raw_text = parts[0].get("text", "") if parts else ""
        usage = payload.get("usageMetadata")
        token_usage = None
        if usage:
            token_usage = {
                "prompt_tokens": usage.get("promptTokenCount"),
                "completion_tokens": usage.get("candidatesTokenCount"),
                "total_tokens": usage.get("totalTokenCount"),
            }
        return raw_text, token_usage


def _call_openai_compatible(
    provider: str, api_key: str, model: str, user_prompt: str
) -> tuple[str, dict | None]:
    """Call Groq or Grok via OpenAI-compatible SDK (with REST fallback if DLL blocked)."""
    base_url = (
        "https://api.groq.com/openai/v1"
        if provider == "groq"
        else "https://api.x.ai/v1"
    )
    system_with_schema = (
        f"{SYSTEM_PROMPT}\n\n"
        f"JSON Output Schema:\n{json.dumps(PLAN_JSON_SCHEMA)}"
    )
    messages = [
        {"role": "system", "content": system_with_schema},
        {"role": "user", "content": user_prompt},
    ]

    try:
        from openai import OpenAI

        client = OpenAI(api_key=api_key, base_url=base_url)
        try:
            completion = client.chat.completions.create(
                model=model,
                messages=messages,
                response_format={"type": "json_object"},
                temperature=0.3,
            )
        except Exception as sdk_exc:
            err_msg = str(sdk_exc).lower()
            if "failed to validate json" in err_msg or "json_validate_failed" in err_msg or "response_format" in err_msg:
                completion = client.chat.completions.create(
                    model=model,
                    messages=messages,
                    temperature=0.3,
                )
            else:
                raise
        raw_text = completion.choices[0].message.content or ""
        token_usage = None
        if completion.usage:
            token_usage = {
                "prompt_tokens": completion.usage.prompt_tokens,
                "completion_tokens": completion.usage.completion_tokens,
                "total_tokens": completion.usage.total_tokens,
            }
        return raw_text, token_usage
    except ImportError:
        payload_body = {
            "model": model,
            "messages": messages,
            "response_format": {"type": "json_object"},
            "temperature": 0.3,
        }
        resp = requests.post(
            f"{base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json=payload_body,
            timeout=45,
        )
        if resp.status_code == 400 and (
            "failed to validate json" in resp.text.lower()
            or "json_validate_failed" in resp.text.lower()
            or "response_format" in resp.text.lower()
        ):
            payload_body.pop("response_format", None)
            resp = requests.post(
                f"{base_url}/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload_body,
                timeout=45,
            )
        if resp.status_code == 429:
            raise AIServiceError(
                f"{provider.capitalize()} API rate limit exceeded. Please try again shortly.",
                429,
            )
        if not resp.ok:
            raise AIServiceError(
                f"{provider.capitalize()} API error ({resp.status_code}): {resp.text[:300]}",
                502,
            )
        payload = resp.json()
        choices = payload.get("choices") or []
        if not choices:
            raise AIServiceError(f"{provider.capitalize()} returned no choices.", 502)
        raw_text = choices[0].get("message", {}).get("content", "")
        usage = payload.get("usage")
        token_usage = None
        if usage:
            token_usage = {
                "prompt_tokens": usage.get("prompt_tokens"),
                "completion_tokens": usage.get("completion_tokens"),
                "total_tokens": usage.get("total_tokens"),
            }
        return raw_text, token_usage


def _parse_and_validate_plan(raw_text: str) -> dict:
    """Parse AI JSON output and normalize all required schema fields."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:].strip()

    first_brace = cleaned.find("{")
    last_brace = cleaned.rfind("}")
    if first_brace != -1 and last_brace != -1 and last_brace > first_brace:
        cleaned = cleaned[first_brace : last_brace + 1]

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise AIServiceError(f"AI returned invalid JSON: {str(exc)}", 502) from exc

    if not isinstance(parsed, dict):
        raise AIServiceError("AI response must be a JSON object.", 502)

    raw_blocks = parsed.get("schedule_blocks")
    raw_deferred = parsed.get("deferred_tasks", [])
    summary_tip = parsed.get("summary_tip", "")

    if not isinstance(raw_blocks, list):
        raise AIServiceError("AI response missing 'schedule_blocks' array.", 502)
    if not isinstance(raw_deferred, list):
        raw_deferred = []

    schedule_blocks = []
    computed_minutes = 0
    for block in raw_blocks:
        if not isinstance(block, dict):
            continue
        block_type = block.get("block_type", "task")
        if block_type not in ("task", "break"):
            block_type = "break" if block.get("task_id") is None else "task"

        try:
            duration = int(block.get("duration_minutes", 0))
        except (TypeError, ValueError):
            duration = 0

        raw_task_id = block.get("task_id")
        task_id = None
        if block_type == "task" and raw_task_id is not None:
            try:
                task_id = int(raw_task_id)
            except (TypeError, ValueError):
                task_id = None

        priority = block.get("priority")
        if priority not in ("low", "medium", "high"):
            priority = None

        computed_minutes += max(0, duration)
        schedule_blocks.append({
            "start_time": str(block.get("start_time") or ""),
            "end_time": str(block.get("end_time") or ""),
            "duration_minutes": max(0, duration),
            "block_type": block_type,
            "task_id": task_id,
            "title": str(block.get("title") or ("Recovery Break" if block_type == "break" else "Task")),
            "priority": priority,
            "reason": str(block.get("reason") or ""),
        })

    deferred_tasks = []
    for item in raw_deferred:
        if not isinstance(item, dict):
            continue
        try:
            d_task_id = int(item.get("task_id"))
        except (TypeError, ValueError):
            continue
        deferred_tasks.append({
            "task_id": d_task_id,
            "title": str(item.get("title") or ""),
            "reason": str(item.get("reason") or ""),
        })

    try:
        total_scheduled_minutes = int(parsed.get("total_scheduled_minutes", computed_minutes))
    except (TypeError, ValueError):
        total_scheduled_minutes = computed_minutes

    return {
        "schedule_blocks": schedule_blocks,
        "deferred_tasks": deferred_tasks,
        "summary_tip": str(summary_tip or "Stay focused and take short breaks between deep work sessions."),
        "total_scheduled_minutes": total_scheduled_minutes,
    }


def generate_daily_plan(
    tasks: list[dict],
    start_time: str,
    free_hours: float,
    scheduling_mode: str,
    today_str: str | None = None,
) -> dict:
    """Generate a time-blocked daily plan using the configured AI provider."""
    provider, model, api_key = _get_provider_config()
    today_value = today_str or date.today().isoformat()

    if not tasks:
        return {
            "schedule_blocks": [],
            "deferred_tasks": [],
            "summary_tip": "You have no pending tasks to schedule right now. Add a task or enjoy your free time!",
            "total_scheduled_minutes": 0,
            "provider": provider,
            "model": model,
            "latency_ms": 0,
            "token_usage": None,
        }

    user_prompt = build_user_prompt(
        tasks=tasks,
        today_str=today_value,
        start_time=start_time,
        free_hours=free_hours,
        scheduling_mode=scheduling_mode,
    )

    t0 = time.perf_counter()
    used_model = model
    try:
        if provider == "gemini":
            fallback_models = [model]
            for alt in ("gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-flash-lite-latest"):
                if alt not in fallback_models:
                    fallback_models.append(alt)

            last_exc = None
            for idx, candidate_model in enumerate(fallback_models):
                try:
                    raw_text, token_usage = _call_gemini(api_key, candidate_model, user_prompt)
                    used_model = candidate_model
                    break
                except Exception as exc:
                    last_exc = exc
                    err_str = str(exc).lower()
                    is_transient = "503" in err_str or "unavailable" in err_str or "high demand" in err_str or "404" in err_str
                    if is_transient and idx < len(fallback_models) - 1:
                        continue
                    raise
            else:
                if last_exc:
                    raise last_exc
        else:
            raw_text, token_usage = _call_openai_compatible(provider, api_key, model, user_prompt)
    except AIServiceError:
        raise
    except Exception as exc:
        if _is_rate_limit_error(exc):
            raise AIServiceError(
                f"{provider.capitalize()} API rate limit exceeded. Please try again shortly.",
                status_code=429,
            ) from exc
        raise AIServiceError(
            f"{provider.capitalize()} API request failed: {str(exc)}",
            status_code=502,
        ) from exc

    latency_ms = round((time.perf_counter() - t0) * 1000)

    plan = _parse_and_validate_plan(raw_text)
    return {
        **plan,
        "provider": provider,
        "model": used_model,
        "latency_ms": latency_ms,
        "token_usage": token_usage,
    }
