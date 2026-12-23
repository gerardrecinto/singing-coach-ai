# singing-coach-ai

**Try it now, no install:** [gerardrecinto.github.io/singing-coach-ai](https://gerardrecinto.github.io/singing-coach-ai/)

![Singing Coach AI logo](docs/assets/logo.svg)

Sing one take and find the note that slips. The web app shows your pitch live, runs short drills, scores the take out of 100 and tells you which note to practice. Your voice stays in the browser.

Also: a range finder, eight levels with stars, checks for sliding into notes and sagging, your teacher's notes shown while you practice (kept in your browser), replay of your take note by note, and it installs to your home screen and works offline.

The command line version reads audio files (mp3, wav, flac, m4a) and video (mp4, mov), measures pitch, rhythm and dynamics with librosa, and can ask an AI model to write the coaching.

![Python](https://img.shields.io/badge/Python-3.11%E2%80%933.13-blue?logo=python&logoColor=white)
![librosa](https://img.shields.io/badge/librosa-0.10%2B-orange)
![Claude](https://img.shields.io/badge/Claude-claude--opus--4--7-blueviolet)
![License](https://img.shields.io/badge/License-MIT-lightgrey)

![demo](docs/assets/demo.gif)

---

## What it measures

**Pitch**: fundamental frequency via pyin, stability score, mean note, range in semitones, drift in Hz. Stability is measured inside each held note (vibrato averaged out), so singing a melody does not count against you. Below 0.85 means a noticeable slide on sustained notes. Also reports how many cents you sit from the nearest semitone.

**Rhythm**: BPM estimate, beat count, regularity score. Below 0.75 usually means rushing in specific phrases.

**Dynamics**: average and peak levels in dB, dynamic range, consistency score. Below 0.7 means uneven breath support.

**Tone**: spectral centroid and MFCC features that give Claude context about vocal timbre.

---

## Architecture

```
recording.mp3 / .mp4
        │
        ▼
  audio extraction (ffmpeg, video only)
        │
        ▼
  librosa analysis
  ┌─────────────────────────────────────┐
  │  pyin pitch tracking                │
  │  beat tracking + tempo              │
  │  RMS energy / dynamic range         │
  │  spectral centroid + MFCC           │
  └─────────────────────────────────────┘
        │
        ▼
  structured JSON report
        │
        ├──→  stdout  (--no-ai mode)
        │
        └──→  Claude API (claude-opus-4-7)
                    │
                    ▼
              coaching feedback
```

---

## Setup

```bash
git clone https://github.com/gerardrecinto/singing-coach-ai
cd singing-coach-ai
python3.13 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
```

Video files also need ffmpeg:

```bash
brew install ffmpeg        # macOS
apt install ffmpeg         # Ubuntu/Debian
```

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

Other providers: `--provider openai` reads `OPENAI_API_KEY`. `--provider ollama` runs against a local Ollama at localhost:11434, needs no key, and nothing leaves your machine. Use `--model` to pick a model.

```bash
python singing_coach.py take.wav --provider ollama --model llama3.1
```

---

## Usage

```bash
# Full analysis with coaching feedback
python singing_coach.py my_recording.mp3

# Video works too
python singing_coach.py practice_session.mp4

# Raw numbers only: no API call
python singing_coach.py my_recording.mp3 --no-ai

# Add your teacher's notes to the coaching (they go to the provider you pick)
python singing_coach.py my_recording.mp3 --notes lessons.txt

# Inline API key
python singing_coach.py my_recording.mp3 --api-key sk-ant-...
```

---

## Example output

```json
{
  "file": "my_recording.mp3",
  "duration_seconds": 47.3,
  "sample_rate": 44100,
  "pitch": {
    "voiced_frames_pct": 68.2,
    "mean_hz": 220.5,
    "mean_note": "A3",
    "std_hz": 14.3,
    "pitch_range_semitones": 11.8,
    "stability_score": 0.935,
    "off_pitch_cents": 14.2
  },
  "rhythm": {
    "tempo_bpm": 92.3,
    "beat_count": 71,
    "rhythm_regularity": 0.812
  },
  "dynamics": {
    "mean_db": -18.4,
    "peak_db": -6.1,
    "dynamic_range_db": 22.7,
    "consistency_score": 0.643
  }
}
```

Coaching feedback from Claude (same recording):

> Your pitch stability is strong: 0.935 on held notes is above average. The 14.3 Hz drift on sustained A3 suggests you're going sharp under breath pressure. Try dropping support slightly on the second beat of each phrase.
>
> The 0.643 dynamics consistency is your biggest gap. Your peaks are clean (-6.1 dB) but the average is quiet at -18.4 dB: the range between soft and loud passages is wider than the recording handles cleanly.

---

## Develop

```bash
pip install -r requirements-dev.txt && pytest -q
node --test tests/js/*.test.js
mkdir -p _site/py && cp -r site/. _site/ && cp feedback.py _site/py/ && python3 -m http.server -d _site 8000
```

---

## Requirements

- Python 3.11 to 3.13 (librosa's numba dependency does not build on 3.14 yet)
- ffmpeg (video files only)
- Anthropic API key (skip with `--no-ai` for raw numbers)

## Product Direction

This can grow into a freemium vocal coaching product: local analysis as the open-source wedge, hosted session history for singers, and a coach dashboard for teachers.

See [docs/go-to-market.md](docs/go-to-market.md).

---

## License

MIT
