const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, fresh, snapshot, move, button, rest } = await require("./sediment-browser.cjs")();
  const actor = (id) => page.locator(`[data-battle-actor="${id}"] .unit-status`);
  const modal = page.locator("#worldModal");
  const body = page.locator("#worldModalBody");
  const close = () => button(/离开.*回到现场/).click();
  const ready = (id) => page.waitForFunction((id) => activeBattle?.scene && state.active &&
    world.currentNodeId === id && !processingActions, id);

  async function leaveScene() {
    await page.locator("#escapeBattleButton").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
  }

  async function start(cards, flammable = 0) {
    await fresh();
    await page.evaluate(({ cards, flammable }) => {
      world.deck = cards.map((cardId, index) => ({ instanceId: `objectTest_${index}`, cardId, fatigue: 0 }));
      world.inventory.flammable = flammable;
    }, { cards, flammable });
    await move("eddie");
    if (await button("继续").isVisible()) await button("继续").click();
    await ready("eddie");
    await actor("eddie").click();
    assert.match(await page.locator("#worldModalTitle").innerText(), /艾迪/);
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });
    await leaveScene();
    await move("rockySlope");
    await button("继续").click();
    await ready("rockySlope");
  }

  async function reenter() {
    await page.keyboard.press("e");
    await ready("rockySlope");
  }

  async function play(cardId, targetId) {
    const drawer = page.locator("#toggleBattleHud");
    if (await drawer.getAttribute("aria-expanded") !== "true") await drawer.click();
    await page.locator(`#hand [data-card-art="${cardId}"]`).first().click();
    const target = targetId === "player" ? page.locator('.player-marker[data-battle-actor="player"]') : actor(targetId);
    await target.click();
    await ready("rockySlope");
  }

  function actorHp(id) {
    return page.evaluate((id) => actorById(id).hp, id);
  }

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await start(["focus", "quick", "quick", "heavy"]);
    for (const [id, hp] of [["thickFungus", 24], ["whiteFungus", 2]]) {
      assert.equal(await actorHp(id), hp);
      assert.match(await actor(id).getAttribute("aria-label"), /中立.*物件/);
      assert.equal(await actor(id).locator(".unit-hp").count(), 0);
      assert.equal(await page.locator(`[data-battle-actor="${id}"] .overhead-intent`).count(), 0);
    }
    const spriteHit = await page.evaluate(() => {
      const field = document.querySelector("#battleStage").getBoundingClientRect();
      const point = battleStage.participantPoint(actorById("thickFungus"));
      return { x: field.x + point.x, y: field.y + point.y };
    });
    await page.mouse.click(spriteHit.x, spriteHit.y);
    await modal.waitFor({ state: "visible" });
    assert.match(await body.innerText(), /裂纹间.*金属色泽/);
    await close();

    await play("quick", "thickFungus");
    assert.equal(await actorHp("thickFungus"), 24);
    assert.match(await actor("thickFungus").getAttribute("aria-label"), /中立/);
    await play("focus", "thickFungus");
    assert.match(await body.innerText(), /十分坚硬/);
    await close();
    await play("heavy", "thickFungus");
    assert.match(await body.innerText(), /获得装备：锈剑 ×1/);
    assert.equal((await snapshot()).inventory.rustySword, 2);
    assert.equal(await actor("thickFungus").count(), 0);
    await close();

    await actor("whiteFungus").click();
    assert.match(await body.innerText(), /碎石缝隙/);
    await button(/采集/).click();
    assert.match(await body.innerText(), /白绒菌 ×2/);
    await close();
    await leaveScene();
    await reenter();
    assert.equal(await actor("thickFungus").count(), 0);
    await actor("whiteFungus").click();
    assert.match(await body.innerText(), /今天已经采集过/);
    assert.equal(await button(/采集/).count(), 0);
    await close();
    assert.equal((await snapshot()).inventory.whiteFuzzFungus, 2);

    await leaveScene();
    await rest();
    await reenter();
    await actor("whiteFungus").click();
    await button(/采集/).click();
    await close();
    assert.equal((await snapshot()).inventory.whiteFuzzFungus, 4);
    await play("quick", "whiteFungus");
    assert.match(await body.innerText(), /菌毯的根部.*\n+获得道具：白绒菌 ×1/);
    await close();
    await leaveScene();
    await rest();
    await reenter();
    assert.equal(await actor("whiteFungus").count(), 0);
    const progress = await snapshot();
    assert.equal(progress.inventory.whiteFuzzFungus, 5);
    assert.equal(progress.inventory.rustySword, 2);
    assert.equal(progress.battlesWon, 0);
    await leaveScene();

    for (const [harvestDays, drop] of [[0, 5], [1, 3], [3, 0]]) {
      await start(["quick"]);
      for (let day = 0; day < harvestDays; day++) {
        if (day > 0) {
          await leaveScene();
          await rest();
          await reenter();
        }
        await actor("whiteFungus").click();
        await button(/采集/).click();
        await close();
      }
      const collected = harvestDays * 2;
      assert.equal((await snapshot()).inventory.whiteFuzzFungus || 0, collected);
      await play("quick", "whiteFungus");
      assert.ok((await body.innerText()).includes(drop ? `获得道具：白绒菌 ×${drop}` : "没有剩余白绒菌。"));
      assert.equal((await snapshot()).inventory.whiteFuzzFungus, collected + drop);
      await close();
      await leaveScene();
    }

    for (const target of ["thickFungus", "player"]) {
      await start(["makeFire", "quick"], 1);
      await play("makeFire", target);
      if (target === "player") {
        assert.equal(await actorHp("thickFungus"), 24);
        await play("quick", "thickFungus");
      }
      assert.match(await body.innerText(), /获得装备：锈剑 ×1/);
      assert.equal((await snapshot()).inventory.flammable, undefined);
      assert.equal(await actor("thickFungus").count(), 0);
      await close();
      await leaveScene();
    }
    const origin = process.env.DUNGEON_URL || "http://127.0.0.1:8765";
    await page.goto(new URL("/battle-scene-editor/index.html", origin).href);
    await page.getByRole("button", { name: "土石坡 · 菌株", exact: true }).click();
    await page.getByRole("button", { name: "白色条株 · 物件", exact: true }).click();
    assert.equal(await page.getByLabel("物件类型").inputValue(), "whiteFungus");
    await page.getByRole("button", { name: "添加物件", exact: true }).click();
    await page.getByLabel("物件类型").selectOption("whiteFungus");
    assert.equal(await page.getByRole("button", { name: "白色条株 · 物件", exact: true }).count(), 2);

    assert.deepEqual(errors, []);
    console.log("PASS rocky slope scene, neutral objects, sprite clicks, focus, hardness, fire, one-time loot, daily harvest and permanent destruction");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
