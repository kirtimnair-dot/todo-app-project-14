"""Hybrid duplicate task detector combining local text similarity and Groq semantic analysis."""

from __future__ import annotations

from dataclasses import dataclass
from difflib import SequenceMatcher
import json
import os
import re
import unicodedata
from typing import Any, Callable

from groq import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AuthenticationError,
    Groq,
    RateLimitError,
)


STOPWORDS = frozenset({
    "a", "an", "the", "my", "your", "our", "their", "his", "her",
    "to", "for", "of", "in", "on", "at", "by", "with", "from",
    "and", "or", "is", "are", "was", "were", "be", "been",
    "this", "that", "these", "those", "it", "its", "as", "into",
    "about", "need", "needs", "please", "must", "should",
})

GENERIC_TASK_WORDS = frozenset({
    "complete", "finish", "submit", "do", "make", "create", "add",
    "update", "edit", "check", "review", "prepare", "write", "read",
    "study", "plan", "schedule", "buy", "get", "send", "call", "fix",
    "work", "start", "begin", "task", "tasks", "item", "items",
    "assignment", "homework", "project", "report", "meeting", "note",
    "notes", "reminder", "todo", "chapter", "part", "today", "tomorrow",
})

ABBREVIATIONS: dict[str, str] = {
    "dbms": "database management system",
    "os": "operating system",
    "dsa": "data structures algorithms",
    "cn": "computer networks",
    "se": "software engineering",
    "hw": "homework",
    "asgn": "assignment",
    "assgn": "assignment",
    "proj": "project",
    "mtg": "meeting",
    "appt": "appointment",
    "doc": "document",
    "docs": "documents",
    "repo": "repository",
    "auth": "authentication",
    "db": "database",
    "ui": "user interface",
    "ux": "user experience",
    "api": "application programming interface",
    "pr": "pull request",
    "prep": "prepare",
    "info": "information",
    "admin": "administration",
    "dev": "development",
    "prod": "production",
    "env": "environment",
    "config": "configuration",
    "msg": "message",
    "msgs": "messages",
    "pkg": "package",
    "req": "requirement",
    "reqs": "requirements",
    "spec": "specification",
    "specs": "specifications",
    "impl": "implementation",
    "perf": "performance",
    "sec": "security",
}

MAX_GROQ_CANDIDATES = 25
SEMANTIC_CONFIDENCE_THRESHOLD = 0.65
EXACT_LOCAL_THRESHOLD = 0.86


class DuplicateCheckError(Exception):
    """Structured error raised when semantic duplicate analysis fails."""

    def __init__(self, message: str, error_code: str, http_status: int = 503):
        super().__init__(message)
        self.message = message
        self.error_code = error_code
        self.http_status = http_status


@dataclass
class DetectionResult:
    is_duplicate: bool
    duplicate_type: str | None
    similarity_score: float
    explanation: str
    matching_task: dict[str, Any] | None
    detection_method: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_duplicate": self.is_duplicate,
            "duplicate_type": self.duplicate_type,
            "similarity_score": self.similarity_score,
            "explanation": self.explanation,
            "matching_task": self.matching_task,
            "detection_method": self.detection_method,
        }


def normalize_whitespace(text: str | None) -> str:
    """Normalize unicode, lowercase, and collapse repeated whitespace."""
    if not text:
        return ""
    normalized = unicodedata.normalize("NFKC", str(text)).lower().strip()
    return re.sub(r"\s+", " ", normalized)


def strip_punctuation(text: str) -> str:
    """Replace punctuation with spaces and collapse repeated spaces."""
    cleaned = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", " ", cleaned).strip()


def stem_token(token: str) -> str:
    """Apply lightweight suffix normalization for English word forms."""
    if len(token) <= 3:
        return token
    if token.endswith("ies") and len(token) > 4:
        return token[:-3] + "y"
    if token.endswith("ing") and len(token) > 5:
        return token[:-3]
    if token.endswith("ed") and len(token) > 4:
        return token[:-2]
    if token.endswith("es") and len(token) > 4:
        return token[:-2]
    if token.endswith("s") and not token.endswith("ss") and len(token) > 3:
        return token[:-1]
    return token


