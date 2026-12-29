const { test } = require("node:test");
const assert = require("node:assert/strict");
const Field = require("../battle-field.js");
const Cards = require("../card-instances.js");

function roster(participants = []) {
  return Field.initialize({ hp: 66, maxHp: 66 }, { hp: 78, maxHp: 78, intents: [{ countdown: 2 }] },
    { id: "dungling", displayName: "腐殖者" }, {
      opponent: { stance: "neutral", targetId: "lucy", acceptsFlesh: true },
      participants: [{ id: "lucy", hp: 16, maxHp: 16, intents: [{ action: "flee", countdown: 4 }] }, ...participants],
    });
}

test("hostility tests all present actors independently of their current target", () => {
  const actors = roster([{ id: "guard", hp: 4, stance: "hostile", targetId: "lucy", joinAt: 2 }]);
  const [, monster, lucy, guard] = actors;
  assert.deepEqual(Field.hostiles(actors), []);
  monster.stance = "hostile";
  Field.tick(actors, 1);
  assert.deepEqual(Field.hostiles(actors), [monster]);
  assert.deepEqual(Field.tick(actors, 2), [guard]);
  assert.equal(lucy.intents[0].countdown, 2);
  assert.equal(Field.feed(monster), true);
  assert.deepEqual(monster.intents, []);
  assert.equal(monster.targetId, null);
  assert.deepEqual(Field.hostiles(actors), [guard]);
  guard.departed = true;
  assert.deepEqual(Field.hostiles(actors), []);
  guard.departed = false;
  guard.hp = 0;
  assert.deepEqual(Field.hostiles(actors), []);
  for (let node = 3; node <= 12; node++) Field.tick(actors, node);
  assert.equal(monster.stance, "neutral");
  assert.equal(Field.present(monster), true);
});

test("spread attacks respect the group's untargetable reaction", () => {
  const group = { hp: 30, group: {}, sceneUntargetable: true };
  assert.deepEqual(Field.cardTargets([group], { spreadDamage: 3 }), []);
  group.sceneUntargetable = false;
  assert.deepEqual(Field.cardTargets([group], { spreadDamage: 3 }), [group]);
});

test("cards address living units and scenery, with per-target HP, block and timing", () => {
  const actors = roster([{ id: "barricade", hp: 6 }]);
  const [player, monster, lucy, prop] = actors;
  assert.deepEqual(Field.cardTargets(actors, { damage: 6 }), [monster, lucy, prop]);
  assert.deepEqual(Field.cardTargets(actors, { heal: 13 }), actors);
  assert.deepEqual(Field.cardTargets(actors, { delay: 2 }), [monster, lucy]);
  lucy.block = 12;
  assert.equal(Field.hit(lucy, 8), 0);
  assert.equal(lucy.block, 4);
  assert.equal(Field.hit(monster, 6), 6);
  assert.equal(Field.hit(prop, 36), 6);
  assert.equal(Field.present(prop), false);
  assert.equal(player.hp, 66);
  assert.equal(lucy.hp, 16);
});

test("tolerance converts post-block damage to pain and applies the full total on depletion", () => {
  const [, monster] = roster();
  monster.tolerance = 5;
  monster.block = 2;
  assert.equal(Field.hit(monster, 6), 0);
  assert.deepEqual([monster.hp, monster.tolerance, monster.pain, monster.block], [78, 1, 4, 0]);
  assert.equal(Field.hit(monster, 4), 8);
  assert.deepEqual([monster.hp, monster.tolerance, monster.pain], [70, 0, 0]);
  monster.tolerance = 5;
  assert.equal(Field.hit(monster, 4), 0);
  Field.clearPain(monster);
  assert.equal(monster.tolerance, 1);
  assert.equal(Field.hit(monster, 4), 4);
});

