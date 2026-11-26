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

test("the starting mudflat reveals Eddie's camp, which reveals both battle nodes", () => {
  assert.equal(map.startNodeId, "start");
  assert.deepEqual(Array.from(map.nodes, (node) => node.id), ["start", "eddie", "node", "swarm_test"]);
  assert.deepEqual(Array.from(map.edges, ({ from, to }) => [from, to]),
    [["start", "eddie"], ["eddie", "node"], ["eddie", "swarm_test"]]);
  const [start, camp, crossroads, swarmNode] = map.nodes;
  assert.equal(start.label, "坠落处");
  const campScene = json("battle-scenes/scenes.json").scenes.find((scene) => scene.id === camp.battleSceneId);
  assert.equal(campScene.units[0].interaction.dialogueId, "eddie");
  assert.equal(campScene.units[0].reaction, "retaliate");
  assert.equal(sets[start.eventSetId].entries[0].dialogueId, "beginPoint");
  const [eddie] = sets[camp.eventSetId].entries;
  assert.equal(sets[camp.eventSetId].entries.length, 1);
  assert.equal(eddie.kind, "npc");
  assert.equal(eddie.npcId, "eddie");
  assert.equal(sets[crossroads.eventSetId].entries[0].dialogueId, "site_node");
  const swarm = sets[swarmNode.eventSetId].entries[0];
  assert.equal(swarm.kind, "battle");
  assert.equal(swarm.enemyId, "dung_swarm");
  assert.equal(swarm.battleSourceId, "swarmTest");
  assert.equal(json(`battle-data/${json("battle-data/manifest.json").combatants[swarm.enemyId]}`).group.unitCount, 6);
  assert.equal(json("world-dialogues/manifest.json").dialogues.site_eddie, undefined);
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
  assert.ok(!first.options.some((option) => option.action === "shop_eddie"));
  const work = first.options.find((option) => option.label === "你在这里做什么？");
  assert.ok(Npcs.resolveNode(current, work.next, context));
  assert.equal(Npcs.applyEffects(work.effects, context), true);
  assert.ok(Npcs.resolveNode(current, rootId, context).options.some((option) => option.action === "shop_eddie"));
});

test("potion removed from runtime, registries, editor and all NPC content", () => {
  const files = ["world.js", "world-v06.js", "npc-dialogues.js", "npc-editor/editor.js", ...Object.values(json("npc-dialogues/manifest.json").dialogues).map((p) => `npc-dialogues/${decodeURIComponent(p)}`)];
  for (const file of files) assert.doesNotMatch(fs.readFileSync(path.join(root, file), "utf8"), /healingPotion|止血瓶|止血剂/, file);
});

test("narrow passage uses visible targets and bait must be a consumed item", () => {
  const event = json("action-events/slice-climbcourt.json");
  const owned = [
    { key: "attack", kind: "card", category: "attack", cardId: "quick", amount: 1, available: true },
    { key: "guard", kind: "card", category: "defense", cardId: "guard", amount: 1, available: true },
    { key: "meat", kind: "item", tags: ["freshFlesh", "lure"], amount: 1, available: true },
    { key: "lore", kind: "knowledge", tags: ["lure"], amount: 1, available: true },
  ];
  assert.equal(Runtime.match(event, "opening", { monster: "attack" }, owned).recipe.action, "court_battle");
  assert.equal(Runtime.match(event, "opening", { field: "guard" }, owned).recipe.hpCost, 4);
  assert.equal(Runtime.match(event, "opening", { ridge: "lore" }, owned).valid, false);
  assert.equal(Runtime.match(event, "opening", { ridge: "meat" }, owned).recipe.action, "court_bait");
  const manifest = json("action-events/manifest.json");
  for (const id of ["sliceNave", "sliceGallery", "sliceSalvage"]) assert.equal(manifest.events[id], undefined);
});

test("new moving characters all have combat records and only supported single/group fields", () => {
  const manifest = json("battle-data/manifest.json");
  for (const id of ["thomas", "genichiro", "winnie", "mor", "emperor", "hollan", "church_resident"]) {
    const c = json(`battle-data/${manifest.combatants[id]}`);
    assert.equal(c.id, id);
    if (!c.combatEnabled) { assert.equal(c.stats, null); assert.deepEqual(c.skills, []); }
    else for (const skill of c.skills) { assert.ok(skill.id.startsWith(`${id}_`)); assert.ok(skill.windup >= 1); }
  }
});
