import json
import urllib.request

PROVIDERS = {
    "anthropic": {"env": "ANTHROPIC_API_KEY", "model": "claude-opus-4-7"},
    "openai": {"env": "OPENAI_API_KEY", "model": "gpt-4o", "url": "https://api.openai.com/v1/chat/completions"},
    "ollama": {"env": None, "model": "llama3.1", "url": "http://localhost:11434/v1/chat/completions"},
}


def build_prompt(analysis: dict, notes: str = None) -> str:
    pitch = analysis.get("pitch", {})
    rhythm = analysis.get("rhythm", {})
    dynamics = analysis.get("dynamics", {})

    tempo = rhythm.get("tempo_bpm")
    rhythm_text = (
        f"- Estimated tempo: {tempo} BPM\n- Rhythm regularity: {rhythm.get('rhythm_regularity')} out of 1.0"
        if tempo is not None
        else "- Not measured in this report, so skip the Rhythm section"
    )

    lesson = (
        "\n\nNotes from the student's own singing teacher follow. Tie your advice to them where the numbers support it, "
        "and do not invent anything the teacher did not say.\n" + notes.strip()[:6000]
        if notes and notes.strip()
        else ""
    )

    return f"""You are an experienced vocal coach. A student recorded themselves singing and I ran it through audio analysis. Give them honest, specific feedback they can act on.

Recording: {analysis.get("file", "unknown")}, {analysis.get("duration_seconds", 0)} seconds

Pitch:
- Voiced frames: {pitch.get("voiced_frames_pct", 0)}% of the recording
- Average pitch: {pitch.get("mean_hz")} Hz ({pitch.get("mean_note", "unknown")})
- Stability score: {pitch.get("stability_score")} out of 1.0 (1.0 = rock solid, near 0 = drifting constantly)
- Pitch range: {pitch.get("pitch_range_semitones")} semitones
- Wobble inside held notes: {pitch.get("std_hz")} Hz
- Average distance from the nearest semitone: {pitch.get("off_pitch_cents")} cents

Rhythm:
{rhythm_text}

Dynamics:
- Average level: {dynamics.get("mean_db")} dB
- Dynamic range: {dynamics.get("dynamic_range_db")} dB
- Consistency: {dynamics.get("consistency_score")} out of 1.0

Give feedback in plain sections: Pitch, Rhythm, Dynamics, and 2-3 specific things to practice. Be direct. Skip the encouragement filler.{lesson}"""


def generate_feedback(analysis: dict, api_key: str = None, provider: str = "anthropic", model: str = None, notes: str = None) -> str:
    prompt = build_prompt(analysis, notes)
    cfg = PROVIDERS[provider]
    model = model or cfg["model"]
    if provider == "anthropic":
        import anthropic

        client = anthropic.Anthropic(api_key=api_key)
        message = client.messages.create(model=model, max_tokens=800, messages=[{"role": "user", "content": prompt}])
        return message.content[0].text
    return _openai_compatible(cfg["url"], model, prompt, api_key)


def _openai_compatible(url: str, model: str, prompt: str, api_key: str = None) -> str:
    body = json.dumps({"model": model, "max_tokens": 800, "messages": [{"role": "user", "content": prompt}]}).encode()
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    with urllib.request.urlopen(urllib.request.Request(url, body, headers), timeout=120) as r:
        return json.load(r)["choices"][0]["message"]["content"]


def print_raw_analysis(analysis: dict) -> None:
    print(json.dumps(analysis, indent=2))
