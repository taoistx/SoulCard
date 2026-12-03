const assert = require("node:assert/strict");
const beginPoint = require("../npc-dialogues/beginPoint.json");

(async () => {
  const { browser, page, errors, fresh, move, snapshot, inspect, finishBattle } = await require("./sediment-browser.cjs")();
  try {
    await fresh();
    const spawn = await snapshot();
    assert.equal(spawn.currentNodeId, "start");
    const visibleNodes = () => page.locator("#worldNodes [data-node-id]").evaluateAll((nodes) => nodes.map((node) => node.dataset.nodeId));
    assert.deepEqual(await visibleNodes(), ["start", "eddie"]);
    await inspect();
    assert.equal(await page.locator("#worldModalTitle").innerText(), "初始泥滩");
    assert.equal(await page.locator("#worldModalBody").textContent(), beginPoint.nodes.root.body);
    await page.keyboard.press("Escape");

    await move("eddie");
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    await page.locator('[data-battle-actor="eddie"] .unit-status').click();
    assert.equal(await page.locator("#worldModalTitle").innerText(), "打捞者 艾迪");
    assert.equal((await snapshot()).stamina, spawn.stamina - 1);
    assert.deepEqual(await visibleNodes(), ["start", "eddie", "rockySlope", "mudflats"]);
    await page.keyboard.press("Escape");
    await page.locator("#escapeBattleButton").click();
    await move("mudflats");
    assert.equal(await page.locator("#worldModalBody").textContent(), require("../world-dialogues/site_mudflats.json").nodes.root.body);
    assert.ok((await visibleNodes()).includes("swarm_test"));
    await move("start");
    const before = await snapshot();
    assert.equal(before.stamina, spawn.stamina - 2);
    await move("swarm_test");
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
    assert.deepEqual(errors, []);
    console.log("PASS: mudflat spawn, Eddie dialogue, directed reveals, direct six-unit battle and World result handoff");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
