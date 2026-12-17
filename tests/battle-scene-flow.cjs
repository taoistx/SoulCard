const assert = require("node:assert/strict");
const sceneBundle = require("../battle-scenes/scenes.json");

(async () => {
  const { browser, page, errors, fresh, snapshot, move, button } = await require("./sediment-browser.cjs")();
  const actor = (id) => page.locator(`[data-battle-actor="${id}"] .unit-status`);
  const leave = page.locator("#escapeBattleButton");
  const hand = page.locator("#battleHand");
  const timeline = page.locator("#battleTimeline");
  const drawer = page.locator("#toggleBattleHud");
  const leaveStatus = page.locator("#battleExitStatus");
  const sceneReady = () => page.waitForFunction(() => activeBattle?.scene && state.active);
  async function enterCamp() {
    await page.evaluate(() => {
      world.deck = Array.from({ length: 10 }, (_, index) => ({ instanceId: `scene_quick_${index}`, cardId: "quick", fatigue: 0 }));
    });
    await move("eddie");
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
    await fresh();
    await page.evaluate(() => addItem("freshFlesh"));
    await enterCamp();
    if (await drawer.getAttribute("aria-expanded") === "true") await drawer.click();
    await hand.waitFor({ state: "hidden" });
    await timeline.waitFor({ state: "hidden" });
    await drawer.blur();
    await page.keyboard.press("1");
    await page.keyboard.press("Space");
    assert.equal(await page.evaluate(() => state.node), 0);
    assert.equal(await leaveStatus.innerText(), "无敌对单位 · 可以离开");
    await page.waitForFunction(() => window.innerHeight - document.querySelector("#toggleBattleHud").getBoundingClientRect().bottom < 20);
    const closedTop = (await drawer.boundingBox()).y;
    const closedDock = await page.locator(".battle-hud-dock").boundingBox();
    const closedExit = await leave.boundingBox();
    const closedStatus = await leaveStatus.boundingBox();
    assert.ok(closedExit.y + closedExit.height <= closedDock.y, "exit stays above the collapsed dock");
    await drawer.press("Space");
    assert.equal(await drawer.getAttribute("aria-expanded"), "true");
    assert.equal(await timeline.isVisible(), true);
    assert.equal(await hand.isVisible(), true);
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
    await drawer.click();
    await timeline.waitFor({ state: "hidden" });
    assert.equal(await hand.isVisible(), false);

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
    await button("你在这里做什么？").click();
    await button(/返回$/).click();
    await button("交易").click();
    assert.equal(await page.locator("#shopPanel").isVisible(), true);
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
    if (await drawer.getAttribute("aria-expanded") === "false") await drawer.click();
    const before = await snapshot();
    const original = await page.evaluate(() => ({ hand: state.hand.map((card) => card.instanceId), hp: actorById("eddie").hp }));
    await watchOutline();
    await page.waitForFunction(() => document.querySelector(".battle-layout").getAnimations().length === 0);
    const card = await page.locator('#hand [data-card-art="quick"]').first().boundingBox();
    const aimed = await eddiePoint();
    await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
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
    await timeline.waitFor({ state: "hidden" });
    assert.equal(await hand.isVisible(), false);
    assert.equal(await leaveStatus.innerText(), "有敌对单位 · 无法离开");
    await actor("eddie").click();
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    assert.equal((await snapshot()).stamina, before.stamina);
    await defeat("eddie");
    assert.equal((await snapshot()).flags.eddieKilled, true);
    assert.equal((await snapshot()).inventory.oldKey, 1);
    assert.equal(await leave.isEnabled(), true);
    await leave.click();
    await page.keyboard.press("e");
    await sceneReady();
    assert.equal(await actor("eddie").count(), 0);
    await leave.click();
    await page.click("#longRestButton");
    await button(/长休到次日/).click();
    assert.equal((await snapshot()).day, before.day + 1);

    await fresh();
    await enterCamp();
    await page.evaluate(() => { window.campChallenge = runNpcAction("eddie", "fight_eddie"); });
    await page.waitForFunction(() => actorById("eddie").stance === "hostile");
    assert.equal(await page.evaluate(() => state.node), 0);
    await defeat("eddie");
    assert.equal(await page.evaluate(() => window.campChallenge), true);
    assert.equal((await snapshot()).battlesWon, 1);
    assert.equal((await snapshot()).inventory.oldKey, 1);
    await leave.click();

    const mixedBundle = structuredClone(sceneBundle);
    const mixed = mixedBundle.scenes[0];
    mixed.enemy = { id: "beast", combatantId: "dungling", position: { x: 2, z: -4.25 } };
    mixed.units.push(
      { id: "otherBeast", combatantId: "dungling", position: { x: -2, z: -4.25 }, reaction: "retaliate", interaction: { kind: "none" } },
      { id: "bystander", combatantId: "guard", position: { x: -3, z: -6 }, maxHp: 30, reaction: "neutral", interaction: { kind: "none" } },
      { id: "spectator", combatantId: "chris", position: { x: 3, z: -6 }, reaction: "ignore", interaction: { kind: "none" } },
    );
    await page.route("**/battle-scenes/scenes.json", (route) => route.fulfill({ json: mixedBundle }));
    await fresh();
    await enterCamp();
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
