"use strict";

const CardSchools = (() => {
  const ids = Object.freeze({ VIOLENCE: "violence", WILL: "will", TECHNIQUE: "technique", ARCANE: "arcane" });
  const labels = Object.freeze({
    [ids.VIOLENCE]: "暴力",
    [ids.WILL]: "执念",
    [ids.TECHNIQUE]: "技巧",
    [ids.ARCANE]: "秘法",
  });

  function countInDeck(deck, school, catalog) {
    let count = 0;
    for (const card of deck) {
      const id = typeof card === "string" ? card : card.cardId;
      if (!card.temporary && catalog[id]?.school === school) count++;
    }
    return count;
  }

  return Object.freeze({ ids, labels, countInDeck });
})();

if (typeof module !== "undefined" && module.exports) module.exports = CardSchools;
