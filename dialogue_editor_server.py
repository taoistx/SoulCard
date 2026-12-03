"""Local dialogue authoring endpoints shared by the demo and editor launchers."""
from http.server import SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse
import hashlib
import json
import os
import re
import tempfile
import threading

ROOT = Path(__file__).resolve().parent
SETTINGS = ROOT / ".npc-editor-settings.json"
LOCK = threading.RLock()
FLAG_ALIASES_FILE = "flag-mappings.json"
DIALOGUE_ID = re.compile(r"[A-Za-z][A-Za-z0-9_-]*")
PROJECT_DIALOGUE_INDEXES = {
    "/npc-dialogues/manifest.json": "npc",
    "/world-dialogues/manifest.json": "world",
}
WORLD_RUNTIME_FOLDER = "world-dialogues/runtime"
PROJECT_DIALOGUE_FOLDERS = {"npc-dialogues", "world-dialogues", WORLD_RUNTIME_FOLDER}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def validate_aliases(aliases):
    if not isinstance(aliases, dict) or any(
        not name or name != name.strip() or not isinstance(key, str) or not key.strip()
        for name, key in aliases.items()
    ):
        raise ValueError("Flag 映射必须是名称到非空字段的 JSON 对象，名称首尾不能有空格")
    if len(set(aliases.values())) != len(aliases):
        raise ValueError("一个 Flag 字段只能对应一个名称")
    return aliases


def read_aliases(folder):
    path = folder / FLAG_ALIASES_FILE
    if path.is_symlink():
        raise ValueError(f"{FLAG_ALIASES_FILE} 必须是当前文件夹内的普通文件")
    if not path.exists():
        return {"aliases": {}, "revision": None}
    raw = path.read_bytes()
    try:
        aliases = validate_aliases(json.loads(raw.decode("utf-8-sig")))
    except ValueError as error:
        raise ValueError(f"{FLAG_ALIASES_FILE}：{error}") from error
    return {"aliases": aliases, "revision": digest(raw)}


def write_json(target, value):
    raw = (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    with tempfile.NamedTemporaryFile(dir=target.parent, prefix=f".{target.name}.", suffix=".tmp", delete=False) as stream:
        temporary = Path(stream.name)
    try:
        temporary.write_bytes(raw)
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)
    return digest(raw)


def scan_dialogue_documents(folder):
    if not folder.is_dir():
        raise ValueError(f"对话文件夹不存在：{folder}。请在设置中更换文件夹。")
    files, skipped = [], []
    for path in sorted(folder.iterdir()):
        if path.name.casefold() in {FLAG_ALIASES_FILE, "manifest.json"} or path.suffix.lower() != ".json" or path.is_symlink() or not path.is_file():
            continue
        try:
            raw = path.read_bytes()
            data = json.loads(raw.decode("utf-8-sig"))
            if isinstance(data, dict) and isinstance(data.get("nodes"), dict) and data.get("id"):
                files.append({"file": path.name, "revision": digest(raw), "dialogue": data})
        except (ValueError, OSError) as error:
            skipped.append(f"{path.name}：{error}")
    return files, skipped


def project_dialogue_index(root, kind):
    npc_folder = root / "npc-dialogues"
    folders = [(npc_folder, "")]
    if kind == "world":
        folders = [(npc_folder, "../npc-dialogues/"), (root / "world-dialogues", "")]
        runtime_folder = root / WORLD_RUNTIME_FOLDER
        if runtime_folder.is_dir() and not runtime_folder.is_symlink():
            folders.append((runtime_folder, "runtime/"))
    dialogues = {}
    for folder, prefix in folders:
        files, _ = scan_dialogue_documents(folder)
        for entry in files:
            dialogue = entry["dialogue"]
            dialogue_id = dialogue["id"]
            if dialogue.get("kind", "npc") == kind and isinstance(dialogue_id, str) and DIALOGUE_ID.fullmatch(dialogue_id):
                dialogues.setdefault(dialogue_id, prefix + quote(entry["file"]))
    return {"schemaVersion": 1, "dialogues": dialogues}


def refresh_project_dialogue_index(root, kind):
    index = project_dialogue_index(root, kind)
    index_folder = root / ("world-dialogues" if kind == "world" else "npc-dialogues")
    snapshot = index_folder / "manifest.json"
    try:
        previous = json.loads(snapshot.read_bytes())
    except (ValueError, FileNotFoundError):
        previous = None
    if previous != index:
        write_json(snapshot, index)
    return index


