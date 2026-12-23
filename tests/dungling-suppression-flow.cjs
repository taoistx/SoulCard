const assert = require("node:assert/strict");
const lucyName = require("../npc-data/models.json").models.lucy.name;
const { skills, stats } = require("../battle-data/combatants/dungling.json");
const { persist } = require("../card-catalog.js");
const parasiteWindup = skills.find((skill) => skill.effect === "parasite").windup;

(async () => {
  const { browser, page, errors, fresh, seed, button, snapshot, move, rest } = await require("./sediment-browser.cjs")();
  const unit = (id) => page.locator(`[data-battle-actor="${id}"] .unit-status`);
  const esc = page.locator("#escapeBattleButton");
  const item = page.locator("#battleFlesh");
  const innate = page.locator('#battleSkills [data-skill="innate"]');
  const story = () => page.locator("#battleStoryText").textContent();
  const idle = () => page.waitForFunction(() => !processingActions);
  const ticks = (steps) => page.evaluate(async (steps) => {
    for (let step = 0; step < steps; step++) await advanceNode();
    if (activeBattle.scene) checkpointScene();
    renderAll();
  }, steps);
  const scene = () => page.evaluate(() => {
    const { hp, tolerance, pain, suppression, targetId } = state.enemy;
    return { node: state.node, hp, tolerance, pain, suppression, targetId, seen: [...state.storySeen],
      next: getBattleIntents()[state.enemy.intents[0]?.intentIndex]?.name,
      countdown: getLeadEnemyCountdown(), playerHp: state.player.hp, flesh: activeBattle.items.freshFlesh };
  });
  const standingPose = () => page.evaluate(() => ({
    lucy: battleStage.participantPoint(actorById("lucy")),
    enemy: battleStage.getEnemyScreenPoint(),
  }));
  const waitForPinnedPose = (standing) => page.waitForFunction(({ lucy, enemy }) => {
    const fallen = battleStage.participantPoint(actorById("lucy"));
    const pinning = battleStage.getEnemyScreenPoint();
    return fallen.y > lucy.y + 18 && Math.abs(pinning.x - fallen.x) < Math.abs(enemy.x - lucy.x) * .6;
  }, standing);
  async function ensureHand(cardId) {
    await page.evaluate((cardId) => {
      if (state.hand.some((card) => card.cardId === cardId)) return;
      for (const pile of [state.deck, state.discard]) {
        const index = pile.findIndex((card) => card.cardId === cardId);
        if (index < 0) continue;
        state.hand.push(...pile.splice(index, 1));
        state.handCostDeltas.push(0);
        renderAll();
        return;
      }
      throw new Error("Missing test card " + cardId);
    }, cardId);
    return page.locator(`#hand [data-card-art="${cardId}"]`).first();
  }
  async function play(cardId, target, cost) {
    const card = await ensureHand(cardId);
    if (cost !== undefined) {
      await card.evaluate((button, cost) => {
        const index = [...button.parentElement.children].indexOf(button);
        state.handCostDeltas[index] += cost - getEffectiveHandCardCost(index);
        renderAll();
      }, cost);
    }
    await card.focus();
    await page.keyboard.press("Enter");
    if (target && await page.locator("#cancelTarget").isVisible()) await unit(target).click();
    await idle();
  }
  async function enterCrossroads() {
    await seed("crossroads", {}, { freshFlesh: 3 });
    await page.evaluate(() => { Math.random = () => .999; });
    await button("进入战斗").click();
    await page.waitForFunction(() => state.active);
    await page.click("#toggleBattleHud");
  }
  async function exit() {
    await esc.click();
    if (await page.evaluate(() => pendingBattleResult !== null)) {
      await page.locator("#endOverlay.visible #restartButton").click();
    }
    await page.waitForFunction(() => !pendingBattleResolve);
  }
  async function dragTo(point, closeMenu = true) {
    await page.click("#battleItems");
    const box = await item.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(point.x, point.y, { steps: 12 });
    await page.mouse.up();
    await idle();
    if (closeMenu && await item.isVisible()) await page.keyboard.press("Escape");
  }
  async function center(locator) {
    const box = await locator.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  async function openPlayerFight(first, skillId) {
    await page.evaluate(({ first, skillId }) => {
      closeWorldModal();
      window.sporeBattle = runBattle("dungling", "sporeTest", { prepaid: true,
        encounter: first == null ? { openingIntent: { skillId } } : { attackCycle: { skillId, first, interval: 6 } },
      });
    }, { first, skillId });
    await page.waitForFunction(() => state.active);
  }
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await enterCrossroads();
    assert.equal(await unit("lucyFootprints").count(), 0);
    const opening = await scene();
    const standing = await standingPose();
    const openingTick = 2;
    const fleeWindup = await page.evaluate(() => actorById("lucy").intents.find((intent) => intent.action === "flee").windup);
    const barks = await page.evaluate(() => activeBattle.encounter.story.barks);
    const flee = page.locator('[data-battle-actor="lucy"] .overhead-intent');
    assert.equal(await flee.locator(".intent-countdown").innerText(), String(fleeWindup));
    const speech = page.locator("#battleStage .unit-bubble");
    await speech.filter({ hasText: barks.threatened[0] }).waitFor({ state: "visible" });
    assert.deepEqual([opening.node, opening.countdown, opening.next, opening.targetId], [0, openingTick, "扑击", "lucy"]);
    assert.equal(await unit("dungling").locator(".unit-name").innerText(), "腐殖者");
    const intent = page.locator('[data-battle-actor="dungling"] .overhead-intent');
    assert.equal(await intent.getAttribute("data-kind"), "control");
    assert.equal(await intent.locator(".intent-fill use").getAttribute("href"), "#hud-grasp");
    assert.equal(await intent.locator(".intent-control").innerText(), "控制");
    assert.equal(await intent.locator(".intent-damage").count(), 0);
    assert.equal(await intent.locator(".intent-remaining").innerText(), "24");
    const openingTurn = page.getByRole("group", { name: new RegExp(`第 ${openingTick} 刻.*扑击 · 控制`) });
    assert.equal(await openingTurn.locator(".turn-control use").getAttribute("href"), "#hud-control");
    await openingTurn.focus();
    const tooltip = page.locator("#timelineTooltip .timeline-tooltip-action").filter({ hasText: "扑击" });
    assert.ok((await tooltip.innerText()).includes(`目标：${lucyName}`));
    assert.equal(await tooltip.locator(".timeline-control-fact").innerText(), "压制目标 · 行动 +1 刻");
    assert.doesNotMatch(await tooltip.innerText(), /伤害/);
    await page.keyboard.press("Escape");
    await dragTo(await center(unit("lucy")));
    assert.deepEqual(await scene(), opening, "an invalid unit drop does not become a ground throw");
    const lucyHp = await page.evaluate(() => actorById("lucy").hp);
    await Promise.all([page.locator(".vfx-suppress").waitFor({ state: "attached" }), ticks(openingTick)]);
    await waitForPinnedPose(standing);
    assert.deepEqual((await scene()).seen, ["pounced"]);
    assert.deepEqual([(await scene()).tolerance, (await scene()).next, (await scene()).countdown], [10, "腐殖寄生", 6]);
    assert.equal(await page.evaluate(() => actorById("lucy").hp), lucyHp);
    assert.equal(await story(), "在你片刻的迟疑间，那东西猛地扑倒了少女。一声尖叫之后，只剩下挣扎与求救的声音");
    const lucyBadge = unit("lucy").locator(".unit-suppression");
    assert.equal(await lucyBadge.innerText(), "被压制 · 行动 +1 刻");
    assert.equal(await page.locator("#actionBanner.control-banner").innerText(), `${lucyName}被压制`);
    assert.equal(await intent.getAttribute("data-kind"), "attack");
    assert.equal(await flee.count(), 0, "suppression interrupts Lucy's flee intent");
    assert.equal(await page.locator(".turn-actors").getByText(lucyName, { exact: true }).count(), 0);
    await page.waitForFunction(() => {
      const monsterIntent = document.querySelector('[data-battle-actor="dungling"] .overhead-intent').getBoundingClientRect();
      const panel = document.querySelector("#battleStory");
      const story = panel.getBoundingClientRect();
      const overlapsStory = monsterIntent.left < story.right && monsterIntent.right > story.left &&
        monsterIntent.top < story.bottom && monsterIntent.bottom > story.top;
      return Math.abs((story.left + story.right) / 2 - innerWidth / 2) < 2 && story.top < 40 &&
        story.width >= 600 && parseFloat(getComputedStyle(panel).fontSize) >= 16 && !overlapsStory;
    });
    await speech.filter({ hasText: barks.suppressed[1] }).waitFor({ state: "visible" });
    await exit();
    const saved = (await snapshot()).eventStates.lucyCrossroads.scene;
    assert.deepEqual(saved.storySeen, ["pounced"]);
    assert.equal(saved.opponent.tolerance, 10);
    assert.equal(saved.opponent.suppression.startedAt, openingTick);
    assert.equal(saved.participants.find((actor) => actor.id === "lucy").interruptedFlee.action, "flee");
    await page.locator('[data-node-id="crossroads"]').click();
    await page.waitForFunction(() => state.active);
    await page.click("#toggleBattleHud");
    assert.equal((await scene()).node, openingTick);
    assert.equal(await story(), "");
    assert.equal(await page.locator("#battleStory").isVisible(), false);
    assert.equal(await lucyBadge.innerText(), "被压制 · 行动 +1 刻");
    assert.equal(await flee.count(), 0, "the interrupted intent stays hidden on re-entry");
    await waitForPinnedPose(standing);
    assert.deepEqual(await page.evaluate(() => {
      const rect = document.querySelector("#battleStage").getBoundingClientRect();
      const point = battleStage.participantPoint(actorById("lucy"));
      const picked = new Set();
      for (let x = -84; x <= 96; x += 12) {
        for (let y = -48; y <= 48; y += 12) {
          picked.add(battleStage.pickActor(rect.left + point.x + x, rect.top + point.y + y));
        }
      }
      return [picked.has("lucy"), picked.has("dungling")];
    }), [true, true]);
    await ticks(parasiteWindup);
    const firstParasiteTick = openingTick + parasiteWindup;
    assert.deepEqual([(await scene()).node, (await scene()).tolerance], [firstParasiteTick, 10]);
    assert.equal(await page.evaluate(() => {
      const lucy = actorById("lucy");
      return lucy.hp === 6 && lucy.cardInstances[0].cardId === "humusSpore";
    }), true);
    assert.match(await unit("lucy").innerText(), /6\/16 HP/);
    const unchanged = await scene();
    await dragTo(await center(esc));
    assert.deepEqual(await scene(), unchanged);
    await dragTo(await center(unit("lucy")));
    assert.match(await unit("lucy").innerText(), /11\/16 HP/);
    assert.equal((await scene()).node, firstParasiteTick + 1);
    await play("quick", "dungling");
    const held = await scene();
    assert.equal(held.targetId, "lucy");
    assert.equal(held.suppression.pendingPlayerAggro, true);
    assert.equal(held.hp, opening.hp);
    assert.equal(held.pain, 7);
    await ticks(Math.max(0, fleeWindup + 1 - held.node));
    assert.equal(await flee.count(), 0);
    assert.deepEqual((await scene()).seen, ["pounced"]);
    const ground = await page.evaluate(() => {
      const rect = document.querySelector("#battleStage").getBoundingClientRect();
      // 画布延伸到了手牌背后，只在 HUD 上方的可见地面寻找投放点。
      const fieldHeight = Math.min(rect.bottom, document.querySelector("#battleHud").getBoundingClientRect().top) - rect.top;
      for (const xFraction of [.5, .6, .32, .4]) {
        for (const yFraction of [.85, .76, .66, .91]) {
          const x = rect.left + rect.width * xFraction, y = rect.top + fieldHeight * yFraction;
          if (battleItemDrop("freshFlesh", x, y)?.ground) return { x, y };
        }
      }
      return null;
    });
    assert.ok(ground, "the stage has a valid visible ground target");
    const beforeLure = await scene();
    await dragTo(ground);
    const fed = await scene();
    assert.deepEqual([fed.node, fed.flesh, fed.hp, fed.tolerance, fed.pain, fed.suppression],
      [beforeLure.node + 1, 1, opening.hp, 0, 0, null]);
    assert.deepEqual(fed.seen, ["pounced", "lure"]);
    assert.equal(await story(),
      "腐殖者的动作突然停了下来。它循着气味扑向那块血肉，全然不顾身旁的陌生人。\n\n少女愣了片刻，随即挣扎着爬起来。");
    assert.equal(await flee.locator(".intent-countdown").innerText(), String(fleeWindup));
    const baitMarker = page.locator('[data-item="freshFlesh"]');
    assert.equal(await baitMarker.getAttribute("data-battle-actor"), fed.targetId);
    assert.equal(await page.evaluate((id) => {
      const rect = document.querySelector("#battleStage").getBoundingClientRect();
      const point = battleStage.participantPoint(actorById(id));
      return battleStage.pickActor(rect.left + point.x, rect.top + point.y);
    }, fed.targetId), fed.targetId, "the dropped bait sprite can be picked");
    assert.equal(await baitMarker.getAttribute("data-stance"), "neutral");
    assert.equal(await baitMarker.locator(".overhead-intent").count(), 0);
    await ticks(fleeWindup - 1);
    assert.equal(await flee.locator(".intent-countdown").innerText(), "1");
    assert.deepEqual((await scene()).seen, ["pounced", "lure"]);
    await ticks(1);
    assert.equal(await unit("lucy").count(), 0, "Lucy flees when the restarted countdown completes");
    assert.deepEqual((await scene()).seen, ["pounced", "lure", "lucyFled"]);
    assert.equal(await story(),
      "少女终于挣扎着站了起来，踉跄着向后退去。\n\n她惊魂未定地望了你一眼，嘴唇微微颤动，似乎想说些什么，却又被恐惧咽了回去。\n\n随后，她转身跌跌撞撞地逃入石丛，很快便不见了踪影。");
    assert.equal(await speech.isVisible(), false);
    assert.equal(await page.evaluate(() => state.speechLines), null);
    assert.equal((await snapshot()).flags.lucyLocation, "stoneBush");
    assert.equal((await snapshot()).flags.lucyfootstep, undefined);
    assert.equal(await page.locator('[data-node-id="stoneBush"]').count(), 0);
    assert.match(await unit("lucyFootprints").innerText(), /露西的脚印\s*1\s*无敌/);
    assert.equal(await page.evaluate(() => {
      const tracks = actorById("lucyFootprints");
      for (const element of ["fire", "explosion", undefined]) damageParticipant(tracks, 100, "测试", { element });
      return tracks.hp;
    }), 1);
    await unit("lucyFootprints").click();
    assert.equal(await page.locator("#worldModalBody").textContent(), "脚步越过了空地，延伸到了旁边的石丛");
    assert.equal((await snapshot()).flags.lucyfootstep, true);
    await button("离开").click();
    await exit();
    const escaped = await snapshot();
    assert.equal(escaped.inventory.freshFlesh, 1);
    assert.ok(escaped.eventStates.lucyCrossroads.scene.storySeen.includes("lucyFled"));
    await move("stoneBush");
    await button("跳过奖励").click();
    await page.locator("#worldModal:not(.hidden)").waitFor();
    assert.equal(await page.evaluate(() => activeBattle.enemyId), null);
    assert.match(await page.locator("#worldModalBody").innerText(), /那怪物没追来吧/);
    await page.keyboard.press("Escape");
    await button("别担心").click();
    await button("你有什么打算").click();
    await button("离开").click();
    await unit("lucy").click();
    assert.doesNotMatch(await page.locator("#worldModalBody").innerText(), /那怪物没追来吧/);
    await page.keyboard.press("Escape");
    await exit();
    await page.keyboard.press("e");
    await unit("lucy").waitFor();
    assert.equal(await unit("dung_swarm").count(), 0);
    await exit();
    console.log("PASS: saved suppression, fleeing Lucy, invulnerable footprints, hidden route and peaceful reunion");

    await enterCrossroads();
    // 以相同机位比较解脱前后的位置，排除点击目标引起的镜头跟随。
    await page.evaluate(() => battleStage.resetCamera());
    const beforePin = await standingPose();
    await play("thrust", "dungling", openingTick);
    const sameTickHit = await scene();
    assert.deepEqual([sameTickHit.node, sameTickHit.hp, sameTickHit.tolerance, sameTickHit.targetId, sameTickHit.seen],
      [openingTick, 65, 10, "lucy", ["pounced"]]);
    assert.deepEqual(sameTickHit.suppression, { targetId: "lucy", startedAt: openingTick, pendingPlayerAggro: true });
    assert.equal(sameTickHit.pain || 0, 0);
    assert.match(await unit("dungling").innerText(), /耐受 10（下刻生效）/);
    assert.equal(await unit("dungling").locator(".pain-text").count(), 0);
    await play("quick", "dungling");
    const afterPain = await scene();
    assert.deepEqual([afterPain.node, afterPain.hp, afterPain.tolerance, afterPain.pain, afterPain.targetId],
      [openingTick + 1, 65, 3, 7, "lucy"]);
    assert.equal(await unit("dungling").locator(".pain-text").innerText(), "疼痛 7");
    assert.equal(await unit("dungling").locator(".unit-pain-track > span").evaluate((fill) => fill.style.width), "70%");
    await play("thrust", "dungling");
    const freed = await scene();
    assert.deepEqual([freed.hp, freed.tolerance, freed.pain, freed.targetId, freed.suppression], [45, 0, 0, "player", null]);
    assert.equal(await unit("dungling").locator(".unit-pain").count(), 0);
    assert.deepEqual(freed.seen, ["pounced", "aggro"]);
    assert.equal(await flee.locator(".intent-countdown").innerText(), String(fleeWindup));
    await speech.filter({ hasText: barks.recovering[0] }).waitFor({ state: "visible" });
    await page.evaluate(() => battleStage.resetCamera());
    await page.waitForFunction(({ lucy, enemy }) => {
      const standing = battleStage.participantPoint(actorById("lucy"));
      const settled = battleStage.getEnemyScreenPoint();
      return Math.abs(standing.y - lucy.y) < 5 && Math.abs(settled.x - enemy.x) < 5;
    }, beforePin);
    assert.equal(await story(),
      "你的攻击让怪物感受到了压力。它扭过头，那张布满空洞的脸第一次朝向了你。\n\n少女跌坐在地上，慌乱地向后挪动。");
    await page.evaluate(() => { actorById("lucy").block = 7; renderAll(); });
    await play("quick", "lucy");
    assert.equal(await unit("lucy").evaluate((button) => button.parentElement.dataset.stance), "neutral");
    await play("quick", "lucy");
    assert.equal(await unit("lucy").evaluate((button) => button.parentElement.dataset.stance), "hostile");
    assert.deepEqual((await scene()).seen, ["pounced", "aggro", "lucyHostile"]);
    assert.equal(await story(), "她茫然地看着自己的伤口，无法理解地看着你。\n\n“为什么……？”");

    await enterCrossroads();
    const interruptTick = openingTick - 1;
    await play("heavy", "dungling", interruptTick);
    const interrupted = await scene();
    assert.deepEqual([interrupted.node, interrupted.targetId, interrupted.next], [interruptTick, "player", "胡乱挥击"]);
    assert.deepEqual(interrupted.seen, ["interrupted"]);
    assert.equal(await story(),
      "你帮少女挡住了怪人的第一次扑击，少女攥住了你的衣角。\n\n“求求你……救救我。”");

    await enterCrossroads();
    await play("quick", "lucy");
    await ticks(openingTick - 1);
    assert.equal((await scene()).suppression.targetId, "lucy");
    await play("thrust", "dungling");
    const freedHostile = await scene();
    assert.deepEqual([freedHostile.targetId, freedHostile.suppression, freedHostile.seen],
      ["player", null, ["lucyHostile"]]);
    await play("thrust", "lucy");
    assert.equal(await unit("lucy").count(), 0);
    assert.deepEqual((await scene()).seen, ["lucyHostile", "lucyKilled"]);
    const deathLine = await page.evaluate(() => activeBattle.encounter.story.beats.lucyKilled);
    assert.equal(await story(), deathLine);
    console.log("PASS: aggro story requires an attack that releases non-hostile Lucy and draws the monster's attention");

    await enterCrossroads();
    await play("heavy", "lucy", Math.min(4, openingTick - 1));
    assert.equal(await unit("lucy").count(), 0);
    assert.deepEqual((await scene()).seen, ["lucyKilled"]);
    assert.equal(await unit("lucyFootprints").count(), 0);
    assert.equal(await story(), deathLine);

    await enterCrossroads();
    await ticks(openingTick + 2 * parasiteWindup);
    assert.equal(await unit("lucy").count(), 0);
    assert.deepEqual((await scene()).seen, ["pounced"]);
    console.log("PASS: a lethal player hit shows only the death story, and enemy damage cannot trigger it");

    await enterCrossroads();
    await page.evaluate(() => { state.enemy.hp = 13; renderAll(); });
    await play("thrust", "dungling", openingTick);
    const lethalHit = await scene();
    assert.deepEqual([lethalHit.hp, lethalHit.suppression, lethalHit.seen], [0, null, ["pounced"]]);
    assert.equal((await snapshot()).battlesWon, 1);
    assert.equal((await snapshot()).flags.lucyRescue, "rescued");
    assert.equal(await page.locator("#worldModal").isVisible(), true);
    await page.keyboard.press("Escape");
    await exit();
    const afterWin = await snapshot();
    await move("start");
    await move("crossroads");
    assert.equal(await page.locator("#interactionPrompt span").textContent(), "进入腐叶路口");
    await page.keyboard.press("e");
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    assert.equal(await unit("dungling").count(), 0);
    assert.equal(await unit("lucy").count(), 1);
    assert.equal(await flee.count(), 0);
    await unit("lucy").click();
    assert.equal(await button(/告诉她岸台营地/).count(), 0);
    await page.keyboard.press("Escape");
    await exit();
    assert.equal((await snapshot()).stamina, afterWin.stamina);
    assert.equal((await snapshot()).battlesWon, 1);
    await rest();
    assert.equal((await snapshot()).flags.lucyLocation, "crossroads");
    await page.keyboard.press("e");
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    assert.equal(await unit("dungling").count(), 0);
    assert.equal(await unit("lucy").count(), 1);
    assert.equal(await unit("lucyFootprints").count(), 0);
    await exit();
    assert.equal((await snapshot()).battlesWon, 1);
    console.log("PASS: early victory leaves a revisitable scene without the legacy travel options");

    await fresh();
    await page.evaluate(() => { world.innateCardId = "focus"; world.inventory.freshFlesh = 2; });
    await openPlayerFight(1, "dungling_iron_stomp");
    await Promise.all([page.locator(".vfx-suppress").waitFor({ state: "attached" }), ticks(1)]);
    assert.equal((await scene()).suppression.targetId, "player");
    const playerBadge = page.locator(".player-marker .unit-suppression");
    assert.equal(await playerBadge.innerText(), "被压制 · 行动 +1 刻");
    assert.equal(await page.locator("#actionBanner.control-banner").innerText(), "你被压制");
    await innate.click();
    assert.equal(await page.locator("#timeline .current.preview-turn").count(), 1);
    await unit("dungling").click(); await idle();
    assert.equal((await scene()).node, 1);
    assert.equal(await innate.locator("small").innerText(), "CD 5");
    // Five ticks of opening CD remain, plus one for suppression.
    assert.match(await page.locator("#refillButton").getAttribute("aria-label"), /消耗 6 刻/);
    await page.click("#refillButton"); await idle();
    assert.deepEqual([(await scene()).node, (await scene()).playerHp], [7, 30]);
    await dragTo(await center(page.locator(".player-marker")));
    assert.deepEqual([(await scene()).node, (await scene()).playerHp], [9, 35]);
    const thirdParasiteTick = 1 + 3 * parasiteWindup;
    await ticks(thirdParasiteTick - 2 - (await scene()).node);
    assert.equal((await scene()).playerHp, 25);
    await page.evaluate(() => { delete state.enemy.observation; renderAll(); });
    const quick = await ensureHand("quick");
    assert.match(await quick.getAttribute("aria-label"), /消耗 2/);
    assert.doesNotMatch(await quick.getAttribute("class"), /clash-ready/);
    await play("quick", "dungling");
    assert.deepEqual([(await scene()).node, (await scene()).playerHp, (await scene()).next], [thirdParasiteTick, 15, "腐殖寄生"]);
    assert.deepEqual(await page.evaluate(() => ({
      spores: new Set([...activeBattle.addedSpores].map((card) => card.instanceId)).size,
      poise: state.enemy.poise,
    })), { spores: 3, poise: stats.poise });
    const spore = await ensureHand("humusSpore");
    assert.match(await spore.getAttribute("aria-label"), /消耗 2/);
    await play("humusSpore");
    assert.equal((await scene()).node, thirdParasiteTick + 2);
    assert.equal(await page.evaluate(() => activeBattle.addedSpores.size), 2);
    assert.equal(await page.evaluate(() => state.discard.some((card) => card.cardId === "humusSpore")), false);
    await page.click("#battleItems"); await item.click(); await unit("dungling").click(); await idle();
    assert.deepEqual([(await scene()).node, (await scene()).suppression, (await scene()).flesh], [thirdParasiteTick + 4, null, 0]);
    assert.equal(await playerBadge.count(), 0);
    await exit();
    const carried = (await snapshot()).deck.filter((card) => card.cardId === "humusSpore");
    assert.equal(carried.length, 2);
    assert.notEqual(carried[0].instanceId, carried[1].instanceId);
    await page.evaluate(() => { world.inventory.freshFlesh = 1; });
    await openPlayerFight(100, "dungling_funeral_chime");
    const carriedSpore = await ensureHand("humusSpore");
    assert.match(await carriedSpore.getAttribute("aria-label"), /消耗 1/);
    await play("humusSpore");
    assert.equal((await scene()).node, 1);
    const removed = await page.evaluate(() => [...activeBattle.removedCards][0]);
    await page.click("#battleItems"); await item.click(); await unit("dungling").click(); await idle();
    await exit();
    assert.deepEqual((await snapshot()).deck.filter((card) => card.cardId === "humusSpore"),
      carried.filter((card) => card.instanceId !== removed));
    console.log("PASS: player action costs, no parasite clash, distinct spores, exact-copy removal across battles");

    await fresh();
    await page.evaluate(() => { world.hp = 35; world.inventory.freshFlesh = 1; });
    await openPlayerFight(2, "dungling_iron_stomp");
    assert.doesNotMatch(await (await ensureHand("thrust")).getAttribute("class"), /clash-ready/);
    await play("thrust", "dungling");
    const sameTick = await scene();
    assert.deepEqual([sameTick.node, sameTick.hp, sameTick.playerHp, sameTick.tolerance], [2, 65, 35, 10]);
    assert.deepEqual(sameTick.suppression, { targetId: "player", startedAt: 2, pendingPlayerAggro: false });
    assert.equal(await page.evaluate(() => state.enemy.poise), stats.poise);

    await page.click("#battleItems");
    const from = await center(item);
    const to = await center(page.locator(".player-marker"));
    const touch = await page.context().newCDPSession(page);
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    for (const fraction of [.25, .5, .75, 1]) {
      const point = { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await idle();
    assert.deepEqual([(await scene()).node, (await scene()).playerHp, (await scene()).flesh], [4, 40, 0]);
    console.log("PASS: same-tick pounce has no clash, touch drag heals the player");

    await fresh();
    await page.evaluate(() => { world.innateCardId = "persist"; });
    await openPlayerFight(1, "dungling_iron_stomp");
    await ticks(parasiteWindup);
    const hpBeforeParasite = (await scene()).playerHp;
    await innate.click();
    await page.locator(".player-marker.eligible").click();
    await idle();
    assert.deepEqual(await page.evaluate(() => [state.node, state.player.hp, state.player.tolerance, state.player.pain, activeBattle.addedSpores.size]),
      [parasiteWindup, hpBeforeParasite, persist.tolerance, 0, 0]);
    await ticks(1);
    assert.deepEqual(await page.evaluate(() => [state.node, state.player.hp, state.player.tolerance, state.player.pain, activeBattle.addedSpores.size]),
      [parasiteWindup + 1, hpBeforeParasite, persist.tolerance - 10, 10, 1]);
    console.log("PASS: suppressed innate defense is instant and absorbs the parasite on the next tick");

    await fresh();
    await openPlayerFight(null, "dungling_funeral_chime");
    const beforeSwing = await scene();
    assert.deepEqual([beforeSwing.next, beforeSwing.countdown], ["胡乱挥击", 4]);
    assert.equal(await intent.locator(".intent-remaining").innerText(), "12");
    await ticks(3);
    assert.equal((await scene()).playerHp, beforeSwing.playerHp);
    await ticks(1);
    assert.equal((await scene()).playerHp, beforeSwing.playerHp - 12);
    assert.deepEqual(errors, []);
    console.log("PASS: Wild Swing winds up for four ticks and deals 12 damage");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
