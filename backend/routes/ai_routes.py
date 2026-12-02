
from flask import Blueprint, current_app, request, jsonify
from flask_jwt_extended import jwt_required

from services.ai_comparison import compare_ai_providers

ai_bp = Blueprint("ai", __name__)


@ai_bp.route("/ai/compare-subtasks", methods=["POST"])
@jwt_required()
def compare_subtasks():
    """
    POST /api/ai/compare-subtasks
    Body: { "title": str, "description": str (optional) }
    Sends identical prompts to Groq and Gemini concurrently and returns both results.
    """
    data = request.get_json(silent=True) or {}

    title = str(data.get("title", "")).strip()
    description = str(data.get("description", "")).strip()

    if not title:
        return jsonify({"message": "Task title is required."}), 400

    groq_api_key = current_app.config.get("GROQ_API_KEY", "")
    groq_model = current_app.config.get("GROQ_MODEL", "openai/gpt-oss-120b")
    groq_timeout = float(current_app.config.get("GROQ_TIMEOUT_SECONDS", 20))

    gemini_api_key = current_app.config.get("GEMINI_API_KEY", "")
    gemini_model = current_app.config.get("GEMINI_MODEL", "gemini-3-flash-preview")
    gemini_timeout = float(current_app.config.get("GEMINI_TIMEOUT_SECONDS", 25))

    result = compare_ai_providers(
        title=title,
        description=description,
        groq_api_key=groq_api_key,
        groq_model=groq_model,
        groq_timeout=groq_timeout,
        gemini_api_key=gemini_api_key,
        gemini_model=gemini_model,
        gemini_timeout=gemini_timeout,
    )

    return jsonify(result.to_dict()), 200
