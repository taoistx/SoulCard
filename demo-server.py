import argparse
from pathlib import Path

from project_server import PAGES, PORT, SETTINGS, port_number, serve_project


def main():
    parser = argparse.ArgumentParser(description="Serve the demo and project editors on localhost.")
    parser.add_argument("--page", choices=PAGES, default="demo")
    parser.add_argument("--port", type=port_number, default=PORT)
    parser.add_argument("--no-open", action="store_true")
    parser.add_argument("--settings-file", type=Path, default=SETTINGS)
    args = parser.parse_args()
    serve_project(args.page, args.port, open_browser=not args.no_open, settings_file=args.settings_file)


if __name__ == "__main__":
    main()