def tokenize(text: str, expand_abbrev: bool = False) -> list[str]:
    """Extract normalized meaningful tokens, removing stopwords."""
    clean = strip_punctuation(normalize_whitespace(text))
    if not clean:
        return []
    tokens: list[str] = []
    for raw in clean.split():
        if raw in STOPWORDS:
            continue
        if expand_abbrev and raw in ABBREVIATIONS:
            for exp in ABBREVIATIONS[raw].split():
                if exp not in STOPWORDS:
                    tokens.append(stem_token(exp))
        else:
            tokens.append(stem_token(raw))
    return tokens


def damerau_levenshtein_similarity(a: str, b: str) -> float:
    """Compute normalized Damerau-Levenshtein similarity in [0.0, 1.0]."""
    if a == b:
        return 1.0
    len_a, len_b = len(a), len(b)
    if len_a == 0 or len_b == 0:
        return 0.0

    # Optimal string alignment distance
    dp = [[0] * (len_b + 1) for _ in range(len_a + 1)]
    for i in range(len_a + 1):
        dp[i][0] = i
    for j in range(len_b + 1):
        dp[0][j] = j

    for i in range(1, len_a + 1):
        for j in range(1, len_b + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            best = min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost,
            )
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                best = min(best, dp[i - 2][j - 2] + cost)
            dp[i][j] = best

    distance = dp[len_a][len_b]
    return max(0.0, 1.0 - (distance / max(len_a, len_b)))


def sequence_similarity(a: str, b: str) -> float:
    """Compute Gestalt sequence similarity in [0.0, 1.0]."""
    if a == b:
        return 1.0
    if not a or not b:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


def char_ngram_jaccard(a: str, b: str, n: int = 3) -> float:
    """Compute Jaccard similarity over character n-grams."""
    if not a or not b:
        return 0.0
    if len(a) < n or len(b) < n:
        return sequence_similarity(a, b)
    grams_a = {a[i : i + n] for i in range(len(a) - n + 1)}
    grams_b = {b[i : i + n] for i in range(len(b) - n + 1)}
    union = grams_a | grams_b
    if not union:
        return 0.0
    return len(grams_a & grams_b) / len(union)


def _token_weight(token: str) -> float:
    return 0.65 if token in GENERIC_TASK_WORDS else 2.0


def _best_token_match(token: str, candidates: list[str]) -> float:
    best = 0.0
    for cand in candidates:
        if token == cand:
            return 1.0
        if len(token) >= 4 and len(cand) >= 4:
            sim = damerau_levenshtein_similarity(token, cand)
            if sim >= 0.78 and sim > best:
                best = sim
    return best


def fuzzy_token_similarity(tokens_a: list[str], tokens_b: list[str]) -> tuple[float, bool]:
    """Compute weighted fuzzy token overlap and detect distinct-subject conflicts."""
    if not tokens_a or not tokens_b:
        return 0.0, False

    def directional_score(src: list[str], dst: list[str]) -> float:
        total_w = 0.0
        matched_w = 0.0
        for tok in src:
            w = _token_weight(tok)
            total_w += w
            matched_w += w * _best_token_match(tok, dst)
        return matched_w / total_w if total_w > 0 else 0.0

    score_ab = directional_score(tokens_a, tokens_b)
    score_ba = directional_score(tokens_b, tokens_a)
    symmetric_score = (score_ab + score_ba) / 2.0

    subj_a = [t for t in tokens_a if t not in GENERIC_TASK_WORDS]
    subj_b = [t for t in tokens_b if t not in GENERIC_TASK_WORDS]

    subject_conflict = False
    if subj_a and subj_b:
        subj_ab = sum(_best_token_match(t, subj_b) for t in subj_a) / len(subj_a)
        subj_ba = sum(_best_token_match(t, subj_a) for t in subj_b) / len(subj_b)
        subj_sim = (subj_ab + subj_ba) / 2.0
        # Different domain subjects (e.g. "dbms" vs "os", "milk" vs "shoes")
        if subj_sim < 0.6:
            subject_conflict = True

    return symmetric_score, subject_conflict


