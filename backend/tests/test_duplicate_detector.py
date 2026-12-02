"""Unit and integration tests for the hybrid AI duplicate task detector."""

from datetime import date, datetime
import json
import os
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

import httpx
from flask_jwt_extended import create_access_token
from groq import APITimeoutError, RateLimitError

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app import app  # noqa: E402
from services.duplicate_detector import (  # noqa: E402
    DuplicateCheckError,
    detect_duplicate_task,
)


def _make_groq_response(payload: dict | str) -> SimpleNamespace:
    content = payload if isinstance(payload, str) else json.dumps(payload)
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
    )


class FakeCursor:
    def __init__(self, tasks_by_user: dict[str, list[dict]]):
        self.tasks_by_user = tasks_by_user
        self._results: list[dict] = []
        self.lastrowid = 100
        self.rowcount = 1

    def execute(self, query: str, params=None):
        normalized = " ".join(query.split()).lower()
        if "from tasks where user_id = %s" in normalized and params:
            uid = str(params[0])
            self._results = list(self.tasks_by_user.get(uid, []))
        elif "from tasks where id = %s and user_id = %s" in normalized and params:
            tid, uid = int(params[0]), str(params[1])
            self._results = [t for t in self.tasks_by_user.get(uid, []) if t["id"] == tid]
        elif normalized.startswith("insert into tasks") and params:
            uid = str(params[0])
            new_task = {
                "id": 999,
                "user_id": int(uid),
                "title": params[1],
                "description": params[2],
                "priority": params[3],
                "due_date": params[4],
                "status": "pending",
                "created_at": datetime(2026, 11, 26, 12, 0, 0),
            }
            self.lastrowid = 999
            self.tasks_by_user.setdefault(uid, []).insert(0, new_task)

    def fetchall(self):
        return list(self._results)

    def fetchone(self):
        return self._results[0] if self._results else None

    def close(self):
        pass


