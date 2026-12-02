"""
ai_comparison.py
Backend service that sends identical prompts to both Groq and Gemini APIs
simultaneously and returns structured subtask generation results for comparison.
"""
from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from typing import Optional


# ──────────────────────────────────────────────
#  Data structures
# ──────────────────────────────────────────────

@dataclass
class Subtask:
    title: str
    description: str
    duration: str  # e.g. "30 min"

    def to_dict(self) -> dict:
        return {
            "title": self.title,
            "description": self.description,
            "duration": self.duration,
        }


@dataclass
class AIProviderResult:
    provider: str          # "groq" | "gemini"
    model_name: str
    summary: str
    subtasks: list[Subtask]
    response_time_ms: int
    success: bool
    error_message: Optional[str] = None

    def to_dict(self) -> dict:
        return {
            "provider": self.provider,
            "model_name": self.model_name,
            "summary": self.summary,
            "subtasks": [s.to_dict() for s in self.subtasks],
            "response_time_ms": self.response_time_ms,
            "success": self.success,
            "error_message": self.error_message,
        }


@dataclass
class ComparisonResult:
    groq: AIProviderResult
    gemini: AIProviderResult

    def to_dict(self) -> dict:
        return {
            "groq": self.groq.to_dict(),
            "gemini": self.gemini.to_dict(),
        }


# ──────────────────────────────────────────────
#  Shared prompt builder
# ──────────────────────────────────────────────

SYSTEM_PROMPT = (
    "You are a productivity assistant. When given a task title and optional description, "
    "you MUST respond with valid JSON only — no markdown fences, no extra prose. "
    "The JSON must follow this exact schema:\n"
    "{\n"
    '  "summary": "<one-sentence AI summary of the task (max 25 words)>",\n'
    '  "subtasks": [\n'
    '    {"title": "<short action>", "description": "<one-sentence detail>", "duration": "<e.g. 20 min>"},\n'
    "    ... exactly 5 subtasks\n"
    "  ]\n"
    "}\n"
    "Rules:\n"
    "- Exactly 5 subtasks, no more, no less.\n"
    "- Each subtask must be specific, actionable, and directly related to the main task.\n"
    "- Durations must be realistic (e.g. '15 min', '1 hr', '2 hrs').\n"
    "- Output only the JSON object. No markdown. No extra text."
)


def _build_user_message(title: str, description: str) -> str:
    if description.strip():
        return f"Task: {title}\nDescription: {description}"
    return f"Task: {title}"


# ──────────────────────────────────────────────
#  Response parser (shared for both providers)
# ──────────────────────────────────────────────

def _parse_response(raw_text: str, provider: str, model_name: str, elapsed_ms: int) -> AIProviderResult:
    """Parse the raw JSON text from either provider into an AIProviderResult."""
    # Strip markdown fences if the model added them despite instructions
    text = raw_text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        # Remove opening fence
        lines = lines[1:]
        # Remove closing fence if present
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        text = "\n".join(lines).strip()

    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        return AIProviderResult(
            provider=provider,
            model_name=model_name,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message=f"Invalid JSON from {provider}: {exc}",
        )

    summary = str(data.get("summary", "")).strip()
    raw_subtasks = data.get("subtasks", [])

    if not isinstance(raw_subtasks, list):
        return AIProviderResult(
            provider=provider,
            model_name=model_name,
            summary=summary,
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message=f"{provider} returned subtasks in unexpected format.",
        )

    subtasks: list[Subtask] = []
    for item in raw_subtasks[:5]:
        if not isinstance(item, dict):
            continue
        st_title = str(item.get("title", "")).strip()
        st_desc = str(item.get("description", "")).strip()
        st_dur = str(item.get("duration", "")).strip()
        if st_title:
            subtasks.append(Subtask(title=st_title, description=st_desc, duration=st_dur))

    if len(subtasks) < 5:
        return AIProviderResult(
            provider=provider,
            model_name=model_name,
            summary=summary,
            subtasks=subtasks,
            response_time_ms=elapsed_ms,
            success=False,
            error_message=f"{provider} returned {len(subtasks)} subtasks instead of 5.",
        )

    return AIProviderResult(
        provider=provider,
        model_name=model_name,
        summary=summary,
        subtasks=subtasks[:5],
        response_time_ms=elapsed_ms,
        success=True,
    )


# ──────────────────────────────────────────────
#  Groq call
# ──────────────────────────────────────────────

