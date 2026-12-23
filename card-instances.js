"use strict";

// A card's identity belongs to the run, not to its current pile or template.
(function (global) {
  const { roundDamage } = typeof module !== "undefined" && module.exports ? require("./battle-field.js") : BattleField;

  function copyDeck(deck, catalog) {
    const ids = new Set();
    return deck.map((entry, index) => {
      const card = typeof entry === "string" ? { instanceId: `battle_${index}`, cardId: entry, fatigue: 0 } : { ...entry };
      if (typeof card.instanceId !== "string" || !card.instanceId || ids.has(card.instanceId) || !catalog[card.cardId] || !Number.isInteger(card.fatigue) || card.fatigue < 0) {
        throw new Error("卡牌副本配置无效或身份重复");
      }
      ids.add(card.instanceId);
      return card;
    });
  }

  function describe(instance, catalog) {
    if (!instance) return null;
    if (typeof instance === "string") return catalog[instance];
    const base = catalog[instance.cardId];
    if (!base) return null;
    return { ...base, instance, fatigue: instance.fatigue };
  }

  function damageWithKnowledge(amount, multiplier = 1) {
    return roundDamage(amount * multiplier);
  }

  function relieveDeckFatigue(deck, amount) {
    let affected = 0;
    for (const copy of deck) {
      if (copy.temporary || !copy.fatigue) continue;
      copy.fatigue = Math.max(0, copy.fatigue - amount);
      affected++;
    }
    return affected;
  }

  const api = Object.freeze({ copyDeck, describe, damageWithKnowledge, relieveDeckFatigue });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.CardInstances = api;
})(globalThis);
