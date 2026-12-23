import io
import json
from unittest import mock

import feedback

ANALYSIS = {"file": "a.wav", "duration_seconds": 3, "pitch": {}, "rhythm": {}, "dynamics": {}}


def test_ollama_needs_no_key_and_sends_no_auth_header():
    resp = io.BytesIO(json.dumps({"choices": [{"message": {"content": "ok"}}]}).encode())
    with mock.patch("urllib.request.urlopen", return_value=resp) as m:
        out = feedback.generate_feedback(ANALYSIS, provider="ollama")
    req = m.call_args[0][0]
    assert out == "ok"
    assert "localhost:11434" in req.full_url
    assert "Authorization" not in req.headers


def test_openai_sends_bearer_key_and_model():
    resp = io.BytesIO(json.dumps({"choices": [{"message": {"content": "hi"}}]}).encode())
    with mock.patch("urllib.request.urlopen", return_value=resp) as m:
        feedback.generate_feedback(ANALYSIS, api_key="k", provider="openai", model="gpt-x")
    req = m.call_args[0][0]
    assert req.headers["Authorization"] == "Bearer k"
    assert json.loads(req.data)["model"] == "gpt-x"


def test_lesson_notes_are_added_only_when_given():
    assert "singing teacher" not in feedback.build_prompt(ANALYSIS, "  ")
    assert "drop the jaw" in feedback.build_prompt(ANALYSIS, "drop the jaw")
