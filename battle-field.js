"use strict";

// The player and the primary opponent keep their original battle objects.
// The roster references them directly, so HP, block and intents have one owner.
const BattleField = (() => {
  function present(actor) {
    return Boolean(actor && actor.hp > 0 && !actor.departed && !actor.joinAt);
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
        if (card.ignition && actor.stance !== "hostile") return false;
        const remaining = actor.intents[0]?.countdown;
        if (card.requiresIntent && remaining === undefined) return false;
        if ((card.beforeEnemyActions || card.minIntentTime) && actor.breakRemaining > 0) return false;
        if (card.minIntentTime && remaining < card.minIntentTime) return false;
        return !card.requiresWorms || actor.worms >= card.requiresWorms;
      });
    }
    if (card.spreadDamage) return actors.filter((actor) => present(actor) && actor.group);
    const offensive = card.damage || card.wounds || card.delay;
    if (!offensive && !card.block && !card.heal) return actors.filter((actor) => actor.id === "player" && present(actor));
    return actors.filter((actor) => present(actor) && !actor.sceneUntargetable && (!offensive || actor.id !== "player")
      && (!actor.group || offensive) && (!card.delay || actor.intents.length));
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

  function clearBufferedDamage(actor) {
    actor.bufferedDamage = 0;
    delete actor.surviveBufferedDamage;
  }

  function hit(actor, damage, { bypassTolerance = false } = {}) {
    const blocked = Math.min(actor.block, damage);
    actor.block -= blocked;
    let incoming = damage - blocked;
    let minimumHp = 0;
    if (!bypassTolerance && actor.tolerance > 0 && incoming > 0) {
      actor.bufferedDamage = (actor.bufferedDamage || 0) + incoming;
      actor.tolerance = Math.max(0, actor.tolerance - incoming);
      if (actor.tolerance > 0) return 0;
      incoming = actor.bufferedDamage;
      if (actor.surviveBufferedDamage) minimumHp = 1;
      clearBufferedDamage(actor);
    }
    const dealt = Math.min(Math.max(0, actor.hp - minimumHp), incoming);
    actor.hp -= dealt;
    return dealt;
  }

  return Object.freeze({ initialize, present, hostiles, cardTargets, tick, feed, hit, clearBufferedDamage });
})();
if (typeof module !== "undefined" && module.exports) module.exports = BattleField;
