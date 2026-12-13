const assert = require("node:assert/strict");
const catalog = require("../card-catalog.js");

(async () => {
  const { browser, page, errors, fresh, move, snapshot, button, rest } = await require("./sediment-browser.cjs")();
  const choices = page.locator("#battleRewardCards [data-reward-card]");
  const choiceIds = () => choices.evaluateAll((cards) => cards.map((card) => card.dataset.rewardCard));
  const restart = page.locator("#restartButton");
  const skip = page.locator("#skipBattleReward");
  const rewards = page.locator("#battleRewards");
  let injectedPool;

  // Change only this browser's copy of the event bundle; never save fixture data to the project.
  await page.route("**/world-events.js*", async (route) => {
    if (injectedPool === undefined) return route.continue();
    const response = await route.fetch();
    const mutation = injectedPool === null
      ? "delete window.WORLD_EVENT_SET_BUNDLE.eventSets.swarmTestEncounter.entries[0].cardRewardPool;"
      : `window.WORLD_EVENT_SET_BUNDLE.eventSets.swarmTestEncounter.entries[0].cardRewardPool = ${JSON.stringify(injectedPool)};`;
    await route.fulfill({ response, body: `${await response.text()}\n${mutation}` });
  });

  async function start(pool) {
    injectedPool = pool;
    await fresh();
    // Reveal the test node through its actual explored parent without replaying unrelated camp dialogue.
    await page.evaluate(() => { world.exploredNodes.add("mudflats"); renderWorld(); });
    const before = await snapshot();
    await move("swarm_test");
    if (await button("继续").isVisible()) await button("继续").click();
    await page.waitForFunction(() => state.active && !battleStartPending);
    await page.evaluate(() => { window.rewardStage = battleStage; window.rewardCanvas = document.querySelector("#battleStage canvas"); });
    assert.equal(await page.locator("#battleLocation").innerText(), "粪怪群 · 群战测试");
    assert.equal(await page.evaluate(() => GroupCombat.getAliveCount(state.enemy.group)), 6);
    return before;
  }

  async function win(random = 0) {
    // Real HP-based win detection, with deterministic damage instead of a shuffle-dependent full strategy.
    await page.evaluate((random) => {
      const original = Math.random;
      Math.random = () => random;
      try { damageEnemy(1000, false); checkBattleEnd(); } finally { Math.random = original; }
    }, random);
    await page.locator("#endOverlay.visible").waitFor();
  }

  async function stillInBattle() {
    assert.equal(await page.locator("#game").isVisible(), true);
    assert.equal(await page.locator("#mapScreen").isVisible(), false);
    assert.equal(await page.evaluate(() => Boolean(pendingBattleResolve) && battleStage === window.rewardStage &&
      document.querySelector("#battleStage canvas") === window.rewardCanvas), true);
  }

  async function returnToMap(keyboard = false) {
    if (keyboard) await page.keyboard.press("r");
    else await restart.click();
    await page.waitForFunction(() => !pendingBattleResolve);
    assert.equal(await page.locator("#mapScreen").isVisible(), true);
  }

  try {
    page.setDefaultTimeout(10000);
    page.setDefaultNavigationTimeout(10000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const before = await start();
    const configuredPool = await page.evaluate(() => WORLD_EVENT_SETS.swarmTestEncounter.entries[0].cardRewardPool);
    assert.ok(Array.isArray(configuredPool) && configuredPool.length > 3, "The playable swarm event needs a configured pool larger than three");
    assert.equal(new Set(configuredPool).size, configuredPool.length);
    assert.ok(configuredPool.every((id) => Object.hasOwn(catalog, id)));
    await win();
    await stillInBattle();
    assert.equal(await rewards.isVisible(), true);
    const candidates = await choiceIds();
    assert.equal(candidates.length, 3);
    assert.equal(new Set(candidates).size, 3);
    assert.ok(candidates.every((id) => configuredPool.includes(id)));
    assert.deepEqual(candidates, configuredPool.slice(0, 3));
    assert.deepEqual((await snapshot()).deck, before.deck, "Showing choices must not grant a card");
    for (const id of candidates) {
      const card = page.locator(`[data-reward-card="${id}"]`);
      assert.equal(await card.locator("h3").innerText(), catalog[id].name);
      assert.ok((await card.innerText()).includes(catalog[id].text.replace(/<[^>]*>/g, "")));
    }
    const fits = await rewards.evaluate((panel) => {
      const bounds = panel.closest(".overlay-card").getBoundingClientRect();
      return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight &&
        panel.scrollWidth <= panel.clientWidth && [...panel.querySelectorAll("[data-reward-card]")].every((card) => {
          const box = card.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && box.bottom <= bounds.bottom;
        });
    });
    assert.equal(fits, true, "Reward panel fits the 1280 by 720 viewport");
    assert.equal(await restart.isDisabled(), true);
    await restart.evaluate((element) => element.click());
    await page.keyboard.press("r");
    await page.keyboard.press("R");
    await page.keyboard.press("Escape");
    await page.evaluate(() => { returnBattleResult(); finishBattle(true); window.dispatchEvent(new Event("resize")); });
    await stillInBattle();
    assert.deepEqual(await choiceIds(), candidates, "Blocked return and repeated finish must not reroll");
    assert.deepEqual((await snapshot()).deck, before.deck);
    // A pool member that was not drawn is not claimable through the battle UI handler.
    await page.evaluate((id) => claimBattleReward(id), configuredPool.find((id) => !candidates.includes(id)));
    assert.deepEqual((await snapshot()).deck, before.deck);
    await choices.first().evaluate((element) => { element.click(); element.click(); });
    const claimed = await snapshot();
    const added = claimed.deck.filter((card) => !before.deck.some((old) => old.instanceId === card.instanceId));
    assert.equal(added.length, 1, "Double click grants only one new instance");
    assert.equal(added[0].cardId, candidates[0]);
    assert.equal(added[0].fatigue, 0);
    assert.equal(claimed.deck.length, before.deck.length + 1);
    assert.match(await page.locator("#battleRewardStatus").innerText(), /已获得/);
    assert.equal(await restart.isEnabled(), true);
    await stillInBattle();
    await page.evaluate((id) => claimBattleReward(id), candidates[1]);
    assert.deepEqual((await snapshot()).deck, claimed.deck);
    await returnToMap();
    const returned = await snapshot();
    assert.deepEqual(returned.deck, claimed.deck, "World result writeback preserves the immediately claimed copy");
    assert.equal(returned.flags.swarmTestKilled, true);
    assert.equal(returned.battlesWon, before.battlesWon + 1);
    console.log("PASS: configured swarm pool, same 3D stage, unique choices, blocked return/R, no reroll, immediate one-time claim and World persistence");

    const secondPool = Object.keys(catalog).filter((id) => !configuredPool.includes(id)).slice(0, 4);
    assert.equal(secondPool.length, 4);
    const beforeSkip = await start(secondPool);
    assert.equal(await rewards.isVisible(), false, "A previous battle's rewards do not leak into a new battle");
    await win(.999999);
    assert.deepEqual(await choiceIds(), secondPool.slice(1).reverse());
    assert.ok((await choiceIds()).every((id) => !configuredPool.includes(id)));
    await skip.click();
    assert.match(await page.locator("#battleRewardStatus").innerText(), /已跳过/);
    await stillInBattle();
    await page.evaluate((id) => claimBattleReward(id), secondPool[3]);
    assert.deepEqual((await snapshot()).deck, beforeSkip.deck);
    assert.equal(await restart.isEnabled(), true);
    await returnToMap(true);
    assert.deepEqual((await snapshot()).deck, beforeSkip.deck);
    console.log("PASS: browser-only second pool stays isolated, tail sampling is without replacement, skip grants nothing and R returns afterward");

    for (const outcome of ["Win", "Lose", "Escape"]) {
      const baseline = await start(outcome === "Win" ? null : configuredPool);
      if (outcome === "Win") await win();
      else {
        await page.evaluate((result) => {
          if (result === "Lose") { state.player.hp = 0; checkBattleEnd(); }
          else { state.enemy.stance = "neutral"; state.enemy.targetId = null; renderAll(); }
        }, outcome);
        if (outcome === "Escape") await page.locator("#escapeBattleButton").click();
        await page.locator("#endOverlay.visible").waitFor();
      }
      assert.equal(await rewards.isVisible(), false);
      assert.equal(await choices.count(), 0);
      assert.equal(await restart.isEnabled(), true);
      assert.deepEqual((await snapshot()).deck, baseline.deck);
      await returnToMap();
      const after = await snapshot();
      assert.deepEqual(after.deck, baseline.deck);
      assert.equal(after.battlesWon, baseline.battlesWon + (outcome === "Win" ? 1 : 0));
      if (outcome === "Lose") assert.equal(after.hp, 0);
      console.log(`PASS: ${outcome === "Win" ? "unconfigured victory" : outcome} keeps the original result flow without card rewards`);
    }

    await fresh();
    const mudflats = page.locator('[data-node-id="mudflats"]');
    const inspirationTitle = page.locator("#worldModalTitle");
    const inspirationCards = page.locator("#worldModalBody [data-reward-card]");
    assert.equal(await mudflats.count(), 0);
    await page.evaluate(() => WorldGame.setFlag("mudflatFound", true));
    assert.equal(await mudflats.count(), 0, "Flag alone cannot reveal a node whose parent is unexplored");
    await page.evaluate(() => { world.exploredNodes.add("rockySlope"); renderWorld(); });
    await mudflats.waitFor();
    assert.equal(await inspirationCards.count(), 0, "Revealing the node gives no reward yet");
    const beforeInspiration = await snapshot();
    await page.evaluate(() => { world.stamina = 0; renderWorld(); });
    await mudflats.click();
    assert.equal(await inspirationTitle.innerText(), "体力不足");
    assert.equal((await snapshot()).exploredNodes.includes("mudflats"), false);
    await button(/离开/).click();
    await page.evaluate(() => { world.stamina = 1; renderWorld(); });
    await move("mudflats");
    assert.equal(await inspirationTitle.innerText(), "灵感");
    assert.equal((await snapshot()).stamina, 0);
    assert.deepEqual((await snapshot()).deck, beforeInspiration.deck);
    const inspirationIds = await inspirationCards.evaluateAll((cards) => cards.map((card) => card.dataset.rewardCard));
    assert.equal(inspirationIds.length, 3);
    assert.equal(new Set(inspirationIds).size, 3);
    assert.ok(inspirationIds.every((id) => catalog[id] && catalog[id].type !== "status"));
    await page.keyboard.press("Escape");
    assert.equal(await inspirationTitle.innerText(), "灵感");
    await inspirationCards.first().evaluate((card) => { card.click(); card.click(); });
    const inspired = await snapshot();
    assert.equal(inspired.deck.length, beforeInspiration.deck.length + 1);
    assert.deepEqual(inspired.deck.slice(0, -1), beforeInspiration.deck);
    assert.equal(inspired.deck.at(-1).cardId, inspirationIds[0]);
    assert.equal(inspired.deck.at(-1).fatigue, 0);
    assert.equal(await inspirationTitle.innerText(), "泥滩");
    assert.match(await page.locator("#worldModalBody").innerText(), /腥涩的寒风/);
    await button("继续").click();
    await page.locator('[data-battle-actor="strandedCorpse"] .unit-status').waitFor();
    await page.locator("#escapeBattleButton").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
    await rest();
    await move("start");
    await move("mudflats");
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    assert.deepEqual((await snapshot()).deck, inspired.deck);

    await fresh();
    await page.evaluate(() => { world.exploredNodes.add("rockySlope"); WorldGame.setFlag("mudflatFound", true); renderWorld(); });
    const beforeInspirationSkip = await snapshot();
    await move("mudflats");
    assert.equal(await inspirationTitle.innerText(), "灵感");
    await button("跳过奖励").click();
    assert.equal(await inspirationTitle.innerText(), "泥滩");
    assert.deepEqual((await snapshot()).deck, beforeInspirationSkip.deck);
    console.log("PASS: flagged node rewards only on first paid arrival, grants one card or allows skipping, then continues the location flow");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
