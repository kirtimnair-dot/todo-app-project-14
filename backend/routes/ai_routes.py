import re
from datetime import datetime
from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from db import get_db_connection
from services.ai_service import AIServiceError, VALID_MODES, generate_daily_plan

ai_bp = Blueprint("ai", __name__)

TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


@ai_bp.route("/daily-plan", methods=["POST"])
@jwt_required()
def create_daily_plan():
    data = request.get_json() or {}

    start_time = (data.get("start_time") or "").strip()
    if not start_time:
        now = datetime.now()
        next_hour = (now.hour + 1) % 24
        start_time = f"{next_hour:02d}:00"
    elif not TIME_RE.match(start_time):
        return jsonify({"message": "start_time must be in HH:MM 24-hour format"}), 400

    raw_free_hours = data.get("free_hours", 4)
    try:
        free_hours = float(raw_free_hours)
    except (TypeError, ValueError):
        return jsonify({"message": "free_hours must be a valid number"}), 400

    if free_hours <= 0 or free_hours > 24:
        return jsonify({"message": "free_hours must be between 0.5 and 24"}), 400

    scheduling_mode = (data.get("scheduling_mode") or "deadline_first").strip()
    if scheduling_mode not in VALID_MODES:
        return jsonify({
            "message": f"Invalid scheduling_mode. Must be one of: {', '.join(VALID_MODES)}"
        }), 400

    user_id = int(get_jwt_identity())

    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT id, title, description, priority, priority_order, estimated_minutes, due_date
            FROM tasks
            WHERE user_id = %s AND status != 'completed'
            ORDER BY priority_order IS NULL ASC, priority_order ASC, due_date IS NULL ASC, due_date ASC, id ASC
            """,
            (user_id,),
        )
        rows = cursor.fetchall()
    except Exception as error:
        return jsonify({"message": f"Failed to load pending tasks: {str(error)}"}), 500
    finally:
        cursor.close()
        connection.close()

    pending_tasks = []
    for row in rows:
        due_val = row.get("due_date")
        if due_val and hasattr(due_val, "isoformat"):
            due_val = due_val.isoformat()
        pending_tasks.append({
            "id": int(row["id"]),
            "title": row["title"],
            "description": row.get("description") or "",
            "priority": row.get("priority") or "medium",
            "priority_order": row.get("priority_order"),
            "estimated_minutes": row.get("estimated_minutes"),
            "due_date": due_val,
        })

    try:
        plan = generate_daily_plan(
            tasks=pending_tasks,
            start_time=start_time,
            free_hours=free_hours,
            scheduling_mode=scheduling_mode,
        )
        return jsonify(plan), 200
    except AIServiceError as err:
        return jsonify({"message": err.message}), err.status_code
