const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, fresh, snapshot, move, button, rest } = await require("./sediment-browser.cjs")();
  const title = page.locator("#worldModalTitle");
  const modal = page.locator("#worldModal");
  const body = page.locator("#worldModalBody");
  const corpse = "strandedCorpse";
  const satchel = "floatingSatchel";
  const actor = (id) => page.locator(`[data-battle-actor="${id}"] .unit-status`);
  const hp = (id) => page.evaluate((id) => actorById(id).hp, id);
  const close = () => button(/离开.*回到现场/).click();
  const ready = (id) => page.waitForFunction((id) => world.currentNodeId === id && state.active && activeBattle?.scene && !processingActions, id);
  const accessoryIds = ["executionerBone", "assassinNotes", "wrappedStatue"];

  async function leave() {
    await page.locator("#escapeBattleButton").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
  }

  async function reenter() {
    await page.keyboard.press("e");
    await ready("mudflats");
  }

  async function start(cards, followRoute = false) {
    await fresh();
    await page.evaluate((cards) => {
      world.deck = cards.map((cardId, index) => ({ instanceId: `mudflat_${index}`, cardId, fatigue: 0 }));
      world.inventory.flammable = 1;
    }, cards);
    if (followRoute) {
      await move("eddie");
      if (await button("继续").isVisible()) await button("继续").click();
      await ready("eddie");
      await leave();
      await move("rockySlope");
      await button("继续").click();
      await ready("rockySlope");
      await actor("leeFissure").click();
      await button(/尝试穿过缝隙/).click();
      await button(/离开当前场景/).click();
      await page.waitForSelector("#mapScreen:not(.hidden)");
      await move("mudflats");
      await button("跳过奖励").click();
      await button("继续").click();
    } else {
      await page.evaluate(() => {
        world.currentNodeId = "mudflats";
        world.exploredNodes.add("mudflats");
        triggerNodeEvent(getCurrentNode(), { arrivalPaid: true });
      });
    }
    await ready("mudflats");
  }

  async function play(cardId, target) {
    const drawer = page.locator("#toggleBattleHud");
    if (await drawer.getAttribute("aria-expanded") !== "true") await drawer.click();
    await page.locator(`#hand [data-card-art="${cardId}"]`).first().click();
    await actor(target).click();
    await ready("mudflats");
  }

  async function claim(itemId, label, hint) {
    const inventory = (await snapshot()).inventory;
    await actor(satchel).click();
    assert.match(await body.innerText(), /行囊漂浮在离岸不远的水面上/);
    const choice = button(new RegExp(`拿取 ${label}`));
    assert.ok((await choice.innerText()).includes(hint));
    await choice.click();
    assert.match(await body.innerText(), /黑水沿着敞开的袋口灌入/);
    assert.ok((await body.innerText()).includes(`获得饰品：${label}`));
    assert.equal(await actor(satchel).count(), 0);
    const after = (await snapshot()).inventory;
    for (const id of accessoryIds) assert.equal(after[id] || 0, (inventory[id] || 0) + Number(id === itemId));
    await close();
  }

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await start(["makeFire", "cut", "cut", "heavy"], true);
    assert.equal((await snapshot()).flags.mudflatFound, true);
    assert.equal(await actor(corpse).locator(".unit-health").innerText(), "18");
    assert.equal(await actor(satchel).locator(".unit-health").innerText(), "1");
    assert.match(await actor(satchel).getAttribute("aria-label"), /不稳定/);
    await actor(corpse).click();
    assert.equal(await title.innerText(), "搁浅的尸体");
    const corpseDescription = await body.innerText();
    assert.match(corpseDescription, /头颅已被什么东西啃食掉/);
    assert.match(corpseDescription, /暴力卡.*未打碎尸体.*新鲜血肉 ×1/);
    await close();

    const freshFlesh = (await snapshot()).inventory.freshFlesh || 0;
    await play("makeFire", corpse);
    assert.equal(await modal.isVisible(), false);
    assert.ok(await hp(corpse) < 18);
    assert.equal((await snapshot()).inventory.freshFlesh || 0, freshFlesh);
    for (const cuts of [1, 2]) {
      await play("cut", corpse);
      assert.ok(await hp(corpse) > 0);
      assert.match(await body.innerText(), /从尸体身上割下部分血肉/);
      assert.equal((await snapshot()).inventory.freshFlesh, freshFlesh + cuts);
      await close();
    }
    await play("heavy", corpse);
    assert.equal(await hp(corpse), 0);
    assert.match(await body.innerText(), /尸体被打成浆糊/);
    assert.equal((await snapshot()).inventory.freshFlesh, freshFlesh + 2);
    await close();
    assert.equal(await actor(corpse).locator(".unit-health").innerText(), "已破坏");
    await actor(corpse).click();
    assert.equal(await body.innerText(), "碎肉和泥水混合在一起，已经难以辨认");
    await close();

    await claim("executionerBone", "行刑人之骨", "敌人失衡持续时间 +1 刻");
    await leave();
    await rest();
    await reenter();
    assert.equal(await actor(satchel).count(), 0);
    assert.equal(await actor(corpse).locator(".unit-health").innerText(), "已破坏");
    await leave();

    for (const [id, label, hint] of [
      ["assassinNotes", "刺客笔记", "敌人失衡时，补卡 CD 可衰减至 0"],
      ["wrappedStatue", "缠布雕像", "战斗开始时获得 10 点耐受"],
    ]) {
      await start(["quick"]);
      await claim(id, label, hint);
      await leave();
      await reenter();
      assert.equal(await actor(satchel).count(), 0);
      await leave();
    }

    await start(["quick", "quick"]);
    const inventory = (await snapshot()).inventory;
    await page.evaluate((id) => {
      const object = actorById(id);
      object.sceneObject = { ...object.sceneObject, hard: true };
    }, corpse);
    await play("quick", corpse);
    assert.equal(await hp(corpse), 18);
    assert.equal(await modal.isVisible(), false);
    assert.deepEqual((await snapshot()).inventory, inventory);
    await play("quick", satchel);
    assert.match(await body.innerText(), /在你的攻击下，行囊沉入到了深不见底的黑水/);
    assert.equal(await actor(satchel).count(), 0);
    assert.deepEqual((await snapshot()).inventory, inventory);
    await close();
    await leave();
    await reenter();
    assert.equal(await actor(satchel).count(), 0);

    assert.deepEqual(errors, []);
    console.log("PASS mudflats arrival, actual nonlethal violence loot, corpse persistence, three exclusive accessory choices and satchel sinking");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