def _call_groq(title: str, description: str, api_key: str, model: str, timeout: float) -> AIProviderResult:
    try:
        from groq import (
            Groq,
            RateLimitError,
            AuthenticationError,
            NotFoundError,
            APITimeoutError,
            APIConnectionError,
            APIStatusError,
        )
    except ImportError:
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=0,
            success=False,
            error_message="groq package not installed. Run: pip install groq",
        )

    if not api_key:
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=0,
            success=False,
            error_message="GROQ_API_KEY is not configured.",
        )

    client = Groq(api_key=api_key, timeout=timeout)
    t0 = time.monotonic()

    try:
        response = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": _build_user_message(title, description)},
            ],
            response_format={"type": "json_object"},
            temperature=0.3,
            max_tokens=2048,
        )
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        raw_text = response.choices[0].message.content or ""
        return _parse_response(raw_text, "groq", model, elapsed_ms)

    except NotFoundError:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message=f"Groq model '{model}' was not found (404). Check GROQ_MODEL configuration.",
        )
    except RateLimitError:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message="Groq rate limit reached (429). Please try again shortly.",
        )
    except AuthenticationError:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message="Groq API key is invalid or unauthorized (401).",
        )
    except APITimeoutError:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message="Groq request timed out.",
        )
    except APIConnectionError:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message="Could not connect to Groq API (network error).",
        )
    except APIStatusError as exc:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message=f"Groq API error ({exc.status_code}): {exc.message}",
        )
    except Exception as exc:  # noqa: BLE001
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="groq",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message=f"Groq error: {exc}",
        )


# ──────────────────────────────────────────────
#  Gemini call
# ──────────────────────────────────────────────

def _call_gemini(title: str, description: str, api_key: str, model: str, timeout: float) -> AIProviderResult:
    if not api_key:
        return AIProviderResult(
            provider="gemini",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=0,
            success=False,
            error_message="GEMINI_API_KEY is not configured.",
        )

    import httpx

    t0 = time.monotonic()

    prompt = (
        SYSTEM_PROMPT
        + "\n\n"
        + _build_user_message(title, description)
    )

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}"
        f":generateContent?key={api_key}"
    )

    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.3,
            "maxOutputTokens": 2048,
            "responseMimeType": "application/json",
        },
    }

    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(url, json=payload)

        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if resp.status_code == 400:
            return AIProviderResult(
                provider="gemini",
                model_name=model,
                summary="",
                subtasks=[],
                response_time_ms=elapsed_ms,
                success=False,
                error_message="Gemini request was malformed or API key invalid (400).",
            )
        if resp.status_code in (401, 403):
            return AIProviderResult(
                provider="gemini",
                model_name=model,
                summary="",
                subtasks=[],
                response_time_ms=elapsed_ms,
                success=False,
                error_message=f"Gemini API key is invalid or unauthorized ({resp.status_code}).",
            )
        if resp.status_code == 404:
            return AIProviderResult(
                provider="gemini",
                model_name=model,
                summary="",
                subtasks=[],
                response_time_ms=elapsed_ms,
                success=False,
                error_message=f"Gemini model '{model}' was not found or is unsupported (404).",
            )
        if resp.status_code == 429:
            return AIProviderResult(
                provider="gemini",
                model_name=model,
                summary="",
                subtasks=[],
                response_time_ms=elapsed_ms,
                success=False,
                error_message="Gemini rate limit reached (429). Please try again shortly.",
            )
        if resp.status_code == 503:
            return AIProviderResult(
                provider="gemini",
                model_name=model,
                summary="",
                subtasks=[],
                response_time_ms=elapsed_ms,
                success=False,
                error_message="Gemini service is temporarily overloaded (503). Please try again shortly.",
            )
        if resp.status_code != 200:
            return AIProviderResult(
                provider="gemini",
                model_name=model,
                summary="",
                subtasks=[],
                response_time_ms=elapsed_ms,
                success=False,
                error_message=f"Gemini API error {resp.status_code}: {resp.text[:200]}",
            )

        body = resp.json()
        candidates = body.get("candidates", [])
        if not candidates:
            return AIProviderResult(
                provider="gemini",
                model_name=model,
                summary="",
                subtasks=[],
                response_time_ms=elapsed_ms,
                success=False,
                error_message="Gemini returned no candidates.",
            )

        parts = candidates[0].get("content", {}).get("parts", [])
        raw_text = "".join(p.get("text", "") for p in parts)
        return _parse_response(raw_text, "gemini", model, elapsed_ms)

    except httpx.TimeoutException:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="gemini",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message="Gemini request timed out.",
        )
    except httpx.RequestError as exc:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="gemini",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message=f"Could not connect to Gemini API (network error): {exc}",
        )
    except Exception as exc:  # noqa: BLE001
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return AIProviderResult(
            provider="gemini",
            model_name=model,
            summary="",
            subtasks=[],
            response_time_ms=elapsed_ms,
            success=False,
            error_message=f"Gemini error: {exc}",
        )


# ──────────────────────────────────────────────
#  Main entry point (runs both in parallel)
# ──────────────────────────────────────────────

def compare_ai_providers(
    title: str,
    description: str,
    groq_api_key: str,
    groq_model: str,
    groq_timeout: float,
    gemini_api_key: str,
    gemini_model: str,
    gemini_timeout: float,
) -> ComparisonResult:
    """
    Call Groq and Gemini concurrently with identical prompts.
    Returns a ComparisonResult regardless of individual API failures.
    """
    import concurrent.futures

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        future_groq = executor.submit(
            _call_groq, title, description, groq_api_key, groq_model, groq_timeout
        )
        future_gemini = executor.submit(
            _call_gemini, title, description, gemini_api_key, gemini_model, gemini_timeout
        )

        groq_result = future_groq.result()
        gemini_result = future_gemini.result()

    return ComparisonResult(groq=groq_result, gemini=gemini_result)
