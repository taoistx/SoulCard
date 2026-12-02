import argparse
from http.server import ThreadingHTTPServer
from pathlib import Path
import json
import math
import re
import socket
import sys
from urllib.parse import urlparse
from urllib.request import urlopen
import webbrowser

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dialogue_editor_server import DialogueEditorHandler, DIALOGUE_ID, LOCK, digest, project_dialogue_index, write_json


ROOT = Path(__file__).resolve().parent.parent
WORLD_MAP = ROOT / "world-map.js"
WORLD_EVENTS = ROOT / "world-events.js"
SCENES = ROOT / "battle-scenes" / "scenes.json"
NPC_MODELS = ROOT / "npc-data" / "models.json"
SCENE_API = "/__node_editor/battle_scenes"
PORT = 8765


def read_bundle(source, marker):
    match = re.search(rf"{re.escape(marker)}\s*=\s*(\{{.*\}})\s*;\s*$", source, re.S)
    if not match:
        raise ValueError(f"无法读取配置 {marker}")
    return json.loads(match[1])


def check_map_scene_references(source, ids):
    nodes = read_bundle(source, "window.WORLD_MAP_BUNDLE")["map"]["nodes"]
    for node in nodes:
        if "battleSceneId" in node and node["battleSceneId"] not in ids:
            raise ValueError(f"地图节点 {node['id']} 引用了不存在的战斗场景 {node['battleSceneId']}")


def check_event_scene_references(source, ids):
    event_sets = read_bundle(source, "window.WORLD_EVENT_SET_BUNDLE")["eventSets"]
    for set_id, event_set in event_sets.items():
        for entry in event_set["entries"]:
            if entry["kind"] == "scene" and entry.get("battleSceneId") not in ids:
                raise ValueError(f"事件元素 {set_id}/{entry['id']} 引用了不存在的战斗场景 {entry.get('battleSceneId') or '（空）'}")


def valid_id(value):
    return isinstance(value, str) and DIALOGUE_ID.fullmatch(value) is not None


def check_scenes(bundle):
    if not isinstance(bundle, dict) or bundle.get("schemaVersion") != 1 or not isinstance(bundle.get("scenes"), list):
        raise ValueError("战斗场景清单格式无效")
    battle_folder = ROOT / "battle-data"
    manifest = json.loads((battle_folder / "manifest.json").read_bytes())
    combatants = {key: json.loads((battle_folder / path).read_bytes()) for key, path in manifest["combatants"].items()}
    models = json.loads(NPC_MODELS.read_bytes())["models"]
    dialogues = {kind: project_dialogue_index(ROOT, kind)["dialogues"] for kind in ("npc", "world")}
    scene_ids = set()
    for scene in bundle["scenes"]:
        if not isinstance(scene, dict) or not valid_id(scene.get("id")) or scene["id"] in scene_ids:
            raise ValueError("场景 ID 无效或重复")
        scene_ids.add(scene["id"])
        if not isinstance(scene.get("name"), str) or not scene["name"].strip() or not isinstance(scene.get("units"), list):
            raise ValueError(f"{scene['id']} 缺少名称或单位列表")
        unit_ids = {"player"}
        model_ids = set()
        def check_unit(unit, enemy=False):
            if not isinstance(unit, dict) or not valid_id(unit.get("id")) or unit["id"] in unit_ids or unit["id"].startswith("groundItem"):
                raise ValueError(f"{scene['id']} 的单位 ID 无效或重复")
            unit_ids.add(unit["id"])
            label = f"{scene['id']} / {unit['id']}"
            model = None
            if "npcModelId" in unit:
                model_id = unit["npcModelId"]
                if enemy or not valid_id(model_id) or model_id not in models:
                    raise ValueError(f"{label} 引用了无效 NPC 数据模型")
                if model_id in model_ids:
                    raise ValueError(f"{label} 重复引用 NPC 数据模型")
                if "combatantId" in unit or "maxHp" in unit:
                    raise ValueError(f"{label} 的角色和最大 HP 由 NPC 数据模型提供")
                model_ids.add(model_id)
                model = models[model_id]
            config = combatants.get(model["combatantId"] if model else unit.get("combatantId"))
            if not config or (enemy and not config["combatEnabled"]) or (not enemy and config.get("group")):
                raise ValueError(f"{label} 引用了无效角色")
            position = unit.get("position")
            if not isinstance(position, dict):
                raise ValueError(f"{label} 缺少站位")
            bounds = ((-1, 1), (-5.25, -4.25)) if config.get("group") else ((-4, 4), (-9, -2))
            for axis, (lower, upper) in zip(("x", "z"), bounds):
                value = position.get(axis)
                if type(value) not in (int, float) or not math.isfinite(value) or not lower <= value <= upper:
                    raise ValueError(f"{label} 的坐标超出场地范围")
            if enemy:
                return
            reaction = unit.get("reaction")
            hp = model["maxHp"] if model else unit.get("maxHp")
            if reaction not in ("ignore", "neutral", "retaliate"):
                raise ValueError(f"{label} 缺少受击反应")
            if (model or "maxHp" in unit) and (type(hp) is not int or not 1 <= hp <= 9007199254740991):
                raise ValueError(f"{label} 的 HP 必须是正整数")
            if reaction == "neutral" and not config.get("stats") and hp is None:
                raise ValueError(f"{label} 缺少有效 HP")
            if reaction == "retaliate" and (not config["combatEnabled"] or not config["skills"] or (model and not model["skillIds"])):
                raise ValueError(f"{label} 缺少战斗技能")
            interaction = unit.get("interaction", {"kind": "npc", "dialogueId": model["dialogueId"]} if model else None)
            if not isinstance(interaction, dict):
                raise ValueError(f"{label} 缺少点击交互")
            kind = interaction.get("kind")
            if kind != "none" and (kind not in dialogues or interaction.get("dialogueId") not in dialogues[kind]):
                raise ValueError(f"{label} 引用了无效对话")
        if "enemy" in scene:
            check_unit(scene["enemy"], enemy=True)
        for unit in scene["units"]:
            check_unit(unit)


