const assert = require("node:assert/strict");
const cards = require("../card-catalog.js");
const swing = require("../battle-data/combatants/dungling.json").skills.find(({ id }) => id === "dungling_funeral_chime");

(async () => {
  const { browser, page, errors, fresh, finishBattle } = await require("./sediment-browser.cjs")();
  const idle = () => page.waitForFunction(() => !processingActions);
  const currentLabel = page.locator("#timeline .turn-current-label");
  const ticks = page.locator("#timeline .turn-cell");
  const refill = page.locator("#refillButton");
  const innate = page.locator('#battleSkills [data-skill="innate"]');
  const snapshot = () => page.evaluate(() => ({
    node: state.node, cd: state.player.refillCooldown, hp: state.player.hp,
    tolerance: state.player.tolerance, pain: state.player.pain, protection: state.player.protection || 0,
    guards: state.hand.filter((card) => card.cardId === "shieldGuard").length, hand: state.hand.length,
  }));
  async function start(participants = [], cardInstances = ["endure", "persist", "counterCut", "quick", "thrust",
    "quick", "quick", "thrust", "focus", "persist", "quick", "quick"]) {
    await page.evaluate(({ participants, cardInstances, skillId }) => {
      window.timelineBattle = BattleBridge.startBattle("dungling", {
        playerHp: 35, playerMaxHp: 66, items: { freshFlesh: 1 }, cardInstances,
        encounter: {
          opponent: { stance: "neutral", targetId: null, intents: [], hostileWhenHit: true },
          attackCycle: { skillId, first: 3, interval: 3 }, participants,
        },
      });
    }, { participants, cardInstances, skillId: swing.id });
    await page.waitForFunction(() => state.active);
    assert.equal(await page.locator("#toggleBattleHud").getAttribute("aria-expanded"), "false");
    return snapshot();
  }
  async function play(cardId, target = "player") {
    await page.evaluate(({ cardId, target }) => {
      const index = state.hand.findIndex((card) => card.cardId === cardId);
      if (index < 0) throw new Error(`Missing test card ${cardId}`);
      playCard(index, target);
    }, { cardId, target });
    await idle();
  }

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await fresh();
    await page.evaluate(() => {
      Object.assign(world.equipment, {
        leftHand: "shield", body: "asceticRobe", head: "thornCrown", brain: "storagePouch",
      });
      world.innateCardId = "focus";
    });
    assert.deepEqual(await start(), { node: 0, cd: 1, hp: 35, tolerance: 0, pain: 0, protection: 0, guards: 0, hand: 5 });
    assert.equal(await currentLabel.isVisible(), true);
    assert.equal(await currentLabel.innerText(), "静止");
    assert.equal(await page.locator("#timeline.timeline-static").count(), 1);
    assert.equal(await ticks.count(), 13);
    assert.equal(await ticks.last().locator(".turn-number").innerText(), "12");
    assert.ok(await ticks.last().evaluate((cell) => {
      const first = cell.parentElement.firstElementChild;
      return cell.offsetTop === first.offsetTop && cell.offsetLeft > first.offsetLeft;
    }));
    const coldSpine = await page.locator("#timeline").evaluate((element) => getComputedStyle(element, "::before").backgroundImage);
    assert.match(coldSpine, /repeating-linear-gradient/);
    await page.click("#toggleBattleHud");
    assert.equal(await innate.isEnabled(), true);
    await innate.click();
    assert.equal(await page.locator("#timelineHint").textContent(), "技能在当前刻立即生效");
    assert.equal(await page.locator("#timeline .current.preview-turn").count(), 1);
    await page.locator('[data-battle-actor="dungling"].eligible .unit-status').click();
    await idle();
    assert.deepEqual(await page.evaluate(() => [state.node, state.enemy.observation]), [0, 2]);
    assert.equal(await innate.locator("small").innerText(), "CD 5");
    assert.equal(await innate.isDisabled(), true);
    await page.evaluate(() => { delete state.enemy.observation; });

    await page.evaluate(() => {
      const copies = activeBattle.cardInstances;
      copies[0].fatigue = 2;
      state.hand = copies.slice(0, 5);
      state.handCostDeltas = [0, 0, 0, 0, 0];
      state.deck = copies.slice(5);
      renderAll();
    });
    const stackedTolerance = cards.endure.tolerance + cards.persist.tolerance;
    await play("endure");
    await play("persist");
    assert.deepEqual(await page.evaluate(() => [state.node, state.player.tolerance, activeBattle.cardInstances.slice(0, 2).map((card) => card.fatigue)]),
      [0, stackedTolerance, [3, 1]]);

    await page.click("#battleItems");
    assert.match(await page.locator("#battleFlesh").getAttribute("aria-label"), /消耗 0 刻/);
    await page.click("#battleFlesh");
    await page.locator(".player-marker").click();
    await idle();
    assert.deepEqual(await page.evaluate(() => [state.node, state.player.hp, activeBattle.items.freshFlesh]), [0, 40, 0]);

    await page.evaluate(() => { state.player.pain = 4; });
    assert.match(await refill.getAttribute("aria-label"), /消耗 0 刻.*CD 1/);
    assert.equal(await refill.evaluate((button) => {
      button.click();
      return document.querySelector("#timeline").getAnimations().length;
    }), 0, "a zero-tick action stays still");
    await idle();
    assert.deepEqual(await snapshot(), { node: 0, cd: 1, hp: 40, tolerance: stackedTolerance, pain: 0, protection: 0, guards: 0, hand: 5 });
    await page.evaluate(() => { world.equipment.head = "beakMask"; });
    await refill.click();
    await idle();
    assert.deepEqual(await snapshot(), { node: 0, cd: 1, hp: 40, tolerance: stackedTolerance, pain: 0, protection: 0, guards: 0, hand: 5 });

    await page.evaluate(() => {
      world.equipment.body = "protectiveSuit";
      const copy = activeBattle.cardInstances.find((card) => card.cardId === "counterCut");
      if (!state.hand.includes(copy)) {
        for (const pile of [state.deck, state.discard]) {
          const index = pile.indexOf(copy);
          if (index >= 0) pile.splice(index, 1);
        }
        state.discard.push(state.hand.pop());
        state.hand.push(copy);
      }
      renderAll();
    });
    const beforeHit = await page.evaluate(() => ({ hp: state.enemy.hp, damage: getPreviewCardDamage(CARD_LIBRARY.counterCut) }));
    await play("counterCut", "dungling");
    assert.deepEqual(await page.evaluate((hp) => [state.node, hp - state.enemy.hp, state.enemy.intents[0].countdown,
      state.discard.find((card) => card.cardId === "counterCut").fatigue], beforeHit.hp), [0, beforeHit.damage, 3, 1]);
    assert.deepEqual(await snapshot(), { node: 0, cd: 7, hp: 40, tolerance: stackedTolerance, pain: 0, protection: 2, guards: 1, hand: 7 });
    assert.match(await refill.getAttribute("aria-label"), /消耗 7 刻/);
    assert.equal(await currentLabel.innerText(), "当前");
    assert.equal(await page.locator("#timeline.timeline-static").count(), 0);
    const originalCountdown = await page.evaluate(() => {
      const intent = state.enemy.intents.at(-1);
      const countdown = intent.countdown;
      intent.countdown = 12;
      renderTimeline();
      return countdown;
    });
    await ticks.last().hover();
    assert.match(await page.locator("#timelineTooltip").innerText(), /第 12 刻/);
    await page.evaluate((countdown) => {
      state.enemy.intents.at(-1).countdown = countdown;
      // Isolate a single paid tick for the slide and skill countdown assertions.
      state.player.refillCooldown = 1;
      renderRefillButton();
      renderTimeline();
    }, originalCountdown);
    assert.equal(await innate.locator("small").innerText(), "CD 5");
    const motion = await refill.evaluate((button) => {
      const strip = document.querySelector("#timeline");
      const { x, width } = strip.children[1].getBoundingClientRect();
      button.click();
      const [slide] = strip.getAnimations();
      if (!slide) return null;
      const { duration } = slide.effect.getTiming();
      const start = slide.startTime;
      const distances = [0.25, 0.75].map((fraction) => {
        slide.currentTime = duration * fraction;
        return (x - strip.children[1].getBoundingClientRect().x) / width;
      });
      slide.startTime = start;
      return { duration, distances, node: state.node, countdown: state.enemy.intents[0].countdown,
        incomingTick: strip.lastElementChild.querySelector(".turn-number").textContent };
    });
    assert.ok(motion, "paid refill animates the timeline");
    assert.equal(motion.duration, 160);
    assert.ok(Math.abs(motion.distances[0] - 0.25) < 0.01);
    assert.ok(Math.abs(motion.distances[1] - 0.75) < 0.01);
    assert.deepEqual([motion.node, motion.countdown, motion.incomingTick], [0, 3, "13"]);
    await idle();
    // The shield adds one tick to the base refill cooldown of six.
    assert.deepEqual(await page.evaluate(() => [state.node, state.enemy.intents[0].countdown, state.player.protection, state.player.refillCooldown]),
      [1, 2, 3, 7]);
    assert.equal(await innate.locator("small").innerText(), "CD 4");
    assert.equal(await ticks.count(), 13);
    assert.equal(await ticks.first().locator(".turn-number").innerText(), "01");
    assert.equal(await ticks.last().locator(".turn-number").innerText(), "13");

    await page.evaluate(() => {
      world.equipment.body = "asceticRobe";
      state.enemy.intents.forEach((intent) => { intent.countdown += 30; });
      state.player.pain = 3;
      renderAll();
    });
    assert.match(await refill.getAttribute("aria-label"), /保留耐受和疼痛/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await refill.evaluate((button) => {
      button.click();
      return document.querySelector("#timeline").getAnimations().length;
    }), 0, "reduced motion disables the slide");
    await idle();
    assert.deepEqual(await page.evaluate(() => [state.node, state.player.tolerance, state.player.pain]), [8, stackedTolerance, 3]);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await finishBattle("Win");

    await page.evaluate(() => {
      for (const slot of Object.keys(world.equipment)) world.equipment[slot] = null;
    });
    await start([{ id: "lucy", name: "露西", hp: 16, maxHp: 16, intents: [{ action: "flee", countdown: 1 }] }],
      [{ instanceId: "persist-overdrawn", cardId: "persist", fatigue: 1 }]);
    assert.equal(await currentLabel.innerText(), "当前");
    await page.click("#toggleBattleHud");
    await play("persist");
    assert.deepEqual(await page.evaluate(() => [state.node, actorById("lucy").departed, state.player.tolerance, state.discard[0].fatigue]),
      [cards.persist.cost + 1, true, cards.persist.tolerance, 0]);
    assert.equal(await currentLabel.innerText(), "静止");
    assert.deepEqual(errors, []);
    console.log("PASS: static timeline, overdraw, repeated refill, equipment, items, opening attack, and last intent");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