class FakeConnection:
    def __init__(self, tasks_by_user: dict[str, list[dict]]):
        self.tasks_by_user = tasks_by_user

    def cursor(self, dictionary=False):
        return FakeCursor(self.tasks_by_user)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class DuplicateDetectorUnitTests(unittest.TestCase):
    def setUp(self):
        self.sample_tasks = [
            {
                "id": 1,
                "user_id": 10,
                "title": "Complete DBMS assignment",
                "description": "Finish ER diagram and normalization questions",
                "status": "pending",
                "priority": "high",
                "due_date": date(2026, 11, 28),
                "created_at": datetime(2026, 11, 25, 10, 0, 0),
            },
            {
                "id": 2,
                "user_id": 10,
                "title": "Buy groceries",
                "description": "Milk, bread, eggs",
                "status": "completed",
                "priority": "low",
                "due_date": date(2026, 11, 24),
                "created_at": datetime(2026, 11, 23, 9, 0, 0),
            },
        ]

    def test_exact_match_normalizes_case_and_spaces_without_groq(self):
        groq_factory = MagicMock()
        result = detect_duplicate_task(
            title="   complete   dbms   ASSIGNMENT!  ",
            description="",
            user_tasks=self.sample_tasks,
            groq_api_key="",
            client_factory=groq_factory,
        )
        self.assertTrue(result.is_duplicate)
        self.assertEqual(result.duplicate_type, "Exact")
        self.assertGreaterEqual(result.similarity_score, 0.98)
        self.assertEqual(result.matching_task["id"], 1)
        self.assertEqual(result.detection_method, "local_exact")
        groq_factory.assert_not_called()

    def test_minor_spelling_difference_detected_locally_without_groq(self):
        groq_factory = MagicMock()
        result = detect_duplicate_task(
            title="Complet DBMS asignmnt",
            description="",
            user_tasks=self.sample_tasks,
            groq_api_key="",
            client_factory=groq_factory,
        )
        self.assertTrue(result.is_duplicate)
        self.assertEqual(result.duplicate_type, "Exact")
        self.assertGreaterEqual(result.similarity_score, 0.86)
        self.assertEqual(result.matching_task["id"], 1)
        self.assertEqual(result.detection_method, "local_similarity")
        groq_factory.assert_not_called()

    def test_completed_task_is_also_checked(self):
        groq_factory = MagicMock()
        result = detect_duplicate_task(
            title="buy groceries",
            description="",
            user_tasks=self.sample_tasks,
            groq_api_key="",
            client_factory=groq_factory,
        )
        self.assertTrue(result.is_duplicate)
        self.assertEqual(result.matching_task["id"], 2)
        self.assertEqual(result.matching_task["status"], "completed")
        groq_factory.assert_not_called()

    def test_unrelated_task_with_shared_words_not_flagged_locally(self):
        mock_client = MagicMock()
        mock_client.chat.completions.create.return_value = _make_groq_response({
            "is_duplicate": False,
            "matched_task_id": None,
            "duplicate_type": None,
            "similarity_score": 0.25,
            "explanation": "",
        })
        result = detect_duplicate_task(
            title="Complete OS assignment",
            description="Process scheduling problems",
            user_tasks=self.sample_tasks,
            groq_api_key="test-key",
            client_factory=lambda **_: mock_client,
        )
        self.assertFalse(result.is_duplicate)
        self.assertIsNone(result.matching_task)
        mock_client.chat.completions.create.assert_called_once()

    def test_semantic_duplicate_via_groq_synonym_and_abbreviation(self):
        mock_client = MagicMock()
        mock_client.chat.completions.create.return_value = _make_groq_response({
            "is_duplicate": True,
            "matched_task_id": 1,
            "duplicate_type": "Semantic",
            "similarity_score": 0.91,
            "explanation": "Both tasks refer to completing your database management assignment.",
        })
        result = detect_duplicate_task(
            title="Finish my database management assignment",
            description="Submit DBMS homework",
            user_tasks=self.sample_tasks,
            groq_api_key="test-key",
            client_factory=lambda **_: mock_client,
        )
        self.assertTrue(result.is_duplicate)
        self.assertEqual(result.duplicate_type, "Semantic")
        self.assertEqual(result.similarity_score, 0.91)
        self.assertEqual(result.matching_task["id"], 1)
        self.assertEqual(result.detection_method, "groq_semantic")

    def test_rejects_hallucinated_task_id_from_other_user(self):
        mock_client = MagicMock()
        mock_client.chat.completions.create.return_value = _make_groq_response({
            "is_duplicate": True,
            "matched_task_id": 9999,
            "duplicate_type": "Semantic",
            "similarity_score": 0.89,
            "explanation": "Hallucinated ID",
        })
        with self.assertRaises(DuplicateCheckError) as ctx:
            detect_duplicate_task(
                title="Submit DBMS homework",
                description="",
                user_tasks=self.sample_tasks,
                groq_api_key="test-key",
                client_factory=lambda **_: mock_client,
            )
        self.assertEqual(ctx.exception.error_code, "ai_invalid_response")
        self.assertEqual(ctx.exception.http_status, 502)

    def test_rejects_malformed_ai_json(self):
        mock_client = MagicMock()
        mock_client.chat.completions.create.return_value = _make_groq_response("not valid json {")
        with self.assertRaises(DuplicateCheckError) as ctx:
            detect_duplicate_task(
                title="Submit DBMS homework",
                description="",
                user_tasks=self.sample_tasks,
                groq_api_key="test-key",
                client_factory=lambda **_: mock_client,
            )
        self.assertEqual(ctx.exception.error_code, "ai_invalid_response")

    def test_handles_groq_rate_limit_gracefully(self):
        req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
        resp = httpx.Response(429, request=req)
        mock_client = MagicMock()
        mock_client.chat.completions.create.side_effect = RateLimitError(
            "Rate limit exceeded", response=resp, body=None
        )
        with self.assertRaises(DuplicateCheckError) as ctx:
            detect_duplicate_task(
                title="Submit DBMS homework",
                description="",
                user_tasks=self.sample_tasks,
                groq_api_key="test-key",
                client_factory=lambda **_: mock_client,
            )
        self.assertEqual(ctx.exception.error_code, "rate_limit")
        self.assertEqual(ctx.exception.http_status, 429)

    def test_handles_groq_timeout_gracefully(self):
        req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
        mock_client = MagicMock()
        mock_client.chat.completions.create.side_effect = APITimeoutError(request=req)
        with self.assertRaises(DuplicateCheckError) as ctx:
            detect_duplicate_task(
                title="Submit DBMS homework",
                description="",
                user_tasks=self.sample_tasks,
                groq_api_key="test-key",
                client_factory=lambda **_: mock_client,
            )
        self.assertEqual(ctx.exception.error_code, "groq_unavailable")
        self.assertEqual(ctx.exception.http_status, 503)

    def test_empty_input_and_exclude_task_id(self):
        groq_factory = MagicMock()
        empty_res = detect_duplicate_task(
            title="   ",
            description="",
            user_tasks=self.sample_tasks,
            groq_api_key="test-key",
            client_factory=groq_factory,
        )
        self.assertFalse(empty_res.is_duplicate)
        groq_factory.assert_not_called()

        # Excluding task 1 when editing task 1 should not match task 1 itself
        mock_client = MagicMock()
        mock_client.chat.completions.create.return_value = _make_groq_response({
            "is_duplicate": False,
            "matched_task_id": None,
            "duplicate_type": None,
            "similarity_score": 0.1,
            "explanation": "",
        })
        edit_res = detect_duplicate_task(
            title="Complete DBMS assignment",
            description="",
            user_tasks=self.sample_tasks,
            exclude_task_id=1,
            groq_api_key="test-key",
            client_factory=lambda **_: mock_client,
        )
        self.assertFalse(edit_res.is_duplicate)


