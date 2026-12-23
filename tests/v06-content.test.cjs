const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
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
  assert.ok(linked("mudflats2", "mudflats1Copy"));
  assert.ok(linked("crossroads", "stoneMountainRoad1"));
  assert.equal(sets[nodes.start.eventSetId].entries[0].dialogueId, "beginPoint");
  const camp = sets[nodes.eddie.eventSetId].entries[0];
  assert.equal(camp.kind, "scene");
  const { scenes } = json("battle-scenes/scenes.json");
  const campScene = scenes.find((scene) => scene.id === camp.battleSceneId);
  assert.equal(campScene.units[0].interaction.dialogueId, "eddie");
  assert.equal(campScene.units[0].reaction, "retaliate");
  assert.equal(sets[nodes.crossroads.eventSetId].entries[0].dialogueId, "site_node");
  const crossroads = scenes.find((scene) => scene.id === nodes.crossroads.battleSceneId);
  assert.equal(crossroads.enemy.combatantId, "dungling");
  assert.ok(crossroads.units.some((unit) => unit.id === "lucy" && unit.npcModelId === "lucy"));
  const road = scenes.find((scene) => scene.id === nodes.stoneMountainRoad1.battleSceneId);
  const enemies = [road.enemy, ...road.units.filter((unit) => unit.startsHostile)];
  assert.deepEqual(enemies.map((unit) => unit.combatantId), ["dungling", "dungling"]);
  assert.notEqual(enemies[0].id, enemies[1].id);
  const { dialogues } = json("world-dialogues/manifest.json");
  for (const id of ["mudflats2", "rockySlope", "humusFields", "shadyTrail1", "caveSanctuary", "circularMountainFortress1", "stoneMountainRoad1"]) {
    const [entry] = sets[nodes[id].eventSetId].entries;
    assert.equal(sets[nodes[id].eventSetId].entries.length, 1, id);
    assert.equal(entry.kind, "dialogue", id);
    const file = dialogues[entry.dialogueId];
    assert.ok(file, `${id}: ${entry.dialogueId}`);
    const dialogue = json(`world-dialogues/${decodeURIComponent(file)}`);
    assert.equal(dialogue.name, nodes[id].label.replace(/\d+$/, ""), id);
    assert.equal(typeof dialogue.nodes[dialogue.start.default].body, "string", id);
  }
  assert.equal(json("npc-data/models.json").models.lucy.initialNodeId, "crossroads");
  const swarmScene = scenes.find((scene) => scene.id === nodes.mudflats1Copy.battleSceneId);
  assert.equal(swarmScene.enemy.combatantId, "dung_swarm");
  const swarm = sets.swarmTestEncounter.entries[0];
  assert.equal(swarm.kind, "battle");
  assert.equal(swarm.enemyId, "dung_swarm");
  assert.equal(swarm.battleSourceId, "swarmTest");
  assert.equal(json(`battle-data/${json("battle-data/manifest.json").combatants[swarm.enemyId]}`).group.unitCount, 6);
});

test("predatory swarms strike for five per tick and wind up for six ticks and retain their interrupt thresholds", () => {
  const { combatants } = json("battle-data/manifest.json");
  for (const [id, name, threshold] of [
    ["dung_swarm", "掠食虫群", 60],
    ["dung_swarm_8", "掠食虫群 · 八只", 80],
    ["dung_swarm_10", "掠食虫群 · 十只", 100],
  ]) {
    const enemy = json(`battle-data/${combatants[id]}`);
    assert.equal(enemy.displayName, name);
    assert.equal(enemy.group.encircleDamagePerUnit, 5);
    const encircle = enemy.skills.find((skill) => skill.groupAction === "encircle");
    assert.equal(encircle.name, "协群掠击");
    assert.equal(encircle.windup, 6);
    assert.equal(encircle.damage, 5);
    assert.equal(encircle.interruptThreshold, threshold);
    assert.match(encircle.description, /每刻攻击一次，每次造成 5 点伤害/);
  }
});

test("all NPC dialogues validate, including the explicit NPC actions", () => {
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

test("retired dialogue files are excluded from the world manifest", () => {
  const { dialogues } = json("world-dialogues/manifest.json");
  assert.equal(dialogues.salvageCamp, undefined);
  for (const name of fs.readdirSync(path.join(root, "world-dialogues/archive"))) {
    if (!name.endsWith(".json")) continue;
    const archivedId = json(`world-dialogues/archive/${name}`).id;
    const activeFile = [name, `runtime/${name}`].find((file) => fs.existsSync(path.join(root, "world-dialogues", file)));
    const activeId = activeFile && json(`world-dialogues/${activeFile}`).id;
    if (activeId) assert.equal(dialogues[activeId], activeFile);
    if (archivedId !== activeId) assert.equal(dialogues[archivedId], undefined);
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