class DialogueEditorHandler(SimpleHTTPRequestHandler):
    settings_file = SETTINGS

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def folder(self, request):
        project_folder = parse_qs(request.query).get("projectFolder", [""])[0]
        if project_folder in PROJECT_DIALOGUE_FOLDERS:
            return ROOT / project_folder
        if self.settings_file.exists():
            return Path(json.loads(self.settings_file.read_text(encoding="utf-8"))["directory"]).resolve()
        return ROOT / "npc-editor" / "examples"

    def reply_json(self, value, status=200):
        body = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        request = urlparse(self.path)
        route = request.path
        if route in PROJECT_DIALOGUE_INDEXES:
            try:
                with LOCK:
                    index = refresh_project_dialogue_index(ROOT, PROJECT_DIALOGUE_INDEXES[route])
                return self.reply_json(index)
            except (ValueError, OSError) as error:
                return self.reply_json({"error": str(error)}, 400)
        if not route.startswith("/__dialogue_editor/"):
            return super().do_GET()
        try:
            with LOCK:
                folder = self.folder(request)
                if route == "/__dialogue_editor/settings":
                    return self.reply_json({"directory": str(folder)})
                if route != "/__dialogue_editor/documents":
                    return self.reply_json({"error": "Unknown endpoint"}, 404)
                files, skipped = scan_dialogue_documents(folder)
                project_folder = next((name for name in PROJECT_DIALOGUE_FOLDERS if folder == ROOT / name), None)
                return self.reply_json({
                    "directory": str(folder), "projectFolder": project_folder,
                    "files": files, "skipped": skipped, "flagMappings": read_aliases(folder),
                })
        except Exception as error:
            self.reply_json({"error": str(error)}, 400)

    def do_POST(self):
        request = urlparse(self.path)
        route = request.path
        if not route.startswith("/__dialogue_editor/"):
            return self.send_error(404, "Unknown endpoint")
        # A different website must not be able to change local authoring files.
        origin = self.headers.get("Origin")
        if (origin and origin != f"http://{self.headers.get('Host')}") or self.headers.get("Sec-Fetch-Site") == "cross-site":
            return self.reply_json({"error": "只允许本地编辑器保存"}, 403)
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.reply_json({"error": "需要 application/json"}, 415)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8 * 1024 * 1024:
                raise ValueError("保存内容为空或超过 8 MB")
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            with LOCK:
                if route == "/__dialogue_editor/settings":
                    value = payload.get("directory", "").strip()
                    if not value:
                        raise ValueError("请填写对话 JSON 所在文件夹")
                    folder = Path(value).expanduser()
                    folder = (ROOT / folder).resolve() if not folder.is_absolute() else folder.resolve()
                    if not folder.is_dir():
                        raise ValueError("文件夹不存在，请先创建或选择已有文件夹")
                    self.settings_file.write_text(json.dumps({"directory": str(folder)}, ensure_ascii=False, indent=2), encoding="utf-8")
                    return self.reply_json({"directory": str(folder)})
                if route not in ("/__dialogue_editor/save", "/__dialogue_editor/flag-mappings"):
                    return self.reply_json({"error": "Unknown endpoint"}, 404)
                folder = self.folder(request)
                if payload.get("directory") != str(folder):
                    return self.reply_json({"error": "文件夹设置已变化，请刷新编辑器后重试"}, 409)
                if route == "/__dialogue_editor/flag-mappings":
                    previous = read_aliases(folder)
                    if payload.get("revision") != previous["revision"]:
                        return self.reply_json({"error": f"{FLAG_ALIASES_FILE} 已变化，请重新读取文件夹后再保存映射。"}, 409)
                    aliases = validate_aliases(payload.get("aliases"))
                    revision = previous["revision"]
                    if aliases != previous["aliases"]:
                        revision = write_json(folder / FLAG_ALIASES_FILE, aliases)
                    return self.reply_json({"aliases": aliases, "revision": revision})
                name, dialogue = payload.get("file"), payload.get("dialogue")
                if not isinstance(name, str) or name.casefold() in {FLAG_ALIASES_FILE, "manifest.json"} or Path(name).name != name or any(c in name for c in '/\\<>:"|?*') or not name.lower().endswith(".json") or name.startswith("."):
                    raise ValueError("无效的 JSON 文件名")
                if not isinstance(dialogue, dict) or not DIALOGUE_ID.fullmatch(dialogue.get("id", "")) or not isinstance(dialogue.get("nodes"), dict) or not dialogue["nodes"]:
                    raise ValueError("无效的对话 JSON")
                editor = dialogue.get("editor")
                authoring = editor.get("textAuthoring") if isinstance(editor, dict) else None
                if isinstance(authoring, dict) and "flagAliases" in authoring:
                    mappings = read_aliases(folder)
                    if mappings["revision"] is not None or not authoring["flagAliases"]:
                        del authoring["flagAliases"]
                target = folder / name
                if target.is_symlink() or target.resolve().parent != folder:
                    raise ValueError("目标文件必须位于设置的文件夹内")
                revision = digest(target.read_bytes()) if target.exists() else None
                if payload.get("revision") != revision:
                    return self.reply_json({"error": "文件已被其他编辑器修改或同名文件已存在。请先保留草稿，再重新读取文件夹。"}, 409)
                revision = write_json(target, dialogue)
                if folder in (ROOT / directory for directory in PROJECT_DIALOGUE_FOLDERS):
                    kinds = ("npc", "world") if folder.name == "npc-dialogues" else ("world",)
                    for kind in kinds:
                        try:
                            refresh_project_dialogue_index(ROOT, kind)
                        except (ValueError, OSError) as error:
                            self.log_error("Could not refresh %s dialogue index after saving %s: %s", kind, name, error)
                return self.reply_json({"file": name, "revision": revision})
        except Exception as error:
            self.reply_json({"error": str(error)}, 400)
