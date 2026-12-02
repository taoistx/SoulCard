const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Runtime = require("../action-events.js");
const Npcs = require("../npc-dialogues.js");
const root = path.join(__dirname, "..");
const json = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const context = vm.createContext({ window: {} });
for (const file of ["world-map.js", "world-events.js"]) vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
const map = context.window.WORLD_MAP_BUNDLE.map;
const sets = context.window.WORLD_EVENT_SET_BUNDLE.eventSets;

test("current map nodes lead to the registered campsite, crossroads, humus field and swarm events", () => {
  assert.equal(map.startNodeId, "start");
  const nodes = Object.fromEntries(Array.from(map.nodes, (node) => [node.id, node]));
  const linked = (from, to) => map.edges.some((edge) => edge.from === from && edge.to === to);
  assert.ok(linked("start", "eddie"));
  assert.ok(linked("humusFields", "crossroads"));
  assert.ok(linked("mudflats", "swarm_test"));
  assert.equal(sets[nodes.start.eventSetId].entries[0].dialogueId, "beginPoint");
  const camp = sets[nodes.eddie.eventSetId].entries[0];
  assert.equal(camp.kind, "scene");
  const campScene = json("battle-scenes/scenes.json").scenes.find((scene) => scene.id === camp.battleSceneId);
  assert.equal(campScene.units[0].interaction.dialogueId, "eddie");
  assert.equal(campScene.units[0].reaction, "retaliate");
  assert.equal(sets[nodes.crossroads.eventSetId].entries[0].dialogueId, "site_node");
  for (const id of ["mudflats", "rockySlope", "humusFields", "shadyTrail", "caveSanctuary", "circularMountainFortress", "stoneMountainRoad"]) {
    const [entry] = sets[nodes[id].eventSetId].entries;
    assert.equal(sets[nodes[id].eventSetId].entries.length, 1, id);
    assert.equal(entry.kind, "dialogue", id);
    assert.equal(entry.dialogueId, `site_${id}`);
    const dialogue = json(`world-dialogues/${entry.dialogueId}.json`);
    assert.equal(dialogue.name, nodes[id].label, id);
    assert.equal(typeof dialogue.nodes[dialogue.start.default].body, "string", id);
  }
  assert.equal(json("npc-data/models.json").models.lucy.initialNodeId, "crossroads");
  const swarm = sets[nodes.swarm_test.eventSetId].entries[0];
  assert.equal(swarm.kind, "battle");
  assert.equal(swarm.enemyId, "dung_swarm");
  assert.equal(swarm.battleSourceId, "swarmTest");
  assert.equal(json(`battle-data/${json("battle-data/manifest.json").combatants[swarm.enemyId]}`).group.unitCount, 6);
});

test("all action and NPC files validate, including the explicit new actions", () => {
  const manifest = json("action-events/manifest.json");
  for (const [id, file] of Object.entries(manifest.events)) {
    const event = json(`action-events/${file}`);
    assert.equal(event.id, id);
    assert.deepEqual(Runtime.validate(event), [], id);
  }
  for (const file of Object.values(json("npc-dialogues/manifest.json").dialogues)) {
    const script = json(`npc-dialogues/${decodeURIComponent(file)}`);
    const checked = Npcs.validateDialogue(script);
    assert.deepEqual(checked.errors, [], file);
    assert.ok(!checked.warnings.some((s) => /未登记|未知物品/.test(s)), file);
  }
});

test("Eddie's dialogue opens the shop after asking about his work", () => {
  const current = json("npc-dialogues/eddie.json");
  const flags = {};
  const context = { getFlag: (key) => flags[key], setFlag: (key, value) => { flags[key] = value; } };
  const rootId = Npcs.resolveStart(current, context);
  const first = Npcs.resolveNode(current, rootId, context);
  assert.ok(!first.options.some((option) => option.shopId === "eddie"));
  const work = first.options.find((option) => option.label === "你在这里做什么？");
  assert.ok(Npcs.resolveNode(current, work.next, context));
  assert.equal(Npcs.applyEffects(work.effects, context), true);
  assert.ok(Npcs.resolveNode(current, rootId, context).options.some((option) => option.shopId === "eddie"));
});

test("potion removed from runtime, registries, editor and all NPC content", () => {
  const files = ["world.js", "world-v06.js", "npc-dialogues.js", "npc-editor/editor.js", ...Object.values(json("npc-dialogues/manifest.json").dialogues).map((p) => `npc-dialogues/${decodeURIComponent(p)}`)];
  for (const file of files) assert.doesNotMatch(fs.readFileSync(path.join(root, file), "utf8"), /healingPotion|止血瓶|止血剂/, file);
});

test("only the crossroads recipes are registered and retired dialogue files are excluded", () => {
  const manifest = json("action-events/manifest.json");
  assert.deepEqual(manifest.events, { lucyCrossroads: "lucy-crossroads.json" });
  const event = json(`action-events/${manifest.events.lucyCrossroads}`);
  assert.equal(event.enemyId, "dungling");
  const { dialogues } = json("world-dialogues/manifest.json");
  for (const name of fs.readdirSync(path.join(root, "world-dialogues/archive"))) {
    if (!name.endsWith(".json")) continue;
    const id = json(`world-dialogues/archive/${name}`).id;
    if (fs.existsSync(path.join(root, "world-dialogues", name))) assert.equal(dialogues[id], name);
    else if (fs.existsSync(path.join(root, "world-dialogues/runtime", name))) assert.equal(dialogues[id], `runtime/${name}`);
    else assert.equal(dialogues[id], undefined);
  }
});

test("new moving characters all have combat records and only supported single/group fields", () => {
  const manifest = json("battle-data/manifest.json");
  for (const id of ["lucy", "genichiro", "winnie", "mor", "emperor", "hollan", "church_resident"]) {
    const c = json(`battle-data/${manifest.combatants[id]}`);
    assert.equal(c.id, id);
    if (!c.combatEnabled) { assert.equal(c.stats, null); assert.deepEqual(c.skills, []); }
    else for (const skill of c.skills) { assert.ok(skill.id.startsWith(`${id}_`)); assert.ok(skill.windup >= 1); }
  }
});
