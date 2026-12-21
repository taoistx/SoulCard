const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, fresh } = await require("./sediment-browser.cjs")();
  const waitForAction = () => page.waitForFunction(() => !processingActions);
  const play = async (id) => {
    await page.locator(`#hand button[data-card-art="${id}"]`).press("Enter");
    await waitForAction();
  };
  const piles = () => page.evaluate(() => {
    const ids = (cards) => cards.map((card) => card.instanceId);
    return { hand: ids(state.hand), deck: ids(state.deck), discard: ids(state.discard), removed: ids(state.exhausted) };
  });

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await fresh();
    await page.evaluate(() => {
      closeWorldModal();
      world.sacrificed.heart = true;
      window.pilesBattle = BattleBridge.startBattle("dungling", {
        playerHp: 66, playerMaxHp: 66, openingDelay: 100,
        cardInstances: ["adjust", "shieldGuard", "glimpse", "humusSpore", "quick", "quick", "heavy", "focus"],
      });
    });
    await page.waitForFunction(() => state?.active);
    assert.equal(await page.evaluate(() => state.player.refillCooldown), 6);
    const [adjust, guard, glimpse, spore, firstQuick, secondQuick, heavy, focus] = await page.evaluate(() => {
      const copies = activeBattle.cardInstances;
      state.hand = [copies[0], copies[1], copies[2], copies[3], copies[6], copies[7]];
      state.handCostDeltas = state.hand.map(() => 0);
      state.deck = [copies[4]];
      state.discard = [copies[5]];
      copies[5].fatigue = 2;
      renderAll();
      return copies.map((card) => card.instanceId);
    });

    assert.match(await page.locator('#hand button[data-card-art="adjust"]').textContent(), /补牌 CD -2/);
    await play("adjust");
    // One tick elapses as usual, then Adjust reduces the remaining cooldown by two.
    assert.equal(await page.evaluate(() => state.player.refillCooldown), 3);
    assert.match(await page.locator("#refillButton").getAttribute("aria-label"), /消耗 3 刻/);
    assert.deepEqual(await piles(), {
      hand: [guard, glimpse, spore, heavy, focus, firstQuick, secondQuick], deck: [], discard: [adjust], removed: [],
    });
    assert.equal(await page.evaluate(() => state.hand.at(-1).fatigue), 2);
    assert.equal(await page.locator("#actionBanner").textContent(), "洗牌");
    assert.match(await page.locator("#combatLog").textContent(), /将弃牌堆的 1 张牌洗入抽牌堆/);

    await play("shieldGuard");
    await play("humusSpore");
    assert.deepEqual(await piles(), {
      hand: [glimpse, heavy, focus, firstQuick, secondQuick], deck: [], discard: [adjust], removed: [guard, spore],
    });
    assert.deepEqual(await page.locator(".deck-counts b").allTextContents(), ["5", "0", "1", "2"]);
    assert.equal(await page.evaluate(() => activeBattle.cardInstances.some((card) => card.cardId === "humusSpore")), false);

    await page.evaluate(() => {
      state.discard.push(state.hand.pop());
      state.deck.push(state.hand.pop());
      state.handCostDeltas.length = state.hand.length;
      window.pileTestRandom = Math.random;
      Math.random = () => 0;
      renderAll();
    });
    await page.locator('#hand button[data-card-art="glimpse"]').press("Enter");
    await page.waitForFunction(() => state.choice?.kind === "deck");
    assert.deepEqual(await page.evaluate(() => state.choice.cards.map((card) => card.instanceId)), [firstQuick, adjust, secondQuick]);
    await page.locator('#hand button[data-card-art="adjust"]').click();
    await page.waitForFunction(() => state.choice?.cards.length === 2);
    await page.locator('#hand button[data-card-art="quick"]').last().click();
    await waitForAction();
    await page.evaluate(() => { Math.random = window.pileTestRandom; });
    assert.deepEqual(await piles(), {
      hand: [heavy, focus, adjust, secondQuick], deck: [firstQuick], discard: [glimpse], removed: [guard, spore],
    });

    await page.locator("#refillButton").click();
    await waitForAction();
    const afterRefill = await piles();
    assert.equal(afterRefill.hand[0], firstQuick);
    assert.equal(afterRefill.hand.length, 5);
    assert.equal(afterRefill.deck.length, 1);
    assert.deepEqual(afterRefill.discard, []);
    assert.deepEqual(afterRefill.removed, [guard, spore]);
    assert.deepEqual([...afterRefill.hand.slice(1), ...afterRefill.deck].sort(), [heavy, focus, adjust, secondQuick, glimpse].sort());
    assert.equal(await page.evaluate(() => state.handCostDeltas.length), 5);
    assert.deepEqual(await page.locator(".deck-counts b").allTextContents(), ["5", "1", "0", "2"]);

    assert.equal(await page.evaluate(() => drawCards(3)), 1);
    assert.equal(await page.evaluate(() => drawCards(1)), 0);
    const exhausted = await piles();
    assert.deepEqual(exhausted.removed, [guard, spore]);
    assert.deepEqual(exhausted.hand.slice().sort(), [firstQuick, secondQuick, adjust, heavy, focus, glimpse].sort());
    // Empty piles do not cancel the cooldown reduction or let it bypass the floor.
    await page.evaluate(() => { state.player.refillCooldown = 3; renderAll(); });
    await play("adjust");
    assert.equal(await page.evaluate(() => state.player.refillCooldown), 1);
    assert.deepEqual((await piles()).discard, [adjust]);
    assert.deepEqual(errors, []);
    console.log("PASS: draw order, discard shuffle, scry, refill, removed cards and empty piles");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