def _serialize_task(task: dict[str, Any]) -> dict[str, Any]:
    """Serialize a task record safely for JSON API output."""
    due_date = task.get("due_date")
    created_at = task.get("created_at")
    return {
        "id": task.get("id"),
        "title": task.get("title", ""),
        "description": task.get("description") or "",
        "status": task.get("status", "pending"),
        "priority": task.get("priority", "medium"),
        "due_date": due_date.isoformat() if hasattr(due_date, "isoformat") else due_date,
        "created_at": created_at.isoformat() if hasattr(created_at, "isoformat") else created_at,
    }


def _evaluate_local_match(
    new_title: str,
    new_description: str,
    existing_tasks: list[dict[str, Any]],
) -> tuple[DetectionResult | None, list[tuple[float, dict[str, Any]]]]:
    """Run local normalization & similarity checks and rank candidates for Groq."""
    ws_new_title = normalize_whitespace(new_title)
    clean_new_title = strip_punctuation(ws_new_title)
    clean_new_desc = strip_punctuation(normalize_whitespace(new_description))

    new_tokens = tokenize(new_title, expand_abbrev=False)
    new_expanded_tokens = tokenize(f"{new_title} {new_description}".strip(), expand_abbrev=True)

    best_exact_result: DetectionResult | None = None
    best_exact_score = -1.0
    ranked_candidates: list[tuple[float, dict[str, Any]]] = []

    for task in existing_tasks:
        task_title = task.get("title") or ""
        task_desc = task.get("description") or ""

        ws_task_title = normalize_whitespace(task_title)
        clean_task_title = strip_punctuation(ws_task_title)
        clean_task_desc = strip_punctuation(normalize_whitespace(task_desc))

        if not clean_task_title:
            continue

        # 1. Exact normalized title match (case, whitespace, punctuation)
        if clean_new_title == clean_task_title:
            score = 1.0 if ws_new_title == ws_task_title else 0.98
            status_label = task.get("status", "pending")
            explanation = (
                f'Matches your existing {status_label} task "{task_title}" '
                "(same title after normalizing capitalization and spacing)."
            )
            if score > best_exact_score:
                best_exact_score = score
                best_exact_result = DetectionResult(
                    is_duplicate=True,
                    duplicate_type="Exact",
                    similarity_score=score,
                    explanation=explanation,
                    matching_task=_serialize_task(task),
                    detection_method="local_exact",
                )
            continue

        # 2. Multi-signal near-exact / typo similarity on title
        edit_sim = damerau_levenshtein_similarity(clean_new_title, clean_task_title)
        seq_sim = sequence_similarity(clean_new_title, clean_task_title)
        ngram_sim = char_ngram_jaccard(clean_new_title, clean_task_title, n=3)
        task_tokens = tokenize(task_title, expand_abbrev=False)
        tok_sim, subject_conflict = fuzzy_token_similarity(new_tokens, task_tokens)

        desc_sim = 0.0
        if clean_new_desc and clean_task_desc:
            desc_sim = sequence_similarity(clean_new_desc, clean_task_desc)

        best_string_sim = max(edit_sim, seq_sim)
        combined_local = (
            0.38 * edit_sim
            + 0.30 * seq_sim
            + 0.22 * tok_sim
            + 0.10 * ngram_sim
        )
        if desc_sim >= 0.85 and not subject_conflict:
            combined_local = min(0.97, combined_local + 0.05)

        is_typo_near_exact = (
            not subject_conflict
            and best_string_sim >= EXACT_LOCAL_THRESHOLD
            and tok_sim >= 0.80
        )
        is_reordered_exact_tokens = (
            not subject_conflict
            and tok_sim >= 0.95
            and (ngram_sim >= 0.55 or best_string_sim >= 0.70)
        )

        if is_typo_near_exact or is_reordered_exact_tokens:
            score = round(min(0.97, max(best_string_sim, combined_local, tok_sim * 0.94)), 2)
            if score > best_exact_score:
                best_exact_score = score
                best_exact_result = DetectionResult(
                    is_duplicate=True,
                    duplicate_type="Exact",
                    similarity_score=score,
                    explanation=(
                        f'Very close match to "{task_title}" with minor spelling, '
                        "formatting, or word-order differences."
                    ),
                    matching_task=_serialize_task(task),
                    detection_method="local_similarity",
                )

        # Rank candidate for Groq semantic stage (using expanded abbreviations too)
        task_expanded_tokens = tokenize(f"{task_title} {task_desc}".strip(), expand_abbrev=True)
        exp_tok_sim, exp_conflict = fuzzy_token_similarity(new_expanded_tokens, task_expanded_tokens)
        candidate_rank = max(combined_local, exp_tok_sim) - (0.25 if exp_conflict else 0.0)
        ranked_candidates.append((candidate_rank, task))

    if best_exact_result is not None:
        return best_exact_result, ranked_candidates

    ranked_candidates.sort(key=lambda item: item[0], reverse=True)
    return None, ranked_candidates