test("pain damping halves the released total once per stack, leaving other hits and pain buildup intact", () => {
  const player = { hp: 50, block: 0, tolerance: 0, painDamping: 2 };
  assert.equal(Field.hit(player, 4), 4);
  player.tolerance = 8;
  assert.equal(Field.hit(player, 5), 0);
  assert.deepEqual([player.pain, player.painDamping], [5, 2]);
  assert.equal(Field.hit(player, 4), 5);
  assert.deepEqual([player.pain, player.painDamping], [0, 1]);
  player.tolerance = 3;
  assert.equal(Field.hit(player, 8, { painRate: 0.5 }), 2);
  assert.equal(player.painDamping, 0);
  player.tolerance = 2;
  assert.equal(Field.hit(player, 8), 8);
});

test("invulnerable objects only take damage when a hit matches their weakness", () => {
  const fissure = { hp: 1, maxHp: 1, sceneObject: { invulnerable: true, explosionWeakness: true } };
  assert.equal(Field.hit(fissure, 500), 0);
  assert.equal(Field.hit(fissure, 10, { element: "fire" }), 0);
  assert.equal(Field.hit(fissure, 0, { element: "explosion" }), 0);
  assert.equal(fissure.hp, 1);
  assert.equal(Field.hit(fissure, 1, { element: "explosion" }), 1);
  assert.equal(fissure.hp, 0);
});

test("hard scene objects compare single hits against maximum HP and are destroyed by fire", () => {
  const fungus = { hp: 24, maxHp: 24, block: 0, sceneObject: { hard: true, fireWeakness: true } };
  assert.equal(Field.hit(fungus, 23), 0);
  assert.equal(Field.hit(fungus, 23), 0);
  assert.equal(fungus.hp, 24);
  assert.equal(Field.hit(fungus, 24), 24);
  assert.equal(fungus.hp, 0);
  const chipped = { ...fungus, hp: 7 };
  assert.equal(Field.hit(chipped, 7), 0);
  assert.equal(Field.hit(chipped, 1, { element: "fire" }), 7);
  assert.equal(chipped.hp, 0);
});

test("a hit can bypass tolerance without consuming it or changing cached damage", () => {
  const [, monster] = roster();
  monster.tolerance = 8;
  monster.pain = 3;
  monster.block = 2;
  assert.equal(Field.hit(monster, 13, { bypassTolerance: true }), 11);
  assert.deepEqual([monster.hp, monster.tolerance, monster.pain, monster.block], [67, 8, 3, 0]);
  assert.equal(Field.hit(monster, 7), 0);
  assert.deepEqual([monster.hp, monster.tolerance, monster.pain], [67, 1, 10]);
});

test("direct hits require a qualifying attack, HP damage and no tolerance use", () => {
  const [, monster] = roster();
  const attack = { canDirectHit: true };
  assert.deepEqual(Field.resolveHit(monster, 4), { dealt: 4, directHit: false });
  monster.block = 6;
  assert.deepEqual(Field.resolveHit(monster, 4, attack), { dealt: 0, directHit: false });
  assert.deepEqual(Field.resolveHit(monster, 4, attack), { dealt: 2, directHit: true });
  monster.tolerance = 5;
  assert.deepEqual(Field.resolveHit(monster, 4, attack), { dealt: 0, directHit: false });
  assert.deepEqual(Field.resolveHit(monster, 4, attack), { dealt: 8, directHit: false });
  assert.deepEqual(Field.resolveHit(monster, 4, attack), { dealt: 4, directHit: true });
  monster.tolerance = 5;
  assert.deepEqual(Field.resolveHit(monster, 4, { ...attack, bypassTolerance: true }), { dealt: 4, directHit: true });
  assert.equal(monster.tolerance, 5);
});

test("willpower prevents lethal damage only on the next pain release", () => {
  const player = { hp: 12, block: 3, tolerance: 40, survivePainRelease: true };
  assert.equal(Field.hit(player, 22), 0);
  assert.deepEqual([player.hp, player.block, player.tolerance, player.pain], [12, 0, 21, 19]);
  assert.equal(Field.hit(player, 24), 11);
  assert.deepEqual([player.hp, player.tolerance, player.pain], [1, 0, 0]);
  assert.equal(Field.hit(player, 1), 1);
  assert.equal(player.hp, 0);
});

