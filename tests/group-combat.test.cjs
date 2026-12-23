const test = require("node:test");
const assert = require("node:assert/strict");
const GroupCombat = require("../group-combat.js");

function group() { return GroupCombat.createEnemyGroup(6, 12, 3, 5); }

test("eight and ten units occupy three distinct rows and keep the shared action rules", () => {
  for (const [count, initial, afterSurge] of [
    [8, [2, 3, 3], [5, 3, 0]],
    [10, [3, 3, 4], [6, 4, 0]],
  ]) {
    const enemy = GroupCombat.createEnemyGroup(count, 12, 3, 5);
    assert.equal(GroupCombat.getGroupCurrentHP(enemy), count * 12);
    assert.deepEqual(GroupCombat.getBandCounts(enemy), initial);
    assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), initial[0] * 3);
    assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 0);
    assert.equal(new Set(enemy.units.map((unit) => `${unit.band}:${unit.x}`)).size, count);
    GroupCombat.advanceFrontline(enemy);
    assert.deepEqual(GroupCombat.getBandCounts(enemy), afterSurge);
    assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 5);
    GroupCombat.advanceFrontline(enemy);
    assert.deepEqual(GroupCombat.getBandCounts(enemy), [count, 0, 0]);
    assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), count * 3);
    assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 5);
  }
});

test("frontline starts 1 / 2 / 3 and group events use live positions", () => {
  const enemy = group();
  assert.deepEqual(GroupCombat.getBandCounts(enemy), [1, 2, 3]);
  assert.equal(GroupCombat.getGroupCurrentHP(enemy), 72);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), 3);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "surge"), 0);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 0);
  GroupCombat.advanceFrontline(enemy);
  assert.deepEqual(GroupCombat.getBandCounts(enemy), [3, 3, 0]);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), 9);
  GroupCombat.advanceFrontline(enemy);
  assert.deepEqual(GroupCombat.getBandCounts(enemy), [6, 0, 0]);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), 18);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 5);
});

test("only actions valid for the projected frontline can enter the queue", () => {
  const eligible = (bands) => ["bite", "surge", "encircle"].filter((action) => GroupCombat.canUseGroupAction(action, bands));
  assert.deepEqual(eligible([1, 2, 3]), ["bite", "surge"]);
  assert.deepEqual(eligible([0, 2, 3]), ["surge"]);
  assert.deepEqual(eligible([3, 3, 0]), ["bite", "surge"]);
  assert.deepEqual(eligible([4, 2, 0]), ["bite", "surge", "encircle"]);
  assert.deepEqual(eligible([6, 0, 0]), ["bite", "encircle"]);
});

test("clearing the front passively advances near and far by one row", () => {
  const enemy = group();
  const corpsePosition = { x: enemy.units[0].x, z: enemy.units[0].z };
  GroupCombat.applySequentialDamage(enemy, 12);
  assert.deepEqual(GroupCombat.getBandCounts(enemy), [0, 2, 3]);
  assert.deepEqual({ x: enemy.units[0].x, z: enemy.units[0].z }, corpsePosition);
  assert.deepEqual(GroupCombat.refillFrontline(enemy), [2, 3, 0]);
  assert.equal(GroupCombat.refillFrontline(enemy), null);
  assert.deepEqual({ x: enemy.units[0].x, z: enemy.units[0].z }, corpsePosition);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), 6);
  GroupCombat.advanceFrontline(enemy);
  assert.deepEqual(GroupCombat.getBandCounts(enemy), [5, 0, 0]);
  assert.deepEqual(GroupCombat.applySequentialDamage(enemy, 3).hit, [1]);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), 15);
});

test("when the near row is empty, passive refill moves far units only to near", () => {
  const enemy = group();
  GroupCombat.applySequentialDamage(enemy, 36);
  assert.deepEqual(GroupCombat.getBandCounts(enemy), [0, 0, 3]);
  assert.deepEqual(GroupCombat.refillFrontline(enemy), [0, 3, 0]);
  assert.deepEqual(GroupCombat.advanceFrontline(enemy), [3, 0, 0]);
});

test("within one band, sequential damage chooses the sprite closest to the camera", () => {
  const enemy = group();
  GroupCombat.applySequentialDamage(enemy, 12);
  enemy.units[2].z = enemy.units[1].z + .5;
  assert.deepEqual(GroupCombat.applySequentialDamage(enemy, 3).hit, [2]);
});

test("each encircle hit deals five with at least four on the frontline", () => {
  const enemy = group();
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 0);
  GroupCombat.advanceFrontline(enemy);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 0);
  GroupCombat.advanceFrontline(enemy);
  GroupCombat.applySequentialDamage(enemy, 12);
  assert.equal(GroupCombat.getBandCounts(enemy)[0], 5);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 5);
  GroupCombat.applySequentialDamage(enemy, 12);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 5);
  GroupCombat.applySequentialDamage(enemy, 12);
  assert.equal(GroupCombat.getBandCounts(enemy)[0], 3);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "encircle"), 0);
});

test("sequential damage starts at the nearest survivor and overflows", () => {
  const enemy = group();
  const first = GroupCombat.applySequentialDamage(enemy, 14);
  assert.deepEqual(first.killed, [0]);
  assert.deepEqual(enemy.units.map((unit) => unit.hp), [0, 10, 12, 12, 12, 12]);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), 0);
  const second = GroupCombat.applySequentialDamage(enemy, 23);
  assert.deepEqual(second.killed, [1, 2]);
  assert.deepEqual(enemy.units.map((unit) => unit.hp), [0, 0, 0, 11, 12, 12]);
});

test("spread hits three nearest living units without overflow", () => {
  const enemy = group();
  GroupCombat.applySequentialDamage(enemy, 12);
  const result = GroupCombat.applySpreadDamage(enemy, 3, 3);
  assert.deepEqual(result.hit, [1, 2, 3]);
  assert.deepEqual(enemy.units.map((unit) => unit.hp), [0, 9, 9, 9, 12, 12]);
  enemy.units[1].hp = 1;
  const next = GroupCombat.applySpreadDamage(enemy, 3, 3);
  assert.deepEqual(next.killed, [1]);
  assert.deepEqual(enemy.units.map((unit) => unit.hp), [0, 0, 6, 6, 12, 12]);
});

test("group damage rounds once before overflow or separately for each spread target", () => {
  const enemy = group();
  assert.equal(GroupCombat.applySequentialDamage(enemy, 12.5).dealt, 13);
  assert.deepEqual(enemy.units.map((unit) => unit.hp), [0, 11, 12, 12, 12, 12]);
  assert.equal(GroupCombat.applySpreadDamage(enemy, 3, 2.5).dealt, 9);
  assert.deepEqual(enemy.units.map((unit) => unit.hp), [0, 8, 9, 9, 12, 12]);
});

test("overkill stops at zero and can kill multiple units", () => {
  const enemy = group();
  const result = GroupCombat.applySequentialDamage(enemy, 200);
  assert.equal(result.dealt, 72);
  assert.deepEqual([...result.killed].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);
  assert.equal(GroupCombat.getGroupEventDamage(enemy, "bite"), 0);
});
