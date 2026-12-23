const assert = require("node:assert/strict");
const sceneBundle = require("../battle-scenes/scenes.json");

(async () => {
  const { browser, page, errors, fresh, snapshot, move, button, seed } = await require("./sediment-browser.cjs")();
  const actor = (id) => page.locator(`[data-battle-actor="${id}"] .unit-status`);
  const leave = page.locator("#escapeBattleButton");
  const hand = page.locator("#battleHand");
  const timeline = page.locator("#battleTimeline");
  const drawer = page.locator("#toggleBattleHud");
  const leaveStatus = page.locator("#battleExitStatus");
  const sceneReady = () => page.waitForFunction(() => activeBattle?.scene && state.active);
  async function enterCamp(fatigue = 0) {
    await page.evaluate((fatigue) => {
      world.deck = Array.from({ length: 10 }, (_, index) => ({ instanceId: `scene_quick_${index}`, cardId: "quick", fatigue }));
    }, fatigue);
    await move("eddie");
    await page.evaluate(() => {
      const game = document.querySelector("#game");
      const panel = document.querySelector("#battleHand");
      const hand = document.querySelector("#hand");
      const opening = window.campOpening = {};
      const observer = new MutationObserver(() => {
        if (game.classList.contains("hidden")) return;
        opening.visibility ??= getComputedStyle(panel).visibility;
        opening.timeline ??= getComputedStyle(document.querySelector("#battleTimeline")).visibility;
        opening.sliding ??= [panel, document.querySelector(".battle-layout"), document.querySelector("#toggleBattleHud")]
          .some(el => el.getAnimations().some(animation => animation instanceof CSSTransition));
        if (!hand.childElementCount) return;
        opening.dealt = hand.querySelectorAll(".dealing").length;
        observer.disconnect();
      });
      observer.observe(game, { attributes: true, attributeFilter: ["class"] });
      observer.observe(hand, { childList: true });
    });
    await button("继续").click();
    await sceneReady();
  }
  async function watchOutline() {
    await page.evaluate(() => {
      const show = battleStage.setActorOutline;
      battleStage.setActorOutline = (id, color) => {
        window.sceneOutline = { id, color };
        show(id, color);
      };
    });
  }
  function eddiePoint() {
    return page.evaluate(() => {
      const bounds = document.querySelector("#battleStage").getBoundingClientRect();
      const point = battleStage.participantPoint(actorById("eddie"));
      return { x: bounds.x + point.x, y: bounds.y + point.y };
    });
  }
  async function attack(id) {
    await page.locator('#hand [data-card-art="quick"]').first().click();
    await actor(id).click();
    await page.waitForFunction(() => !processingActions);
  }
  async function defeat(id) {
    await page.evaluate((targetId) => {
      damageEnemy(9999, false, { fromAttack: true }, actorById(targetId));
      checkpointScene();
      renderAll();
    }, id);
  }
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await fresh();
    await page.evaluate(() => addItem("freshFlesh"));
    await enterCamp();
    assert.deepEqual(await page.evaluate(() => window.campOpening), { visibility: "hidden", timeline: "visible", sliding: false, dealt: 0 });
    assert.equal(await drawer.getAttribute("aria-expanded"), "false");
    assert.equal(await drawer.getAttribute("aria-label"), "展开手牌");
    await hand.waitFor({ state: "hidden" });
    assert.equal(await page.locator("#battleCommands").isVisible(), false);
    assert.equal(await timeline.locator(".timeline-static .turn-current-label").innerText(), "静止");
    assert.equal(await timeline.isVisible(), true);
    await drawer.blur();
    await page.keyboard.press("1");
    await page.keyboard.press("Space");
    assert.equal(await page.evaluate(() => state.node), 0);
    assert.equal(await leaveStatus.innerText(), "无敌对单位 · 可以离开");
    const closedRuler = await timeline.boundingBox();
    const closedHandle = await drawer.boundingBox();
    const closedTop = closedHandle.y;
    const label = await timeline.locator(".turn-current-label").boundingBox();
    assert.ok(closedRuler.y + closedRuler.height >= 720 - 12 && label.y + label.height <= 720 - 8,
      "收起手牌后时间轴位于屏幕底部，静止标记留有下边距");
    assert.ok(closedHandle.y + closedHandle.height <= closedRuler.y, "展开按钮不能挡住时间轴");
    const closedDock = await page.locator(".battle-hud-dock").boundingBox();
    const closedExit = await leave.boundingBox();
    const closedStatus = await leaveStatus.boundingBox();
    assert.ok(closedExit.y + closedExit.height <= closedDock.y, "exit stays above the collapsed dock");
    await drawer.click();
    assert.equal(await drawer.getAttribute("aria-expanded"), "true");
    assert.equal(await timeline.isVisible(), true);
    assert.equal(await hand.isVisible(), true);
    assert.deepEqual(await page.evaluate(() => [state.hand.length, pendingDeals.size, dealing.size]), [5, 0, 0]);
    await page.waitForFunction((top) => document.querySelector(".battle-layout").getAnimations().length === 0
      && document.querySelector("#toggleBattleHud").getBoundingClientRect().top < top - 140, closedTop);
    const ruler = await timeline.boundingBox();
    const handle = await drawer.boundingBox();
    const exit = await leave.boundingBox();
    const status = await leaveStatus.boundingBox();
    assert.ok(handle.x + handle.width <= ruler.x, "expanded handle stays outside the timeline");
    assert.ok(exit.width >= exit.height * 3 && exit.height <= 36, "exit uses the wide, shallow shape");
    assert.ok(exit.x >= ruler.x + ruler.width && exit.y + exit.height <= ruler.y, "exit sits above the timeline at the right edge");
    assert.ok(Math.abs(exit.x + exit.width / 2 - status.x - status.width / 2) <= 1 && status.y >= exit.y + exit.height,
      "exit status is centered beneath the button");
    assert.deepEqual([closedExit.x, closedExit.width, closedExit.height], [exit.x, exit.width, exit.height]);
    assert.ok(Math.abs(closedStatus.y - closedExit.y - (status.y - exit.y)) <= 1, "exit status keeps its position when folded");
    const handIds = () => page.evaluate(() => state.hand.map(card => card.instanceId));
    const initialHand = await handIds();
    await drawer.press("Space");
    await page.waitForFunction(() => !processingActions);
    assert.equal(await drawer.getAttribute("aria-expanded"), "true", "空格补牌时手牌区保持展开");
    const refilled = await handIds();
    assert.equal(refilled.length, 5);
    assert.ok(refilled.every(id => !initialHand.includes(id)), "焦点在收纳按钮上时，空格仍补入五张新牌");
    await drawer.click();
    await hand.waitFor({ state: "hidden" });
    await drawer.press("Space");
    assert.equal(await drawer.getAttribute("aria-expanded"), "false", "空格不能展开手牌区");
    assert.deepEqual(await handIds(), refilled, "收起时不在后台补牌");
    assert.equal(await timeline.isVisible(), true);
    assert.deepEqual(await timeline.boundingBox(), closedRuler);

    assert.equal(await page.evaluate(() => performance.getEntriesByType("resource").some((entry) =>
      entry.name.endsWith("/assets/battle-units/eddie.webp"))), true);
    await watchOutline();
    const point = await eddiePoint();
    await page.mouse.move(point.x, point.y);
    assert.deepEqual(await page.evaluate(() => window.sceneOutline), { id: "eddie", color: "#fff" });
    await page.mouse.move(20, 20);
    assert.equal(await page.evaluate(() => window.sceneOutline.id), null);
    await page.mouse.click(point.x, point.y);
    assert.equal(await page.locator("#worldModalTitle").innerText(), "打捞者 艾迪");
    const dialogue = await page.locator(".world-modal-card").evaluate((card) => {
      const { top, bottom } = card.getBoundingClientRect();
      const first = card.querySelector("#worldModalKicker:not(:empty)") || card.querySelector("h3");
      return {
        top, bottom,
        contentTop: first.getBoundingClientRect().top,
        contentBottom: card.querySelector(".world-modal-options").getBoundingClientRect().bottom,
        descriptionSize: getComputedStyle(card.querySelector(".world-modal-body")).fontSize,
        optionSize: getComputedStyle(card.querySelector(".world-option span")).fontSize,
      };
    });
    assert.deepEqual([dialogue.top, dialogue.bottom], [0, 720], "场景对话背景铺满屏幕高度");
    assert.ok(Math.abs(dialogue.contentTop + dialogue.contentBottom - 720) <= 1, "对话内容整体垂直居中");
    assert.deepEqual([dialogue.descriptionSize, dialogue.optionSize], ["18px", "16px"]);
    await button("你在这里做什么？").click();
    await button(/返回$/).click();
    await button("交易").click();
    assert.equal(await page.locator("#shopPanel").isVisible(), true);
    await page.getByRole("button", { name: "增加交出新鲜血肉" }).click();
    await page.getByRole("button", { name: "增加换得长剑" }).click();
    await page.click("#shopExchangeButton");
    assert.equal((await snapshot()).flags.eddieTradeDone, true);
    assert.equal((await snapshot()).inventory.freshFlesh, undefined);
    await page.click("#closeShopButton");
    assert.equal(await page.locator("#battleStage").isVisible(), true);
    await leave.click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
    await move("start");
    await move("eddie");
    assert.equal(await page.locator("#mapScreen").isVisible(), true);
    await page.locator('[data-node-id="eddie"]').click();
    await sceneReady();
    assert.equal(await drawer.getAttribute("aria-expanded"), "false");
    await drawer.click();
    const before = await snapshot();
    const original = await page.evaluate(() => ({ hand: state.hand.map((card) => card.instanceId), hp: actorById("eddie").hp }));
    await watchOutline();
    await page.waitForFunction(() => document.querySelector(".battle-layout").getAnimations().length === 0);
    await page.locator('#hand [data-card-art="quick"]').first().hover();
    const aimed = await eddiePoint();
    await page.mouse.down();
    await page.mouse.move(aimed.x, aimed.y, { steps: 8 });
    assert.ok(await page.evaluate(() => dragState?.valid && dragState.targetId === "eddie"));
    assert.deepEqual(await page.evaluate(() => window.sceneOutline), { id: "eddie", color: "#fff" });
    await page.mouse.up();
    await page.waitForFunction(() => actorById("eddie").stance === "hostile" && !processingActions);
    assert.deepEqual(await page.evaluate(() => window.sceneOutline), { id: "eddie", color: "#ee9785" });
    const wounded = await page.evaluate(() => ({
      stance: actorById("eddie").stance, hp: actorById("eddie").hp, intents: actorById("eddie").intents.length,
      hand: state.hand.map((card) => card.instanceId), tick: state.node,
    }));
    assert.equal(wounded.stance, "hostile");
    assert.ok(wounded.hp < original.hp && wounded.intents > 0);
    assert.equal(wounded.tick, 0);
    assert.equal(wounded.hand.length, original.hand.length - 1);
    assert.ok(wounded.hand.every((id) => original.hand.includes(id)));
    assert.equal(await timeline.isVisible(), true);
    assert.equal(await leave.isDisabled(), true);
    assert.equal(await leaveStatus.innerText(), "有敌对单位 · 无法离开");
    await drawer.click();
    await hand.waitFor({ state: "hidden" });
    assert.equal(await timeline.isVisible(), true);
    await page.locator('[data-battle-actor="eddie"] .overhead-intent').click();
    assert.equal(await page.locator("#timelineTooltip").isVisible(), true);
    assert.equal(await drawer.getAttribute("aria-expanded"), "false");
    assert.equal(await leaveStatus.innerText(), "有敌对单位 · 无法离开");
    await actor("eddie").click();
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    assert.equal((await snapshot()).stamina, before.stamina);
    await defeat("eddie");
    const banner = page.locator("#actionBanner");
    assert.equal(await banner.textContent(), "敌对单位已击败");
    assert.equal(await banner.evaluate((el) => getComputedStyle(el).animationName), "break-banner");
    assert.equal((await snapshot()).flags.eddieKilled, true);
    assert.deepEqual((await snapshot()).inventory, { longSword: 2, freshFlesh: 2 });
    assert.equal(await leave.isEnabled(), true);
    await leave.click();
    await page.keyboard.press("e");
    await sceneReady();
    assert.equal(await actor("eddie").count(), 0);
    assert.equal(await banner.evaluate((el) => getComputedStyle(el).animationName), "none", "重返场景不应重播上次的击败提示");
    assert.equal(await banner.textContent(), "");
    await leave.click();
    await page.click("#longRestButton");
    await button(/长休到次日/).click();
    assert.equal((await snapshot()).day, before.day + 1);

    await fresh();
    await page.evaluate(() => {
      addItem("healingBoots");
      equipItem("healingBoots", "feet");
    });
    await enterCamp(3);
    assert.equal(await page.evaluate(() => activeBattle.cardInstances.every(card => card.fatigue === 3)), true);
    await page.evaluate(() => { window.campChallenge = runNpcAction("eddie", "fight_eddie"); });
    await page.waitForFunction(() => actorById("eddie").stance === "hostile");
    assert.equal(await page.evaluate(() => state.node), 0);
    assert.deepEqual(await page.evaluate(() => {
      BattleBridge.refreshScenePlayer();
      BattleBridge.refreshScenePlayer();
      return [state.hand, state.deck].map(pile => pile.map(card => card.fatigue));
    }), [[2, 2, 2, 2, 2], [2, 2, 2, 2, 2]]);
    await defeat("eddie");
    assert.equal(await page.evaluate(() => window.campChallenge), true);
    assert.deepEqual((await snapshot()).deck.map(card => card.fatigue), Array(10).fill(2));
    assert.equal((await snapshot()).battlesWon, 1);
    assert.deepEqual((await snapshot()).inventory, { healingBoots: 1, longSword: 1, freshFlesh: 2 });
    await leave.click();

    // Use the actual mountain road binding and each monster's authored ID.
    const road = sceneBundle.scenes.find((scene) => scene.name === "瘤石山道1");
    const firstId = road.enemy.id;
    const secondId = road.units.find((unit) => unit.startsHostile).id;
    await seed("stoneMountainRoad1", {}, { freshFlesh: 1 });
    await sceneReady();
    assert.equal(await page.evaluate(() => getCurrentNode().battleSceneId), road.id);
    assert.deepEqual(await page.evaluate(() => BattleField.hostiles(state.actors).map((unit) =>
      [unit.id, unit.combatantId, unit.targetId, unit.intents.length > 0, Boolean(unit.sceneUntargetable)])),
    [[firstId, "dungling", "player", true, false], [secondId, "dungling", "player", true, false]]);
    assert.equal(await hand.isVisible(), true);
    assert.equal(await actor(firstId).isVisible(), true);
    assert.equal(await actor(secondId).isVisible(), true);
    const damage = await page.evaluate(async () => {
      for (const actor of BattleField.hostiles(state.actors)) {
        const intentIndex = getBattleIntents(actor).findIndex((skill) => skill.id === "dungling_funeral_chime");
        actor.intents = [{ intentIndex, countdown: 1, interruptDamage: 0 }];
      }
      const before = state.player.hp;
      await advanceNode();
      return before - state.player.hp;
    });
    assert.equal(damage, 24, "两只腐殖者同刻挥击，各造成 12 点伤害");
    await defeat(firstId);
    assert.equal(await leave.isDisabled(), true);
    assert.equal((await snapshot()).battlesWon, 0);
    const remaining = await page.evaluate((id) => {
      const actor = actorById(id);
      damageEnemy(5, false, { fromAttack: true }, actor);
      checkpointScene();
      return actor.hp;
    }, secondId);
    assert.equal(remaining, 73);
    await page.click("#battleItems");
    await page.click("#battleFlesh");
    await actor(secondId).click();
    await leave.click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
    const cleared = page.locator('[data-node-id="stoneMountainRoad1"].resolved');
    assert.equal(await cleared.count(), 0);
    const stamina = (await snapshot()).stamina;
    await page.keyboard.press("e");
    await sceneReady();
    assert.equal((await snapshot()).stamina, stamina - 1);
    assert.equal(await actor(firstId).count(), 0);
    assert.deepEqual(await page.evaluate(() => BattleField.hostiles(state.actors).map((a) => [a.id, a.hp])), [[secondId, remaining]]);
    await defeat(secondId);
    assert.equal((await snapshot()).battlesWon, 1);
    await leave.click();
    await cleared.waitFor();
    await page.keyboard.press("e");
    await sceneReady();
    assert.equal((await snapshot()).stamina, stamina - 1);
    assert.equal(await actor(secondId).count(), 0);
    await leave.click();

    const mixedBundle = structuredClone(sceneBundle);
    const testRoad = mixedBundle.scenes.find((scene) => scene.id === road.id);
    testRoad.units = [];
    testRoad.enemy = { id: "pack", combatantId: "dung_swarm", position: { x: 0, z: -5 },
      startsHostile: false, reaction: "retaliate" };
    await page.route("**/battle-scenes/scenes.json", (route) => route.fulfill({ json: mixedBundle }));
    await seed("stoneMountainRoad1");
    await sceneReady();
    assert.deepEqual(await page.evaluate(() => [state.enemy.stance, state.enemy.intents.length]), ["neutral", 0]);
    assert.equal(await leave.isEnabled(), true);
    const beforeRevisit = (await snapshot()).stamina;
    await leave.click();
    await page.keyboard.press("e");
    await sceneReady();
    assert.equal((await snapshot()).stamina, beforeRevisit);
    assert.deepEqual(await page.evaluate(() => {
      damageEnemy(1, false, { fromAttack: true });
      return [state.enemy.stance, state.enemy.targetId, state.enemy.intents.length > 0];
    }), ["hostile", "player", true]);

    testRoad.enemy = { id: "custom", combatantId: "dungling", position: { x: 0, z: -5 }, maxHp: 52 };
    await seed("stoneMountainRoad1");
    await sceneReady();
    assert.deepEqual(await page.evaluate(() => [state.enemy.hp, state.enemy.maxHp, state.enemy.stance]), [52, 52, "hostile"]);

    const mixed = mixedBundle.scenes.find((scene) => scene.id === "eddieCamp");
    mixed.enemy = { id: "beast", combatantId: "dungling", position: { x: 2, z: -4.25 } };
    mixed.units.push(
      { id: "otherBeast", combatantId: "dungling", position: { x: -2, z: -4.25 }, reaction: "retaliate", interaction: { kind: "none" } },
      { id: "bystander", combatantId: "guard", position: { x: -3, z: -6 }, maxHp: 30, reaction: "neutral", interaction: { kind: "none" } },
      { id: "spectator", combatantId: "chris", position: { x: 3, z: -6 }, reaction: "ignore", interaction: { kind: "none" } },
    );
    await fresh();
    await enterCamp();
    assert.deepEqual(await page.evaluate(() => window.campOpening), { visibility: "visible", timeline: "visible", sliding: false, dealt: 5 });
    assert.equal(await hand.isVisible(), true);
    assert.equal(await timeline.isVisible(), true);
    await page.evaluate(() => {
      state.enemy.intents.forEach((entry) => { entry.countdown += 30; });
      actorById("eddie").block = 500;
    });
    await attack("eddie");
    assert.equal(await page.evaluate(() => actorById("eddie").stance), "neutral");
    assert.equal(await page.evaluate(() => BattleField.cardTargets(state.actors, CARD_LIBRARY.quick).some((unit) => unit.id === "spectator")), false);
    await attack("bystander");
    const bystanderHp = await page.evaluate(() => actorById("bystander").hp);
    assert.ok(bystanderHp > 0 && bystanderHp < 30);
    assert.equal(await page.evaluate(() => actorById("bystander").stance), "neutral");
    await attack("otherBeast");
    assert.deepEqual(await page.evaluate(() => BattleField.hostiles(state.actors).map((unit) => unit.id)), ["beast", "otherBeast"]);

    const queued = await page.evaluate(async () => {
      const first = actorById("beast"), second = actorById("otherBeast");
      for (const enemy of [first, second]) {
        const index = getBattleIntents(enemy).findIndex((skill) => skill.effect === "suppress");
        enemy.intents = [{ intentIndex: index, countdown: 1, interruptDamage: 0 }];
      }
      await advanceNode();
      const targetIds = [first.suppression.targetId, second.suppression.targetId];
      const sporeCount = activeBattle.cardInstances.length;
      state.player.block = 100;
      for (const enemy of [first, second]) enemy.intents[0].countdown = 1;
      await advanceNode();
      const spores = activeBattle.cardInstances.length - sporeCount;
      const unchanged = second.intents[0];
      const firstIntent = first.intents[0];
      const index = getBattleIntents(first).findIndex((skill) => skill.interruptThreshold > 0);
      first.intents[0] = { intentIndex: index, countdown: 10, interruptDamage: 0 };
      const interrupted = registerPreemptiveDamage(200, true, first);
      first.poise = 1;
      reducePoise(first, "拼刀");
      return { targetIds, spores, interrupted, unchanged: unchanged === second.intents[0],
        broken: [isActorBroken(first), isActorBroken(second)], replaced: first.intents[0] !== firstIntent };
    });
    assert.deepEqual(queued, { targetIds: ["player", "player"], spores: 2, interrupted: true, unchanged: true, broken: [true, false], replaced: true });
    await defeat("beast");
    assert.equal(await leave.isDisabled(), true);
    await defeat("otherBeast");
    assert.equal(await leave.isEnabled(), true);
    assert.equal((await snapshot()).battlesWon, 1);
    await leave.click();
    await page.keyboard.press("e");
    await sceneReady();
    assert.equal(await actor("beast").count(), 0);
    assert.equal(await actor("otherBeast").count(), 0);
    assert.equal(await drawer.getAttribute("aria-expanded"), "false", "清空敌对单位后重新进入直接收纳");
    assert.equal(await page.evaluate(() => actorById("bystander").hp), bystanderHp);

    await fresh();
    await page.evaluate(() => addItem("freshFlesh"));
    await enterCamp();
    await page.click("#battleItems");
    await page.click("#battleFlesh");
    await actor("beast").click();
    await page.waitForFunction(() => !processingActions && actorById("beast").pacified);
    assert.equal(await leave.isEnabled(), true);
    assert.equal((await snapshot()).inventory.freshFlesh, undefined);
    await leave.click();
    await page.keyboard.press("e");
    await sceneReady();
    assert.equal(await actor("beast").isVisible(), true);
    assert.equal(await page.evaluate(() => actorById("beast").stance), "hostile");
    assert.deepEqual(errors, []);
    console.log("PASS scene entry and revisit, dialogue and shop, HUD, neutral damage, concurrent enemies, independent status and persistence");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
