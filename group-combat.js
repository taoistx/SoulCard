"use strict";

const { roundDamage: roundGroupDamage } = typeof module !== "undefined" && module.exports ? require("./battle-field.js") : BattleField;

// 0 = 贴身, 1 = 近距, 2 = 远距. Corpses keep their positions when living units fill the front.
const GROUP_FORMATION = Object.freeze([
  { band: 0, x: 0, y: 0, z: -1.05 },
  { band: 1, x: -1.55, y: 0, z: -4.15 },
  { band: 1, x: 1.55, y: 0, z: -4.35 },
  { band: 2, x: -3.1, y: 0, z: -7.35 },
  { band: 2, x: .7, y: 0, z: -7.75 },
  { band: 2, x: 3.1, y: 0, z: -7.35 },
]);

const BAND_Z = [-1.05, -4.25, -7.55];
const LARGER_FORMATIONS = Object.freeze({
  8: [[-1.2, 1.2], [-2.2, 0, 2.2], [-3.1, 0, 3.1]],
  10: [[-1.8, 0, 1.8], [-3.4, 0, 3.4], [-5, -1.6, 1.6, 5]],
});

function startingFormation(unitCount) {
  if (unitCount === 6) return GROUP_FORMATION;
  const rows = LARGER_FORMATIONS[unitCount];
  if (!rows) throw new Error(`不支持 ${unitCount} 只的群怪阵型`);
  return rows.flatMap((columns, band) => columns.map((x, index) => ({
    band, x, y: 0, z: BAND_Z[band] + (index % 2 ? -.12 : .12),
  })));
}

function createEnemyGroup(unitCount, unitHp, damagePerUnit, encircleDamagePerUnit) {
  const formation = startingFormation(unitCount);
  return {
    units: Array.from({ length: unitCount }, (_, index) => ({
      id: index,
      hp: unitHp,
      maxHp: unitHp,
      alive: true,
      rank: index,
      ...formation[index],
    })),
    damagePerUnit,
    encircleDamagePerUnit,
  };
}

function getAliveUnits(group) {
  return group.units.filter((unit) => unit.alive).sort((a, b) => a.band - b.band || b.z - a.z || a.rank - b.rank);
}

function getBandCounts(group) {
  const counts = [0, 0, 0];
  getAliveUnits(group).forEach((unit) => { counts[unit.band]++; });
  return counts;
}

function layoutFrontline(group) {
  for (let band = 0; band < 3; band++) {
    const units = getAliveUnits(group).filter((unit) => unit.band === band);
    const count = units.length;
    units.forEach((unit, index) => {
      const column = index - (count - 1) / 2;
      unit.x = column * (count > 3 ? .85 : band === 2 ? 3.1 : 1.5);
      unit.z = BAND_Z[band] + (count > 3 ? (index % 2 ? -.24 : .24) : (index % 2 ? -.12 : .12));
    });
  }
}

function advanceFrontline(group) {
  getAliveUnits(group).forEach((unit) => { unit.band = Math.max(0, unit.band - 1); });
  layoutFrontline(group);
  return getBandCounts(group);
}

function refillFrontline(group) {
  const [front, near, far] = getBandCounts(group);
  if (front || !(near + far)) return null;
  getAliveUnits(group).forEach((unit) => { unit.band = Math.max(0, unit.band - 1); });
  layoutFrontline(group);
  return getBandCounts(group);
}

function getAliveCount(group) {
  return getAliveUnits(group).length;
}

function getGroupCurrentHP(group) {
  return group.units.reduce((total, unit) => total + unit.hp, 0);
}

function getGroupEventDamage(group, action, bands = getBandCounts(group)) {
  if (action === "bite") return bands[0] * group.damagePerUnit;
  if (action === "encircle") return canUseGroupAction(action, bands) ? group.encircleDamagePerUnit : 0;
  return 0;
}

function canUseGroupAction(action, bands) {
  if (action === "bite") return bands[0] > 0;
  if (action === "surge") return bands[1] + bands[2] > 0;
  if (action === "encircle") return bands[0] >= 4;
  return false;
}

function applySequentialDamage(group, amount) {
  let remaining = roundGroupDamage(amount);
  let dealt = 0;
  const hit = [];
  const killed = [];
  for (const unit of getAliveUnits(group)) {
    if (remaining <= 0) break;
    const damage = Math.min(unit.hp, remaining);
    unit.hp -= damage;
    remaining -= damage;
    dealt += damage;
    hit.push(unit.id);
    if (unit.hp === 0) {
      unit.alive = false;
      killed.push(unit.id);
    }
  }
  return { dealt, hit, killed };
}

function applySpreadDamage(group, targetCount, damagePerTarget) {
  const roundedDamage = roundGroupDamage(damagePerTarget);
  let dealt = 0;
  const hit = [];
  const killed = [];
  for (const unit of getAliveUnits(group).slice(0, targetCount)) {
    const damage = Math.min(unit.hp, roundedDamage);
    unit.hp -= damage;
    dealt += damage;
    if (damage > 0) hit.push(unit.id);
    if (unit.hp === 0) {
      unit.alive = false;
      killed.push(unit.id);
    }
  }
  return { dealt, hit, killed };
}

const GroupCombat = Object.freeze({
  createEnemyGroup, getAliveUnits, getAliveCount, getBandCounts, getGroupCurrentHP,
  getGroupEventDamage, canUseGroupAction, advanceFrontline, refillFrontline,
  applySequentialDamage, applySpreadDamage,
});

if (typeof module !== "undefined" && module.exports) module.exports = GroupCombat;
if (typeof window !== "undefined") window.GroupCombat = GroupCombat;
