const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const cards = require("../card-catalog.js");
const setupCardId = ["timeSlice", "delay"].find((id) => cards[id]?.cost === 0 && cards[id].delay > 0);

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || "msedge", args: ["--enable-unsafe-swiftshader"] });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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
    assert.equal(await loadDefault.isChecked(), true);
    const defaultDeck = await page.evaluate(() => expandDeckConfig(window.PLAYER_DECK_CONFIG, CARD_LIBRARY));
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
    assert.deepEqual(await game.evaluate(() => state.deck.map(({ cardId }) => cardId).reverse()), defaultDeck);
    await page.getByRole("button", { name: "返回配置", exact: true }).click();

    const equipment = (slot) => page.locator(`#equipmentSettings select[name="${slot}"]`);
    const returnToSetup = () => page.getByRole("button", { name: "返回配置", exact: true }).click();
    await loadDefault.uncheck();
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => state.hand.map(({ cardId }) => cardId)), manualHand);
    assert.equal(await game.evaluate(() => state.deck.length), 0);
    await repeat.click();
    await waitReady();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.equal(await game.evaluate(() => state.deck.length), 0);
    await returnToSetup();
    assert.equal(await loadDefault.isChecked(), false);
    await loadDefault.check();

    await page.getByRole("combobox", { name: "左手", exact: true }).selectOption("warHammer");
    assert.equal(await equipment("rightHand").inputValue(), "warHammer");
    await equipment("rightHand").selectOption("");
    assert.equal(await equipment("leftHand").inputValue(), "");
    await equipment("rightHand").selectOption("warHammer");
    assert.equal(await equipment("leftHand").inputValue(), "warHammer");
    await launch();
    game = page.frames().find((child) => child.url().includes("card-test=1"));
    assert.deepEqual(await game.evaluate(() => [getCombatModifiers().attackBonus, getEffectiveCardCost(getBattleCard(state.hand[0]))]), [5, 2]);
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
    assert.match(await frame.locator('#battleActors [data-battle-actor="dungling"] .unit-status').getAttribute("aria-label"), /被观察/);
    const observedHp = await game.evaluate(() => state.enemy.hp);
    await play("quick");
    assert.deepEqual(await game.evaluate(() => [state.enemy.hp, state.player.observation]), [observedHp - 9, undefined]);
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
    await page.locator('[name="skill"]').selectOption("dung_swarm_surge");
    await page.locator('[name="windup"]').fill("1");
    await launch();
    await play("sweep");
    game = page.frames().find((child) => child.url().includes("card-test=1"));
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
      } finally {
        actor.intents = savedIntents;
        activeBattle.cardTest = savedCardTest;
        Math.random = savedRandom;
      }
      return picks;
    }), ["bite", "surge", "encircle"]);
    assert.deepEqual(await game.evaluate(() => {
      const actor = state.enemy;
      GroupCombat.advanceFrontline(actor.group);
      battleStage.updateFormation();
      const skills = getBattleIntents(actor);
      const encircleIndex = skills.findIndex((skill) => skill.groupAction === "encircle");
      const biteIndex = skills.findIndex((skill) => skill.groupAction === "bite");
      actor.intents = [
        { intentIndex: encircleIndex, countdown: 3, interruptDamage: 0 },
        { intentIndex: biteIndex, countdown: 6, interruptDamage: 0 },
      ];
      const previews = [getIntentDamage(skills[encircleIndex], actor.intents[0], actor)];
      for (let i = 0; i < 3; i++) {
        damageEnemy(GroupCombat.getAliveUnits(actor.group)[0].hp, true, { knowledgeApplied: true });
        if (i < 2) previews.push(getIntentDamage(skills[encircleIndex], actor.intents[0], actor));
      }
      return {
        previews,
        front: GroupCombat.getBandCounts(actor.group)[0],
        next: intentOf(actor, actor.intents[0]).groupAction,
        encircleQueued: actor.intents.some((entry) => intentOf(actor, entry).groupAction === "encircle"),
        interrupted: document.querySelector("#actionBanner").textContent.includes("包围被打断"),
        shatteredDamage: [...document.querySelectorAll(".intent-shatter .intent-damage")].map((value) => value.textContent),
      };
    }), { previews: [60, 50, 40], front: 3, next: "bite", encircleQueued: false, interrupted: true, shatteredDamage: ["40", "40"] });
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
