
import os
import json
import re
import time
from pathlib import Path
from datetime import date

from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required
from dotenv import load_dotenv
from groq import Groq
from google import genai
from google.genai import types


# Load environment variables
env_path = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(env_path, override=True)

ai_bp = Blueprint("ai", __name__)

GROQ_MODEL = "openai/gpt-oss-120b"
GEMINI_MODEL = "gemini-3.5-flash-lite"


# --------------------------------------------------
# AI PROMPT
# --------------------------------------------------

DEFAULT_PROMPT = """
Analyze the user's pending tasks and identify deadline risks.

Consider:
- Time remaining before the deadline
- Task priority
- Task completion status
- Description and workload
- Overdue tasks

For every task provide:
- Risk score from 0 to 100
- Risk level: Low, Medium, or High
- A concise explanation
- Maximum 2 practical recommendations
- One clear next action

Keep the analysis professional, specific and concise.
"""


def create_risk_prompt(tasks, custom_prompt=""):
    user_instruction = custom_prompt.strip() or DEFAULT_PROMPT

    return f"""
You are Deadline Intelligence, an AI-powered task risk analysis assistant.

CURRENT DATE:
{date.today().isoformat()}

USER INSTRUCTIONS:
{user_instruction}

ANALYSIS RULES:
- Analyze every task provided.
- Do not invent task details or deadlines.
- Consider priority, due date, due time, status and description.
- Completed tasks must have risk_score 0 and risk_level Low.
- Overdue incomplete tasks should generally be High risk.
- Tasks with very little time remaining should receive higher risk.
- Missing deadlines must be mentioned in the explanation.
- Risk scores are estimates, not guaranteed probabilities.
- 0-39 = Low
- 40-69 = Medium
- 70-100 = High
- Explanation must be maximum 25 words.
- Provide maximum 2 short recommendations per task.
- next_action must contain one practical action.
- recommended_task_id must belong to a pending task.
- If no pending tasks exist, recommended_task_id must be null.
- Return one result for every task, including completed tasks.

Return ONLY valid JSON in this exact structure:

{{
  "headline": "Short overall risk summary",
  "overall_recommendation": "One concise recommendation",
  "recommended_task_id": "task id or null",
  "tasks": [
    {{
      "task_id": "task id",
      "risk_score": 75,
      "risk_level": "High",
      "explanation": "Short reason for the risk",
      "recommendations": [
        "Start the task today"
      ],
      "next_action": "Complete the first section"
    }}
  ]
}}

Do not add Markdown, code fences, or text outside the JSON.

USER TASKS:
{json.dumps(tasks, ensure_ascii=False)}
"""


# --------------------------------------------------
# JSON HANDLING
# --------------------------------------------------

def extract_json(response_text):
    if not response_text:
        raise ValueError("AI returned an empty response.")

    text = response_text.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)

    start = text.find("{")
    end = text.rfind("}")

    if start == -1 or end == -1:
        raise ValueError("AI response did not contain valid JSON.")

    return json.loads(text[start:end + 1])


def get_risk_level(score):
    if score >= 70:
        return "High"
    if score >= 40:
        return "Medium"
    return "Low"