def _select_groq_candidates(
    existing_tasks: list[dict[str, Any]],
    ranked_candidates: list[tuple[float, dict[str, Any]]],
    limit: int = MAX_GROQ_CANDIDATES,
) -> list[dict[str, Any]]:
    """Select candidate tasks for semantic analysis without exceeding prompt budget."""
    if len(existing_tasks) <= limit:
        return existing_tasks

    selected: list[dict[str, Any]] = []
    seen_ids: set[Any] = set()

    # Include top similarity-ranked candidates plus most recent tasks
    for _, task in ranked_candidates[: limit - 5]:
        tid = task.get("id")
        if tid not in seen_ids:
            seen_ids.add(tid)
            selected.append(task)

    for task in existing_tasks:
        if len(selected) >= limit:
            break
        tid = task.get("id")
        if tid not in seen_ids:
            seen_ids.add(tid)
            selected.append(task)

    return selected


def _extract_json_payload(raw_text: str) -> dict[str, Any]:
    """Parse JSON object from LLM response text, stripping optional fences."""
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise DuplicateCheckError(
            "Received malformed JSON from AI duplicate detector.",
            "ai_invalid_response",
            502,
        ) from exc

    if not isinstance(parsed, dict):
        raise DuplicateCheckError(
            "AI duplicate detector returned an unexpected response structure.",
            "ai_invalid_response",
            502,
        )
    return parsed


def _validate_ai_response(
    payload: dict[str, Any],
    candidate_map: dict[int, dict[str, Any]],
    detection_method: str = "groq_semantic",
) -> DetectionResult:
    """Validate AI JSON output strictly against user's actual candidate tasks."""
    is_duplicate = payload.get("is_duplicate")
    if not isinstance(is_duplicate, bool):
        raise DuplicateCheckError(
            "AI response missing valid 'is_duplicate' boolean.",
            "ai_invalid_response",
            502,
        )

    raw_score = payload.get("similarity_score", 0.0)
    if not isinstance(raw_score, (int, float)) or isinstance(raw_score, bool):
        raise DuplicateCheckError(
            "AI response contained an invalid similarity score.",
            "ai_invalid_response",
            502,
        )

    score = float(raw_score)
    if 1.0 < score <= 100.0:
        score = score / 100.0
    if score < 0.0 or score > 1.0:
        raise DuplicateCheckError(
            "AI similarity score was out of expected range.",
            "ai_invalid_response",
            502,
        )
    score = round(score, 2)

    if not is_duplicate or score < SEMANTIC_CONFIDENCE_THRESHOLD:
        return DetectionResult(
            is_duplicate=False,
            duplicate_type=None,
            similarity_score=score if not is_duplicate else min(score, SEMANTIC_CONFIDENCE_THRESHOLD - 0.01),
            explanation="",
            matching_task=None,
            detection_method=detection_method,
        )

    matched_id_raw = payload.get("matched_task_id")
    if matched_id_raw is None or isinstance(matched_id_raw, bool):
        raise DuplicateCheckError(
            "AI flagged a duplicate without a valid matched_task_id.",
            "ai_invalid_response",
            502,
        )
    try:
        matched_id = int(matched_id_raw)
    except (TypeError, ValueError) as exc:
        raise DuplicateCheckError(
            "AI returned a non-numeric matched_task_id.",
            "ai_invalid_response",
            502,
        ) from exc

    matched_task = candidate_map.get(matched_id)
    if matched_task is None:
        raise DuplicateCheckError(
            "AI referenced a task ID outside the authenticated user's tasks.",
            "ai_invalid_response",
            502,
        )

    dup_type = payload.get("duplicate_type")
    if dup_type not in ("Exact", "Semantic"):
        dup_type = "Semantic"

    raw_explanation = payload.get("explanation")
    explanation = (
        str(raw_explanation).strip()[:220]
        if isinstance(raw_explanation, str) and raw_explanation.strip()
        else f'Expresses the same objective as existing task "{matched_task.get("title", "")}".'
    )

    return DetectionResult(
        is_duplicate=True,
        duplicate_type=dup_type,
        similarity_score=score,
        explanation=explanation,
        matching_task=_serialize_task(matched_task),
        detection_method=detection_method,
    )


