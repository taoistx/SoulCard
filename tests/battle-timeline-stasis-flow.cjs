const assert = require("node:assert/strict");
const cards = require("../card-catalog.js");
const swing = require("../battle-data/combatants/dungling.json").skills.find(({ id }) => id === "dungling_funeral_chime");

(async () => {
  const { browser, page, errors, fresh, finishBattle } = await require("./sediment-browser.cjs")();
  const idle = () => page.waitForFunction(() => !processingActions);
  const currentLabel = page.locator("#timeline .turn-current-label");
  const refill = page.locator("#refillButton");
  const snapshot = () => page.evaluate(() => ({
    node: state.node, cd: state.player.refillCooldown, hp: state.player.hp,
    tolerance: state.player.tolerance, pain: state.player.pain, protection: state.player.protection || 0,
    guards: state.hand.filter((card) => card.cardId === "shieldGuard").length, hand: state.hand.length,
  }));
  async function start(participants = [], cardInstances = ["endure", "persist", "counterCut", "quick", "thrust",
    "quick", "quick", "thrust", "focus", "persist", "quick", "quick"]) {
    await page.evaluate(({ participants, cardInstances, skillId }) => {
      window.timelineBattle = BattleBridge.startBattle("dungling", {
        playerHp: 35, playerMaxHp: 66, items: { freshFlesh: 1 }, cardInstances,
        encounter: {
          opponent: { stance: "neutral", targetId: null, intents: [], hostileWhenHit: true },
          attackCycle: { skillId, first: 3, interval: 3 }, participants,
        },
      });
    }, { participants, cardInstances, skillId: swing.id });
    await page.waitForFunction(() => state.active);
    return snapshot();
  }
  async function play(cardId, target = "player") {
    await page.evaluate(({ cardId, target }) => {
      const index = state.hand.findIndex((card) => card.cardId === cardId);
      if (index < 0) throw new Error(`Missing test card ${cardId}`);
      playCard(index, target);
    }, { cardId, target });
    await idle();
  }

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await fresh();
    await page.evaluate(() => {
      Object.assign(world.equipment, {
        leftHand: "shield", body: "asceticRobe", head: "thornCrown", accessory: "storagePouch",
      });
      world.innateCardId = "focus";
    });
    assert.deepEqual(await start(), { node: 0, cd: 1, hp: 35, tolerance: 0, pain: 0, protection: 0, guards: 0, hand: 5 });
    assert.equal(await currentLabel.isVisible(), true);
    assert.equal(await currentLabel.innerText(), "静止");
    assert.equal(await page.locator("#timeline.timeline-static").count(), 1);
    const coldSpine = await page.locator("#timeline").evaluate((element) => getComputedStyle(element, "::before").backgroundImage);
    assert.match(coldSpine, /repeating-linear-gradient/);
    assert.equal(await page.locator("#innateButton").isDisabled(), true);

    await page.evaluate(() => {
      const copies = activeBattle.cardInstances;
      copies[0].fatigue = 2;
      state.hand = copies.slice(0, 5);
      state.handCostDeltas = [0, 0, 0, 0, 0];
      state.deck = copies.slice(5);
      renderAll();
    });
    await play("endure");
    await play("persist");
    assert.deepEqual(await page.evaluate(() => [state.node, state.player.tolerance, activeBattle.cardInstances.slice(0, 2).map((card) => card.fatigue)]),
      [0, cards.endure.tolerance + cards.persist.tolerance, [3, 1]]);

    await page.click("#battleItems");
    assert.match(await page.locator("#battleFlesh").getAttribute("aria-label"), /消耗 0 刻/);
    await page.click("#battleFlesh");
    await page.locator(".player-marker").click();
    await idle();
    assert.deepEqual(await page.evaluate(() => [state.node, state.player.hp, activeBattle.items.freshFlesh]), [0, 45, 0]);

    await page.evaluate(() => { state.player.pain = 4; });
    assert.match(await refill.getAttribute("aria-label"), /消耗 0 刻.*CD 1/);
    await refill.click();
    await idle();
    assert.deepEqual(await snapshot(), { node: 0, cd: 1, hp: 45, tolerance: 0, pain: 0, protection: 0, guards: 0, hand: 5 });
    await page.evaluate(() => { world.equipment.head = "beakMask"; });
    await refill.click();
    await idle();
    assert.deepEqual(await snapshot(), { node: 0, cd: 1, hp: 45, tolerance: 0, pain: 0, protection: 0, guards: 0, hand: 5 });

    await page.evaluate(() => {
      world.equipment.body = "protectiveSuit";
      const copy = activeBattle.cardInstances.find((card) => card.cardId === "counterCut");
      if (!state.hand.includes(copy)) {
        for (const pile of [state.deck, state.discard]) {
          const index = pile.indexOf(copy);
          if (index >= 0) pile.splice(index, 1);
        }
        state.discard.push(state.hand.pop());
        state.hand.push(copy);
      }
      renderAll();
    });
    const beforeHit = await page.evaluate(() => ({ hp: state.enemy.hp, damage: getPreviewCardDamage(CARD_LIBRARY.counterCut) }));
    await play("counterCut", "dungling");
    assert.deepEqual(await page.evaluate((hp) => [state.node, hp - state.enemy.hp, state.enemy.intents[0].countdown,
      state.discard.find((card) => card.cardId === "counterCut").fatigue], beforeHit.hp), [0, beforeHit.damage, 3, 1]);
    assert.deepEqual(await snapshot(), { node: 0, cd: 1, hp: 45, tolerance: 0, pain: 0, protection: 2, guards: 1, hand: 7 });
    assert.equal(await currentLabel.innerText(), "当前");
    assert.equal(await page.locator("#timeline.timeline-static").count(), 0);
    assert.equal(await page.locator("#innateButton").isEnabled(), true);
    await refill.click();
    await idle();
    assert.deepEqual(await page.evaluate(() => [state.node, state.enemy.intents[0].countdown, state.player.protection, state.player.refillCooldown]),
      [1, 2, 3, 6]);
    await finishBattle("Win");

    await page.evaluate(() => {
      for (const slot of Object.keys(world.equipment)) world.equipment[slot] = null;
    });
    await start([{ id: "lucy", name: "露西", hp: 16, maxHp: 16, intents: [{ action: "flee", countdown: 1 }] }],
      [{ instanceId: "persist-overdrawn", cardId: "persist", fatigue: 1 }]);
    assert.equal(await currentLabel.innerText(), "当前");
    await play("persist");
    assert.deepEqual(await page.evaluate(() => [state.node, actorById("lucy").departed, state.player.tolerance, state.discard[0].fatigue]),
      [3, true, cards.persist.tolerance, 0]);
    assert.equal(await currentLabel.innerText(), "静止");
    assert.deepEqual(errors, []);
    console.log("PASS: static timeline, overdraw, repeated refill, equipment, items, opening attack, and last intent");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
