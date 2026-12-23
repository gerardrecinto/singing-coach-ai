#!/usr/bin/env python3

import argparse
import os
import sys
from pathlib import Path

from analyze import analyze_audio
from feedback import PROVIDERS, generate_feedback, print_raw_analysis


def main():
    parser = argparse.ArgumentParser(
        description="Singing Coach AI -- analyze a vocal recording and get feedback"
    )
    parser.add_argument("file", help="Audio or video file to analyze (mp3, wav, mp4, mov, etc.)")
    parser.add_argument(
        "--no-ai",
        action="store_true",
        help="Print raw analysis numbers only, skip Claude feedback",
    )
    parser.add_argument(
        "--provider",
        choices=sorted(PROVIDERS),
        default="anthropic",
        help="Who writes the feedback: anthropic (default), openai, or ollama (local, no key)",
    )
    parser.add_argument("--model", help="Model name, defaults to a sensible one per provider")
    parser.add_argument(
        "--api-key",
        help="API key, defaults to the provider's env var (ANTHROPIC_API_KEY, OPENAI_API_KEY)",
    )
    parser.add_argument("--notes", help="Text file with your teacher's lesson notes, added to the coaching prompt")
    args = parser.parse_args()

    path = Path(args.file)
    if not path.exists():
        print(f"Error: file not found: {args.file}", file=sys.stderr)
        sys.exit(1)

    notes = None
    if args.notes:
        try:
            notes = Path(args.notes).read_text()
        except (OSError, UnicodeDecodeError) as e:
            print(f"Error: could not read notes file: {e}", file=sys.stderr)
            sys.exit(1)

    print(f"Analyzing {path.name}...")

    try:
        analysis = analyze_audio(str(path))
    except ValueError as e:
        print(f"Error: {e}", file=sys.stderr)
        sys.exit(1)
    except Exception as e:
        print(f"Analysis failed: {e}", file=sys.stderr)
        sys.exit(1)

    if args.no_ai:
        print_raw_analysis(analysis)
        return

    env = PROVIDERS[args.provider]["env"]
    api_key = args.api_key or (os.environ.get(env) if env else None)
    if env and not api_key:
        print(
            f"No {env} found. Set it as an env var or pass --api-key.\n"
            "To get just the raw numbers, use --no-ai.",
            file=sys.stderr,
        )
        sys.exit(1)

    print("Generating feedback...\n")

    try:
        feedback = generate_feedback(analysis, api_key=api_key, provider=args.provider, model=args.model, notes=notes)
        print(feedback)
    except Exception as e:
        print(f"Feedback generation failed: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
