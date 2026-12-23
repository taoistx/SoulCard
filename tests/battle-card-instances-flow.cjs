// Integration checks against the real battle module and WebGL stage.
const assert = require("node:assert/strict");
const swing = require("../battle-data/combatants/dungling.json").skills.find(({ id }) => id === "dungling_funeral_chime");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.DUNGEON_URL || "http://127.0.0.1:8765";
(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || "msedge", args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  async function start(enemyId) {
    await page.evaluate((id) => { closeWorldModal(); window.testBattle = runBattle(id, "regression", { prepaid: true }); }, enemyId);
    await page.waitForFunction(() => state?.active);
    await page.evaluate(() => { state.enemy.intents.forEach((entry) => { entry.countdown += 100; }); });
  }
  async function finish(result = "Escape") {
    await page.evaluate((value) => {
      if (value === "Escape") state.enemy.stance = "neutral";
      finishBattle(value);
    }, result);
    await page.waitForSelector("#endOverlay.visible"); await page.click("#restartButton");
    await page.evaluate(() => window.testBattle);
  }
  try {
    await page.goto(base); await page.waitForFunction(() => !document.querySelector("#startButton").disabled); await page.click("#startButton");
    await page.evaluate(() => {
      world.deck[0].fatigue = 2; world.knowledge.dungLore = true;
      addCard("preRead"); addCard("chase"); addCard("chase");
    });
    await start("dungling");
    const refillButton = page.locator("#refillButton");
    assert.equal(await refillButton.locator("small").innerText(), "6");
    assert.match(await page.evaluate(async () => {
      try { await BattleBridge.startBattle("dungling"); return "unexpected"; } catch (error) { return error.message; }
    }), /already active/);
    const handLimit = await page.evaluate(async () => {
      const starting = state.hand.length;
      drawCards(4);
      const before = state.deck.length;
      resolveCard(CARD_LIBRARY.adjust, { target: state.player, effectiveCost: 1 });
      const after = state.deck.length;
      const scryBlocked = !await resolveScry(CARD_LIBRARY.preRead) && state.deck.length === after;
      const spare = state.deck.pop();
      state.discard.push(spare);
      returnPlayedCardToHand(getBattleCard(spare));
      renderAll();
      return { starting, drawn: before - after, hand: state.hand.length, aligned: state.handCostDeltas.length,
        scryBlocked, spareInDiscard: state.discard.includes(spare) };
    });
    assert.deepEqual(handLimit, { starting: 5, drawn: 1, hand: 10, aligned: 10, scryBlocked: true, spareInDiscard: true });
    assert.equal(await page.locator("#hand .card").count(), 10);
    assert.equal(await page.locator("#hand .card-key").last().innerText(), "0");

    await page.evaluate(() => {
      state.hand = activeBattle.cardInstances.slice(0, 3);
      state.handCostDeltas = [0, 0, 0];
      state.deck = activeBattle.cardInstances.slice(3);
      state.discard = [];
      state.player.tolerance = 8;
      state.player.pain = 3;
      state.player.survivePainRelease = true;
      renderAll();
    });
    // Directly resolving Adjust above reduced the opening CD by two without advancing time.
    assert.match(await refillButton.getAttribute("aria-label"), /消耗 4 刻.*清除疼痛，保留耐受/);
    await refillButton.click();
    await page.waitForFunction(() => !processingActions);
    assert.deepEqual(await page.evaluate(() => ({
      tick: state.node, hand: state.hand.length, defense: [state.player.tolerance, state.player.pain, Boolean(state.player.survivePainRelease)],
      discarded: activeBattle.cardInstances.slice(0, 3).every((card) => state.discard.includes(card)),
    })), { tick: 4, hand: 5, defense: [8, 0, true], discarded: true });
    assert.equal(await refillButton.isEnabled(), true);
    assert.match(await refillButton.getAttribute("aria-label"), /消耗 6 刻/);
    await refillButton.click();
    await page.waitForFunction(() => !processingActions);
    const cooldown = await page.evaluate(async () => {
      const tick = state.node;
      const steps = [getRefillCost()];
      for (let i = 0; i < 6; i++) {
        await advanceNode();
        steps.push(getRefillCost());
      }
      renderAll();
      return { tick, steps };
    });
    assert.deepEqual(cooldown, { tick: 10, steps: [6, 5, 4, 3, 2, 1, 1] });

    assert.deepEqual(await page.evaluate(() => {
      const hp = state.player.hp;
      damagePlayer(2, "测试攻击", { preserveBreakProgress: true });
      const defense = [state.player.tolerance, state.player.pain, hp - state.player.hp];
      clearTolerance(state.player);
      return defense;
    }), [6, 2, 0]);

    await page.evaluate(() => {
      const tired = activeBattle.cardInstances[0];
      state.hand = [tired]; state.handCostDeltas = [0]; state.deck = []; state.discard = [];
      enqueueAction(performReplenish);
    });
    await page.waitForFunction(() => !processingActions);
    assert.equal(await page.evaluate(() => state.hand[0].fatigue), 2);
    assert.equal(await page.locator("#hand .card-art .card-fatigue").innerText(), "透支2");
    assert.equal(await page.locator("#hand .card").evaluate(card => getComputedStyle(card).filter), "none");
    await page.evaluate(() => {
      const tired = activeBattle.cardInstances[0], other = activeBattle.cardInstances[1];
      state.hand = []; state.handCostDeltas = []; state.discard = []; state.deck = [other, tired];
      enqueueAction(() => resolveScry(CARD_LIBRARY.preRead));
    });
    await page.waitForFunction(() => state.choice?.kind === "deck");
    assert.deepEqual(await page.locator("#hand .card-art").allTextContents(), ["透支2", ""]);
    await page.locator("#hand .card").first().click();
    await page.waitForFunction(() => !processingActions);
    assert.deepEqual(await page.evaluate(() => ({ identity: state.hand[0] === activeBattle.cardInstances[0], fatigue: state.hand[0].fatigue, other: state.deck[0].instanceId })), { identity: true, fatigue: 2, other: "card_2" });

    const nonWinningClashes = await page.evaluate(() => {
      const card = CARD_LIBRARY.quick;
      const enemyPoise = state.enemy.poise;
      const playerHp = state.player.hp;
      const enemyHp = state.enemy.hp;
      state.enemy.poise = 1;
      const results = [0, 2].map((difference) => {
        const before = state.player.hp;
        const enemyAttack = getPreviewCardDamage(card, state.node, state.enemy, true) + difference;
        resolveClash({ name: "测试攻击" }, card, state.enemy, enemyAttack);
        return { poise: state.enemy.poise, remaining: state.enemy.breakRemaining, playerLoss: before - state.player.hp };
      });
      state.enemy.poise = enemyPoise;
      state.player.hp = playerHp;
      return { results, enemyLoss: enemyHp - state.enemy.hp };
    });
    assert.deepEqual(nonWinningClashes, { results: [
      { poise: 1, remaining: 0, playerLoss: 0 },
      { poise: 1, remaining: 0, playerLoss: 2 },
    ], enemyLoss: 0 });

    const clash = await page.evaluate(async () => {
      const copies = activeBattle.cardInstances.filter((card) => card.cardId === "chase");
      state.hand = []; state.handCostDeltas = []; state.deck = []; state.discard = [copies[1]];
      state.enemy.observation = 2;
      state.enemy.intents[0].intentIndex = 1; state.enemy.intents[0].countdown = 1;
      const before = state.enemy.hp;
      await performCardPlay(copies[0]);
      return { returned: state.hand[0] === copies[0], untouched: state.discard[0] === copies[1], damage: before - state.enemy.hp,
        poise: state.enemy.poise, observation: state.enemy.observation };
    });
    // (10 base + 1 equipment) × 1.5 observation × 1.15 knowledge rounds to 19.
    assert.deepEqual(clash, { returned: true, untouched: true, damage: 19 - swing.damage, poise: 2, observation: 1 });
    const windowState = await page.evaluate(async () => {
      const chase = state.hand[0];
      // Land the remaining two clashes against Hu Luan Hui Ji.
      for (let i = 0; i < 2; i++) {
        state.enemy.intents[0].intentIndex = 1;
        state.enemy.intents[0].countdown = 1;
        const index = state.hand.indexOf(chase);
        state.hand.splice(index, 1);
        state.handCostDeltas.splice(index, 1);
        await performCardPlay(chase);
      }
      const remaining = state.enemy.breakRemaining;
      const costs = [getEffectiveCardCost(CARD_LIBRARY.heavy), getEffectiveCardCost(CARD_LIBRARY.adjustStance), getRefillCost()];
      const start = state.node;
      const next = state.enemy.intents[0].countdown;
      await performReplenish();
      const refillDuringBreak = getRefillCost();
      while (state.enemy.breakRemaining > 1) await advanceNode();
      await performReplenish();
      return { remaining, costs, refillDuringBreak, refillAfterBreak: getRefillCost(), elapsed: state.node - start,
        frozen: state.enemy.intents[0].countdown === next, poise: state.enemy.poise };
    });
    assert.deepEqual(windowState, { remaining: 5, costs: [1, 0, 1], refillDuringBreak: 1, refillAfterBreak: 6,
      elapsed: 5, frozen: true, poise: 3 });
    await finish();
    assert.equal(await page.evaluate(() => WorldGame.getState().deck[0].fatigue), 2);
    await start("dungling");
    assert.equal(await page.evaluate(() => activeBattle.cardInstances[0].fatigue), 2);
    await finish("Lose");
    assert.equal(await page.evaluate(() => WorldGame.getState().deck[0].fatigue), 2);
    console.log("PASS: hand limits, refill cooldown, clash outcome, stagger, card identity and cross-battle fatigue");

    await page.evaluate(() => startNewRun());
    await page.evaluate(() => { world.knowledge.dungLore = true; });
    await start("dung_swarm");
    assert.equal(await refillButton.locator("small").innerText(), "6");
    assert.equal(await page.evaluate(() => activeBattle.damageMultiplier), 1.15);
    const groupDeck = await page.evaluate(() => ({
      battleIds: activeBattle.cardInstances.map((card) => card.instanceId),
      worldIds: world.deck.map((card) => card.instanceId),
      sweepInHand: state.hand.some((card) => card.cardId === "sweep"),
      temporaryCard: activeBattle.cardInstances.some((card) => card.temporary),
    }));
    assert.deepEqual(groupDeck.battleIds, groupDeck.worldIds);
    assert.equal(groupDeck.sweepInHand, false);
    assert.equal(groupDeck.temporaryCard, false);
    let result = await page.evaluate(async () => {
      state.enemy.ignition = 1;
      const before = state.enemy.hp;
      await advanceNode();
      return before - state.enemy.hp;
    });
    assert.equal(result, 2);
    result = await page.evaluate(() => {
      const card = getBattleCard(activeBattle.cardInstances[0]);
      const preview = getPreviewCardDamage(card), before = state.enemy.hp;
      resolveCard(card, { effectiveCost: 1 });
      return { preview, damage: before - state.enemy.hp };
    });
    assert.deepEqual(result, { preview: 8, damage: 8 });
    result = await page.evaluate(async () => {
      const instance = activeBattle.cardInstances.find((card) => card.cardId === "adjustStance");
      instance.fatigue = 2; state.hand = []; state.handCostDeltas = []; state.discard = []; state.deck = [activeBattle.cardInstances[0]];
      state.enemy.ignition = 0;
      const before = state.node;
      await performCardPlay(instance, -5);
      return { elapsed: state.node - before, hand: state.hand.length, fatigue: instance.fatigue };
    });
    assert.deepEqual(result, { elapsed: 2, hand: 0, fatigue: 2 });
    const beforeAttack = await page.evaluate(() => {
      const [attack, other] = activeBattle.cardInstances;
      attack.fatigue = 2;
      other.fatigue = 3;
      state.hand = [attack]; state.handCostDeltas = [0]; state.deck = [other];
      state.enemy.observation = 2;
      const damage = getPreviewCardDamage(getBattleCard(attack));
      renderAll();
      return { node: state.node, hp: state.enemy.hp, damage };
    });
    assert.equal(beforeAttack.damage, 12);
    assert.equal(await page.locator("#hand .card-time").innerText(), "3");
    await page.locator("#hand .card").press("Enter");
    await page.waitForFunction(() => !processingActions);
    assert.deepEqual(await page.evaluate(({ node, hp }) => ({
      elapsed: state.node - node, damage: hp - state.enemy.hp,
      playedFatigue: activeBattle.cardInstances[0].fatigue, otherFatigue: activeBattle.cardInstances[1].fatigue,
      observation: state.enemy.observation,
    }), beforeAttack), { elapsed: 3, damage: 12, playedFatigue: 0, otherFatigue: 3, observation: 1 });
    await finish("Win");
    assert.equal(await page.evaluate(() => world.deck.some((card) => card.temporary || card.cardId === "sweep")), false);
    assert.deepEqual(await page.evaluate(() => world.deck.slice(0, 2).map((card) => card.fatigue)), [0, 3]);
    await page.evaluate(() => {
      addItem("healingBoots");
      equipItem("healingBoots", "feet");
      world.deck[0].fatigue = 1;
    });
    await start("dungling");
    // 两张攻击牌和此前未成功结算的快速换架都带有透支。
    assert.match(await page.locator("#combatLog").textContent(), /精力之靴使 3 张卡牌各减少 1 层透支/);
    assert.deepEqual(await page.evaluate(() => activeBattle.cardInstances.slice(0, 2).map(card => card.fatigue)), [0, 2]);
    await finish("Win");
    assert.deepEqual(await page.evaluate(() => world.deck.slice(0, 2).map(card => card.fatigue)), [0, 2]);
    await page.evaluate(() => unequipSlot("feet"));
    await page.evaluate(() => closeWorldModal());
    await page.click("#longRestButton");
    await page.getByRole("button", { name: /长休到次日/ }).click();
    assert.equal(await page.evaluate(() => world.deck.every((card) => card.fatigue === 0)), true);
    console.log("PASS: fatigue adds time and retains effects, clears only the copy played successfully, and long rest clears the whole deck");

    await page.evaluate(() => { closeWorldModal(); addItem("rustySword"); addItem("greatSword"); addItem("heavyArmor"); addItem("ladyHat"); });
    await page.click("#characterButton");
    await page.click('[data-equip-item="rustySword"][data-equip-slot="leftHand"]');
    assert.equal(await page.evaluate(() => WorldGame.getState().equipment.leftHand), "rustySword");
    await page.click('[data-equip-item="rustySword"][data-equip-slot="rightHand"]');
    assert.equal(await page.evaluate(() => WorldGame.getState().equipment.leftHand), null);
    await page.click('[data-equip-item="greatSword"]');
    assert.equal(await page.evaluate(() => WorldGame.getState().equipment.leftHand), "greatSword");
    assert.equal(await page.evaluate(() => WorldGame.getState().equipment.rightHand), "greatSword");
    await page.click('[data-unequip-slot="rightHand"]');
    assert.equal(await page.evaluate(() => WorldGame.getState().equipment.leftHand), null);
    for (const [id, slot] of [["heavyArmor", "body"], ["ladyHat", "head"]]) {
      await page.click(`[data-equip-item="${id}"]`); await page.click(`[data-unequip-slot="${slot}"]`);
      assert.equal(await page.evaluate((key) => WorldGame.getState().equipment[key], slot), null);
    }
    await page.click("#closeCharacterButton");
    await page.evaluate(() => { world.deck[0].fatigue = 3; chooseInnateCard("eddie"); });
    await page.locator("#worldModalOptions button").first().click();
    assert.equal(await page.evaluate(() => world.deck.some((card) => card.instanceId === "card_1")), false);
    assert.equal(await page.evaluate(() => world.deck.find((card) => card.instanceId === "card_2").fatigue), 0);
    assert.equal(await page.evaluate(() => world.innateCardId), "quick");
    assert.equal(await page.evaluate(() => WorldGame.getState().deck.length), 9);
    assert.deepEqual(errors, []);
    console.log("PASS: equipment hands/two-hand/body/head unequip and exact-copy internalization");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
