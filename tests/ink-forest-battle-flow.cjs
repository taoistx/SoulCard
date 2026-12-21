const assert = require("node:assert/strict");

(async () => {
  const { browser, page, fresh, move, button, errors, finishBattle } = await require("./sediment-browser.cjs")();
  const ground = () => page.evaluate(() => battleStage.groundPoint(640, 340));
  const eddie = () => page.evaluate(() => battleStage.participantPoint(actorById("eddie")));
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await fresh();
    await move("eddie");
    if (await button("继续").isVisible()) await button("继续").click();
    await page.waitForFunction(() => activeBattle?.scene && state.active && !!battleStage);
    const home = await ground();
    const center = await eddie();
    const label = page.locator('[data-battle-actor="eddie"] .unit-status');
    const initial = await label.boundingBox();
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await page.mouse.move(center.x + 90, center.y, { steps: 5 });
    await page.mouse.up();
    assert.ok((await ground()).x < home.x - .5);
    assert.ok((await label.boundingBox()).x > initial.x + 40);
    assert.equal(await page.locator("#worldModal").isVisible(), false, "drag must not talk to Eddie");
    await page.mouse.wheel(0, -180);
    await page.waitForFunction(z => battleStage.groundPoint(640, 340).z < z - .2, home.z);
    const target = await eddie();
    await page.mouse.click(target.x, target.y);
    await button("你是谁？").click();
    await button(/返回$/).click();
    await button(/离开$/).click();
    await page.keyboard.press("r");
    assert.deepEqual(await ground(), home);
    await page.click("#escapeBattleButton");
    await page.waitForSelector("#mapScreen:not(.hidden)");
    assert.equal(await page.locator("#battleStage canvas").count(), 0);

    await page.evaluate(() => {
      BattleBridge.startBattle("dungling", { cardInstances: Array(10).fill("quick") });
    });
    await page.waitForFunction(() => state.active && !!battleStage);
    // 在空地滚轮拉远，避开屏幕中央的敌人意图标签。
    await page.mouse.move(360, 360);
    await page.mouse.wheel(0, 350);
    await page.waitForFunction(z => battleStage.groundPoint(640, 340).z > z + .5, home.z);
    await page.mouse.move(640, 360);
    await page.waitForFunction(() => battleStage.groundPoint(640, 340).x === 0);
    const far = await ground();
    const card = page.locator('#hand [data-card-art="quick"]').first();
    const enemyPoint = () => page.evaluate(() => battleStage.getEnemyScreenPoint());
    const waitForReturn = () => page.waitForFunction(({ x, z }) => {
      const point = battleStage.groundPoint(640, 340);
      return point.x === x && point.z === z;
    }, far);
    const before = await enemyPoint();
    const timeline = page.locator("#battleTimeline");
    const initialHud = await timeline.boundingBox();
    await page.mouse.move(1100, 120, { steps: 4 });
    await page.waitForFunction(({ x, y }) => {
      const point = battleStage.getEnemyScreenPoint();
      return point.x < x - 12 && point.y > y + 6;
    }, before);
    assert.ok(await page.evaluate(() => !dragState), "mouse movement alone turns the camera");
    assert.deepEqual(await timeline.boundingBox(), initialHud, "the HUD stays fixed");
    await page.mouse.move(150, 490, { steps: 5 });
    await page.waitForFunction(({ x, y }) => {
      const point = battleStage.getEnemyScreenPoint();
      return point.x > x + 12 && point.y < y - 3;
    }, before);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await waitForReturn();

    await page.emulateMedia({ reducedMotion: "reduce" });
    await card.hover();
    await page.mouse.wheel(0, -140);
    await page.mouse.down();
    await page.mouse.move(1100, 120, { steps: 4 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await ground(), far, "reduced motion disables the head turn");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await card.hover();
    await page.mouse.down();
    await page.mouse.move(before.x, before.y, { steps: 8 });
    await page.waitForFunction(y => battleStage.getEnemyScreenPoint().y > y + 4, before.y);
    assert.ok(await page.evaluate(() => dragState?.valid && dragState.targetId === state.enemy.id));
    const hp = await page.evaluate(() => state.enemy.hp);
    await page.mouse.up();
    await page.waitForFunction(hp => state.enemy.hp < hp && !processingActions, hp);
    assert.ok((await enemyPoint()).y > before.y + 4, "releasing a card keeps the mouse focus");
    await page.mouse.move(640, 360);
    await waitForReturn();
    assert.deepEqual(await ground(), far, "playing a card preserves the manual camera position");
    await finishBattle("Escape");

    // Overlap the two portraits at a fixed camera angle. Both are legal targets,
    // so dropping on empty ground cannot auto-play the card.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => {
      BattleBridge.startBattle("dungling", {
        cardInstances: ["quick"],
        encounter: {
          participants: [{ id: "lucy", name: "露西", hp: 24, maxHp: 24, intents: [], position: { x: 4.3, z: -4.8 } }],
          attackCycle: { skillId: "dungling_funeral_chime", first: 9, interval: 4 },
        },
      });
    });
    await page.waitForFunction(() => state.active && !!battleStage);
    const enemy = await enemyPoint();
    const corner = { x: enemy.x + 65, y: enemy.y - 47 };
    const overlap = { x: enemy.x - 64, y: enemy.y + 32 };
    assert.equal(await page.evaluate(({ x, y }) => battleStage.pickActor(x, y), corner), null,
      "ordinary clicks pass through transparent corners");
    assert.equal(await page.evaluate(({ x, y }) => battleStage.pickActor(x, y), overlap), "lucy");
    await card.hover();
    await page.mouse.down();
    await page.mouse.move(640, 260);
    assert.equal(await page.evaluate(() => dragState.valid), false);
    await page.mouse.move(enemy.x - 105, enemy.y + 20);
    assert.equal(await page.evaluate(() => dragState.targetId), "lucy", "the participant's transparent margin accepts cards");
    await page.mouse.move(overlap.x, overlap.y);
    assert.equal(await page.evaluate(() => dragState.targetId), "lucy", "the visible unit wins over a transparent foreground");
    await page.mouse.move(corner.x, corner.y);
    assert.equal(await page.evaluate(() => dragState.valid && dragState.targetId), "dungling");
    assert.equal(await page.locator('[data-battle-actor="dungling"].drop-active').count(), 1);
    const beforeDrop = await page.evaluate(() => state.enemy.hp);
    await page.mouse.up();
    await page.waitForFunction(() => !processingActions);
    assert.ok(await page.evaluate((hp) => state.enemy.hp < hp && actorById("lucy").hp === 24, beforeDrop));
    assert.equal(await page.evaluate(() => state.outlineKey), null, "release restores pixel-based hover");
    assert.deepEqual(errors, []);
    console.log("Mouse look, camera controls, NPC interaction, card targeting and exit passed.");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
