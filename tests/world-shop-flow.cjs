const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, snapshot, button, inspect, rest, fresh, move } = await require("./sediment-browser.cjs")();
  const eddie = page.locator('[data-battle-actor="eddie"] .unit-status');
  const ready = () => page.waitForFunction(() => activeBattle?.scene && state.active);
  const leave = async () => {
    await page.click("#escapeBattleButton");
    await page.waitForSelector("#mapScreen:not(.hidden)");
  };
  async function open() {
    await eddie.click();
    if (!await button("交易").isVisible()) {
      await button("你在这里做什么？").click();
      await button(/返回$/).click();
    }
    await button("交易").click();
  }
  async function start(inventory = {}) {
    await fresh();
    await page.evaluate((items) => {
      for (const [id, amount] of Object.entries(items)) addItem(id, amount);
    }, inventory);
    await move("eddie");
    await button("继续").click();
    await ready();
    await open();
  }
  async function nextDay() {
    await close();
    await leave();
    await rest();
    await inspect();
    await ready();
    await open();
  }
  const select = (id) => page.locator(`[data-shop-offer="${id}"]`).click();
  const buy = () => page.click("#shopExchangeButton");
  const close = () => page.click("#closeShopButton");
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await start();
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    assert.equal(await page.locator("#shopExchangeButton").isDisabled(), true);
    assert.match(await page.locator("#shopExchangeButton").innerText(), /新鲜血肉不足/);
    const empty = await snapshot();
    assert.equal(await page.evaluate(() => exchangeShopOffer("eddie", "daily_equipment").ok), false);
    assert.deepEqual(await snapshot(), empty);
    await page.keyboard.press("l"); await page.keyboard.press("i"); await page.keyboard.press("e");
    assert.deepEqual(await snapshot(), empty);
    assert.equal(await page.locator("#characterPanel").isVisible(), false);
    await page.keyboard.press("Shift+Tab");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.shopOffer), "work_cover");
    await page.keyboard.press("Escape"); assert.equal(await page.locator("#shopPanel").isVisible(), false);
    console.log("PASS camp scene dialogue entry, insufficient resources, modal hotkeys, keyboard focus and Escape");

    await start({ freshFlesh: 2, mistWrapMaterial: 2 });
    const before = await snapshot();
    await buy();
    let state = await snapshot();
    assert.equal(state.inventory.longSword, 1); assert.equal(state.inventory.freshFlesh, 1);
    assert.equal(state.flags.eddieTradeDone, true);
    assert.equal(state.day, before.day); assert.equal(state.stamina, before.stamina); assert.deepEqual(state.deck, before.deck);
    assert.match(await page.locator("#shopFeedback").innerText(), /长剑已放入背包/);
    assert.equal(await page.evaluate(() => exchangeShopOffer("eddie", "daily_equipment").ok), false);
    assert.deepEqual(await snapshot(), state);
    await select("mist_wrap"); await buy();
    state = await snapshot(); assert.equal(state.inventory.eddieMistWrap, 1); assert.equal(state.flags.materialUse, "wrap");
    await select("work_cover"); await buy();
    state = await snapshot(); assert.equal(state.inventory.mistWrapMaterial, undefined);
    assert.equal(state.flags.eddieWorkProtected, true); assert.equal(state.flags.materialUse, "both");
    await close();
    await eddie.click();
    await button("怎样能离开这个鬼地方？").click();
    assert.match(await page.locator("#worldModalBody").innerText(), /教堂/);
    await button(/返回$/).click();
    await button("交易").click();
    assert.equal(await page.locator("#shopPanel").isVisible(), true);
    assert.equal(await page.locator("#shopExchangeButton").isDisabled(), true);
    await nextDay();
    assert.equal(await page.locator("#shopOfferName").innerText(), "井盖盾");
    assert.equal(await page.locator("#shopExchangeButton").innerText(), "本局已兑换");
    await select("mist_wrap"); assert.equal(await page.locator("#shopExchangeButton").isDisabled(), true);
    await close();
    await leave();
    await page.click("#characterButton");
    await page.locator('[data-equip-item="longSword"][data-equip-slot="leftHand"]').click();
    await page.locator('[data-equip-item="eddieMistWrap"]').click();
    assert.equal((await snapshot()).equipment.leftHand, "longSword");
    assert.equal((await snapshot()).equipment.head, "eddieMistWrap");
    await page.click("#closeCharacterButton");
    console.log("PASS independent settlement, no double spend, crafted goods/equipment, service consequences, dialogue entry and rest limits");

    await start({ freshFlesh: 1, mistWrapMaterial: 1 });
    await page.evaluate(() => removeItem("freshFlesh"));
    await buy(); assert.match(await page.locator("#shopFeedback").innerText(), /不足/);
    assert.equal((await snapshot()).inventory.longSword, undefined);
    await select("work_cover"); await buy();
    assert.equal((await snapshot()).flags.materialUse, "work");
    await select("mist_wrap"); assert.equal(await page.locator("#shopExchangeButton").isDisabled(), true);
    await page.evaluate(() => { addItem("mistWrapMaterial"); renderWorldShop(); }); await buy();
    assert.equal((await snapshot()).flags.materialUse, "both");
    await nextDay();
    await page.evaluate(() => { addItem("freshFlesh"); renderWorldShop(); }); await buy();
    assert.equal((await snapshot()).inventory.shield, 1);
    console.log("PASS stale resource revalidation, shared material consumption and unspent Day 2 stock");

    await close();
    await eddie.click();
    assert.equal(await button(/鲜肉换当日装备|试制整套防护|留一片罩布/).count(), 0);
    await button("交易").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await select("mist_wrap");
    const bounds = await page.locator(".shop-card").boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
    assert.equal(await page.locator(".shop-card").evaluate((el) => el.scrollWidth <= el.clientWidth), true);
    await close();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => { void runNpcAction("eddie", "fight_eddie"); });
    await page.waitForFunction(() => actorById("eddie").stance === "hostile");
    assert.equal(await page.locator("#escapeBattleButton").isDisabled(), true);
    await page.evaluate(() => {
      damageEnemy(1000, false, { fromAttack: true }, actorById("eddie"));
      checkpointScene();
      renderAll();
    });
    assert.equal(await page.evaluate(() => openWorldShop("eddie")), false);
    await leave();
    await inspect();
    await ready();
    assert.equal(await eddie.count(), 0);
    await fresh(); assert.equal(await page.locator("#shopPanel").isVisible(), false);
    assert.equal((await snapshot()).flags.eddieTradeDone, undefined);
    assert.deepEqual(errors, []);
    console.log("PASS current NPC shop entry, shop layout, scene combat, dead merchant and new-run reset");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
