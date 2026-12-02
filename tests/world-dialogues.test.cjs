const { test } = require("node:test");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const catalog = require("../world-dialogue-catalog.js");
const runtime = require("../npc-dialogues.js");
const root = path.join(__dirname, "..");
const json = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const manifest = json("world-dialogues/manifest.json");
const documents = Object.fromEntries(Object.entries(manifest.dialogues).map(([id, file]) => [id, json(decodeURIComponent(`world-dialogues/${file}`))]));
const condition = (key, value) => ({ mode: "all", clauses: [{ source: "flag", key, operator: "eq", value }] });

test("every world tree is registered, validates, and has resolvable actions and entries", () => {
  const files = [["world-dialogues", ""], ["world-dialogues/runtime", "runtime/"], ["npc-dialogues", "../npc-dialogues/"]].flatMap(([directory, prefix]) =>
    fs.readdirSync(path.join(root, directory))
      .filter((file) => file.endsWith(".json") && json(`${directory}/${file}`).kind === "world")
      .map((file) => `${prefix}${file}`));
  assert.deepEqual(files.sort(), Object.values(manifest.dialogues).map((file) => decodeURIComponent(file)).sort());
  assert.equal(new Set(Object.values(manifest.dialogues)).size, Object.keys(documents).length);
  for (const [id, document] of Object.entries(documents)) {
    assert.equal(document.id, id);
    assert.equal(document.kind, "world");
    assert.deepEqual(runtime.validateDialogue(document).errors, [], id);
    for (const node of Object.values(document.nodes)) for (const option of node.options || []) if (option.action) assert.ok(catalog.actions[option.action], `${id}: ${option.action}`);
  }
});

test("the local service rebuilds dialogue indexes from current files and prunes stale IDs", () => {
  execFileSync(process.env.PYTHON || "python", ["-B", "-c", String.raw`
from pathlib import Path
from tempfile import TemporaryDirectory
from dialogue_editor_server import refresh_project_dialogue_index, write_json
import json

with TemporaryDirectory() as temporary:
    root = Path(temporary)
    npc_folder = root / "npc-dialogues"
    world_folder = root / "world-dialogues"
    npc_folder.mkdir()
    world_folder.mkdir()
    runtime_folder = world_folder / "runtime"
    runtime_folder.mkdir()
    archive_folder = world_folder / "archive"
    archive_folder.mkdir()
    write_json(npc_folder / "manifest.json", {"schemaVersion": 1, "dialogues": {"missing": "gone.json"}})
    write_json(npc_folder / "new actor.json", {"id": "actor", "nodes": {"root": {}}})
    write_json(npc_folder / "scene.json", {"id": "place", "kind": "world", "nodes": {"root": {}}})
    write_json(world_folder / "legacy.json", {"id": "legacy", "kind": "world", "nodes": {"root": {}}})
    write_json(runtime_folder / "game result.json", {"id": "result", "kind": "world", "nodes": {"root": {}}})
    write_json(archive_folder / "retired.json", {"id": "retired", "kind": "world", "nodes": {"root": {}}})
    write_json(npc_folder / "flag-mappings.json", {"aliases": {}})

    npc_index = refresh_project_dialogue_index(root, "npc")
    assert npc_index["dialogues"] == {"actor": "new%20actor.json"}
    assert json.loads((npc_folder / "manifest.json").read_bytes()) == npc_index
    world_index = refresh_project_dialogue_index(root, "world")
    assert world_index["dialogues"] == {"place": "../npc-dialogues/scene.json", "legacy": "legacy.json", "result": "runtime/game%20result.json"}

    (npc_folder / "new actor.json").unlink()
    (npc_folder / "scene.json").rename(npc_folder / "renamed.json")
    assert refresh_project_dialogue_index(root, "npc")["dialogues"] == {}
    assert refresh_project_dialogue_index(root, "world")["dialogues"]["place"] == "../npc-dialogues/renamed.json"
`], { cwd: root, stdio: "pipe" });
});