def normalize_ai_result(ai_result, tasks):

    if not isinstance(ai_result, dict):
        raise ValueError("AI returned an invalid result.")

    ai_tasks = ai_result.get("tasks", [])

    if not isinstance(ai_tasks, list):
        raise ValueError("AI task results must be a list.")

    task_map = {
        str(task.get("task_id")): task
        for task in tasks
    }

    ai_task_map = {}

    for item in ai_tasks:
        if not isinstance(item, dict):
            continue

        task_id = str(item.get("task_id", ""))

        if task_id in task_map:
            ai_task_map[task_id] = item

    normalized_tasks = []

    for task in tasks:
        task_id = str(task.get("task_id"))

        if task_id not in ai_task_map:
            raise ValueError(
                f"AI did not return an analysis for task {task_id}."
            )

        item = ai_task_map[task_id]

        try:
            score = int(float(item.get("risk_score", 0)))
        except (TypeError, ValueError):
            score = 0

        score = max(0, min(100, score))

        completed = (
            str(task.get("status", "")).lower() == "completed"
        )

        if completed:
            score = 0

        recommendations = item.get("recommendations", [])

        if not isinstance(recommendations, list):
            recommendations = []

        recommendations = [
            str(value).strip()
            for value in recommendations
            if str(value).strip()
        ][:2]

        next_action = str(
            item.get("next_action", "")
        ).strip()

        if not next_action and recommendations:
            next_action = recommendations[0]

        normalized_tasks.append({
            "task_id": task_id,
            "title": task.get("title", "Untitled Task"),
            "description": task.get("description", ""),
            "due_date": task.get("due_date"),
            "due_time": task.get("due_time"),
            "priority": task.get("priority", "medium"),
            "category": task.get("category", "other"),
            "status": task.get("status", "pending"),
            "risk_score": score,
            "risk_level": get_risk_level(score),
            "explanation": str(
                item.get("explanation", "")
            ).strip(),
            "recommendations": recommendations,
            "next_action": next_action
        })

    pending_tasks = [
        task for task in normalized_tasks
        if str(task.get("status", "")).lower() != "completed"
    ]

    high_risk = sum(
        task["risk_level"] == "High"
        for task in pending_tasks
    )

    medium_risk = sum(
        task["risk_level"] == "Medium"
        for task in pending_tasks
    )

    low_risk = sum(
        task["risk_level"] == "Low"
        for task in pending_tasks
    )

    completed_count = len(normalized_tasks) - len(pending_tasks)

    if high_risk:
        overall_risk = "High"
    elif medium_risk:
        overall_risk = "Medium"
    else:
        overall_risk = "Low"

    recommended_task_id = ai_result.get("recommended_task_id")

    valid_pending_ids = {
        task["task_id"] for task in pending_tasks
    }

    if (
        recommended_task_id is None
        or str(recommended_task_id) not in valid_pending_ids
    ):
        recommended_task_id = None

    if recommended_task_id is None and pending_tasks:
        highest_risk_task = max(
            pending_tasks,
            key=lambda task: task["risk_score"]
        )
        recommended_task_id = highest_risk_task["task_id"]

    return {
        "headline": str(
            ai_result.get("headline", "")
        ).strip(),

        "overall_recommendation": str(
            ai_result.get("overall_recommendation", "")
        ).strip(),

        "recommended_task_id": recommended_task_id,

        "summary": {
            "total_tasks": len(normalized_tasks),
            "pending_tasks": len(pending_tasks),
            "completed_tasks": completed_count,
            "high_risk": high_risk,
            "medium_risk": medium_risk,
            "low_risk": low_risk,
            "overall_risk_level": overall_risk
        },

        "tasks": normalized_tasks
    }


# --------------------------------------------------
# GROQ
# --------------------------------------------------

def call_groq(tasks, custom_prompt=""):

    api_key = os.getenv("GROQ_API_KEY")

    if not api_key:
        raise ValueError(
            "GROQ_API_KEY is missing in backend .env"
        )

    client = Groq(api_key=api_key)

    response = client.chat.completions.create(
        model=GROQ_MODEL,
        messages=[
            {
                "role": "system",
                "content": (
                    "You are a professional deadline risk "
                    "analysis assistant. Return valid JSON only."
                )
            },
            {
                "role": "user",
                "content": create_risk_prompt(tasks, custom_prompt)
            }
        ],
        response_format={"type": "json_object"},
        temperature=0.2,
        max_completion_tokens=3000
    )

    content = response.choices[0].message.content

    return extract_json(content)


# --------------------------------------------------
# GEMINI
# --------------------------------------------------

def call_gemini(tasks, custom_prompt=""):

    api_key = os.getenv("GEMINI_API_KEY")

    if not api_key:
        raise ValueError(
            "GEMINI_API_KEY is missing in backend .env"
        )

    client = genai.Client(api_key=api_key)

    last_error = None

    for attempt in range(3):

        try:
            response = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=create_risk_prompt(tasks, custom_prompt),
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.2,
                    max_output_tokens=3000
                )
            )

            if not response.text:
                raise ValueError(
                    "Gemini returned an empty response."
                )

            return extract_json(response.text)

        except Exception as error:

            last_error = error
            error_text = str(error).upper()

            temporary_error = (
                "503" in error_text
                or "UNAVAILABLE" in error_text
                or "500" in error_text
                or "INTERNAL" in error_text
            )

            print(
                f"[Gemini Attempt {attempt + 1}/3] {repr(error)}",
                flush=True
            )

            if not temporary_error or attempt == 2:
                raise

            time.sleep(2 ** attempt)

    raise last_error


# --------------------------------------------------
# PROVIDER ERROR HANDLING
# --------------------------------------------------

