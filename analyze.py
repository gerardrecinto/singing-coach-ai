# analyze your voice recordings
import os
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import librosa

VIDEO_EXTENSIONS = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"}
AUDIO_EXTENSIONS = {".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".wma"}


def extract_audio_from_video(video_path: str) -> str:
    tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    tmp.close()
    extraction_succeeded = False
    try:
        subprocess.run(
            [
                "ffmpeg", "-i", video_path,
                "-vn", "-acodec", "pcm_s16le",
                "-ar", "22050", "-ac", "1",
                tmp.name, "-y",
            ],
            check=True,
            capture_output=True,
        )
        extraction_succeeded = True
    except subprocess.CalledProcessError as e:
        stderr = e.stderr.decode(errors="replace").strip() if e.stderr else ""
        raise ValueError(f"ffmpeg failed to extract audio from {video_path}: {stderr or 'unknown error'}")
    finally:
        if not extraction_succeeded and os.path.exists(tmp.name):
            os.unlink(tmp.name)
    return tmp.name


def _smooth(midi: np.ndarray, width: int) -> np.ndarray:
    # average over ~180 ms so normal vibrato is not counted as wobble (gaps stay gaps)
    half = width // 2
    out = np.full(len(midi), np.nan)
    for i in np.flatnonzero(~np.isnan(midi)):
        lo, hi = i, i + 1
        while lo > 0 and i - lo < half and not np.isnan(midi[lo - 1]):
            lo -= 1
        while hi < len(midi) and hi - i <= half and not np.isnan(midi[hi]):
            hi += 1
        out[i] = midi[lo:hi].mean()
    return out


def held_notes(midi: np.ndarray, frame_sec: float) -> list:
    """Split a pitch track (MIDI numbers, NaN when unvoiced) into held notes.

    Scoring each note on its own means singing a melody is not counted as wobble.
    """
    minimum = round(0.25 / frame_sec)
    trim = round(0.07 / frame_sec)
    notes, cur = [], []
    for m in list(_smooth(midi, round(0.18 / frame_sec))) + [np.nan]:
        if np.isnan(m) or (cur and abs(m - np.median(cur)) > 0.6):
            if len(cur) >= minimum:
                notes.append(np.array(cur[trim:len(cur) - trim]))
            cur = []
        if not np.isnan(m):
            cur.append(m)
    return notes


def analyze_pitch(y: np.ndarray, sr: int) -> dict:
    f0, voiced_flag, _ = librosa.pyin(
        y,
        fmin=librosa.note_to_hz("C2"),
        fmax=librosa.note_to_hz("C7"),
        sr=sr,
    )

    voiced_f0 = f0[voiced_flag]
    voiced_pct = round(float(len(voiced_f0) / len(f0) * 100), 1)
    midi = np.where(voiced_flag, librosa.hz_to_midi(np.where(voiced_flag, f0, 440.0)), np.nan)
    notes = held_notes(midi, 512 / sr)

    if not notes:
        return {
            "voiced_frames_pct": voiced_pct,
            "mean_hz": None,
            "mean_note": None,
            "std_hz": None,
            "pitch_range_semitones": None,
            "stability_score": None,
            "off_pitch_cents": None,
        }

    mean_hz = float(np.mean(voiced_f0))
    lengths = [len(n) for n in notes]
    centers = [float(np.median(n)) for n in notes]
    wobble_cents = float(np.average([np.std(n) * 100 for n in notes], weights=lengths))
    off_cents = float(np.average([abs(c - round(c)) * 100 for c in centers], weights=lengths))
    # 1.0 = perfectly locked in, loses 0.01 for every cent of wobble inside a note
    stability = max(0.0, 1.0 - wobble_cents / 100)

    return {
        "voiced_frames_pct": voiced_pct,
        "mean_hz": round(mean_hz, 2),
        "mean_note": librosa.hz_to_note(mean_hz),
        "std_hz": round(mean_hz * (2 ** (wobble_cents / 1200) - 1), 2),
        "pitch_range_semitones": round(max(centers) - min(centers), 1),
        "stability_score": round(stability, 3),
        "off_pitch_cents": round(off_cents, 1),
    }


def analyze_rhythm(y: np.ndarray, sr: int) -> dict:
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr)
    # librosa >=1.0 returns tempo as a 1-element ndarray instead of a scalar;
    # numpy >=2.0 refuses float() on anything but a 0-d array, so pull the value out.
    tempo = float(np.asarray(tempo).reshape(-1)[0])

    if len(beats) < 2:
        return {
            "tempo_bpm": round(float(tempo), 1),
            "beat_count": int(len(beats)),
            "rhythm_regularity": None,
        }

    beat_times = librosa.frames_to_time(beats, sr=sr)
    intervals = np.diff(beat_times)
    regularity = 1.0 - (float(np.std(intervals)) / float(np.mean(intervals)))

    return {
        "tempo_bpm": round(float(tempo), 1),
        "beat_count": int(len(beats)),
        "rhythm_regularity": round(max(0.0, regularity), 3),
    }


def analyze_dynamics(y: np.ndarray, sr: int) -> dict:
    rms = librosa.feature.rms(y=y)[0]
    db = librosa.amplitude_to_db(rms, top_db=None)
    peak = float(np.max(db))
    loud = db[db > peak - 35]  # ignore silence between phrases

    return {
        "mean_db": round(float(np.mean(loud)), 1),
        "peak_db": round(peak, 1),
        "dynamic_range_db": round(peak - float(np.min(loud)), 1),
        # closer to 1 means very flat/consistent; lower means more expression/variation
        "consistency_score": round(max(0.0, 1.0 - float(np.std(loud)) / 20.0), 3),
    }


def analyze_tone(y: np.ndarray, sr: int) -> dict:
    mfccs = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13)
    spectral_centroid = librosa.feature.spectral_centroid(y=y, sr=sr)[0]
    spectral_rolloff = librosa.feature.spectral_rolloff(y=y, sr=sr)[0]

    return {
        "spectral_centroid_mean_hz": round(float(np.mean(spectral_centroid)), 1),
        "spectral_rolloff_mean_hz": round(float(np.mean(spectral_rolloff)), 1),
        "mfcc_means": [round(float(m), 3) for m in np.mean(mfccs, axis=1)],
    }


def analyze_audio(file_path: str) -> dict:
    path = Path(file_path)
    ext = path.suffix.lower()

    tmp_path = None
    audio_path = file_path

    if ext in VIDEO_EXTENSIONS:
        print("Extracting audio from video...")
        audio_path = extract_audio_from_video(file_path)
        tmp_path = audio_path
    elif ext not in AUDIO_EXTENSIONS:
        raise ValueError(f"Unsupported file type: {ext}")

    try:
        y, sr = librosa.load(audio_path, sr=None, mono=True)
        duration = float(librosa.get_duration(y=y, sr=sr))

        return {
            "file": path.name,
            "duration_seconds": round(duration, 2),
            "sample_rate": sr,
            "pitch": analyze_pitch(y, sr),
            "rhythm": analyze_rhythm(y, sr),
            "dynamics": analyze_dynamics(y, sr),
            "tone": analyze_tone(y, sr),
        }
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)
