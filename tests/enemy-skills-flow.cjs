const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors } = await require("./sediment-browser.cjs")();
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(new URL("/card-tester/index.html", process.env.DUNGEON_URL || "http://127.0.0.1:8765").href);
    const field = (name) => page.locator(`[name="${name}"]`);
    const view = page.frameLocator("#battleHost iframe");
    await page.waitForSelector("#launchBattle:enabled");

    async function start(button = "#launchBattle") {
      const ready = page.waitForEvent("framenavigated", (frame) => frame.url().includes("card-test=1"));
      await page.click(button);
      const frame = await ready;
      await page.waitForSelector("#repeatBattle:enabled");
      return frame;
    }

    async function select(id, suffix) {
      if (await page.locator("#backToSetup").isVisible()) await page.click("#backToSetup");
      await field("enemy").selectOption(id);
      if (suffix) await field("skill").selectOption(`${id}_${suffix}`);
    }

    async function checkEnemy(frame, hp, poise, skills) {
      assert.deepEqual(await frame.evaluate(() => {
        const enemy = state.enemy;
        return [enemy.hp, enemy.poise, getBattleIntents(enemy).map((skill) => [
          skill.name, skill.windup, skill.interruptThreshold, skill.damage,
        ])];
      }), [hp, poise, skills]);
    }

    // One surge puts five or six insects in front, with survivors still in the rear.
    for (const id of ["dung_swarm_8", "dung_swarm_10"]) {
      await select(id, "surge");
      const swarm = await start();
      assert.ok(await swarm.evaluate(() => performance.getEntriesByType("resource")
        .some((entry) => entry.name.endsWith("/battle-units/predatory-insect.webp"))), id);
      const actual = await swarm.evaluate(async (removeUnits) => {
        const actor = state.enemy;
        GroupCombat.advanceFrontline(actor.group);
        battleStage.updateFormation();
        actor.intents = [];
        for (const action of ["encircle", "bite"]) {
          const skills = getBattleIntents(actor);
          const index = skills.findIndex((skill) => skill.groupAction === action);
          const start = (actor.intents.at(-1)?.countdown ?? 0) + skills[index].windup;
          enqueueEnemyIntent(actor, index, start, skills[index]);
        }
        renderAll();
        const planned = () => actor.intents.filter((entry) => intentOf(actor, entry).groupAction === "encircle")
          .map((entry) => state.node + entry.countdown);
        const ticks = planned();
        const losses = [];
        let afterKill, interrupted;
        for (let tick = 1; tick <= 11; tick++) {
          const before = state.player.hp;
          await advanceNode();
          losses.push(before - state.player.hp);
          if (removeUnits && tick === 7) {
            damageEnemy(12, true, { knowledgeApplied: true });
            afterKill = planned();
          }
          if (removeUnits && tick === 8) {
            damageEnemy(24, true, { knowledgeApplied: true });
            interrupted = document.querySelector("#actionBanner").textContent.includes("协群掠击被打断");
          }
        }
        return { ticks, losses, afterKill, interrupted, next: intentOf(actor, actor.intents[0]).groupAction };
      }, id === "dung_swarm_10");
      if (id === "dung_swarm_8") {
        assert.deepEqual(actual.ticks, [6, 7, 8, 9, 10]);
        assert.deepEqual(actual.losses, [0, 0, 0, 0, 0, 5, 5, 5, 5, 5, 0]);
      } else {
        assert.deepEqual(actual.ticks, [6, 7, 8, 9, 10, 11]);
        assert.deepEqual(actual.afterKill, [8, 9, 10]);
        assert.equal(actual.interrupted, true);
        assert.deepEqual(actual.losses, [0, 0, 0, 0, 0, 5, 5, 5, 0, 0, 0]);
      }
      assert.equal(actual.next, "bite");
    }

    await select("ao_beast", "venom_strike");
    assert.equal(await field("windup").inputValue(), "4");
    let game = await start();
    await checkEnemy(game, 80, 2, [["迅击", 2, 4, 4], ["剧毒迅击", 4, 16, 12], ["重击", 7, 24, 48]]);
    assert.deepEqual(await game.evaluate(async () => {
      const e = state.enemy, p = state.player;
      const venom = intentOf(e, e.intents[0]);
      p.block = 12;
      resolveActorAttack(e, venom, 12);
      const blocked = [p.hp, hasBattleStatus(p, "painSensitivity")];
      p.evade = true;
      resolveActorAttack(e, venom, 12);
      const evaded = [p.hp, hasBattleStatus(p, "painSensitivity")];
      p.tolerance = 20;
      resolveActorAttack(e, venom, 12);
      const buffered = [p.hp, p.pain, hasBattleStatus(p, "painSensitivity")];
      p.tolerance = 0;
      for (let i = 0; i < 4; i++) await advanceNode();
      const afflicted = [p.hp, p.painConversion.until - state.node, playerPainRate()];
      state.node += 15;
      return { blocked, evaded, buffered, afflicted, expired: playerPainRate() };
    }), { blocked: [66, false], evaded: [66, false], buffered: [66, 12, false], afflicted: [54, 15, 1.5], expired: 1 });

    await select("blackwater_offshoot", "double_claw");
    const roarOption = field("skill").locator('[value="blackwater_offshoot_regurgitate"]');
    assert.equal(await roarOption.evaluate((option) => option.disabled), true);
    game = await start();
    await checkEnemy(game, 70, 2, [["摄食", 2, 20, 0], ["双重爪击", 6, 40, 10], ["噩耗反刍", 6, 30, 10]]);
    assert.deepEqual(await game.evaluate(() => {
      const e = state.enemy;
      const [first, second, following] = e.intents;
      const ticks = [first.countdown, second.countdown];
      const names = [first, second].map((entry) => intentOf(e, entry).name);
      const before = addInterruptProgress(e, 39);
      const interrupted = addInterruptProgress(e, 1);
      return { ticks, names, before, interrupted, following: e.intents[0] === following,
        removed: !e.intents.includes(first) && !e.intents.includes(second) };
    }), { ticks: [6, 7], names: ["双重爪击", "双重爪击"], before: false, interrupted: true, following: true, removed: true });

    game = await start("#repeatBattle");
    assert.deepEqual(await game.evaluate(async () => {
      const e = state.enemy;
      e.intents.forEach((entry) => { entry.countdown -= 5; });
      addInterruptProgress(e, 39);
      await advanceNode();
      const firstHit = [state.node, state.player.hp, e.intents[0].countdown, e.intents[0].interruptDamage];
      await advanceNode();
      return [firstHit, [state.node, state.player.hp]];
    }), [[1, 56, 1, 39], [2, 46]]);

    await select("blackwater_offshoot", "feed");
    game = await start();
    assert.deepEqual(await game.evaluate(() => {
      const e = state.enemy;
      const before = addInterruptProgress(e, 19);
      const interrupted = addInterruptProgress(e, 1);
      return [before, interrupted, e.painFeedUntil > state.node];
    }), [false, true, false]);

    game = await start("#repeatBattle");
    assert.deepEqual(await game.evaluate(async () => {
      const e = state.enemy;
      const feed = intentOf(e, e.intents[0]);
      const cycle = { attackCycle: { skillId: feed.id, interval: 2 } };
      const feedCount = () => e.intents.filter((entry) => intentOf(e, entry).id === feed.id).length;
      const opening = feedCount();
      await advanceNode();
      await advanceNode();
      const queued = feedCount();
      state.node += 14;
      appendEnemyIntents(e, cycle);
      const during = feedCount();
      // 已经排好的旧意图也不能刷新持续时间。
      resolveActorAttack(e, feed, 0);
      const remaining = e.painFeedUntil - state.node;
      state.node++;
      appendEnemyIntents(e, cycle);
      return { opening, queued, during, remaining, expired: feedCount() };
    }), { opening: 1, queued: 0, during: 0, remaining: 1, expired: 1 });

    game = await start("#repeatBattle");
    assert.deepEqual(await game.evaluate(async () => {
      const e = state.enemy, p = state.player;
      const preview = () => e.intents.slice(0, 2).map((entry) => describeIntent(e, entry).damage);
      const takeHit = async () => {
        const before = p.hp;
        await advanceNode();
        return before - p.hp;
      };
      await advanceNode();
      await advanceNode();
      p.pain = 3;
      clearAccumulatedPain(p);
      const firstPair = preview();
      for (let i = 0; i < 5; i++) await advanceNode();
      const first = await takeHit();
      p.pain = 2;
      clearAccumulatedPain(p);
      const updated = describeIntent(e, e.intents[0]).damage;
      const second = await takeHit();

      // 延后下一组爪击，让第二击恰好落在摄食到期的第 17 刻。
      shiftIntent(e, 1);
      const lastPair = preview();
      for (let i = 0; i < 6; i++) await advanceNode();
      const last = await takeHit();
      const expired = await takeHit();
      return { firstPair, first, updated, second, lastPair, last, expired, doom: e.doom };
    }), { firstPair: [13, 13], first: 13, updated: 15, second: 15,
      lastPair: [15, 10], last: 15, expired: 10, doom: 5 });

    game = await start("#repeatBattle");
    assert.deepEqual(await game.evaluate(async () => {
      const e = state.enemy, p = state.player;
      p.pain = 5;
      clearAccumulatedPain(p);
      const before = e.doom;
      const feedClashes = canClashWith(intentOf(e, e.intents[0]), 20);
      await advanceNode();
      await advanceNode();
      const duration = e.painFeedUntil - state.node;
      p.pain = 14;
      clearAccumulatedPain(p);
      const skillsBelow15 = rollEnemyIntents(e).map((i) => getBattleIntents(e)[i].name);
      p.pain = 1;
      clearTolerance(p);
      const at15 = e.doom;
      const skillsAt15 = Array.from({ length: 10 }, () => rollEnemyIntents(e)).flat()
        .map((i) => getBattleIntents(e)[i].name);
      p.pain = 7;
      spendPain(p, 7);
      p.tolerance = 2;
      damagePlayer(2, "耐受结算", { preserveBreakProgress: true });
      const afterSpent = e.doom;
      state.node = e.painFeedUntil - 1;
      p.pain = 15;
      clearAccumulatedPain(p);
      const atCap = [e.doom, isActorBroken(e)];
      p.pain = 1;
      clearAccumulatedPain(p);
      const overflow = [e.doom, e.poise, isActorBroken(e)];
      state.node++;
      // 留出可累积的空间，避免上限掩盖摄食到期后的错误转化。
      e.doom = 15;
      p.pain = 10;
      clearAccumulatedPain(p);
      return { before, duration, feedClashes, skillsBelow15, at15, skillsAt15, afterSpent, atCap, overflow,
        expired: [e.doom, actorStatus(e).some((line) => line.startsWith("摄食"))] };
    }).then(({ skillsBelow15, skillsAt15, ...res }) => {
      assert.deepEqual(skillsBelow15, ["双重爪击", "双重爪击", "双重爪击"]);
      assert.deepEqual(new Set(skillsAt15), new Set(["双重爪击", "噩耗反刍"]));
      return res;
    }), { before: 0, feedClashes: false, duration: 15, at15: 15, afterSpent: 15, atCap: [30, false],
      overflow: [30, 2, false], expired: [15, false] });

    await select("blackwater_offshoot");
    await page.locator("#startingConditions summary").click();
    await field("doom").fill("14");
    assert.equal(await roarOption.evaluate((option) => option.disabled), true);
    await field("doom").fill("15");
    await field("skill").selectOption("blackwater_offshoot_regurgitate");
    assert.equal(await field("windup").inputValue(), "6");
    game = await start();
    assert.deepEqual(await game.evaluate(async () => {
      const e = state.enemy, p = state.player;
      const entry = e.intents[0];
      const skill = intentOf(e, entry);
      const damage = getIntentDamage(skill, entry, e);
      p.tolerance = 30;
      resolveActorAttack(e, skill, damage);
      const buffered = [p.hp, p.pain, e.doomLimit ?? e.combatant.stats.doomLimit];
      p.tolerance = 0;
      p.pain = 0;
      e.intents.forEach((intent) => { intent.countdown -= 5; });
      await advanceNode();
      const direct = [p.hp, e.doom, e.doomLimit];
      return { damage, buffered, direct };
    }), { damage: 25, buffered: [66, 25, 30], direct: [41, 15, 40] });
    assert.match(await view.locator('[data-battle-actor="blackwater_offshoot"] .unit-status').getAttribute("aria-label"), /耗亡 15\/40/);
    assert.deepEqual(await game.evaluate(() => {
      const e = state.enemy;
      const feed = getBattleIntents(e).find((skill) => skill.effect === "feedOnPain");
      resolveActorAttack(e, feed, 0);
      state.player.pain = 26;
      clearAccumulatedPain(state.player);
      return [e.doom, e.poise, isActorBroken(e)];
    }), [40, 2, false]);

    await select("large_humus_beast", "bloat");
    game = await start();
    await checkEnemy(game, 150, 2, [["膨胀", 3, 12, 0], ["冲撞", 6, 30, 24], ["喷吐", 6, 30, 20]]);
    assert.deepEqual(await game.evaluate(async () => {
      const e = state.enemy, p = state.player;
      const [bloat, charge, spit] = getBattleIntents(e);
      for (let i = 0; i < 3; i++) await advanceNode();
      const bloated = [e.tolerance, getIntentDamage(bloat), getIntentDamage(charge), getIntentDamage(spit)];
      damageEnemy(19, true, { skipInterrupt: true }, e);
      const retaining = [e.hp, e.tolerance, getIntentDamage(charge)];
      damageEnemy(1, true, { skipInterrupt: true }, e);
      const deflated = [e.hp, e.tolerance, getIntentDamage(charge), getIntentDamage(spit)];
      p.tolerance = 24;
      resolveActorAttack(e, spit, getIntentDamage(spit));
      const noSpore = activeBattle.addedSpores.size;
      p.tolerance = 0;
      p.pain = 0;
      p.block = 6;
      resolveActorAttack(e, spit, getIntentDamage(spit));
      const instance = state.deck.at(-1);
      return { bloated, retaining, deflated, noSpore,
        spore: [p.hp, instance.cardId, activeBattle.addedSpores.has(instance), activeBattle.cardInstances.includes(instance)] };
    }), { bloated: [20, 0, 26, 22], retaining: [150, 1, 26], deflated: [130, 0, 24, 20], noSpore: 0,
      spore: [52, "humusSpore", true, true] });

    await select("destroyer", "heavy_swing");
    await field("startRefillAtOne").check();
    assert.equal(await field("windup").inputValue(), "7");
    await field("windup").fill("1");
    game = await start();
    await checkEnemy(game, 100, 3, [["沉重挥击", 7, 18, 18], ["躁动", 3, 15, 0]]);
    await view.locator("#refillButton").click();
    await view.getByRole("button", { name: "略过 2 刻" }).waitFor();
    const [handSize, discardSize, discardedId] = await game.evaluate(() => [
      state.hand.length, state.discard.length, state.hand[0].instanceId,
    ]);
    await view.locator("#hand .choice-selectable").first().click();
    await game.waitForFunction(() => !processingActions);
    assert.deepEqual(await game.evaluate(() => [
      state.node, state.player.hp, state.hand.length, state.discard.length, state.discard.at(-1).instanceId,
    ]), [1, 48, handSize - 1, discardSize + 1, discardedId]);
    assert.equal(await view.getByRole("button", { name: "略过 2 刻" }).isVisible(), false);

    game = await start("#repeatBattle");
    await view.locator("#refillButton").click();
    await view.getByRole("button", { name: "略过 2 刻" }).click();
    await game.waitForFunction(() => !processingActions);
    assert.deepEqual(await game.evaluate(() => [state.node, state.player.hp, state.hand.length, state.discard.length]),
      [3, 48, handSize, discardSize]);

    game = await start("#repeatBattle");
    assert.deepEqual(await game.evaluate(async () => {
      const e = state.enemy;
      state.hand.length = 0;
      state.handCostDeltas.length = 0;
      await advanceNode();
      const noHand = [state.node, state.player.hp, state.choice];
      const [swing, agitate] = getBattleIntents(e);
      resolveActorAttack(e, agitate, getIntentDamage(agitate));
      const once = getIntentDamage(swing);
      resolveActorAttack(e, agitate, getIntentDamage(agitate));
      return { noHand, once, twice: getIntentDamage(swing), agitate: getIntentDamage(agitate) };
    }), { noHand: [3, 48, null], once: 20, twice: 22, agitate: 0 });

    await start("#repeatBattle");
    await view.locator("#refillButton").click();
    await view.getByRole("button", { name: "略过 2 刻" }).waitFor();
    await page.click("#backToSetup");
    await page.waitForSelector("#launchBattle:enabled");

    assert.deepEqual(errors, []);
    console.log("PASS: swarm strikes, timed effects, linked attacks, spores, and both shock choices");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
