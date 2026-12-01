import json
import os
import re
import time
import requests
from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from db import get_db_connection

ai_tagger_bp = Blueprint("ai_tagger", __name__)

GROQ_MODEL = "openai/gpt-oss-120b"
GEMINI_MODEL = "gemini-3.5-flash-lite"


def _build_prompt(title, description, existing_tags):
    existing_text = ", ".join(existing_tags) if existing_tags else "none yet"
    return (
        "You are a helpful task tagger for a student to-do app.\n"
        "Suggest 2 to 4 short lowercase tags (1-2 words each, e.g. college, personal, project, urgent, exam, coding) "
        "for this task. Reuse existing tags when they fit.\n"
        f"Existing tags in user's workspace: {existing_text}\n"
        f"Task title: {title}\n"
        f"Task description: {description or 'No description'}\n\n"
        'Respond ONLY with a JSON array of strings, for example: ["college", "urgent"]'
    )


def _extract_tags(raw_text):
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*$", "", cleaned)
    match = re.search(r"\[.*?\]", cleaned, re.DOTALL)
    if match:
        parsed = json.loads(match.group(0))
        if isinstance(parsed, list):
            return [str(t).strip().lower() for t in parsed if str(t).strip()][:5]
    return []


def _call_groq(prompt):
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        return {"status": "error", "model": GROQ_MODEL, "error": "GROQ_API_KEY missing in .env"}

    start = time.time()
    try:
        res = requests.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": GROQ_MODEL,
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.2,
            },
            timeout=25,
        )
        elapsed_ms = int((time.time() - start) * 1000)
        res.raise_for_status()
        content = res.json()["choices"][0]["message"]["content"]
        tags = _extract_tags(content)
        return {
            "status": "success",
            "model": GROQ_MODEL,
            "response_time_ms": elapsed_ms,
            "tags": tags,
        }
    except Exception as err:
        elapsed_ms = int((time.time() - start) * 1000)
        return {
            "status": "error",
            "model": GROQ_MODEL,
            "response_time_ms": elapsed_ms,
            "error": str(err),
            "tags": [],
        }


def _call_gemini(prompt):
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return {"status": "error", "model": GEMINI_MODEL, "error": "GEMINI_API_KEY missing in .env"}

    start = time.time()
    try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={api_key}"
        res = requests.post(
            url,
            headers={"Content-Type": "application/json"},
            json={"contents": [{"parts": [{"text": prompt}]}]},
            timeout=25,
        )
        elapsed_ms = int((time.time() - start) * 1000)
        res.raise_for_status()
        content = res.json()["candidates"][0]["content"]["parts"][0]["text"]
        tags = _extract_tags(content)
        return {
            "status": "success",
            "model": GEMINI_MODEL,
            "response_time_ms": elapsed_ms,
            "tags": tags,
        }
    except Exception as err:
        elapsed_ms = int((time.time() - start) * 1000)
        return {
            "status": "error",
            "model": GEMINI_MODEL,
            "response_time_ms": elapsed_ms,
            "error": str(err),
            "tags": [],
        }


@ai_tagger_bp.route("/ai/suggest-tags", methods=["POST"])
@jwt_required()
def suggest_tags():
    data = request.get_json() or {}
    title = (data.get("title") or "").strip()
    description = (data.get("description") or "").strip()
    provider = (data.get("provider") or "both").lower()
    existing_tags = data.get("existing_tags") or []

    if not title:
        return jsonify({"error": "Task title is required"}), 400

    prompt = _build_prompt(title, description, existing_tags)
    results = {}

    if provider in ("groq", "both"):
        results["groq"] = _call_groq(prompt)
    if provider in ("gemini", "both"):
        results["gemini"] = _call_gemini(prompt)

    return jsonify(results), 200


@ai_tagger_bp.route("/ai/accept-tag", methods=["POST"])
@jwt_required()
def accept_tag():
    user_id = get_jwt_identity()
    data = request.get_json() or {}
    task_id = data.get("task_id")
    tag = (data.get("tag") or "").strip().lower()

    if not task_id or not tag:
        return jsonify({"error": "task_id and tag are required"}), 400

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            "SELECT id, tags FROM tasks WHERE id = %s AND user_id = %s",
            (task_id, user_id),
        )
        task = cursor.fetchone()
        if not task:
            return jsonify({"error": "Task not found"}), 404

        current_tags = []
        if task.get("tags"):
            try:
                current_tags = json.loads(task["tags"])
            except Exception:
                current_tags = []

        if tag not in current_tags:
            current_tags.append(tag)

        cursor.execute(
            "UPDATE tasks SET tags = %s WHERE id = %s AND user_id = %s",
            (json.dumps(current_tags), task_id, user_id),
        )
        conn.commit()
        return jsonify({"task_id": task_id, "tags": current_tags}), 200
    finally:
        cursor.close()
        conn.close()