def _validate_groq_response(
    payload: dict[str, Any],
    candidate_map: dict[int, dict[str, Any]],
) -> DetectionResult:
    """Backward-compatible alias for _validate_ai_response."""
    return _validate_ai_response(payload, candidate_map, detection_method="groq_semantic")


def _build_semantic_prompts(
    new_title: str,
    new_description: str,
    candidates: list[dict[str, Any]],
) -> tuple[str, dict[str, Any], dict[int, dict[str, Any]]]:
    """Build identical system prompt and user payload for both Groq and Gemini."""
    candidate_map: dict[int, dict[str, Any]] = {}
    compact_candidates: list[dict[str, Any]] = []
    for task in candidates:
        tid = task.get("id")
        if tid is None:
            continue
        int_id = int(tid)
        candidate_map[int_id] = task
        compact_candidates.append({
            "id": int_id,
            "title": (task.get("title") or "")[:255],
            "description": (task.get("description") or "")[:400],
            "status": task.get("status", "pending"),
        })

    system_prompt = (
        "You are a precise duplicate-task detector for a personal productivity To-Do application.\n"
        "Compare the newly entered task (title and optional description) against the user's existing tasks.\n"
        "Identify whether the new task expresses the SAME underlying objective or deliverable as an existing task, "
        "including synonyms, abbreviations, and paraphrased wording.\n\n"
        "Examples of duplicates (is_duplicate = true):\n"
        "- 'Complete DBMS assignment' vs 'Finish my database management assignment' vs 'Submit DBMS homework'\n"
        "- 'Fix login bug' vs 'Resolve authentication issue on sign-in'\n"
        "- 'Buy groceries' vs 'Purchase weekly food items'\n\n"
        "Examples of NON-duplicates (is_duplicate = false) even though they share common words:\n"
        "- 'Complete DBMS assignment' vs 'Complete OS assignment' (different subjects)\n"
        "- 'Buy milk' vs 'Buy laptop' (different items)\n"
        "- 'Read chapter 1' vs 'Read chapter 2' (different sections)\n"
        "- 'Weekly team meeting' vs 'Dentist appointment' (unrelated)\n\n"
        "Return ONLY valid JSON with this exact schema:\n"
        "{\n"
        '  "is_duplicate": boolean,\n'
        '  "matched_task_id": integer or null,\n'
        '  "duplicate_type": "Semantic" or "Exact" or null,\n'
        '  "similarity_score": number between 0.0 and 1.0,\n'
        '  "explanation": "Concise 1-sentence reason (max 160 chars) or empty string if not duplicate"\n'
        "}\n"
        "If no existing task shares the same objective, set is_duplicate=false, matched_task_id=null, duplicate_type=null."
    )

    user_payload = {
        "new_task": {
            "title": new_title.strip()[:255],
            "description": new_description.strip()[:400],
        },
        "existing_tasks": compact_candidates,
    }

    return system_prompt, user_payload, candidate_map


