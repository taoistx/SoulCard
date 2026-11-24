const { test } = require("node:test");
const assert = require("node:assert/strict");
const Field = require("../battle-field.js");

function roster(participants = []) {
  return Field.initialize({ hp: 66, maxHp: 66 }, { hp: 78, maxHp: 78, intents: [{ countdown: 2 }] },
    { id: "dungling", displayName: "粪怪" }, {
      opponent: { stance: "neutral", targetId: "thomas", acceptsFlesh: true },
      participants: [{ id: "thomas", hp: 16, maxHp: 16, intents: [{ action: "flee", countdown: 4 }] }, ...participants],
    });
}

test("hostility tests all present actors independently of their current target", () => {
  const actors = roster([{ id: "guard", hp: 4, stance: "hostile", targetId: "thomas", joinAt: 2 }]);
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

test("tolerance buffers post-block damage and pays the full total on depletion", () => {
  const [, monster] = roster();
  monster.tolerance = 5;
  monster.block = 2;
  assert.equal(Field.hit(monster, 6), 0);
  assert.deepEqual([monster.hp, monster.tolerance, monster.bufferedDamage, monster.block], [78, 1, 4, 0]);
  assert.equal(Field.hit(monster, 4), 8);
  assert.deepEqual([monster.hp, monster.tolerance, monster.bufferedDamage], [70, 0, 0]);
  monster.tolerance = 5;
  assert.equal(Field.hit(monster, 4), 0);
  Field.clearBufferedDamage(monster);
  assert.equal(monster.tolerance, 1);
  assert.equal(Field.hit(monster, 4), 4);
});

test("a hit can bypass tolerance without consuming it or changing cached damage", () => {
  const [, monster] = roster();
  monster.tolerance = 8;
  monster.bufferedDamage = 3;
  monster.block = 2;
  assert.equal(Field.hit(monster, 13, { bypassTolerance: true }), 11);
  assert.deepEqual([monster.hp, monster.tolerance, monster.bufferedDamage, monster.block], [67, 8, 3, 0]);
  assert.equal(Field.hit(monster, 7), 0);
  assert.deepEqual([monster.hp, monster.tolerance, monster.bufferedDamage], [67, 1, 10]);
});