test("all map dialogue and action result references resolve without duplicated result text", () => {
  const scope = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, "world-events.js"), "utf8"), scope);
  for (const set of Object.values(scope.window.WORLD_EVENT_SET_BUNDLE.eventSets)) for (const entry of set.entries) if (entry.kind === "dialogue") assert.ok(documents[entry.dialogueId], entry.dialogueId);
  for (const file of Object.values(json("action-events/manifest.json").events)) {
    const event = json(`action-events/${file}`);
    for (const [stageId, stage] of Object.entries(event.stages)) for (const recipe of stage.recipes) {
      assert.ok(documents[recipe.resultDialogueId]?.nodes[recipe.resultNodeId], `${file}.${stageId}.${recipe.id}`);
      assert.equal(recipe.result, undefined, `${file}.${stageId}.${recipe.id} must have one text source`);
    }
  }
});

test("visibility, enabled conditions and closing policy are independent", () => {
  const script = { schemaVersion: 1, kind: "world", id: "example", name: "Example", start: { default: "root" }, nodes: { root: {
    body: "第 {{day}} 天 · {{nodeLabel}}", allowClose: false, allowCloseWhen: condition("canLeave", true),
    options: [{ id: "hidden", label: "hidden", visibleWhen: condition("visible", true) }, { id: "locked", label: "locked", enabledWhen: condition("enabled", true) }],
  } } };
  const flags = {}, context = { day: 2, nodeLabel: "岸台", getFlag: (key) => flags[key] };
  let resolved = runtime.resolveNode(script, "root", context);
  assert.equal(resolved.body, "第 2 天 · 岸台");
  assert.deepEqual(resolved.options.map((o) => o.id), ["locked"]);
  assert.equal(resolved.options[0].enabled, false);
  assert.equal(resolved.allowClose, false);
  Object.assign(flags, { visible: true, enabled: true, canLeave: true });
  resolved = runtime.resolveNode(script, "root", context);
  assert.equal(resolved.options.length, 2);
  assert.equal(resolved.options[1].enabled, true);
  assert.equal(resolved.allowClose, true);
  assert.deepEqual(runtime.validateDialogue(script).errors, []);
  script.nodes.root.options[0].action = "not_registered";
  assert.match(runtime.validateDialogue(script).errors.join(" "), /未登记/);
});

test("world loader freezes data and rejects missing files, bad IDs, paths and invalid JSON", async () => {
  const loader = fs.readFileSync(path.join(root, "world-dialogue-loader.js"), "utf8");
  async function load(overrides = {}) {
    const fake = { console: { error() {} }, URL, document: { currentScript: { src: "http://local/world-dialogue-loader.js" } }, window: { NPCDialogueRuntime: runtime } };
    fake.fetch = async (url) => {
      const name = decodeURIComponent(url.pathname.slice(1));
      if (overrides[name] === "missing") return { ok: false, status: 404 };
      return { ok: true, json: async () => { if (overrides[name] === "invalid") throw new Error("JSON"); return overrides[name] || json(name); } };
    };
    vm.runInNewContext(loader, fake);
    await fake.window.WorldDialogueData.ready;
    return fake.window.WorldDialogueData;
  }
  const loaded = await load();
  assert.ok(Object.isFrozen(loaded.getAll()));
  assert.ok(Object.isFrozen(loaded.get("site_node").nodes.root));
  assert.equal(loaded.get("missing"), null);
  await assert.rejects(load({ "world-dialogues/runtime/site_node.json": "missing" }), /site_node.json.*404/);
  await assert.rejects(load({ "world-dialogues/runtime/site_node.json": "invalid" }), /site_node.json.*JSON/);
  await assert.rejects(load({ "world-dialogues/runtime/site_node.json": { ...documents.site_node, id: "wrong" } }), /ID/);
  await assert.rejects(load({ "world-dialogues/manifest.json": { schemaVersion: 1, dialogues: { site_node: "runtime/site_node.json", duplicate: "runtime/site_node.json" } } }), /重复/);
});
