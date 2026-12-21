const assert = require("node:assert/strict");
const beginPoint = require("../npc-dialogues/beginPoint.json");

(async () => {
  const { browser, page, errors, fresh, move, snapshot, button, inspect, finishBattle } = await require("./sediment-browser.cjs")();
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await fresh();
    const spawn = await snapshot();
    assert.equal(spawn.currentNodeId, "start");
    assert.deepEqual([spawn.hp, spawn.maxHp], [40, 40]);
    const visibleNodes = () => page.locator("#worldNodes [data-node-id]").evaluateAll((nodes) => nodes.map((node) => node.dataset.nodeId));
    assert.deepEqual(await visibleNodes(), ["start", "eddie"]);
    const start = await page.evaluate(() => {
      const { label, description } = NODE_BY_ID.get("start");
      return { label, description };
    });
    await inspect();
    assert.equal(await page.locator("#worldModalTitle").innerText(), start.label);
    assert.equal(await page.locator("#worldModalBody").textContent(), start.description);
    await button("继续").click();
    assert.equal(await page.locator("#worldModalBody").textContent(), beginPoint.nodes.root.body);
    await page.keyboard.press("Escape");

    await move("eddie");
    await button("继续").click();
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    assert.deepEqual(await page.evaluate(() => [state.player.hp, state.player.maxHp]), [40, 40]);
    await page.locator('[data-battle-actor="eddie"] .unit-status').click();
    assert.equal(await page.locator("#worldModalTitle").innerText(), "打捞者 艾迪");
    assert.equal((await snapshot()).stamina, spawn.stamina - 1);
    assert.deepEqual(await visibleNodes(), ["start", "eddie", "rockySlope"]);
    await page.keyboard.press("Escape");
    await page.locator("#escapeBattleButton").click();
    await move("rockySlope");
    await button("继续").click();
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    assert.equal((await visibleNodes()).includes("mudflats"), false);
    await page.locator('[data-battle-actor="leeFissure"] .unit-status').click();
    await button("尝试穿过缝隙").click();
    await button("离开当前场景").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
    await move("mudflats");
    await button("跳过奖励").click();
    await button("继续").click();
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    await page.locator("#escapeBattleButton").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
    assert.ok((await visibleNodes()).includes("swarm_test"));
    const explored = await snapshot();
    await move("start");
    const before = await snapshot();
    assert.equal(before.stamina, explored.stamina);
    await move("swarm_test");
    const description = await page.evaluate(() => NODE_BY_ID.get("swarm_test").description);
    assert.equal(await page.locator("#worldModalTitle").innerText(), "粪怪群 · 群战测试");
    assert.equal(await page.locator("#worldModalBody").textContent(), description);
    assert.deepEqual(await page.locator("#worldModalOptions button").allTextContents(), ["继续"]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("l");
    await page.keyboard.press("e");
    assert.equal(await button("继续").isVisible(), true);
    assert.equal(await page.locator("#game").isVisible(), false);
    assert.equal((await snapshot()).dailyEventRolls.swarm_test, undefined);
    await button("继续").click();
    await page.waitForFunction(() => state.active);
    assert.equal(await page.locator("#battleLocation").innerText(), "粪怪群 · 群战测试");
    assert.equal(await page.locator("#game.group-battle").count(), 1);
    assert.deepEqual(await page.evaluate(() => ({
      id: activeBattle.config.id,
      count: GroupCombat.getAliveCount(state.enemy.group),
      bands: GroupCombat.getBandCounts(state.enemy.group),
      hp: state.enemy.hp,
    })), { id: "dung_swarm", count: 6, bands: [1, 2, 3], hp: 72 });
    const arrival = await snapshot();
    assert.equal(arrival.stamina, before.stamina - 1);
    assert.equal(arrival.day, before.day);
    await page.locator("#hand .card.attack").first().click();
    await page.locator('[data-battle-actor="dung_swarm"]').click();
    await page.waitForFunction(() => !processingActions);
    assert.ok(await page.evaluate(() => state.enemy.hp < 72));
    assert.ok(await page.evaluate(() => state.node > 0));
    // Exercise the World result handoff without depending on deck shuffle or a full winning strategy.
    await finishBattle("Win");
    assert.equal(await page.locator("#mapScreen").isVisible(), true);
    const after = await snapshot();
    assert.equal(after.currentNodeId, "swarm_test");
    assert.equal(after.flags.swarmTestKilled, true);
    assert.equal(Boolean(after.flags.crossroadsMonsterKilled), false);
    assert.equal(after.battlesWon, before.battlesWon + 1);
    assert.equal(after.day, before.day);
    await move("start");
    await move("swarm_test");
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    assert.equal((await snapshot()).stamina, after.stamina);

    await page.evaluate(() => {
      NODE_BY_ID.get("start").description = "起点描述\n\n第二段 <em>原文</em>";
    });
    await page.evaluate(() => WorldGame.startNewRun());
    await inspect();
    assert.equal(await page.locator("#worldModalBody").textContent(), "起点描述\n\n第二段 <em>原文</em>");
    assert.equal(await page.locator("#worldModalBody em").count(), 0);
    await button("继续").click();
    assert.equal(await page.locator("#worldModalBody").textContent(), beginPoint.nodes.root.body);
    await button(/离开.*返回地图/).click();
    await page.evaluate(() => {
      NODE_BY_ID.get("start").description = " \n\t";
      WorldGame.startNewRun();
    });
    await inspect();
    assert.equal(await button("继续").count(), 0);
    assert.equal(await page.locator("#worldModalBody").textContent(), beginPoint.nodes.root.body);
    assert.equal((await snapshot()).stamina, spawn.stamina);
    assert.deepEqual(errors, []);
    console.log("PASS: first-exploration descriptions, empty descriptions, Eddie dialogue, directed reveals, six-unit battle and World result handoff");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
