const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const cards = require("../card-catalog.js");
const setupCardId = ["timeSlice", "delay"].find((id) => cards[id]?.cost === 0 && cards[id].delay > 0);

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || "msedge", args: ["--enable-unsafe-swiftshader"] });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    context.on("weberror", (error) => errors.push(error.error().message));
    const menu = await context.newPage();
    await menu.goto(new URL("/editors.html", process.env.DUNGEON_URL || "http://127.0.0.1:8765").href);
    const [page] = await Promise.all([
      context.waitForEvent("page", { predicate: (page) => page !== menu }),
      menu.getByRole("link", { name: /卡牌测试器/ }).click(),
    ]);
    const frame = page.frameLocator("#battleHost iframe");
    const enter = page.getByRole("button", { name: "进入战斗" });
    const addCard = page.locator(".library").getByRole("button", { name: "加入起手" });
    const preset = page.getByRole("button", { name: "套用此牌预设" });
    const repeat = page.getByRole("button", { name: "重开同一局" });
    const waitReady = () => page.waitForFunction(() => !document.querySelector("#repeatBattle").disabled);
    const choose = async (id) => {
      await page.getByRole("searchbox").fill(id);
      await page.locator(`#cardList [data-card-id="${id}"]`).click();
      assert.equal(await page.locator("#testCardName").textContent(), cards[id].name);
    };
    const launch = async () => { await enter.click(); await waitReady(); };
    const play = async (id, targetId) => {
      await frame.locator(`#hand [data-card-art="${id}"]`).press("Enter");
      if (targetId) await frame.locator(`#battleActors [data-battle-actor="${targetId}"].eligible .unit-status`).click();
      const game = page.frames().find((child) => child.url().includes("card-test=1"));
      await game.waitForFunction(() => !processingActions);
    };

    await page.waitForFunction(() => !document.querySelector("#launchBattle").disabled);
    assert.equal(await page.locator("#cardList button").count(), Object.keys(cards).length);
    await page.locator('[name="windup"]').fill("7");
    await choose("heavy");
    assert.deepEqual(await page.locator("#openingHand button").allTextContents(), [cards.cut.name + " ×"]);
    await addCard.click();
    await addCard.click();
    await choose("focus");
    await addCard.click();
    const manualHand = ["cut", "heavy", "heavy", "focus"];
    assert.deepEqual(await page.locator("#openingHand button").allTextContents(), manualHand.map((id) => cards[id].name + " ×"));
    assert.equal(await page.locator('[name="windup"]').inputValue(), "7");
    await launch();
    let game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => [state.hand.map(({ cardId }) => cardId), state.enemy.intents[0].countdown]), [manualHand, 7]);
    await page.getByRole("button", { name: "返回配置", exact: true }).click();
    await page.evaluate(() => {
      while (document.querySelector("#openingHand button")) document.querySelector("#openingHand button").click();
    });
    assert.equal(await enter.isDisabled(), true);
    await addCard.click();
    assert.equal(await enter.isEnabled(), true);

    await page.getByRole("searchbox").fill("");
    assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll("#cardList button")).flatMap((button) => {
      button.click();
      document.querySelector("#usePreset").click();
      return document.querySelector("#testForm").checkValidity() ? [] : [button.dataset.cardId];
    })), []);
    await page.locator("#schoolFilter").selectOption("arcane");
    assert.equal(await page.locator("#cardList button").count(), Object.values(cards).filter((card) => card.school === "arcane").length);
    await page.locator("#schoolFilter").selectOption("");
    await choose("execute");
    await preset.click();
    await launch();
    assert.match(await frame.locator('[data-battle-actor="dungling"] .unit-status').getAttribute("aria-label"), /失衡/);
    assert.ok((await frame.locator('[data-battle-actor="dungling"] .unit-status').getAttribute("aria-label")).includes("45/78 HP"));
    await play("execute");
    await frame.locator("#endOverlay.visible").waitFor();
    assert.equal(await frame.locator('#hand [data-card-art="execute"]').count(), 1);
    await frame.locator("#restartButton").click();
    assert.match(await page.locator("#setupMessage").innerText(), /胜利/);

    await choose("painCycle");
    await preset.click();
    assert.ok(setupCardId, "The replay example needs an enabled zero-cost delay card");
    assert.equal(await page.locator("#openingHand li").count(), 3);
    await choose("cut");
    await addCard.click();
    await page.getByRole("button", { name: `移除起手牌 ${cards.cut.name}` }).click();
    await launch();
    assert.match(await frame.locator("#battleLocation").innerText(), /苦痛轮回/);
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    const firstIntents = await game.evaluate(() => structuredClone(state.enemy.intents));
    await play(setupCardId);
    await play("painCycle", "dungling");
    await play("echo");
    assert.match(await frame.locator('#hand [data-card-art="painCycle"]').getAttribute("aria-label"), /消耗 2/);
    await play("painCycle");
    assert.deepEqual(await game.evaluate(() => [state.node, state.enemy.intents[0].countdown, state.painCycles.size]), [2, 2 + 2 * cards[setupCardId].delay, 0]);
    await repeat.click();
    await waitReady();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => [state.node, state.enemy.intents[0].countdown, state.hand.map((copy) => copy.cardId)]),
      [0, 4, ["painCycle", setupCardId, "echo"]]);
    assert.deepEqual(await game.evaluate(() => state.enemy.intents), firstIntents);
    await page.getByRole("button", { name: "返回配置", exact: true }).click();

    await choose("sweep");
    await preset.click();
    await page.locator('[name="skill"]').selectOption("dung_swarm_surge");
    await page.locator('[name="windup"]').fill("1");
    await launch();
    await play("sweep");
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => [state.enemy.hp, intentOf(state.enemy, state.enemy.intents[0]).id]), [63, "dung_swarm_encircle"]);
    await page.getByRole("button", { name: "返回配置", exact: true }).click();
    assert.equal(await page.locator('[name="windup"]').inputValue(), "1");

    await choose("glimpse");
    await preset.click();
    await launch();
    await frame.locator('#hand [data-card-art="glimpse"]').press("Enter");
    await frame.getByRole("button", { name: "选择 短促刺击" }).waitFor();
    await repeat.click();
    await waitReady();
    assert.equal(await frame.locator('#hand [data-card-art="glimpse"]').count(), 1);
    await page.getByRole("button", { name: "返回配置", exact: true }).click();
    assert.equal(await page.locator("#battleHost iframe").count(), 0);
    assert.deepEqual(errors, []);
    console.log("PASS: card tester navigation, catalog, opening presets, battle effects, exact restart and teardown during card selection");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
