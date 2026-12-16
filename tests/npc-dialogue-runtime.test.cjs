const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const Runtime = require("../npc-dialogues.js");

const dialogueDirectory = join(__dirname, "..", "npc-dialogues");
const manifest = JSON.parse(readFileSync(join(dialogueDirectory, "manifest.json"), "utf8"));
assert.equal(manifest.schemaVersion, 1);
const documents = readdirSync(dialogueDirectory)
  .filter((name) => name.endsWith(".json") && !["manifest.json", "flag-mappings.json"].includes(name))
  .map((name) => {
    const dialogue = JSON.parse(readFileSync(join(dialogueDirectory, name), "utf8"));
    assert.deepEqual(Runtime.validateDialogue(dialogue).errors, [], `${name} must pass schema validation`);
    return [dialogue.id, dialogue];
  });
const dialogues = Object.fromEntries(documents.filter(([, dialogue]) => dialogue.kind !== "world"));
assert.deepEqual(Object.keys(dialogues).sort(), Object.keys(manifest.dialogues).sort());
Object.entries(manifest.dialogues).forEach(([id, file]) => assert.equal(JSON.parse(readFileSync(join(dialogueDirectory, decodeURIComponent(file)), "utf8")).id, id));
assert.doesNotThrow(() => Runtime.validateDialogue({ schemaVersion: 1, id: "broken", name: "Broken", start: { default: "root", rules: {} }, nodes: { root: { body: "", options: {} } } }));
assert.doesNotThrow(() => Runtime.validateDialogue({ schemaVersion: 1, id: "brokenEffects", name: "Broken", start: { default: "root", rules: [] }, nodes: { root: { body: "", options: [{ id: "bad", label: "Bad", effects: {} }] } } }));

function createState(overrides = {}) {
  const state = { day: 1, flags: {}, inventory: {}, sacrificed: {}, ...overrides };
  return {
    state,
    context: {
      get day() { return state.day; },
      get sacrificedCount() { return Object.keys(state.sacrificed).length; },
      dailyStockId: "longSword", dailyStockName: "长剑",
      getFlag: (key) => state.flags[key], setFlag: (key, value) => { state.flags[key] = value; },
      hasItem: (id, amount = 1) => (state.inventory[id] || 0) >= amount,
      addItem: (id, amount = 1) => { state.inventory[id] = (state.inventory[id] || 0) + amount; },
      removeItem: (id, amount = 1) => { if ((state.inventory[id] || 0) < amount) return false; state.inventory[id] -= amount; if (state.inventory[id] <= 0) delete state.inventory[id]; return true; },
      hasSacrificed: (id) => Boolean(state.sacrificed[id]),
    },
  };
}

const eddieState = createState({ day: 2, flags: {}, inventory: { freshFlesh: 1 }, sacrificed: {} });
const eddieNode = Runtime.resolveNode(dialogues.eddie, "root", eddieState.context);
assert.ok(eddieNode.options.some((option) => option.next && dialogues.eddie.nodes[option.next]));
assert.equal(Runtime.resolveStart(dialogues.eddie, eddieState.context), "root");
assert.equal(Runtime.applyEffects(eddieNode.effects, eddieState.context), true);
assert.deepEqual(eddieState.state.inventory, { freshFlesh: 1 });
assert.equal(Runtime.resolveStart(dialogues.eddie, eddieState.context), "root");
assert.equal(Runtime.renderTemplate("{{dailyStockName}} · 第 {{day}} 天", eddieState.context), "长剑 · 第 2 天");
assert.equal(Runtime.applyEffects([{ type: "setFlag", key: "visitedDay{{day}}", value: true }], eddieState.context), true);
assert.equal(eddieState.state.flags.visitedDay2, true);

const lucyState = createState();
assert.equal(Runtime.resolveStart(dialogues.lucy, lucyState.context), "root");
lucyState.state.flags.lucyInfected = true;
assert.equal(Runtime.resolveStart(dialogues.lucy, lucyState.context), "infected");
assert.match(Runtime.resolveNode(dialogues.lucy, "infected", lucyState.context).body, /孢子/);

// 首次重逢的每条路径都须由作者的“离开”选项结束。
const reunion = dialogues.event_lucySurvived;
assert.equal(reunion.kind, "npc");
const ends = {};
function walkReunion(id, flags, depth = 0) {
  assert.ok(depth < 6, "重逢分支不应回到同行请求");
  const { context } = createState({ flags });
  const node = Runtime.resolveNode(reunion, id, context);
  assert.equal(node.allowClose, false);
  assert.equal(Runtime.applyEffects(node.effects, context), true);
  assert.ok(node.options.length);
  for (const option of node.options) {
    assert.ok(option.enabled);
    if (option.next) walkReunion(option.next, { ...flags }, depth + 1);
    else {
      assert.equal(option.label, "离开");
      assert.equal(flags.lucyReunited, true);
      assert.equal(flags.crossroadsMonsterKilled, undefined);
      const key = flags.lucyTopic || (flags.lucyToldToHide ? "hide" : flags.lucyAgreedToObey ? "obey" : flags.lucyPlan);
      assert.equal(flags.lucyPlan === "follow", key === "hide" || key === "obey");
      ends[key] = (ends[key] || 0) + 1;
    }
  }
}
walkReunion(reunion.start.default, {});
assert.deepEqual(ends, { home: 5, arrival: 5, promise: 5, bell: 5, hide: 20, obey: 20, camp: 5, cold: 5, gentle: 5 });

const atomicState = createState({ inventory: { freshFlesh: 1 } });
assert.equal(Runtime.applyEffects([{ type: "removeItem", itemId: "freshFlesh", amount: 1 }, { type: "removeItem", itemId: "freshFlesh", amount: 1 }, { type: "setFlag", key: "bad", value: true }], atomicState.context), false);
assert.deepEqual(atomicState.state.inventory, { freshFlesh: 1 });
assert.equal(atomicState.state.flags.bad, undefined);

console.log("PASS: NPC schema, entry rules, text variants, templates and atomic effects");
