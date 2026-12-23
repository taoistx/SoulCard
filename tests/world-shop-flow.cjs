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
  async function selectItems(label, count) {
    const button = page.getByRole("button", { name: label, exact: true });
    for (let i = 0; i < count; i++) await button.click();
  }
  const give = (name, count = 1) => selectItems("增加交出" + name, count);
  const take = (name, count = 1) => selectItems("增加换得" + name, count);
  const offer = (id) => page.locator(`#shopOffers [data-shop-item="${id}"]`);
  const buy = () => page.click("#shopExchangeButton");
  const close = () => page.click("#closeShopButton");
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await start();
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    assert.equal(await page.locator("#shopExchangeButton").isDisabled(), true);
    assert.match(await page.locator("#shopInventory").innerText(), /没有可交换/);
    await take("长剑");
    assert.match(await page.locator("#shopDifference").innerText(), /还差 5 份日常物品/);
    const empty = await snapshot();
    assert.match(await page.evaluate(() => exchangeShopTrade()), /还差/);
    assert.deepEqual(await snapshot(), empty);
    await page.keyboard.press("l"); await page.keyboard.press("i"); await page.keyboard.press("e");
    assert.deepEqual(await snapshot(), empty);
    assert.equal(await page.locator("#characterPanel").isVisible(), false);
    await page.locator("#closeShopButton").focus();
    await page.keyboard.press("Shift+Tab");
    assert.equal(await page.evaluate(() => document.activeElement.id), "shopClearButton");
    await page.keyboard.press("Escape"); assert.equal(await page.locator("#shopPanel").isVisible(), false);
    console.log("PASS camp scene dialogue entry, insufficient resources, modal hotkeys, keyboard focus and Escape");

    await start({ freshFlesh: 2, dailyGoods: 6 });
    const before = await snapshot();
    await give("新鲜血肉"); await take("长剑");
    await buy();
    let state = await snapshot();
    assert.equal(state.inventory.longSword, 1); assert.equal(state.inventory.freshFlesh, 1);
    assert.equal(state.flags.eddieTradeDone, true);
    assert.equal(state.day, before.day); assert.equal(state.stamina, before.stamina); assert.deepEqual(state.deck, before.deck);
    assert.match(await page.locator("#shopFeedback").innerText(), /换得 长剑/);
    assert.equal(await offer("daily_equipment").locator("[data-step='1']").isDisabled(), true);
    assert.match(await page.evaluate(() => exchangeShopTrade()), /请选择/);
    assert.deepEqual(await snapshot(), state);
    await give("日常物品", 3); await take("粗糙鸟嘴防护"); await buy();
    state = await snapshot(); assert.equal(state.inventory.eddieMistWrap, 1); assert.equal(state.flags.materialUse, "wrap");
    await give("日常物品", 3); await take("作业位罩膜"); await buy();
    state = await snapshot(); assert.equal(state.inventory.dailyGoods, undefined);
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
    assert.match(await offer("daily_equipment").innerText(), /井盖盾.*本局已兑换/s);
    assert.equal(await offer("mist_wrap").locator("[data-step='1']").isDisabled(), true);
    await close();
    await leave();
    await page.click("#characterButton");
    await page.locator('[data-equip-item="longSword"][data-equip-slot="leftHand"]').click();
    await page.locator('[data-equip-item="eddieMistWrap"]').click();
    assert.equal((await snapshot()).equipment.leftHand, "longSword");
    assert.equal((await snapshot()).equipment.head, "eddieMistWrap");
    await page.click("#closeCharacterButton");
    console.log("PASS independent settlement, no double spend, crafted goods/equipment, service consequences, dialogue entry and rest limits");

    await start({ freshFlesh: 1, dailyGoods: 3 });
    await give("新鲜血肉"); await take("长剑");
    await page.evaluate(() => removeItem("freshFlesh"));
    await buy(); assert.match(await page.locator("#shopFeedback").innerText(), /不足/);
    assert.equal((await snapshot()).inventory.longSword, undefined);
    await page.click("#shopClearButton");
    await give("日常物品", 3); await take("作业位罩膜"); await buy();
    assert.equal((await snapshot()).flags.materialUse, "work");
    await take("粗糙鸟嘴防护"); assert.equal(await page.locator("#shopExchangeButton").isDisabled(), true);
    await page.evaluate(() => { addItem("dailyGoods", 3); renderWorldShop(); });
    await give("日常物品", 3); await buy();
    assert.equal((await snapshot()).flags.materialUse, "both");
    await nextDay();
    await page.evaluate(() => { addItem("freshFlesh"); renderWorldShop(); });
    await give("新鲜血肉"); await take("井盖盾"); await buy();
    assert.equal((await snapshot()).inventory.shield, 1);
    console.log("PASS stale resource revalidation, shared material consumption and unspent Day 2 stock");

    await close();
    await start({ freshFlesh: 1, alkaliSalt: 3, dailyGoods: 2, rottenFlesh: 1 });
    assert.doesNotMatch(await page.locator("#shopInventory").innerText(), /腐败血肉/);
    await give("日常物品"); await give("日常物品");
    await page.getByRole("button", { name: "减少交出日常物品" }).click();
    await give("新鲜血肉"); await give("碱盐", 3);
    await take("长剑"); await take("粗糙鸟嘴防护");
    assert.match(await page.locator("#shopGiveValue").innerText(), /总值 9/);
    assert.match(await page.locator("#shopTakeValue").innerText(), /总值 8/);
    assert.match(await page.locator("#shopDifference").innerText(), /多付.*1 份日常物品.*不找零/);
    await buy();
    assert.deepEqual((await snapshot()).inventory, { dailyGoods: 1, rottenFlesh: 1, longSword: 1, eddieMistWrap: 1 });
    await give("长剑"); await take("碱盐", 3); await take("日常物品", 2);
    assert.match(await page.locator("#shopDifference").innerText(), /双方等值/);
    await buy();
    assert.deepEqual((await snapshot()).inventory, { dailyGoods: 3, alkaliSalt: 3, rottenFlesh: 1, eddieMistWrap: 1 });
    await give("日常物品"); await take("新鲜血肉");
    await close();
    console.log("PASS manual mixed barter, explicit overpayment, no change and manual stock exchange");
    await eddie.click();
    assert.equal(await button(/鲜肉换当日装备|试制整套防护|留一片罩布/).count(), 0);
    await button("交易").click();
    assert.match(await page.locator("#shopGiveValue").innerText(), /总值 0/);
    assert.match(await page.locator("#shopTakeValue").innerText(), /总值 0/);
    assert.match(await offer("dailyGoods").innerText(), /可选 9 件/);
    const bounds = await page.locator(".shop-card").boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 1280 && bounds.y >= 0 && bounds.y + bounds.height <= 720);
    assert.equal(await page.locator(".shop-card").evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), true);
    await page.setViewportSize({ width: 390, height: 844 });
    const narrow = await page.locator(".shop-card").boundingBox();
    assert.ok(narrow.x >= 0 && narrow.x + narrow.width <= 390);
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
