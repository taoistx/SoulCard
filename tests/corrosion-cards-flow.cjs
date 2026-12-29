const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const catalog = require("../card-catalog.js");
const delayCard = [catalog.timeSlice, catalog.delay].find((card) => card?.cost === 0 && card.delay > 0);
assert.ok(delayCard, "The replay regression needs an enabled zero-cost delay card");

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || "msedge", args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const waitForPlay = () => page.waitForFunction(() => !processingActions);
  async function play(id, target = "player") {
    await page.evaluate(([id, target]) => playCard(putInHand(id), target), [id, target]);
    await waitForPlay();
  }

  try {
    await page.goto(process.env.DUNGEON_URL || "http://127.0.0.1:8765");
    await page.waitForFunction(() => !document.querySelector("#startButton").disabled);
    await page.click("#startButton");
    await page.evaluate((delayCardId) => {
      closeWorldModal();
      world.equipment.leftHand = world.equipment.rightHand = null;
      world.sacrificed.heart = true;
      window.battleResult = BattleBridge.startBattle("dungling", {
        playerHp: 150, playerMaxHp: 150,
        encounter: { attackCycle: { first: 100, interval: 100, skillId: "dungling_funeral_chime" } },
        cardInstances: ["makeFire", "cut", "feint", "disrupt", "lingeringMind", "wayOfSword", "iaiSlash",
          "counterCut", "clashTempo", "rage", "bruteSurvival", "thrust", "hatred", "painCycle", "echo", "glimpse",
          delayCardId, "seizeMoment", "willpower", "meditate", "wormInfestation", "absorbWorm", "fleshCurse",
          "wormBurst", "reversePain", "transferPain", "overdrawFuture", "adrenaline", "painReflex", "regulateBreath",
          "revenge", "unyielding", "execute", "ambush", "swordmasterSlash", "trudge", "quick"],
      });
      window.putInHand = (id) => {
        const copy = activeBattle.cardInstances.find((entry) => entry.cardId === id);
        const held = state.hand.indexOf(copy);
        if (held >= 0) return held;
        state.deck = state.deck.filter((entry) => entry !== copy);
        state.discard = state.discard.filter((entry) => entry !== copy);
        if (state.hand.length === MAX_HAND_SIZE) {
          state.deck.unshift(state.hand.pop());
          state.handCostDeltas.pop();
        }
        state.hand.push(copy);
        state.handCostDeltas.push(0);
        renderAll();
        return state.hand.length - 1;
      };
    }, delayCard.id);
    await page.waitForFunction(() => state.active);

    await page.evaluate(() => {
      state.enemy.hp = state.enemy.maxHp = 500;
      state.enemy.intents[0].intentIndex = 0;
      playCard(putInHand("makeFire"), "player");
    });
    assert.equal(await page.evaluate(() => state.node), 0);
    await page.getByRole("button", { name: /^取火，/ }).press("Enter");
    await waitForPlay();
    assert.deepEqual(await page.evaluate(() => [state.enemy.hp, state.enemy.ignition, activeBattle.items.flammable]), [490, 1, undefined]);

    const burn = await page.evaluate(async () => {
      changeCombatStacks(state.enemy, "ignition", 1);
      const swing = getBattleIntents(state.enemy)[1];
      const first = { intentIndex: 1, countdown: 2, interruptDamage: swing.interruptThreshold - 2 };
      const second = { intentIndex: 1, countdown: 3, interruptDamage: 0 };
      state.enemy.intents = [first, second, { intentIndex: 1, countdown: 90 }];
      const start = state.enemy.hp;
      const samples = [];
      for (let i = 0; i < 4; i++) {
        await advanceNode();
        samples.push([start - state.enemy.hp, state.enemy.ignition, state.enemy.intents[0] === second]);
      }
      return samples;
    });
    assert.deepEqual(burn, [[2, 1, true], [4, 1, true], [6, 0, false], [6, 0, false]]);

    await play("trudge");
    await play("trudge");
    const beforeCharge = await page.evaluate(() => {
      putInHand("quick");
      return state.enemy.hp;
    });
    assert.deepEqual(await page.evaluate(() => [
      getPreviewCardDamage(CARD_LIBRARY.quick), getPreviewCardDamage(CARD_LIBRARY.makeFire),
      actorStatus(state.player).includes("蓄力 2"),
    ]), [catalog.quick.damage + 14, catalog.makeFire.damage, true]);
    await play("quick", "dungling");
    assert.deepEqual(await page.evaluate((hp) => [
      hp - state.enemy.hp, state.player.charge, getPreviewCardDamage(CARD_LIBRARY.quick),
    ], beforeCharge), [catalog.quick.damage + 14, 0, catalog.quick.damage]);

    await play("hatred");
    await play("cut", "dungling");
    assert.equal(await page.evaluate(() => state.enemy.wounds), 4);
    const wounds = await page.evaluate(async () => {
      state.enemy.intents[0].countdown = 1;
      const before = state.enemy.hp;
      await advanceNode();
      const loss = before - state.enemy.hp;
      state.enemy.intents[0] = { intentIndex: 1, countdown: 7, interruptDamage: 0 };
      return loss;
    });
    assert.equal(wounds, 4);
    await play("feint", "dungling");
    await play("feint", "dungling");
    const weakened = await page.evaluate(() => {
      const entry = state.enemy.intents[0];
      const skill = intentOf(state.enemy, entry);
      return { countdown: entry.countdown, damage: getIntentDamage(skill, entry), expected: BattleField.roundDamage(skill.damage * 0.75 ** 2) };
    });
    assert.equal(weakened.countdown, 3);
    assert.equal(weakened.damage, weakened.expected);
    await page.evaluate(() => {
      const entry = state.enemy.intents[0];
      entry.interruptDamage = intentOf(state.enemy, entry).interruptThreshold - 1;
    });
    await play("disrupt", "dungling");
    assert.deepEqual(await page.evaluate(() => {
      const e = state.enemy, entry = e.intents[0];
      const remaining = intentOf(e, entry).interruptThreshold - entry.interruptDamage;
      const interrupted = registerPreemptiveDamage(e.poise + 1);
      return [remaining, interrupted, entry !== e.intents[0]];
    }), [1, true, true]);
    assert.deepEqual(await page.evaluate(() => [activeBattle.items.sporePowder, state.enemy.intents[0].damageMultiplier]), [undefined, undefined]);

    await play("lingeringMind");
    await play("wayOfSword");
    const beforeIai = await page.evaluate(() => [state.node, state.enemy.hp, state.player.tolerance]);
    await play("iaiSlash", "dungling");
    assert.deepEqual(await page.evaluate(([node, hp, tolerance]) =>
      [state.node - node, hp - state.enemy.hp, state.player.tolerance - tolerance], beforeIai), [4, 45, 15]);

    await page.evaluate(() => {
      state.enemy.intents[0] = { intentIndex: 1, countdown: 1, interruptDamage: 0 };
      state.enemy.wounds = 0;
    });
    const beforeClash = await page.evaluate(() => state.node);
    await play("counterCut", "dungling");
    assert.deepEqual(await page.evaluate((node) => [state.node - node, getEffectiveCardCost(CARD_LIBRARY.clashTempo)], beforeClash), [1, 0]);
    await play("clashTempo", "dungling");
    assert.equal(await page.evaluate(() => getEffectiveCardCost(CARD_LIBRARY.clashTempo)), 2);

    await page.evaluate(() => advanceNode());
    await play("painCycle", "dungling");
    await play(delayCard.id, "dungling");
    const recorded = await page.evaluate(() => {
      const index = putInHand("painCycle");
      return [state.enemy.intents[0].countdown, getEffectiveHandCardCost(index)];
    });
    assert.equal(recorded[1], 2);
    await play("painCycle", "dungling");
    assert.equal(await page.evaluate(() => state.enemy.intents[0].countdown), recorded[0] - 2 + delayCard.delay);

    const beforeSlash = await page.evaluate(() => state.enemy.hp);
    await play("cut", "dungling");
    assert.equal(await page.evaluate((hp) => hp - state.enemy.hp, beforeSlash), 2);
    await play("echo");
    assert.equal(await page.evaluate(() => state.hand.includes(state.lastOtherCard) && state.lastOtherCard.cardId === "cut"), true);

    await page.evaluate((delayCardId) => {
      const ids = ["cut", delayCardId, "wayOfSword", "iaiSlash"];
      const known = ids.map((id) => activeBattle.cardInstances.find((copy) => copy.cardId === id));
      const glimpse = activeBattle.cardInstances.find((copy) => copy.cardId === "glimpse");
      state.deck = [{ instanceId: "peek_quick", cardId: "quick", fatigue: 0 }, ...known];
      state.discard = [];
      state.hand = [glimpse]; state.handCostDeltas = [0];
      renderAll();
    }, delayCard.id);
    await page.getByRole("button", { name: /^窥视，/ }).press("Enter");
    await page.getByRole("button", { name: "选择 剑之道" }).click();
    await page.getByRole("button", { name: "选择 切割" }).click();
    await waitForPlay();
    assert.deepEqual(await page.evaluate(() => ({
      hand: state.hand.map((copy) => copy.cardId),
      deck: state.deck.map((copy) => copy.cardId),
    })), { hand: ["wayOfSword", "cut"], deck: ["quick", delayCard.id, "iaiSlash"] });

    await page.evaluate(() => {
      state.enemy.wounds = 5;
      state.enemy.intents[0].countdown = 80;
      state.player.hp = 100;
    });
    const beforeWorms = await page.evaluate(() => state.enemy.hp);
    await play("wormInfestation", "dungling");
    assert.deepEqual(await page.evaluate((hp) => [hp - state.enemy.hp, state.enemy.wounds, state.enemy.worms], beforeWorms), [15, 0, 5]);
    await page.evaluate(() => { state.enemy.worms = 1; });
    await play("absorbWorm", "dungling");
    assert.deepEqual(await page.evaluate(() => [state.player.hp, state.enemy.worms]), [105, 0]);

    await page.evaluate(() => {
      state.enemy.breakRemaining = 0;
      state.enemy.poise = 3;
      state.enemy.intents = [{ intentIndex: 1, countdown: 90, interruptDamage: 0 }];
    });
    await play("rage");
    await play("bruteSurvival");
    await play("wayOfSword");
    const beforeThrust = await page.evaluate(() => [state.node, state.enemy.hp]);
    await play("thrust", "dungling");
    assert.deepEqual(await page.evaluate(([node, hp]) => [state.node - node, hp - state.enemy.hp], beforeThrust), [3, 44]);

    await page.evaluate(() => { clearTolerance(state.player); state.player.pain = 10; });
    await play("meditate");
    assert.equal(await page.evaluate(() => state.player.pain), 7);
    await play("reversePain");
    assert.deepEqual(await page.evaluate(() => [state.player.tolerance, state.player.pain]), [7, 0]);
    await page.evaluate(() => { state.player.pain = 9; });
    const beforeTransfer = await page.evaluate(() => state.enemy.hp);
    await play("transferPain", "dungling");
    assert.deepEqual(await page.evaluate((hp) => [hp - state.enemy.hp, state.player.pain], beforeTransfer), [9, 0]);

    await play("willpower");
    assert.deepEqual(await page.evaluate((pile) => [
      state.player.tolerance, state.player.survivePainRelease, state[pile].some((copy) => copy.cardId === "willpower"),
    ], catalog.willpower.exhaust ? "exhausted" : "discard"), [7 + catalog.willpower.tolerance, true, true]);
    await page.evaluate(() => {
      state.player.hp = 10;
      damagePlayer(50, "测试疼痛结算", { preserveBreakProgress: true });
    });
    assert.deepEqual(await page.evaluate(() => [state.player.hp, state.player.pain]), [1, 0]);

    await page.evaluate(() => { state.player.hp = 100; });
    await play("fleshCurse", "dungling");
    await play("adrenaline");
    const beforeAdrenaline = await page.evaluate(() => state.node);
    await play("regulateBreath");
    assert.deepEqual(await page.evaluate((node) => [state.node - node, state.player.hp, state.enemy.worms], beforeAdrenaline), [0, 95, 1]);
    await play("overdrawFuture");
    const overdraft = await page.evaluate(async () => {
      const damage = [];
      for (let i = 0; i < 5; i++) {
        const hp = state.player.hp;
        await advanceNode();
        damage.push(hp - state.player.hp);
      }
      return damage;
    });
    assert.deepEqual(overdraft, [4, 4, 4, 4, 0]);

    const directHits = await page.evaluate(() => {
      const { enemy, player } = state;
      const card = CARD_LIBRARY.quick;
      const attack = getBattleIntents().find((intent) => intent.id === "dungling_funeral_chime");
      clearTolerance(player);
      clearTolerance(enemy);
      const outgoing = resolveCard(card, { target: enemy });
      enemy.tolerance = 1;
      const pain = resolveCard(card, { target: enemy });
      const spell = resolveCard(CARD_LIBRARY.bleed, { target: enemy });
      const incoming = resolveActorAttack(enemy, attack, attack.damage);
      const clash = resolveActorAttack(enemy, attack, attack.damage, card, enemy);
      const results = [outgoing, pain, spell, incoming];
      return { damaged: results.every((hit) => hit.dealt > 0), direct: [...results, clash].map((hit) => hit.directHit),
        clash: Boolean(clash.clash) };
    });
    assert.deepEqual(directHits, { damaged: true, direct: [true, false, false, true, false], clash: true });

    await page.evaluate(() => {
      state.enemy.hp = 49;
      enterEnemyBreak(state.enemy, "测试");
    });
    await play("execute", "dungling");
    assert.deepEqual(await page.evaluate(() => [state.enemy.hp, state.hand.some((copy) => copy.cardId === "execute")]), [0, true]);
    const result = await page.evaluate(() => {
      returnBattleResult();
      return window.battleResult;
    });
    assert.equal(result.result, "Win");
    assert.deepEqual(result.itemsUsed, {});
    assert.deepEqual(errors, []);
    console.log("PASS: corrosion cards, enemy-only unit targeting for fire, material-free fire and disruption, ignition, recovery and replay");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