class ProjectServer(ThreadingHTTPServer):
    request_queue_size = 128

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.allow_reuse_address = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class NodeEditorHandler(DialogueEditorHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if urlparse(self.path).path != SCENE_API:
            return super().do_GET()
        try:
            raw = SCENES.read_bytes()
            return self.reply_json({"bundle": json.loads(raw), "revision": digest(raw)})
        except (OSError, ValueError) as error:
            return self.reply_json({"error": str(error)}, 500)

    def do_POST(self):
        targets = {
            "/__node_editor/save_world_map": (WORLD_MAP, "window.WORLD_MAP_BUNDLE"),
            "/__node_editor/save_world_events": (WORLD_EVENTS, "window.WORLD_EVENT_SET_BUNDLE"),
        }
        if self.path not in targets and self.path != SCENE_API:
            return super().do_POST()
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            if self.path == SCENE_API:
                bundle = payload["bundle"]
                check_scenes(bundle)
                with LOCK:
                    if payload.get("revision") != digest(SCENES.read_bytes()):
                        return self.reply_json({"error": "场景已被其他编辑会话保存，请刷新后重试"}, 409)
                    ids = {scene["id"] for scene in bundle["scenes"]}
                    check_map_scene_references(WORLD_MAP.read_text(encoding="utf-8-sig"), ids)
                    check_event_scene_references(WORLD_EVENTS.read_text(encoding="utf-8-sig"), ids)
                    revision = write_json(SCENES, bundle)
                return self.reply_json({"ok": True, "revision": revision})
            target, marker = targets[self.path]
            source = payload.get("source")
            if not isinstance(source, str) or marker not in source:
                raise ValueError(f"source must contain {marker}")
            with LOCK:
                ids = {scene["id"] for scene in json.loads(SCENES.read_bytes())["scenes"]}
                if target == WORLD_MAP:
                    check_map_scene_references(source, ids)
                else:
                    check_event_scene_references(source, ids)
                target.write_text(source, encoding="utf-8", newline="\n")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True, "path": str(target)}).encode("utf-8"))
        except Exception as error:
            self.send_response(400)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False).encode("utf-8"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--scene-editor", action="store_true")
    parser.add_argument("--no-open", action="store_true")
    parser.add_argument("--port", type=int, default=PORT)
    args = parser.parse_args()
    origin = f"http://127.0.0.1:{args.port}"
    scene_page = origin + "/battle-scene-editor/index.html"
    try:
        server = ProjectServer(("127.0.0.1", args.port), NodeEditorHandler)
    except OSError:
        if not args.scene_editor:
            raise
        try:
            with urlopen(origin + SCENE_API, timeout=2) as response:
                if "revision" not in json.load(response):
                    raise ValueError("场景保存接口无效")
        except (OSError, ValueError):
            sys.exit(f"Port {args.port} is in use. Stop the old server and run the launcher again.")
        print(f"Using project server: {scene_page}", flush=True)
        if not args.no_open:
            webbrowser.open(scene_page)
        return
    with server:
        base_url = f"http://127.0.0.1:{server.server_port}"
        page = base_url + ("/battle-scene-editor/index.html" if args.scene_editor else "/node-editor/index.html")
        print(f"Project server: {page}", flush=True)
        if args.scene_editor and not args.no_open:
            webbrowser.open(page)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
