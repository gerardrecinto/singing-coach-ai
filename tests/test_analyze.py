import os
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

import analyze

SR = 22050


def steady_tone(hz=440.0, seconds=3):
    t = np.arange(int(seconds * SR)) / SR
    return 0.5 * np.sin(2 * np.pi * hz * t)


def wobbling_tone(hz=440.0, seconds=3, depth=0.06, rate=5.0):
    # vibrato: the frequency swings +/- depth around hz, rate times a second
    t = np.arange(int(seconds * SR)) / SR
    freq = hz * (1 + depth * np.sin(2 * np.pi * rate * t))
    return 0.5 * np.sin(2 * np.pi * np.cumsum(freq) / SR)


def click_track(bpm, seconds=8):
    y = np.zeros(int(seconds * SR))
    step = int(SR * 60 / bpm)
    burst = int(0.02 * SR)
    noise = np.random.RandomState(0).randn(burst)
    for i in range(0, len(y) - burst, step):
        y[i:i + burst] += np.hanning(burst) * noise
    return y


class PitchTests(unittest.TestCase):
    def test_steady_a440_reads_as_a4_and_stable(self):
        result = analyze.analyze_pitch(steady_tone(), SR)
        self.assertEqual(result["mean_note"], "A4")
        self.assertAlmostEqual(result["mean_hz"], 440.0, delta=2.0)
        self.assertGreater(result["stability_score"], 0.95)

    def test_wobbling_tone_scores_lower_than_steady(self):
        steady = analyze.analyze_pitch(steady_tone(), SR)
        wobble = analyze.analyze_pitch(wobbling_tone(), SR)
        self.assertLess(wobble["stability_score"], steady["stability_score"])
        self.assertGreater(wobble["std_hz"], steady["std_hz"])

    def test_clean_scale_is_not_counted_as_wobble(self):
        scale = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25]
        y = np.concatenate([steady_tone(hz, 0.6) for hz in scale])
        result = analyze.analyze_pitch(y, SR)
        self.assertGreater(result["stability_score"], 0.9)
        self.assertAlmostEqual(result["pitch_range_semitones"], 12.0, delta=0.5)

    def test_silence_has_no_pitch(self):
        result = analyze.analyze_pitch(np.zeros(3 * SR), SR)
        self.assertIsNone(result["mean_hz"])
        self.assertEqual(result["voiced_frames_pct"], 0.0)


class RhythmTests(unittest.TestCase):
    def test_120_bpm_click_track_lands_near_120(self):
        result = analyze.analyze_rhythm(click_track(120), SR)
        self.assertAlmostEqual(result["tempo_bpm"], 120.0, delta=8.0)


class ExtractAudioFromVideoTests(unittest.TestCase):
    def test_removes_temporary_file_when_ffmpeg_cannot_start(self):
        created_paths = []
        original_named_temporary_file = tempfile.NamedTemporaryFile

        def capture_temporary_file(*args, **kwargs):
            temporary_file = original_named_temporary_file(*args, **kwargs)
            created_paths.append(temporary_file.name)
            return temporary_file

        with patch.object(
            analyze.tempfile,
            "NamedTemporaryFile",
            side_effect=capture_temporary_file,
        ):
            with patch.object(
                analyze.subprocess,
                "run",
                side_effect=FileNotFoundError("ffmpeg unavailable"),
            ):
                with self.assertRaises(FileNotFoundError):
                    analyze.extract_audio_from_video("recording.mp4")

        self.assertEqual(len(created_paths), 1)
        self.assertFalse(os.path.exists(created_paths[0]))


if __name__ == "__main__":
    unittest.main()