class DuplicateDetectorApiTests(unittest.TestCase):
    def setUp(self):
        app.config["TESTING"] = True
        self.client = app.test_client()
        self.tasks_by_user = {
            "10": [
                {
                    "id": 1,
                    "user_id": 10,
                    "title": "Complete DBMS assignment",
                    "description": "Normalization exercises",
                    "status": "pending",
                    "priority": "high",
                    "due_date": date(2026, 11, 28),
                    "created_at": datetime(2026, 11, 25, 10, 0, 0),
                }
            ],
            "20": [
                {
                    "id": 2,
                    "user_id": 20,
                    "title": "Secret task for user 20",
                    "description": "Private notes",
                    "status": "pending",
                    "priority": "medium",
                    "due_date": date(2026, 11, 29),
                    "created_at": datetime(2026, 11, 25, 11, 0, 0),
                }
            ],
        }
        with app.app_context():
            self.token_user_10 = create_access_token(identity="10", additional_claims={"role": "user"})

    def test_requires_authentication(self):
        res = self.client.post("/api/tasks/check-duplicate", json={"title": "Test"})
        self.assertEqual(res.status_code, 401)

    def test_user_isolation_and_exact_detection(self):
        with patch("routes.task_routes.get_db_connection", side_effect=lambda: FakeConnection(self.tasks_by_user)):
            # Exact duplicate of user 10's task works
            res = self.client.post(
                "/api/tasks/check-duplicate",
                headers={"Authorization": f"Bearer {self.token_user_10}"},
                json={"title": "complete dbms assignment"},
            )
            self.assertEqual(res.status_code, 200)
            data = res.get_json()
            self.assertTrue(data["is_duplicate"])
            self.assertEqual(data["duplicate_type"], "Exact")
            self.assertEqual(data["matching_task"]["id"], 1)

            # Empty input returns clean non-duplicate
            empty_res = self.client.post(
                "/api/tasks/check-duplicate",
                headers={"Authorization": f"Bearer {self.token_user_10}"},
                json={"title": "   "},
            )
            self.assertEqual(empty_res.status_code, 200)
            self.assertFalse(empty_res.get_json()["is_duplicate"])

            # Existing create_task still allows creating anyway
            create_res = self.client.post(
                "/api/tasks",
                headers={"Authorization": f"Bearer {self.token_user_10}"},
                json={"title": "Complete DBMS assignment", "priority": "high"},
            )
            self.assertEqual(create_res.status_code, 201)

    def test_does_not_compare_other_users_tasks(self):
        with patch("routes.task_routes.get_db_connection", side_effect=lambda: FakeConnection(self.tasks_by_user)):
            with patch("routes.task_routes.detect_duplicate_task") as mock_detect:
                mock_detect.return_value = MagicMock(
                    to_dict=lambda: {
                        "is_duplicate": False,
                        "duplicate_type": None,
                        "similarity_score": 0.0,
                        "explanation": "",
                        "matching_task": None,
                        "detection_method": "none",
                    }
                )
                res = self.client.post(
                    "/api/tasks/check-duplicate",
                    headers={"Authorization": f"Bearer {self.token_user_10}"},
                    json={"title": "Secret task for user 20"},
                )
                self.assertEqual(res.status_code, 200)
                passed_tasks = mock_detect.call_args.kwargs["user_tasks"]
                self.assertTrue(all(t["user_id"] == 10 for t in passed_tasks))
                self.assertFalse(any(t["id"] == 2 for t in passed_tasks))


if __name__ == "__main__":
    unittest.main(verbosity=2)
