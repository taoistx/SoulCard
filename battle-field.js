"use strict";

// The player and the primary opponent keep their original battle objects.
// The roster references them directly, so HP, block and intents have one owner.
const BattleField = (() => {
  function present(actor) {
    return Boolean(actor && actor.hp > 0 && !actor.departed && !actor.joinAt && !actor.sceneHidden);
  }

  function visible(actor) {
    return present(actor) || Boolean(actor?.retainsRemains && actor.hp === 0 && !actor.departed && !actor.joinAt && !actor.sceneHidden);
  }

  function initialize(player, enemy, config, encounter = {}) {
    Object.assign(player, { id: "player", name: "玩家", intents: [] });
    const lurable = config?.id === "dungling";
    if (enemy) Object.assign(enemy, { id: config.id, name: config.displayName, stance: "hostile", targetId: "player",
      block: 0, acceptsFlesh: lurable, hostileWhenHit: lurable }, encounter.opponent);
    const actors = enemy ? [player, enemy] : [player];
    for (const spec of encounter.participants || []) {
      if (actors.some((actor) => actor.id === spec.id)) throw new Error("重复的战场单位 ID");
      actors.push({ block: 0, stance: "neutral", intents: [], ...spec });
    }
    return actors;
  }

  function hostiles(actors) {
    return actors.filter((actor) => present(actor) && actor.stance === "hostile");
  }

  function cardTargets(actors, card) {
    if (card.target) {
      return actors.filter((actor) => {
        if (!present(actor) || actor.sceneUntargetable || actor.itemId || (card.targetId && actor.id !== card.targetId)) return false;
        if (actor.id === "player") return card.target === "selfOrOpponent";
        if (actor.sceneObject && !card.damage && !card.observationStacks) return false;
        if (card.ignition && actor.stance !== "hostile" && !actor.sceneObject) return false;
        const remaining = actor.intents[0]?.countdown;
        if (card.requiresIntent && remaining === undefined) return false;
        if ((card.beforeEnemyActions || card.minIntentTime) && actor.breakRemaining > 0) return false;
        if (card.minIntentTime && remaining < card.minIntentTime) return false;
        return !card.requiresWorms || actor.worms >= card.requiresWorms;
      });
    }
    if (card.spreadDamage) return actors.filter((actor) => present(actor) && actor.group && !actor.sceneUntargetable);
    const offensive = card.damage || card.wounds || card.delay;
    if (!offensive && !card.block && !card.heal) return actors.filter((actor) => actor.id === "player" && present(actor));
    return actors.filter((actor) => present(actor) && !actor.sceneUntargetable && (!offensive || actor.id !== "player")
      && (!actor.sceneObject || card.damage) && (!actor.group || offensive) && (!card.delay || actor.intents.length));
  }

  function tick(actors, node) {
    const joined = [];
    for (const actor of actors) {
      if (actor.joinAt && actor.joinAt <= node) {
        delete actor.joinAt;
        joined.push(actor);
        continue;
      }
      if (!present(actor)) continue;
      if (actor.breakRemaining > 0) actor.breakRemaining--;
      else for (const intent of actor.intents) intent.countdown--;
    }
    return joined;
  }

  function feed(actor, baitId = null) {
    if (!present(actor) || !actor.acceptsFlesh || actor.pacified) return false;
    actor.stance = "neutral";
    actor.pacified = true;
    actor.targetId = baitId;
    actor.intents.length = 0;
    return true;
  }

  function clearPain(actor) {
    actor.pain = 0;
    delete actor.survivePainRelease;
  }

  function roundDamage(amount) {
    // 校正乘法误差，例如 50 × 1.15 可能略低于 57.5。
    return Math.max(0, Math.round(amount + Math.abs(amount) * Number.EPSILON));
  }

  // canDirectHit is set by a clash-capable attack that resolved without clashing.
  function resolveHit(actor, damage, { bypassTolerance = false, canDirectHit = false, painRate = 1, element, directHpLoss = false } = {}) {
    damage = roundDamage(damage);
    if (directHpLoss) {
      const dealt = Math.min(actor.hp, damage);
      actor.hp -= dealt;
      return { dealt, directHit: false };
    }
    if (actor.sceneObject) {
      const { hard, fireWeakness, invulnerable, explosionWeakness } = actor.sceneObject;
      if (damage <= 0) return { dealt: 0, directHit: false };
      const hitsWeakness = (fireWeakness && element === "fire") || (explosionWeakness && element === "explosion");
      if (hitsWeakness) damage = actor.hp;
      else if (invulnerable || (hard && damage < actor.maxHp)) return { dealt: 0, directHit: false, immune: true };
      const dealt = Math.min(actor.hp, damage);
      actor.hp -= dealt;
      return { dealt, directHit: canDirectHit && dealt > 0 };
    }
    const blocked = Math.min(actor.block, damage);
    actor.block -= blocked;
    let incoming = damage - blocked;
    let minimumHp = 0;
    const usedTolerance = !bypassTolerance && actor.tolerance > 0 && incoming > 0;
    if (usedTolerance) {
      actor.pain = roundDamage((actor.pain || 0) + incoming * painRate);
      actor.tolerance = Math.max(0, actor.tolerance - incoming);
      if (actor.tolerance > 0) return { dealt: 0, directHit: false };
      incoming = actor.pain;
      if (incoming > 0 && actor.painDamping > 0) {
        actor.painDamping--;
        incoming = roundDamage(incoming / 2);
      }
      if (actor.survivePainRelease) minimumHp = 1;
      clearPain(actor);
    }
    const dealt = Math.min(Math.max(0, actor.hp - minimumHp), incoming);
    actor.hp -= dealt;
    return { dealt, directHit: canDirectHit && dealt > 0 && !usedTolerance };
  }

  function hit(actor, damage, options) {
    return resolveHit(actor, damage, options).dealt;
  }

  return Object.freeze({ initialize, present, visible, hostiles, cardTargets, tick, feed, hit, resolveHit, clearPain, roundDamage });
})();
if (typeof module !== "undefined" && module.exports) module.exports = BattleField;
