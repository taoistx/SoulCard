const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const cards = require("../card-catalog.js");
const setupCardId = ["timeSlice", "delay"].find((id) => cards[id]?.cost === 0 && cards[id].delay > 0);

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || "msedge", args: ["--enable-unsafe-swiftshader"] });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
    await context.addInitScript(() => {
      if (new URLSearchParams(location.search).get("card-test") !== "1") return;
      const roll = window.parent.defaultDeckTestRoll;
      if (roll !== undefined) Math.random = () => roll;
    });
    const errors = [];
    context.on("weberror", (error) => errors.push(error.error().message));
    const menu = await context.newPage();
    await menu.goto(new URL("/editors.html", process.env.DUNGEON_URL || "http://127.0.0.1:8765").href);
    const [page] = await Promise.all([
      context.waitForEvent("page", { predicate: (page) => page !== menu }),
      menu.getByRole("link", { name: /战斗测试器/ }).click(),
    ]);
    const frame = page.frameLocator("#battleHost iframe");
    const enter = page.getByRole("button", { name: "进入战斗" });
    const loadDefault = page.getByRole("checkbox", { name: "加载默认卡组" });
    const shortRefill = page.getByRole("checkbox", { name: "初始补牌 CD 为 1" });
    const refill = frame.locator("#refillButton");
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
    const cardDescription = (id) => frame.locator(`#hand [data-card-art="${id}"] .battle-card-description`).first();
    const play = async (id, targetId) => {
      await frame.locator(`#hand [data-card-art="${id}"]`).first().press("Enter");
      if (targetId) await frame.locator(`#battleActors [data-battle-actor="${targetId}"].eligible .unit-status`).click();
      const game = page.frames().find((child) => child.url().includes("card-test=1"));
      await game.waitForFunction(() => !processingActions);
    };

    await page.waitForFunction(() => !document.querySelector("#launchBattle").disabled);
    assert.equal(await loadDefault.isChecked(), true);
    assert.equal(await shortRefill.isChecked(), false);
    const defaultDeck = await page.evaluate(() => expandDeckConfig(window.PLAYER_DECK_CONFIG, CARD_LIBRARY));
    assert.equal(await page.locator("#cardList button").count(), Object.keys(cards).length);
    const hpSettings = page.locator("#startingConditions summary");
    const maxHp = page.getByRole("spinbutton", { name: "玩家最大生命" });
    const startingHp = page.getByRole("spinbutton", { name: "玩家起始生命" });
    await hpSettings.click();
    assert.equal(await maxHp.inputValue(), "66");
    assert.equal(await startingHp.inputValue(), "66");
    await maxHp.fill("120");
    await maxHp.blur();
    assert.equal(await startingHp.inputValue(), "120");
    await choose("absorbWorm");
    await preset.click();
    assert.equal(await maxHp.inputValue(), "120");
    assert.equal(await startingHp.inputValue(), "45");
    await maxHp.fill("38");
    await maxHp.blur();
    await preset.click();
    assert.equal(await startingHp.inputValue(), "38");
    await choose("cut");
    await preset.click();
    await maxHp.fill("120");
    await maxHp.blur();
    await startingHp.fill("121");
    assert.equal(await startingHp.evaluate((input) => input.validity.rangeOverflow), true);
    await startingHp.fill("74");
    await maxHp.fill("0");
    await enter.click();
    assert.equal(await page.locator("#battleHost iframe").count(), 0);
    await maxHp.fill("120");
    await hpSettings.click();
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
    assert.equal(await refill.locator("small").innerText(), "6");
    assert.equal(await frame.locator(".player-marker .unit-health").textContent(), "74/120 HP");
    assert.deepEqual(await game.evaluate(() => [state.hand.map(({ cardId }) => cardId), state.enemy.intents[0].countdown]), [manualHand, 7]);
    assert.deepEqual(await game.evaluate(() => state.deck.map(({ cardId }) => cardId).reverse()), defaultDeck);
    await page.getByRole("button", { name: "返回配置", exact: true }).click();

    const equipment = (slot) => page.locator(`#equipmentSettings select[name="${slot}"]`);
    const returnToSetup = () => page.getByRole("button", { name: "返回配置", exact: true }).click();
    await equipment("rightHand").selectOption("shield");
    await shortRefill.check();
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.equal(await refill.locator("small").innerText(), "1");
    await refill.click();
    await game.waitForFunction(() => !processingActions);
    assert.deepEqual(await game.evaluate(() => [state.node, state.player.refillCooldown]), [1, 7]);
    await repeat.click();
    await waitReady();
    assert.equal(await refill.locator("small").innerText(), "1");
    assert.equal(await frame.locator(".player-marker .unit-health").textContent(), "74/120 HP");
    await returnToSetup();
    await hpSettings.click();
    assert.equal(await maxHp.inputValue(), "120");
    await maxHp.fill("66");
    await hpSettings.click();
    await shortRefill.uncheck();
    await launch();
    assert.equal(await refill.locator("small").innerText(), "7");
    await returnToSetup();
    await equipment("feet").selectOption("assassinBoots");
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.equal(await refill.locator("small").innerText(), "1");
    await refill.click();
    await game.waitForFunction(() => !processingActions);
    assert.deepEqual(await game.evaluate(() => [state.node, state.player.refillCooldown]), [1, 7]);
    await returnToSetup();
    await equipment("brain").selectOption("assassinNotes");
    const breakRemaining = page.locator('[name="breakRemaining"]');
    if (!await breakRemaining.isVisible()) await page.locator("#startingConditions summary").click();
    await breakRemaining.fill("3");
    await launch();
    assert.equal(await refill.locator("small").innerText(), "0");
    await returnToSetup();
    await breakRemaining.fill("0");
    await equipment("brain").selectOption("");
    await equipment("feet").selectOption("");
    await equipment("rightHand").selectOption("");
    const fire = frame.locator('#battleSkills [data-skill="throwFire"]');
    const innate = frame.locator('#battleSkills [data-skill="innate"]');
    const fuel = page.locator('[name="flammable"]');
    const fuelPanel = page.locator("#startingConditions summary");
    const markedEnemy = frame.locator('#battleActors [data-battle-actor].eligible .unit-status');
    await equipment("brain").selectOption("lantern");
    if (!await fuel.isVisible()) await fuelPanel.click();
    await fuel.fill("0");
    await launch();
    assert.equal(await fire.isDisabled(), true);
    assert.equal(await fire.locator("small").innerText(), "缺硝粉");
    await returnToSetup();

    await fuel.fill("3");
    await page.locator('[name="windup"]').fill("15");
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    await game.evaluate(() => {
      activeBattle.cardTest.modifiers.innateCardId = "counterCut";
      renderBattleActions();
    });
    const { layout, firstTop, timelineTop } = await fire.evaluate((button) => {
      const panel = button.parentElement;
      const firstTop = button.getBoundingClientRect().top;
      const timelineTop = document.querySelector("#battleTimeline").getBoundingClientRect().top;
      const extra = Array.from({ length: 3 }, () => panel.appendChild(button.cloneNode(true)));
      try {
        const layout = [...panel.children].map((skill) => {
          const { x, y, width, height } = skill.getBoundingClientRect();
          return { x, y, width, height, shape: getComputedStyle(skill).clipPath };
        });
        return { layout, firstTop, timelineTop };
      } finally {
        extra.forEach((skill) => skill.remove());
      }
    });
    const [left, right] = layout;
    const step = left.y - right.y;
    assert.ok(left.x < 100 && right.x > left.x && step > 0 && step < left.height);
    assert.equal(left.y, firstTop);
    assert.ok(Math.abs(timelineTop - (left.y + left.height) - 12) < 1);
    for (const [index, skill] of layout.entries()) {
      assert.equal(skill.x, index % 2 === 0 ? left.x : right.x);
      assert.ok(Math.abs(left.y - skill.y - index * step) < 1);
      assert.equal(skill.width, skill.height);
      assert.match(skill.shape, /^polygon\(50% 0(?:px|%), 100% 50%, 50% 100%, 0(?:px|%) 50%\)$/);
    }
    const hpBeforeFire = await game.evaluate(() => state.enemy.hp);
    const stage = frame.locator("#battleStage canvas").first();
    const cursor = (locator) => locator.evaluate((element) => getComputedStyle(element).cursor);
    const normalCursor = await cursor(stage);
    const aimCursor = /^url\("data:image\/svg\+xml,.*"\) 16 16, crosshair$/;
    for (const cancel of [
      () => frame.locator("#cancelTarget").click(),
      () => fire.click(),
      () => page.keyboard.press("Escape"),
      () => markedEnemy.click({ button: "right" }),
      () => stage.click({ position: { x: 10, y: 100 } }),
    ]) {
      await fire.press("Space");
      assert.match(await cursor(stage), aimCursor);
      assert.equal(await cursor(markedEnemy), await cursor(stage));
      assert.equal(await cursor(frame.locator(".player-marker")), "not-allowed");
      await cancel();
      assert.equal(await cursor(stage), normalCursor);
      assert.equal(await fire.getAttribute("aria-pressed"), "false");
      assert.equal(await fire.isEnabled(), true);
      assert.equal(await markedEnemy.count(), 0);
      assert.deepEqual(await game.evaluate(() => [state.node, state.enemy.hp, activeBattle.items.flammable, activeBattle.itemsUsed]),
        [0, hpBeforeFire, 3, {}]);
    }
    await fire.click();
    await markedEnemy.click();
    await game.waitForFunction(() => !processingActions);
    assert.deepEqual(await game.evaluate(() => [state.node, state.enemy.hp, state.enemy.ignition, activeBattle.items.flammable, activeBattle.itemsUsed.flammable]),
      [0, hpBeforeFire - 5, 1, 2, 1]);
    assert.equal(await fire.locator("small").innerText(), "CD 8");
    assert.equal(await innate.isEnabled(), true);

    const hpBefore = await game.evaluate(() => state.enemy.hp);
    await innate.click();
    assert.match(await cursor(markedEnemy), aimCursor);
    await markedEnemy.click();
    await game.waitForFunction(() => !processingActions);
    assert.equal(await cursor(stage), normalCursor);
    assert.deepEqual(await game.evaluate(() => [state.node, state.enemy.hp]), [0, hpBefore - cards.counterCut.damage]);
    assert.equal(await fire.locator("small").innerText(), "CD 8");
    assert.equal(await innate.locator("small").innerText(), "CD 5");
    const advance = (count) => game.evaluate(async (count) => {
      for (let tick = 0; tick < count; tick++) await advanceNode();
      renderBattleActions();
    }, count);
    await advance(5);
    assert.equal(await innate.isEnabled(), true);
    assert.equal(await fire.locator("small").innerText(), "CD 3");
    await advance(2);
    assert.equal(await fire.locator("small").innerText(), "CD 1");
    await advance(1);
    assert.equal(await fire.isEnabled(), true);
    assert.equal(await fire.getAttribute("data-cooling"), null);
    await fire.click();
    await markedEnemy.click();
    await game.waitForFunction(() => !processingActions);
    assert.deepEqual(await game.evaluate(() => [state.node, activeBattle.items.flammable, activeBattle.itemsUsed.flammable]), [8, 1, 2]);
    await frame.locator("#battleItems").click();
    await frame.locator('[data-battle-item="flammable"]').click();
    await frame.locator(".player-marker.eligible").click();
    await game.waitForFunction(() => !processingActions);
    assert.deepEqual(await game.evaluate(() => [state.node, activeBattle.items.flammable, state.player.itemEffects.flammable]), [9, 0, 19]);
    assert.equal(await fire.locator("small").innerText(), "CD 7");
    await returnToSetup();
    await equipment("brain").selectOption("");
    await fuel.fill("0");
    await fuelPanel.click();
    await page.locator('[name="windup"]').fill("7");
    console.log("PASS: lantern selection, target cancellation, instant fire damage and ignition, and independent 8- and 5-tick cooldowns");

    await loadDefault.uncheck();
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => state.hand.map(({ cardId }) => cardId)), manualHand);
    assert.equal(await game.evaluate(() => state.deck.length), 0);
    assert.match(await cardDescription("cut").innerText(), /造成 2 点伤害/);
    await repeat.click();
    await waitReady();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.equal(await game.evaluate(() => state.deck.length), 0);
    await returnToSetup();
    assert.equal(await loadDefault.isChecked(), false);
    await loadDefault.check();

    await equipment("leftHand").selectOption("dagger");
    await launch();
    assert.match(await cardDescription("cut").innerText(), /造成 4 点伤害/);
    assert.match(await cardDescription("heavy").innerText(), /造成 36 点伤害/);
    await returnToSetup();

    await page.getByRole("combobox", { name: "左手", exact: true }).selectOption("warHammer");
    assert.equal(await equipment("rightHand").inputValue(), "warHammer");
    await equipment("rightHand").selectOption("");
    assert.equal(await equipment("leftHand").inputValue(), "");
    await equipment("rightHand").selectOption("warHammer");
    assert.equal(await equipment("leftHand").inputValue(), "warHammer");
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => [getCombatModifiers().attackBonus, getEffectiveCardCost(getBattleCard(state.hand[0]))]), [5, 2]);
    assert.match(await cardDescription("cut").innerText(), /造成 7 点伤害/);
    await returnToSetup();

    await equipment("rightHand").selectOption("shield");
    assert.equal(await equipment("leftHand").inputValue(), "");
    await equipment("leftHand").selectOption("longSword");
    await equipment("body").selectOption("protectiveSuit");
    await equipment("head").selectOption("simpleHelmet");
    await equipment("brain").selectOption("storagePouch");
    await equipment("eye").selectOption("luckyFeather");
    await equipment("heart").selectOption("executionerBone");
    await equipment("feet").selectOption("agileBoots");
    assert.match(await page.locator("#equipmentEffects").innerText(), /暴力卡伤害 \+2/);
    const equippedOpening = async () => {
      const child = page.frames().find((candidate) => candidate.url().includes("card-test=1"));
      return child.evaluate(() => ({
        hand: state.hand.map(({ cardId }) => cardId),
        protection: state.player.protection,
        stats: [getCombatModifiers().attackBonus, getCombatModifiers().refillArmor, getCombatModifiers().refillCooldown,
          getCombatModifiers().refillDraw, getCombatModifiers().breakDuration],
      }));
    };
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    const opening = {
      hand: [...manualHand, ...defaultDeck.slice(0, 2), "shieldGuard"],
      protection: 2,
      stats: [2, 3, 0, 1, 1],
    };
    assert.deepEqual(await equippedOpening(), opening);
    assert.match(await cardDescription("cut").innerText(), /造成 4 点伤害/);
    const beforeCut = await game.evaluate(() => state.enemy.hp);
    await play("cut");
    assert.equal(await game.evaluate(() => state.enemy.hp), beforeCut - 4);
    await repeat.click();
    await waitReady();
    assert.deepEqual(await equippedOpening(), opening);
    await returnToSetup();
    assert.equal(await equipment("leftHand").inputValue(), "longSword");
    for (const slot of ["leftHand", "rightHand", "body", "head", "feet", "brain", "eye", "heart"]) {
      await equipment(slot).selectOption("");
    }

    await page.evaluate(() => {
      while (document.querySelector("#openingHand button")) document.querySelector("#openingHand button").click();
      window.defaultDeckTestRoll = 0;
    });
    assert.equal(await enter.isEnabled(), true);
    await launch();
    const readDrawOrder = () => page.frames().find((child) => child.url().includes("card-test=1"))
      .evaluate(() => [
        ...state.hand.map(({ cardId }) => cardId),
        ...state.deck.map(({ cardId }) => cardId).reverse(),
      ]);
    const firstDrawOrder = await readDrawOrder();
    assert.deepEqual(firstDrawOrder.slice().sort(), defaultDeck.slice().sort());
    assert.notDeepEqual(firstDrawOrder, defaultDeck);
    await page.evaluate(() => { window.defaultDeckTestRoll = 0.99; });
    await repeat.click();
    await waitReady();
    const secondDrawOrder = await readDrawOrder();
    assert.deepEqual(secondDrawOrder.slice().sort(), defaultDeck.slice().sort());
    assert.notDeepEqual(secondDrawOrder, firstDrawOrder);
    await page.evaluate(() => { delete window.defaultDeckTestRoll; });
    await returnToSetup();
    await loadDefault.uncheck();
    assert.equal(await enter.isDisabled(), true);
    await addCard.click();
    assert.equal(await enter.isEnabled(), true);
    await loadDefault.check();

    await choose("focus");
    await preset.click();
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    await frame.locator('#hand [data-card-art="focus"]').press("Enter");
    assert.equal(await frame.locator('#battleActors [data-battle-actor="dungling"].eligible').count(), 1);
    assert.equal(await game.evaluate(() => state.node), 0);
    await frame.locator('#battleActors [data-battle-actor="dungling"].eligible .unit-status').click();
    await game.waitForFunction(() => !processingActions);
    const observedUnit = frame.locator('#battleActors [data-battle-actor="dungling"] .unit-status');
    assert.match(await observedUnit.getAttribute("aria-label"), /被观察 2/);
    let observedHp = await game.evaluate(() => state.enemy.hp);
    for (const [damage, remainingStacks] of [[9, 1], [9, 0], [6, 0]]) {
      assert.equal(await game.evaluate(() => getPreviewCardDamage(CARD_LIBRARY.quick)), damage);
      await play("quick");
      observedHp -= damage;
      assert.deepEqual(await game.evaluate(() => [state.enemy.hp, state.enemy.observation]), [observedHp, remainingStacks]);
    }
    assert.doesNotMatch(await observedUnit.getAttribute("aria-label"), /被观察/);
    await page.getByRole("button", { name: "返回配置", exact: true }).click();

    await page.getByRole("searchbox").fill("");
    assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll("#cardList button")).flatMap((button) => {
      button.click();
      document.querySelector("#usePreset").click();
      return document.querySelector("#testForm").checkValidity() ? [] : [button.dataset.cardId];
    })), []);
    await page.locator("#schoolFilter").selectOption("arcane");
    assert.equal(await page.locator("#cardList button").count(), Object.values(cards).filter((card) => card.school === "arcane").length);
    await page.locator("#schoolFilter").selectOption("");

    await choose("meditate");
    await preset.click();
    const conditions = page.locator("#startingConditions summary");
    await conditions.click();
    const painInput = page.getByRole("spinbutton", { name: "玩家疼痛" });
    assert.equal(await painInput.inputValue(), "6");
    assert.match(await page.locator("#testCardEffect").innerText(), /消耗 3 点疼痛/);
    await painInput.fill("2");
    await conditions.click();
    await launch();
    assert.equal(await frame.locator(".player-marker .pain-text").textContent(), "疼痛 2");
    assert.match(await frame.locator('#hand [data-card-art="meditate"]').getAttribute("aria-label"), /需要 3 点疼痛/);
    await page.getByRole("button", { name: "返回配置", exact: true }).click();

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
    assert.equal(await page.locator('[name="enemy"] option:checked').textContent(), "掠食虫群");
    assert.match(await page.locator('option[value="dung_swarm_encircle"]').textContent(), /协群掠击.*每刻 5 伤害/);
    await page.locator('[name="skill"]').selectOption("dung_swarm_surge");
    await page.locator('[name="windup"]').fill("1");
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    const contacts = game.waitForFunction(() => {
      const bursts = [...document.querySelectorAll("#vfxLayer .battle-impact")];
      if (bursts.length !== 3) return false;
      return {
        kinds: bursts.map((burst) => burst.dataset.impact).sort(),
        positions: new Set(bursts.map((burst) => burst.style.left + "," + burst.style.top)).size,
      };
    });
    const [sweepEffects] = await Promise.all([contacts, play("sweep")]);
    assert.deepEqual(await sweepEffects.jsonValue(), { kinds: ["spark", "spark", "sweep"], positions: 3 });
    assert.deepEqual(await game.evaluate(() => ({
      hp: state.enemy.hp,
      bands: GroupCombat.getBandCounts(state.enemy.group),
      nextActionEligible: GroupCombat.canUseGroupAction(
        intentOf(state.enemy, state.enemy.intents[0]).groupAction,
        GroupCombat.getBandCounts(state.enemy.group)),
    })), { hp: 63, bands: [3, 3, 0], nextActionEligible: true });
    assert.deepEqual(await game.evaluate(() => {
      const actor = state.enemy;
      const savedIntents = actor.intents;
      const savedCardTest = activeBattle.cardTest;
      const savedRandom = Math.random;
      const picks = [];
      try {
        activeBattle.cardTest = null;
        for (const roll of [0, .999]) {
          actor.intents = [];
          Math.random = () => roll;
          appendEnemyIntents(actor);
          picks.push(intentOf(actor, actor.intents[0]).groupAction);
        }
        const surgeIndex = getBattleIntents(actor).findIndex((skill) => skill.groupAction === "surge");
        actor.intents = [{ intentIndex: surgeIndex, countdown: 2 }];
        Math.random = () => .999;
        appendEnemyIntents(actor);
        picks.push(intentOf(actor, actor.intents[1]).groupAction);
        picks.push(actor.intents.slice(1).map((entry) => entry.countdown));
      } finally {
        actor.intents = savedIntents;
        activeBattle.cardTest = savedCardTest;
        Math.random = savedRandom;
      }
      return picks;
    }), ["bite", "surge", "encircle", [8, 9, 10, 11, 12, 13]]);
    assert.deepEqual(await game.evaluate(() => {
      const actor = state.enemy;
      GroupCombat.advanceFrontline(actor.group);
      battleStage.updateFormation();
      const skills = getBattleIntents(actor);
      const encircleIndex = skills.findIndex((skill) => skill.groupAction === "encircle");
      const biteIndex = skills.findIndex((skill) => skill.groupAction === "bite");
      actor.intents = [];
      enqueueEnemyIntent(actor, encircleIndex, skills[encircleIndex].windup, skills[encircleIndex]);
      const hits = actor.intents.slice();
      enqueueEnemyIntent(actor, biteIndex, hits.at(-1).countdown + skills[biteIndex].windup, skills[biteIndex]);
      renderAll();
      const scheduled = () => hits.filter((entry) => actor.intents.includes(entry)).map((entry) => entry.countdown);
      const previews = hits.map((entry) => describeIntent(actor, entry).damage);
      const ticks = [scheduled()];
      for (let i = 0; i < 3; i++) {
        damageEnemy(GroupCombat.getAliveUnits(actor.group)[0].hp, true, { knowledgeApplied: true });
        ticks.push(scheduled());
      }
      return {
        previews, ticks, nextTick: actor.intents[0].countdown,
        front: GroupCombat.getBandCounts(actor.group)[0],
        next: intentOf(actor, actor.intents[0]).groupAction,
        encircleQueued: actor.intents.some((entry) => intentOf(actor, entry).groupAction === "encircle"),
        interrupted: document.querySelector("#actionBanner").textContent.includes("协群掠击被打断"),
        shatteredDamage: [...document.querySelectorAll(".intent-shatter .intent-damage")].map((value) => value.textContent),
      };
    }), {
      previews: [5, 5, 5, 5, 5, 5],
      ticks: [[6, 7, 8, 9, 10, 11], [6, 7, 8, 9, 10], [6, 7, 8, 9], []],
      front: 3, next: "bite", nextTick: 14, encircleQueued: false, interrupted: true, shatteredDamage: ["5", "5"],
    });
    await page.getByRole("button", { name: "返回配置", exact: true }).click();
    assert.equal(await page.locator('[name="windup"]').inputValue(), "1");

    await page.locator('[name="enemy"]').selectOption("dung_swarm");
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => {
      const actor = state.enemy;
      const before = state.node;
      const lead = actor.intents[0];
      const corpse = GroupCombat.getAliveUnits(actor.group)[0];
      damageEnemy(corpse.hp, true, { knowledgeApplied: true });
      return {
        bands: GroupCombat.getBandCounts(actor.group),
        elapsed: state.node - before,
        leadUnchanged: actor.intents[0] === lead,
        biteDamage: GroupCombat.getGroupEventDamage(actor.group, "bite"),
        preview: getIntentDamage(intentOf(actor, lead), lead, actor),
        corpseStayed: !corpse.alive && corpse.band === 0,
      };
    }), { bands: [2, 3, 0], elapsed: 0, leadUnchanged: true, biteDamage: 6, preview: 6, corpseStayed: true });
    await page.getByRole("button", { name: "返回配置", exact: true }).click();

    await page.locator('[name="enemy"]').selectOption("dung_swarm");
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(async () => {
      const actor = state.enemy;
      const skills = getBattleIntents(actor);
      const biteIndex = skills.findIndex((skill) => skill.groupAction === "bite");
      const surgeIndex = skills.findIndex((skill) => skill.groupAction === "surge");
      actor.wounds = 4;
      actor.intents = [{ intentIndex: biteIndex, countdown: 1, interruptDamage: 0 }];
      damageEnemy(36, true, { knowledgeApplied: true });
      const afterKill = actor.hp;
      const canceled = document.querySelector("#actionBanner").textContent.includes("扑咬取消");
      await advanceNode();
      const invalidLoss = afterKill - actor.hp;
      actor.intents = [{ intentIndex: surgeIndex, countdown: 1, interruptDamage: 0 }];
      await advanceNode();
      return { canceled, invalidLoss, validLoss: afterKill - actor.hp,
        woundLogged: state.logs.some((entry) => entry.text.includes("因伤口受到 4 点伤害")),
        front: GroupCombat.getBandCounts(actor.group)[0] };
    }), { canceled: true, invalidLoss: 0, validLoss: 4, woundLogged: true, front: 3 });
    await page.getByRole("button", { name: "返回配置", exact: true }).click();

    for (const [id, bands, hp] of [
      ["dung_swarm_8", [2, 3, 3], 96],
      ["dung_swarm_10", [3, 3, 4], 120],
    ]) {
      await page.locator('[name="enemy"]').selectOption(id);
      assert.equal(await page.locator('[name="enemyHp"]').inputValue(), String(hp));
      if (id === "dung_swarm_10") await page.locator('[name="skill"]').selectOption("dung_swarm_10_encircle");
      await launch();
      game = page.frames().find((child) => child.url().includes("card-test=1"));
      assert.deepEqual(await game.evaluate(() => ({
        hp: state.enemy.hp,
        bands: GroupCombat.getBandCounts(state.enemy.group),
      })), { hp, bands });
      if (id === "dung_swarm_10") assert.notEqual(await game.evaluate(() =>
        intentOf(state.enemy, state.enemy.intents[0]).groupAction), "encircle");
      assert.equal(await frame.locator(`[data-battle-actor="${id}"] .unit-hp i`).count(), bands.reduce((sum, count) => sum + count));
      assert.equal(await frame.locator("#battleStage canvas").count(), 1);
      await page.getByRole("button", { name: "返回配置", exact: true }).click();
    }

    await choose("heavy");
    await preset.click();
    await choose("iaiSlash");
    await addCard.click();
    await choose(setupCardId);
    await addCard.click();
    await page.locator('[name="enemy"]').selectOption({ label: "两只独立腐殖者" });
    await page.locator('[name="skill"]').selectOption("dungling_funeral_chime");
    await page.locator('[name="windup"]').fill("1");
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    const firstDungling = frame.locator('#battleActors [data-battle-actor="dungling"]');
    const secondDungling = frame.locator('#battleActors [data-battle-actor="dungling_2"]');
    assert.equal(await firstDungling.locator(".unit-hp i").getAttribute("title"), "78/78 HP");
    assert.equal(await secondDungling.locator(".unit-hp i").getAttribute("title"), "78/78 HP");
    assert.deepEqual(await game.evaluate(() => BattleField.hostiles(state.actors).map((actor) => [
      actor.name, Boolean(actor.group), actor.intents[0].countdown, intentOf(actor, actor.intents[0]).id,
    ])), [
      ["腐殖者 1", false, 1, "dungling_funeral_chime"],
      ["腐殖者 2", false, 1, "dungling_funeral_chime"],
    ]);
    await play(setupCardId, "dungling_2");
    const delay = cards[setupCardId].delay;
    assert.deepEqual(await game.evaluate(() => BattleField.hostiles(state.actors).map((actor) => actor.intents[0].countdown)), [1, 1 + delay]);
    assert.deepEqual(await game.evaluate(async (delay) => {
      const enemies = BattleField.hostiles(state.actors);
      const openings = enemies.map((actor) => actor.intents[0]);
      const hp = state.player.hp;
      await advanceNode();
      const firstHit = hp - state.player.hp;
      const secondStillWaiting = enemies[1].intents[0] === openings[1];
      for (let tick = 0; tick < delay; tick++) await advanceNode();
      return [firstHit, secondStillWaiting, hp - state.player.hp, enemies[1].intents[0] !== openings[1]];
    }, delay), [12, true, 24, true]);
    await returnToSetup();

    await page.locator('[name="enemyHp"]').fill("30");
    await conditions.click();
    await page.locator('[name="stance"]').selectOption("neutral");
    await conditions.click();
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    await play("heavy", "dungling");
    assert.deepEqual(await game.evaluate(() => [
      state.active, actorById("dungling").hp, actorById("dungling_2").hp, actorById("dungling_2").stance,
    ]), [true, 0, 30, "neutral"]);
    assert.equal(await firstDungling.count(), 0);
    assert.equal(await secondDungling.locator(".unit-hp i").getAttribute("title"), "30/78 HP");
    await play("iaiSlash");
    await frame.locator("#endOverlay.visible").waitFor();
    assert.equal(await game.evaluate(() => pendingBattleResult.result), "Win");
    await repeat.click();
    await waitReady();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => state.actors.slice(1).map((actor) => [actor.id, actor.hp, actor.intents.length])), [
      ["dungling", 30, 0], ["dungling_2", 30, 0],
    ]);
    await game.evaluate(async () => {
      const { Mesh } = await import("./vendor/three.module.js");
      const onBeforeRender = Mesh.prototype.onBeforeRender;
      window.dunglingDeathFrames = { falling: false, grounded: false };
      Mesh.prototype.onBeforeRender = function (...args) {
        if (this.userData.actorId === "dungling_2" && actorById("dungling_2").hp === 0) {
          const { x } = this.rotation;
          if (x < -.1 && x > -1.3) window.dunglingDeathFrames.falling = true;
          if (x < -1.45 && this.position.y < .15) window.dunglingDeathFrames.grounded = true;
        }
        return onBeforeRender.apply(this, args);
      };
    });
    await play("heavy", "dungling_2");
    assert.deepEqual(await game.evaluate(() => [
      state.active, actorById("dungling").hp, actorById("dungling_2").hp,
    ]), [true, 30, 0]);
    assert.equal(await secondDungling.count(), 0);
    await game.waitForFunction(() => window.dunglingDeathFrames.falling && window.dunglingDeathFrames.grounded,
      null, { timeout: 6000 });
    await play("iaiSlash");
    await frame.locator("#endOverlay.visible").waitFor();
    await returnToSetup();

    await choose("glimpse");
    await preset.click();
    await launch();
    await frame.locator('#hand [data-card-art="glimpse"]').press("Enter");
    await frame.getByRole("button", { name: `选择 ${cards[defaultDeck[0]].name}`, exact: true }).first().waitFor();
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
