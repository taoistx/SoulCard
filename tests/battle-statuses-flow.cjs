const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors } = await require("./sediment-browser.cjs")();
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(new URL("/card-tester/index.html", process.env.DUNGEON_URL || "http://127.0.0.1:8765").href);
    await page.waitForSelector("#launchBattle:enabled");
    await page.locator("#startingConditions summary").click();
    await page.locator('[name="tolerance"]').fill("20");
    await page.locator('[name="windup"]').fill("20");
    await page.locator("#timedStatuses summary").click();
    await page.selectOption('[name="painConversion"]', "painSensitivity");
    await page.locator('[name="painConversionDuration"]').fill("10");
    for (const name of ["self-poison", "enemy-corrosion", "enemy-softening",
      "enemy-fragile", "enemy-panic", "enemy-disintegration", "enemy-dullness"]) {
      await page.locator(`[name="${name}"]`).fill("10");
    }
    await page.click("#launchBattle");
    await page.waitForSelector("#repeatBattle:enabled");
    const game = page.frames().find((frame) => frame.url().includes("card-test=1"));
    const view = page.frameLocator("#battleHost iframe");
    assert.match(await view.locator(".player-marker").getAttribute("aria-label"), /中毒 10 刻/);
    assert.match(await view.locator(".player-marker").getAttribute("aria-label"), /痛觉敏感 10 刻/);
    const enemy = view.locator('[data-battle-actor="dungling"] .unit-status');
    assert.match(await enemy.getAttribute("aria-label"), /腐蚀 10 刻/);
    assert.match(await enemy.getAttribute("aria-label"), /迟钝 10 刻/);
    const initial = await game.evaluate(() => ({
      cost: getEffectiveHandCardCost(0),
      threshold: intentOf(state.enemy, state.enemy.intents[0]).interruptThreshold,
      next: state.enemy.intents.map(entry => entry.countdown),
    }));
    const reducedThreshold = Math.ceil(initial.threshold * 0.75);
    assert.ok((await enemy.getAttribute("aria-label")).includes(`韧性 ${reducedThreshold}/${reducedThreshold}`));
    await view.locator('#hand [data-card-art="cut"]').press("Enter");
    await game.waitForFunction(() => state.cardsPlayed === 1 && !processingActions);

    const afterPlay = await game.evaluate(() => ({
      hp: state.player.hp, tolerance: state.player.tolerance, wounds: state.enemy.wounds,
      next: state.enemy.intents.map(entry => entry.countdown),
    }));
    assert.deepEqual(afterPlay, {
      hp: 64, tolerance: 20, wounds: 1 + await game.evaluate(() => CARD_LIBRARY.cut.wounds),
      next: initial.next.map((tick, index) => tick - initial.cost + (index === 0 ? 1 : 0)),
    });

    const result = await game.evaluate(async () => {
      const p = state.player, e = state.enemy;
      const conversionLabels = () => actorStatus(p).filter(label => /神经麻木|痛觉敏感/.test(label));
      damagePlayer(4, "痛觉测试", { preserveBreakProgress: true });
      const sensitive = p.pain;
      applyBattleStatus(p, "numbness", 1);
      damagePlayer(4, "麻木覆盖测试", { preserveBreakProgress: true });
      const numbness = { pain: p.pain - sensitive, labels: conversionLabels() };
      await advanceNode();
      const afterNumbness = [playerPainRate(), conversionLabels()];
      landBattleItem("sporePowder", p);
      applyBattleStatus(p, "painSensitivity", 1);
      const previousPain = p.pain;
      damagePlayer(4, "敏感覆盖测试", { preserveBreakProgress: true });
      const sensitivity = { pain: p.pain - previousPain, labels: conversionLabels() };
      await advanceNode();
      const afterSensitivity = [playerPainRate(), conversionLabels()];
      const threshold = getInterruptThreshold(e, intentOf(e, e.intents[0]));
      const contribution = getInterruptContribution(2, e);
      const beforeInterrupt = e.hp;
      const lead = e.intents[0];
      const interrupted = addInterruptProgress(e, threshold - lead.interruptDamage);
      const decomposition = beforeInterrupt - e.hp;
      const following = lead !== e.intents[0];
      e.hp = 70;
      e.block = 8;
      e.tolerance = 20;
      e.poise = 1;
      resolveClash({ name: "拼刀测试" }, CARD_LIBRARY.quick, e, 12);
      const corrosion = [e.hp, e.block, e.tolerance, e.poise, isActorBroken(e)];
      enterEnemyBreak(e, "重复失衡测试");
      state.node = 10;
      const nextIntent = intentOf(e, e.intents[0]);
      const expired = [playerPainRate(), getInterruptContribution(2, e),
        getInterruptThreshold(e, nextIntent) === nextIntent.interruptThreshold, hasBattleStatus(p, "poison")];
      return { sensitive, numbness, afterNumbness, sensitivity, afterSensitivity,
        contribution, interrupted, decomposition, following, corrosion, repeated: e.hp, expired };
    });
    assert.deepEqual(result, {
      sensitive: 6, numbness: { pain: 2, labels: ["神经麻木 1 刻"] }, afterNumbness: [1, []],
      sensitivity: { pain: 6, labels: ["痛觉敏感 1 刻"] }, afterSensitivity: [1, []],
      contribution: 2, interrupted: true, decomposition: 1, following: true,
      corrosion: [63, 8, 20, 0, true], repeated: 63, expired: [1, 2, true, false],
    });

    await page.click("#backToSetup");
    await page.selectOption('[name="enemy"]', "dung_swarm");
    await page.click("#launchBattle");
    await page.waitForSelector("#repeatBattle:enabled");
    const groupGame = page.frames().find((frame) => frame.url().includes("card-test=1"));
    const groupIntent = groupGame.locator('[data-battle-actor="dung_swarm"] .overhead-intent');
    assert.equal(await groupIntent.locator(".intent-remaining").innerText(), "14");
    assert.match(await groupIntent.getAttribute("title"), /韧性 14\/14/);
    assert.deepEqual(await groupGame.evaluate(() => {
      const e = state.enemy;
      const lead = e.intents[0];
      const threshold = describeIntent(e, lead).interrupt.threshold;
      damageEnemy(14, true, { fromCard: true, knowledgeApplied: true }, e);
      return [threshold, lead.interruptDamage, lead !== e.intents[0], e.hp];
    }), [13.5, 14, true, 57]);

    await page.click("#repeatBattle");
    await page.waitForSelector("#repeatBattle:enabled");
    const retry = page.frames().find((frame) => frame.url().includes("card-test=1"));
    assert.equal(await retry.evaluate(() => {
      const interrupted = addInterruptProgress(state.enemy, 13);
      renderAll();
      return interrupted;
    }), false);
    const lastPoint = retry.locator('[data-battle-actor="dung_swarm"] .overhead-intent');
    assert.equal(await lastPoint.locator(".intent-remaining").innerText(), "1");
    assert.match(await lastPoint.getAttribute("aria-label"), /韧性 1\/14/);
    assert.equal(await retry.evaluate(() => addInterruptProgress(state.enemy, 0.5)), true);
    assert.match(await retry.locator("#combatLog").textContent(), /韧性耗尽.*被打断/);

    await page.click("#backToSetup");
    await page.getByRole("searchbox").fill("disrupt");
    await page.click('#cardList [data-card-id="disrupt"]');
    assert.match(await page.locator("#testCardEffect").innerText(), /剩余韧性的 50%.*四舍五入/);
    await page.click("#usePreset");
    await page.selectOption('[name="skill"]', "dungling_iron_stomp");
    const lost = page.getByLabel("首招已损失韧性");
    if (!await lost.isVisible()) await page.click("#startingConditions summary");
    await lost.fill("15");
    await page.click("#launchBattle");
    await page.waitForSelector("#repeatBattle:enabled");
    const stomp = view.locator('[data-battle-actor="dungling"] .overhead-intent');
    assert.match(await stomp.getAttribute("title"), /韧性 9\/24/);
    await view.locator('#hand [data-card-art="disrupt"]').press("Enter");
    const disruption = page.frames().find((frame) => frame.url().includes("card-test=1"));
    await disruption.waitForFunction(() => state.cardsPlayed === 1 && !processingActions);
    // 剩余 9 点，削减量 4.5 四舍五入为 5 点。
    assert.match(await stomp.getAttribute("title"), /韧性 4\/24/);
    assert.equal(await disruption.evaluate(() => state.enemy.intents[0].interruptDamage), 20);
    assert.deepEqual(await disruption.evaluate(() => {
      const target = state.enemy;
      const recorded = [...combatEffectsFor(target)];
      for (const replay of recorded) replay();
      return [recorded.length, target.intents[0].interruptDamage];
    }), [1, 22], "replaying disruption once removes half of the remaining 4 points");

    assert.deepEqual(errors, []);
    console.log("PASS: battle statuses");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