def get_provider_error(error):

    message = str(error).strip()
    upper_message = message.upper()

    if "503" in message or "UNAVAILABLE" in upper_message:
        return (
            "Gemini service is temporarily unavailable. "
            "Please try again later."
        )

    if "429" in message or "RESOURCE_EXHAUSTED" in upper_message:
        return (
            "Gemini request limit reached. Check your provider "
            "quota or try again later."
        )

    if "401" in message or "403" in message:
        return (
            "Gemini authentication failed. "
            "Check the API key in backend/.env."
        )

    if "404" in message or "NOT_FOUND" in upper_message:
        return (
            "Gemini model was not found or is unavailable "
            "for this API key. Check the model configuration."
        )

    if not message:
        return "Unknown Gemini error. Check the backend terminal."

    return message[:500]


# --------------------------------------------------
# DEADLINE RISK API
# --------------------------------------------------

@ai_bp.route("/deadline-risk", methods=["POST"])
@jwt_required()
def deadline_risk():

    data = request.get_json(silent=True) or {}

    tasks = data.get("tasks", [])

    provider = str(
        data.get("provider", "both")
    ).lower()

    custom_prompt = data.get("prompt", "")

    if not isinstance(tasks, list) or not tasks:
        return jsonify({
            "message": "Please provide a non-empty tasks list."
        }), 400

    if provider not in ["groq", "gemini", "both"]:
        return jsonify({
            "message": "Provider must be groq, gemini, or both."
        }), 400

    if not isinstance(custom_prompt, str):
        return jsonify({
            "message": "Prompt must be text."
        }), 400

    if len(custom_prompt) > 5000:
        return jsonify({
            "message": "Prompt must not exceed 5000 characters."
        }), 400

    results = {}

    # GROQ
    if provider in ["groq", "both"]:

        start_time = time.monotonic()

        try:
            raw_result = call_groq(tasks, custom_prompt)

            normalized = normalize_ai_result(raw_result, tasks)

            normalized["provider"] = "Groq"
            normalized["model"] = GROQ_MODEL
            normalized["duration_ms"] = round(
                (time.monotonic() - start_time) * 1000
            )

            results["groq"] = normalized

        except Exception as error:
            print(
                f"[Groq Deadline Risk Error] {repr(error)}",
                flush=True
            )
            results["groq_error"] = get_provider_error(error)

    # GEMINI
    if provider in ["gemini", "both"]:

        start_time = time.monotonic()

        try:
            raw_result = call_gemini(tasks, custom_prompt)

            normalized = normalize_ai_result(raw_result, tasks)

            normalized["provider"] = "Google Gemini"
            normalized["model"] = GEMINI_MODEL
            normalized["duration_ms"] = round(
                (time.monotonic() - start_time) * 1000
            )

            results["gemini"] = normalized

        except Exception as error:

            print(
                "\n========== GEMINI ACTUAL ERROR ==========",
                flush=True
            )
            print(repr(error), flush=True)
            print(
                "=========================================\n",
                flush=True
            )

            results["gemini_error"] = get_provider_error(error)

    # COMPARISON
    if provider == "both":

        groq_tasks = results.get("groq", {}).get("tasks", [])
        gemini_tasks = results.get("gemini", {}).get("tasks", [])

        groq_scores = {
            str(item["task_id"]): item["risk_score"]
            for item in groq_tasks
        }

        gemini_scores = {
            str(item["task_id"]): item["risk_score"]
            for item in gemini_tasks
        }

        comparison = []

        for task_id in groq_scores:

            if task_id not in gemini_scores:
                continue

            groq_score = groq_scores[task_id]
            gemini_score = gemini_scores[task_id]

            average_score = round(
                (groq_score + gemini_score) / 2
            )

            difference = abs(groq_score - gemini_score)

            comparison.append({
                "task_id": task_id,
                "groq_score": groq_score,
                "gemini_score": gemini_score,
                "average_score": average_score,
                "risk_level": get_risk_level(average_score),
                "score_difference": difference,
                "agreement": (
                    "Strong" if difference <= 15
                    else "Moderate" if difference <= 30
                    else "Different"
                )
            })

        results["comparison"] = comparison

    has_success = bool(
        results.get("groq") or results.get("gemini")
    )

    return jsonify({
        "status": "success" if has_success else "provider_error",
        "provider": provider,
        "results": results
    }), 200
