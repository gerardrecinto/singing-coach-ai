import os
import tempfile
import unittest
from unittest.mock import patch

import analyze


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
