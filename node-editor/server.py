"""Compatibility entry point for the map and battle scene editors."""
import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from project_server import PORT, port_number, serve_project


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--scene-editor", action="store_true")
    parser.add_argument("--no-open", action="store_true")
    parser.add_argument("--port", type=port_number, default=PORT)
    args = parser.parse_args()
    serve_project(
        "scene" if args.scene_editor else "map",
        args.port,
        open_browser=args.scene_editor and not args.no_open,
    )
