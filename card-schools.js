"use strict";

const CardSchools = (() => {
  const ids = Object.freeze({ VIOLENCE: "violence", WILL: "will", TECHNIQUE: "technique", ARCANE: "arcane" });
  const labels = Object.freeze({
    [ids.VIOLENCE]: "暴力",
    [ids.WILL]: "执念",
    [ids.TECHNIQUE]: "技巧",
    [ids.ARCANE]: "秘法",
  });

  function percentage(count, total) {
    return total ? (100 * count) / total : 0;
  }

  function percentInDeck(deck, school, catalog) {
    let count = 0;
    let total = 0;
    for (const card of deck) {
      if (card.temporary) continue;
      total++;
      const id = typeof card === "string" ? card : card.cardId;
      if (catalog[id]?.school === school) count++;
    }
    return percentage(count, total);
  }

  return Object.freeze({ ids, labels, percentage, percentInDeck });
})();

if (typeof module !== "undefined" && module.exports) module.exports = CardSchools;
