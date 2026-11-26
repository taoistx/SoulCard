const assert = require("node:assert/strict");
const { nodes: crossroadsDialogue } = require("../world-dialogues/site_node.json");
const pounceWindup = require("../battle-data/combatants/dungling.json").skills.find((skill) => skill.effect === "suppress").windup;

(async () => {
  const { page, browser, errors, fresh, dismiss, move, rest, button, snapshot } = await require("./sediment-browser.cjs")();
  const actor = (id) => page.locator(`[data-battle-actor="${id}"]`);
  const escape = page.locator("#escapeBattleButton");
  const dialogueOptions = () => page.locator("#worldModalOptions button > span").allTextContents();
  async function talkEddie() {
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    await actor("eddie").locator(".unit-status").click();
  }
  async function leaveEddie() {
    if (await page.locator("#worldModal").isVisible()) await button(/离开$/).click();
    await escape.click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
  }
  const idle = () => page.waitForFunction(() => !processingActions);
  const roster = () => page.evaluate(() => ({
    tick: state.node, monster: state.enemy.hp, target: state.enemy.targetId, player: state.player.hp,
    cards: state.cardsPlayed, hand: state.hand.map((card) => card.instanceId), meat: activeBattle.items.freshFlesh,
  }));
  async function play(name, target) {
    const button = page.locator("#hand .card").filter({ has: page.getByRole("heading", { name, exact: true }) }).first();
    if (target) {
      const from = await button.boundingBox(), to = await actor(target).boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 9 });
      await page.mouse.up();
    } else { await button.focus(); await page.keyboard.press("Enter"); }
    await idle();
  }
  async function returnToMap() {
    await page.click("#endOverlay.visible #restartButton");
    await page.waitForFunction(() => !pendingBattleResolve);
    await dismiss();
  }
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await fresh();
    assert.equal((await snapshot()).currentNodeId, "start");
    assert.deepEqual(await page.locator("#worldNodes [data-node-id]").evaluateAll((nodes) => nodes.map((node) => node.dataset.nodeId)), ["start", "eddie"]);
    await move("eddie");
    await talkEddie();
    assert.equal(await page.locator("#worldModalTitle").innerText(), "渔夫 艾迪");
    assert.deepEqual(await dialogueOptions(), [
      "你是谁？", "这里是哪？", "怎样能离开这个鬼地方？", "你在这里做什么？", "你知道我身上这些斑纹是怎么回事吗？", "离开",
    ]);
    await button("你是谁？").click();
    assert.match(await page.locator("#worldModalBody").innerText(), /我叫艾迪/);
    assert.deepEqual(await dialogueOptions(), ["返回"]);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    await talkEddie();
    await button("你在这里做什么？").click();
    await button(/返回$/).click();
    await button("交易").click();
    assert.equal(await page.locator("#shopPanel").isVisible(), true);
    await page.click("#closeShopButton");
    await leaveEddie();
    // Fix draws and skill rolls after the guaranteed opening pounce.
    await page.evaluate(() => {
      Math.random = () => .999;
      const order = ["thrust", "heavy", "adjust", "guard", "focus"];
      for (const id of order) {
        const i = world.deck.findIndex((card) => card.cardId === id && !card.fatigue);
        world.deck.push(...world.deck.splice(i, 1));
      }
    });
    const staminaBeforeArrival = (await snapshot()).stamina;
    await move("node");
    assert.equal(await page.locator("#worldModalTitle").innerText(), "腐叶路口");
    assert.equal(await page.locator("#worldModalBody").textContent(), crossroadsDialogue.battle_intro.body);
    assert.equal(await page.evaluate(() => state.active), false);
    assert.deepEqual(await dialogueOptions(), ["进入战斗"]);
    await button("进入战斗").click();
    await page.waitForFunction(() => state.active);
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    assert.equal(await page.locator("#actionEventPanel").isVisible(), false);
    assert.equal((await snapshot()).stamina, staminaBeforeArrival - 1);
    assert.equal(await escape.isEnabled(), true);
    const initial = await roster();
    assert.equal(initial.target, "thomas");
    const plan = await page.evaluate(() => ({
      fixedCycle: Boolean(activeBattle.encounter.attackCycle),
      lead: getBattleIntents()[state.enemy.intents[0].intentIndex].id,
      countdowns: state.enemy.intents.map((entry) => entry.countdown),
      windup: getBattleIntents()[state.enemy.intents[0].intentIndex].windup,
      openingWindup: activeBattle.encounter.openingIntent.windup,
    }));
    assert.equal(plan.fixedCycle, false);
    assert.equal(plan.lead, "dungling_iron_stomp");
    assert.equal(plan.windup, pounceWindup);
    assert.equal(plan.countdowns[0], plan.openingWindup);
    await play("灰钢架势", "thomas");
    assert.match(await actor("thomas").innerText(), /格挡 14/);
    await play("观察");
    assert.match(await actor("thomas").innerText(), /16\/16 HP · 格挡 14/);
    assert.equal((await roster()).player, initial.player);
    await play("调整");
    assert.match(await actor("thomas").innerText(), /压制/);
    assert.equal((await roster()).target, "thomas");
    await play("葬仪重斩", "dungling");
    const wounded = await roster();
    assert.ok(wounded.monster > 0 && wounded.monster < initial.monster);
    assert.equal(wounded.target, "player");
    assert.equal(await escape.isDisabled(), true);
    await page.evaluate(async () => {
      while (state.node < 8) await advanceNode();
      renderAll();
    });
    const beforeFeeding = await roster();
    await page.click("#battleItems"); await page.click("#battleFlesh"); await actor("dungling").click(); await idle();
    const fed = await roster();
    assert.equal(fed.tick, beforeFeeding.tick + 1);
    assert.equal(fed.meat, beforeFeeding.meat - 1);
    assert.deepEqual(fed.hand, beforeFeeding.hand);
    assert.equal(fed.cards, beforeFeeding.cards);
    assert.equal(fed.target, null);
    await page.evaluate(async () => {
      const remaining = actorById("thomas").intents[0].countdown;
      for (let tick = 0; tick < remaining; tick++) await advanceNode();
      renderAll();
    });
    assert.equal(await actor("thomas").count(), 0);
    assert.equal(await escape.isEnabled(), true);
    await escape.click(); await returnToMap();
    const escaped = await snapshot();
    assert.equal(escaped.eventStates.thomasCrossroads.scene.opponent.hp, wounded.monster);
    assert.equal(escaped.flags.thomasFled, true);
    assert.equal(escaped.flags.thomasWound, "none");
    assert.equal(escaped.battlesWon, 0);
    assert.equal(escaped.inventory.freshFlesh || 0, fed.meat);
    // Recover before returning to finish the monster now that its full skill pool is active.
    await rest();
    await page.locator('[data-node-id="node"]').click();
    await page.waitForFunction(() => state.active);
    assert.equal((await roster()).monster, wounded.monster);
    assert.equal((await roster()).target, "player");
    assert.equal(await actor("thomas").count(), 0);
    assert.equal(await escape.isDisabled(), true);
    for (let turn = 0; turn < 45 && await page.evaluate(() => state.active); turn++) {
      const hand = page.locator("#hand .card");
      const hit = hand.filter({ has: page.locator("h3", { hasText: /葬仪重斩|穿甲突刺|短促刺击/ }) }).first();
      if (await hit.count()) { await play(await hit.locator("h3").innerText(), "dungling"); }
      else if (await page.locator("#refillButton").isEnabled()) { await page.click("#refillButton"); await idle(); }
      else {
        const card = hand.filter({ has: page.locator("h3", { hasText: /调整$|观察|灰钢架势/ }) }).first();
        await play(await card.locator("h3").innerText(), (await card.innerText()).includes("灰钢架势") ? "player" : null);
      }
    }
    await returnToMap();
    const won = await snapshot();
    assert.equal(won.eventStates.thomasCrossroads.scene.opponent.hp, 0);
    assert.equal(won.flags.crossroadsMonsterKilled, true);
    assert.equal(won.battlesWon, 1);
    await page.locator('[data-node-id="node"]').click();
    assert.match(await page.locator("#worldModalBody").innerText(), /粪怪倒在路口/);
    await move("eddie");
    assert.equal((await snapshot()).stamina, won.stamina);
    await page.keyboard.press("e");
    await talkEddie();
    assert.equal(await page.locator("#worldModalTitle").innerText(), "渔夫 艾迪");
    await leaveEddie();
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    console.log("PASS: same-node kill persisted after re-entry");

    // Wounding the survivor makes her independently hostile and prevents escape.
    await fresh();
    await page.evaluate(() => {
      Math.random = () => .999;
      for (const copy of world.deck.filter((card) => ["quick", "thrust"].includes(card.cardId))) {
        world.deck.splice(world.deck.indexOf(copy), 1);
        world.deck.push(copy);
      }
    });
    await move("eddie"); await leaveEddie(); await move("node");
    await button("进入战斗").click();
    await page.waitForFunction(() => state.active);
    await play("短促刺击", "thomas");
    assert.match(await actor("thomas").innerText(), /9\/16 HP/);
    assert.equal(await actor("thomas").getAttribute("data-stance"), "hostile");
    assert.equal(await escape.isDisabled(), true);
    await play("穿甲突刺", "thomas");
    assert.equal(await actor("thomas").count(), 0);
    assert.equal(await escape.isDisabled(), true);
    await page.click("#battleItems"); await page.click("#battleFlesh"); await actor("dungling").click(); await idle();
    await escape.click(); await returnToMap();
    const death = await snapshot();
    assert.equal(death.flags.thomasKilled, true);
    assert.equal(death.flags.thomasRescue, "dead");
    assert.equal(death.flags.thomasLocation, null);
    assert.equal(death.eventStates.thomasCrossroads.scene.opponent.hp, initial.monster);
    console.log("PASS: wounding Lucy makes her hostile independently, and her death reaches World");

    // A second encounter starts through the public bridge. A hostile newcomer joins on
    // the very tick spent feeding the primary opponent; neither action resets the board.
    await fresh();
    await page.evaluate(() => {
      window.testInteraction = BattleBridge.startBattle("dungling", {
        playerHp: 45, playerMaxHp: 66, items: { freshFlesh: 2 },
        cardInstances: ["quick", "quick", "mend", "thrust", "guard"],
        encounter: {
          opponent: { stance: "hostile", targetId: "player", acceptsFlesh: true, hostileWhenHit: true },
          participants: [{ id: "visitor", name: "路人", hp: 8, maxHp: 16, joinAt: 1,
            stance: "hostile", targetId: "player", intents: [{ name: "挥击", damage: 7, countdown: 1 }] }],
          attackCycle: { skillId: "dungling_funeral_chime", first: 1, interval: 3 },
        },
      });
    });
    await page.waitForFunction(() => state.active);
    const beforeItem = await roster();
    assert.equal(await actor("visitor").count(), 0);
    await page.click("#battleItems"); await page.click("#battleFlesh");
    await page.keyboard.press("Escape");
    assert.deepEqual(await roster(), beforeItem);
    await page.click("#battleItems"); await page.click("#battleFlesh"); await actor("dungling").click(); await idle();
    assert.equal((await roster()).tick, 1);
    assert.equal((await roster()).player, 45, "the one-tick item cancels the due attack");
    assert.deepEqual((await roster()).hand, beforeItem.hand);
    assert.equal(await actor("visitor").count(), 1);
    assert.match(await escape.getAttribute("title"), /路人/);
    await play("饮下残露", "visitor");
    assert.match(await actor("visitor").innerText(), /16\/16 HP/);
    assert.equal((await roster()).player, 38);
    await play("短促刺击", "visitor");
    assert.match(await actor("visitor").innerText(), /9\/16 HP/);
    assert.equal((await roster()).monster, beforeItem.monster);
    await play("短促刺击", "dungling");
    assert.equal((await roster()).target, "player");
    await play("穿甲突刺", "visitor");
    assert.equal(await actor("visitor").count(), 0);
    assert.equal(await escape.isDisabled(), true, "hitting the feeding monster restores hostility");
    await page.click("#battleItems"); await page.click("#battleFlesh"); await actor("dungling").click(); await idle();
    assert.equal(await escape.isEnabled(), true);
    await escape.click(); await page.click("#endOverlay.visible #restartButton");
    const result = await page.evaluate(() => window.testInteraction);
    assert.equal(result.result, "Escape");
    assert.deepEqual(result.itemsUsed, { freshFlesh: 2 });
    assert.equal(result.scene.participants[0].hp, 0);
    await fresh();
    await page.evaluate(() => {
      world.sacrificed.heart = true;
      window.testInteraction = BattleBridge.startBattle("dungling", {
        cardInstances: ["delay", "bleed", "adjust", "guard", "focus"],
        encounter: {
          opponent: { stance: "neutral", targetId: "thomas" },
          participants: [{ id: "thomas", name: "露西", hp: 30, maxHp: 30, stance: "neutral",
            intents: [{ action: "flee", name: "逃离", countdown: 6 }] }],
          attackCycle: { skillId: "dungling_funeral_chime", first: 8, interval: 3 },
        },
      });
    });
    await page.waitForFunction(() => state.active);
    await play("割裂时序", "thomas");
    assert.match(await actor("thomas").locator(".overhead-intent").getAttribute("aria-label"), /逃离 · 7 刻/);
    assert.match(await actor("dungling").locator(".overhead-intent").getAttribute("aria-label"), /7 刻/);
    await play("刻血", "thomas");
    assert.match(await actor("thomas").innerText(), /28\/30 HP/);
    await play("观察");
    assert.match(await actor("thomas").innerText(), /22\/30 HP/);
    assert.equal((await roster()).monster, beforeItem.monster);
    await escape.click(); await page.click("#endOverlay.visible #restartButton"); await page.evaluate(() => window.testInteraction);
    await fresh(); await move("eddie"); await leaveEddie(); await rest(); await move("node");
    await page.waitForFunction(() => state.active);
    assert.equal((await snapshot()).flags.thomasRescue, "self_fled");
    assert.equal(await actor("thomas").count(), 0);
    assert.equal((await roster()).target, "player");
    assert.equal(await page.locator("#actionEventPanel").isVisible(), false);
    console.log("PASS: first visit after long rest opens the timeline with the monster alone");
    assert.deepEqual(errors, []);
    console.log("PASS: same-tick item, cancel without cost, mid-battle arrival, persistent hostility, targeted heal and damage");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
