"""Compatibility entry point for the dialogue editor."""
import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from project_server import PORT, SETTINGS, port_number, serve_project


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=port_number)
    parser.add_argument("--settings-file", type=Path, default=SETTINGS)
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args()
    serve_project(
        "dialogue",
        PORT if args.port is None else args.port,
        open_browser=args.open,
        settings_file=args.settings_file,
        fallback_on_conflict=args.port is not None,
    )