def _call_groq_semantic(
    new_title: str,
    new_description: str,
    candidates: list[dict[str, Any]],
    api_key: str,
    model: str,
    timeout: float,
    client_factory: Callable[..., Any] | None = None,
) -> DetectionResult:
    """Invoke Groq Chat Completions to evaluate semantic task duplicates."""
    system_prompt, user_payload, candidate_map = _build_semantic_prompts(
        new_title, new_description, candidates
    )

    if not candidate_map:
        return DetectionResult(
            is_duplicate=False,
            duplicate_type=None,
            similarity_score=0.0,
            explanation="",
            matching_task=None,
            detection_method="none",
        )

    factory = client_factory or Groq
    client = factory(api_key=api_key, timeout=timeout)

    try:
        response = client.chat.completions.create(
            model=model,
            temperature=0.1,
            max_tokens=300,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": json.dumps(user_payload, ensure_ascii=False)},
            ],
        )
    except RateLimitError as exc:
        raise DuplicateCheckError(
            "AI duplicate check rate limit reached. Please wait a moment or create the task anyway.",
            "rate_limit",
            429,
        ) from exc
    except AuthenticationError as exc:
        raise DuplicateCheckError(
            "Groq API authentication failed. Please verify GROQ_API_KEY on the server.",
            "groq_auth_error",
            502,
        ) from exc
    except (APITimeoutError, APIConnectionError) as exc:
        raise DuplicateCheckError(
            "AI semantic check timed out or could not reach Groq. You can retry or create the task anyway.",
            "groq_unavailable",
            503,
        ) from exc
    except APIStatusError as exc:
        if getattr(exc, "status_code", None) == 429:
            raise DuplicateCheckError(
                "AI duplicate check rate limit reached. Please wait a moment or create the task anyway.",
                "rate_limit",
                429,
            ) from exc
        raise DuplicateCheckError(
            "AI semantic check encountered an upstream Groq API error.",
            "groq_unavailable",
            503,
        ) from exc
    except Exception as exc:
        raise DuplicateCheckError(
            "Unexpected error while running semantic duplicate check.",
            "groq_unavailable",
            503,
        ) from exc

    choices = getattr(response, "choices", None) or []
    if not choices or not getattr(choices[0], "message", None):
        raise DuplicateCheckError(
            "AI duplicate detector returned an empty response.",
            "ai_invalid_response",
            502,
        )

    raw_content = choices[0].message.content or ""
    parsed = _extract_json_payload(raw_content)
    return _validate_ai_response(parsed, candidate_map, detection_method="groq_semantic")


def detect_duplicate_task(
    title: str,
    description: str | None,
    user_tasks: list[dict[str, Any]],
    exclude_task_id: int | None = None,
    groq_api_key: str | None = None,
    groq_model: str | None = None,
    groq_timeout: float | None = None,
    client_factory: Callable[..., Any] | None = None,
) -> DetectionResult:
    """
    Detect exact or semantic duplicate tasks for an authenticated user.

    Runs fast local normalization and similarity checks first, invoking Groq
    only when semantic comparison is required.
    """
    trimmed_title = (title or "").strip()
    trimmed_desc = (description or "").strip()

    if not trimmed_title or len(strip_punctuation(normalize_whitespace(trimmed_title))) < 2:
        return DetectionResult(
            is_duplicate=False,
            duplicate_type=None,
            similarity_score=0.0,
            explanation="",
            matching_task=None,
            detection_method="none",
        )

    filtered_tasks = [
        task for task in user_tasks
        if exclude_task_id is None or task.get("id") != exclude_task_id
    ]
    if not filtered_tasks:
        return DetectionResult(
            is_duplicate=False,
            duplicate_type=None,
            similarity_score=0.0,
            explanation="",
            matching_task=None,
            detection_method="none",
        )

    local_match, ranked_candidates = _evaluate_local_match(
        trimmed_title,
        trimmed_desc,
        filtered_tasks,
    )
    if local_match is not None:
        return local_match

    api_key = (groq_api_key if groq_api_key is not None else os.getenv("GROQ_API_KEY", "")).strip()
    if not api_key:
        raise DuplicateCheckError(
            "Semantic duplicate detection requires GROQ_API_KEY to be configured on the backend.",
            "groq_not_configured",
            503,
        )

    model = (groq_model or os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")).strip()
    timeout = groq_timeout if groq_timeout is not None else float(os.getenv("GROQ_TIMEOUT_SECONDS", "12"))
    candidates = _select_groq_candidates(filtered_tasks, ranked_candidates)

    return _call_groq_semantic(
        new_title=trimmed_title,
        new_description=trimmed_desc,
        candidates=candidates,
        api_key=api_key,
        model=model,
        timeout=timeout,
        client_factory=client_factory,
    )