test("clearing pain removes willpower even before the first hit", () => {
  const player = { hp: 1, block: 0, tolerance: 40, survivePainRelease: true };
  Field.clearPain(player);
  assert.equal(Field.hit(player, 40), 1);
  assert.equal(player.hp, 0);
});

const catalog = {
  quick: { id: "quick", type: "attack", name: "短促刺击", damage: 6, cost: 1, bleed: 1 },
  heavy: { id: "heavy", type: "attack", name: "葬仪重斩", damage: 36, cost: 4 },
  focus: { id: "focus", type: "technique", name: "观察", immediate: true, observationStacks: 2, cost: 1 },
  adjust: { id: "adjust", type: "technique", name: "调整", draw: 2, cost: 1 },
  guard: { id: "guard", type: "defense", name: "灰钢架势", block: 12, cost: 1 },
};

test("fatigue retains the card's original effects, cost and physical identity", () => {
  for (const cardId of Object.keys(catalog)) {
    const instance = { instanceId: "a", cardId, fatigue: 2 };
    const card = Cards.describe(instance, catalog);
    assert.equal(card.instance, instance);
    assert.deepEqual(card, { ...catalog[cardId], instance, fatigue: 2 });
    instance.fatigue = 0;
    assert.deepEqual(Cards.describe(instance, catalog), { ...catalog[cardId], instance, fatigue: 0 });
  }
});
test("battle copies preserve world state and reject duplicate identities", () => {
  const deck = Cards.copyDeck(["quick", "quick", "heavy", "focus", "guard", "adjust"], catalog);
  deck[0].fatigue = 3;
  const copy = Cards.copyDeck(deck, catalog);
  copy[0].fatigue--;
  assert.equal(deck[0].fatigue, 3);
  assert.equal(copy[0].fatigue, 2);
  assert.throws(() => Cards.copyDeck([deck[0], deck[0]], catalog), /重复/);
});
test("opening relief reduces each permanent copy independently and never goes below zero", () => {
  const deck = Cards.copyDeck(["quick", "quick", "heavy", "guard"], catalog);
  deck[0].fatigue = 3;
  deck[1].fatigue = 1;
  deck[3].temporary = true;
  deck[3].fatigue = 2;
  assert.equal(Cards.relieveDeckFatigue(deck, 1), 2);
  assert.deepEqual(deck.map(card => card.fatigue), [2, 0, 0, 2]);
});

test("damage rounds before armor and when reduced damage becomes pain", () => {
  const [, monster] = roster();
  monster.block = 4;
  assert.equal(Field.hit(monster, 4.49), 0);
  assert.equal(monster.hp, 78);
  monster.block = 4;
  assert.equal(Field.hit(monster, 4.5), 1);
  assert.equal(monster.hp, 77);

  monster.tolerance = 6;
  assert.equal(Field.hit(monster, 3, { painRate: 0.5 }), 0);
  assert.deepEqual([monster.hp, monster.tolerance, monster.pain], [77, 3, 2]);
  assert.equal(Field.hit(monster, 3, { painRate: 0.5 }), 4);
  assert.deepEqual([monster.hp, monster.tolerance, monster.pain], [73, 0, 0]);
});

test("knowledge damage rounds at the damage boundary", () => {
  assert.equal(Cards.damageWithKnowledge(6, 1.15), 7);
  assert.equal(Cards.damageWithKnowledge(3, 1.15), 3);
  assert.equal(Cards.damageWithKnowledge(36, 1.15), 41);
  assert.equal(Cards.damageWithKnowledge(50, 1.15), 58);
  assert.equal(Cards.damageWithKnowledge(0, 1.15), 0);
});
