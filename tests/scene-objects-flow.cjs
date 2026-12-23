const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, fresh, snapshot, move, button, rest } = await require("./sediment-browser.cjs")();
  const actor = (id) => page.locator(`[data-battle-actor="${id}"] .unit-status`);
  const modal = page.locator("#worldModal");
  const body = page.locator("#worldModalBody");
  const close = () => button(/离开.*回到现场/).click();
  const ready = (id) => page.waitForFunction((id) => activeBattle?.scene && state.active &&
    (!id || world.currentNodeId === id) && !processingActions, id);

  async function leaveScene() {
    const escape = page.locator("#escapeBattleButton");
    if (await escape.isDisabled()) {
      await actor("leeFissure").click();
      await button(/尝试穿过缝隙/).click();
      await button(/离开当前场景/).click();
    } else {
      await escape.click();
    }
    await page.waitForSelector("#mapScreen:not(.hidden)");
  }

  async function start(cards, flammable = 0, nodeId = "rockySlope") {
    await fresh();
    await page.evaluate(({ cards, flammable }) => {
      world.deck = cards.map((cardId, index) => ({ instanceId: `objectTest_${index}`, cardId, fatigue: 0 }));
      world.inventory.flammable = flammable;
    }, { cards, flammable });
    await move("eddie");
    if (await button("继续").isVisible()) await button("继续").click();
    await ready("eddie");
    await actor("eddie").click();
    assert.match(await page.locator("#worldModalTitle").innerText(), /艾迪/);
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });
    await leaveScene();
    await move("rockySlope");
    await button("继续").click();
    await ready("rockySlope");
    if (nodeId === "rockySlope") return;
    await leaveScene();
    await move(nodeId);
    await button("继续").click();
    await ready(nodeId);
  }

  async function reenter(nodeId = "rockySlope") {
    await page.keyboard.press("e");
    await ready(nodeId);
  }

  async function play(cardId, targetId, endsBattle = false) {
    const drawer = page.locator("#toggleBattleHud");
    if (await drawer.getAttribute("aria-expanded") !== "true") await drawer.click();
    await page.locator(`#hand [data-card-art="${cardId}"]`).first().click();
    const target = targetId === "player" ? page.locator('.player-marker[data-battle-actor="player"]') : actor(targetId);
    await target.click();
    if (endsBattle) await page.waitForSelector("#endOverlay.visible");
    else await ready();
  }

  function actorHp(id) {
    return page.evaluate((id) => actorById(id).hp, id);
  }

  async function inspectRemains(id) {
    assert.equal(await actorHp(id), 0);
    assert.equal(await actor(id).locator(".unit-health").innerText(), "已破坏");
    assert.equal(await page.evaluate((id) => BattleField.cardTargets(state.actors, CARD_LIBRARY.quick).some((unit) => unit.id === id), id), false);
    await actor(id).click();
    assert.equal(await body.innerText(), "没什么值得注意的东西。");
    assert.deepEqual(await page.locator("#worldModalOptions .world-option span").allTextContents(), ["离开"]);
    await close();
  }

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await start(["focus", "quick", "cut", "quick", "heavy"]);
    const startingSwords = (await snapshot()).inventory.rustySword || 0;
    for (const [id, hp, traits] of [["thickFungus", 24, ["强韧"]], ["whiteFungus", 8, ["自愈"]], ["leeFissure", 1, ["无敌"]]]) {
      assert.equal(await actorHp(id), hp);
      const marker = actor(id);
      const description = await marker.getAttribute("aria-label");
      assert.match(description, /中立.*物件/);
      assert.doesNotMatch(description, /弱点|爆炸|\//);
      assert.equal(await marker.locator(".unit-health").innerText(), String(hp));
      assert.deepEqual(await marker.locator(".unit-vitals .unit-state").allTextContents(), traits);
      assert.equal(await marker.locator(".unit-hp").count(), 0);
      assert.equal(await page.locator(`[data-battle-actor="${id}"] .overhead-intent`).count(), 0);
    }
    const spriteHit = await page.evaluate(() => {
      const field = document.querySelector("#battleStage").getBoundingClientRect();
      const point = battleStage.participantPoint(actorById("thickFungus"));
      return { x: field.x + point.x, y: field.y + point.y };
    });
    await page.mouse.click(spriteHit.x, spriteHit.y);
    await modal.waitFor({ state: "visible" });
    assert.match(await body.innerText(), /裂纹间.*金属色泽/);
    await close();

    await page.evaluate(() => {
      const fungus = actorById("whiteFungus");
      damageParticipant(fungus, 0, "测试", { element: "fire" });
      damageParticipant(fungus, 1, "测试");
      checkpointScene();
      renderAll();
    });
    assert.equal(await actor("whiteFungus").locator(".unit-health").innerText(), "7");
    assert.equal((await snapshot()).inventory.flammable || 0, 0);
    assert.equal(await modal.isVisible(), false);

    await play("quick", "thickFungus");
    assert.equal(await actorHp("thickFungus"), 24);
    assert.match(await actor("thickFungus").getAttribute("aria-label"), /中立/);
    await play("focus", "thickFungus");
    assert.match(await body.innerText(), /十分坚硬/);
    await close();
    assert.match(await actor("thickFungus").getAttribute("aria-label"), /被观察 2/);

    await actor("whiteFungus").click();
    const fungusDescription = await body.innerText();
    assert.match(fungusDescription, /碎石缝隙/);
    assert.match(fungusDescription, /暴力卡.*未击破.*硝粉 ×2/);
    assert.match(fungusDescription, /击破时获得硝粉 ×4/);
    assert.deepEqual(await page.locator("#worldModalOptions .world-option span").allTextContents(), ["离开"]);
    await close();
    await play("cut", "whiteFungus");
    assert.equal(await actorHp("whiteFungus"), 4);
    assert.match(await body.innerText(), /获得道具：硝粉 ×2/);
    assert.equal((await snapshot()).inventory.flammable, 2);
    await close();
    assert.match(await actor("thickFungus").getAttribute("aria-label"), /被观察 2/);
    await play("heavy", "thickFungus");
    assert.match(await body.innerText(), /获得装备：锈剑 ×1/);
    assert.equal((await snapshot()).inventory.rustySword, startingSwords + 1);
    await close();
    await inspectRemains("thickFungus");

    await leaveScene();
    await reenter();
    await inspectRemains("thickFungus");
    assert.equal(await actorHp("whiteFungus"), 4);
    assert.equal((await snapshot()).inventory.flammable, 2);
    await leaveScene();
    await rest();
    await reenter();
    assert.equal(await actorHp("whiteFungus"), 8);

    await play("quick", "whiteFungus");
    assert.equal(await actorHp("whiteFungus"), 1);
    assert.match(await body.innerText(), /获得道具：硝粉 ×2/);
    assert.equal((await snapshot()).inventory.flammable, 4);
    await close();
    await play("cut", "whiteFungus");
    assert.match(await body.innerText(), /菌毯的根部.*\n+获得道具：硝粉 ×4/);
    assert.equal((await snapshot()).inventory.flammable, 8);
    await close();
    await inspectRemains("whiteFungus");
    await leaveScene();
    await rest();
    await reenter();
    await inspectRemains("whiteFungus");
    const progress = await snapshot();
    assert.equal(progress.inventory.flammable, 8);
    assert.equal(progress.inventory.rustySword, startingSwords + 1);
    assert.equal(progress.battlesWon, 0);
    await leaveScene();

    await start(["makeFire", "quick"], 1);
    await play("makeFire", "thickFungus");
    assert.match(await body.innerText(), /获得装备：锈剑 ×1/);
    assert.equal((await snapshot()).inventory.flammable, 1);
    await close();
    await inspectRemains("thickFungus");
    await leaveScene();
    const fissureId = "leeFissure";
    const spawnId = "leeFissure:dailySpawn";
    const esc = page.locator("#escapeBattleButton");
    async function crossAt(random, expectedNumber = `-${1 + Math.floor(random * 8)}`) {
      await actor(fissureId).click();
      await page.evaluate((random) => {
        window.sceneTestRandom = Math.random;
        Math.random = () => random;
      }, random);
      await button(/尝试穿过缝隙/).click();
      await page.evaluate(() => {
        Math.random = window.sceneTestRandom;
        delete window.sceneTestRandom;
      });
      if (expectedNumber) {
        const damageNumber = page.locator("#vfxLayer .damage-number-player").last();
        await damageNumber.waitFor({ state: "visible" });
        assert.equal(await damageNumber.innerText(), expectedNumber);
      }
      assert.equal(await modal.isVisible(), false);
    }
    async function defeatSpawn() {
      await page.evaluate((spawnId) => {
        damageEnemy(9999, false, { fromAttack: true }, actorById(spawnId));
        checkpointScene();
        renderAll();
      }, spawnId);
    }

    await start(["makeFire", "quick", "quick"], 1);
    assert.equal(await actor(spawnId).count(), 0);
    assert.equal(await actorHp(fissureId), 1);
    assert.equal(await actor(fissureId).locator(".unit-hp").count(), 0);
    await actor(fissureId).click();
    assert.match(await body.innerText(), /两块巨大的螺纹岩石/);
    assert.match(await body.innerText(), /模糊的刻痕/);
    await close();
    await play("quick", fissureId);
    await play("makeFire", fissureId);
    assert.equal(await actorHp(fissureId), 1);
    assert.equal(await page.locator('[data-node-id="mudflats2"]').isVisible(), false);
    const hpBefore = (await snapshot()).hp;
    await crossAt(0);
    await modal.waitFor({ state: "visible" });
    assert.match(await body.innerText(), /顺利穿过了狭缝/);
    assert.match(await body.innerText(), /伤害掷出 1 点。实际扣除 1 HP/);
    assert.equal((await snapshot()).hp, hpBefore - 1);
    assert.equal((await snapshot()).flags.mudflatFound, true);
    await button(/离开当前场景/).click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
    assert.equal((await snapshot()).currentNodeId, "rockySlope");
    await page.locator('[data-node-id="mudflats2"]').waitFor();

    await rest();
    await reenter();
    assert.equal(await actor(spawnId).count(), 0);
    await leaveScene();
    await rest();
    await reenter();
    assert.match(await actor(spawnId).getAttribute("aria-label"), /黑水衍体.*敌对/);
    assert.equal(await page.evaluate((id) => actorById(id).combatantId, spawnId), "blackwater_offshoot");
    const maxSpawnHp = await actorHp(spawnId);
    assert.equal(await esc.isDisabled(), true);
    await play("quick", spawnId);
    const injuredSpawnHp = await actorHp(spawnId);
    assert.ok(injuredSpawnHp > 0 && injuredSpawnHp < maxSpawnHp);
    const hpBeforeEscape = (await snapshot()).hp;
    await page.evaluate(() => { Object.assign(state.player, { tolerance: 20, pain: 2, block: 5 }); });
    await crossAt(.999, "疼痛 3");
    await modal.waitFor({ state: "visible" });
    assert.match(await body.innerText(), /伤害掷出 8 点。格挡吸收了 5 点伤害。消耗 3 点耐受，累积 3 点疼痛。实际扣除 0 HP/);
    assert.equal((await snapshot()).hp, hpBeforeEscape);
    assert.deepEqual(await page.evaluate(() => [state.player.tolerance, state.player.pain, state.player.block]), [17, 5, 0]);
    await button(/离开当前场景/).click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
    assert.equal((await snapshot()).hp, hpBeforeEscape);
    await reenter();
    assert.equal(await actorHp(spawnId), injuredSpawnHp);
    await defeatSpawn();
    await leaveScene();
    await reenter();
    assert.equal(await actor(spawnId).count(), 0);

    await leaveScene();
    await rest();
    await reenter();
    assert.equal(await actorHp(spawnId), maxSpawnHp);
    const inventory = (await snapshot()).inventory;
    await page.evaluate(() => { CARD_LIBRARY.quick.damageElement = "explosion"; });
    await play("quick", fissureId);
    assert.equal(await actorHp(fissureId), 0);
    assert.equal(await actor(fissureId).locator(".unit-health").innerText(), "已破坏");
    assert.equal(await actor(fissureId).locator(".unit-vitals .unit-state").innerText(), "无敌");
    assert.equal(await body.innerText(), "爆炸的震动，带来了无数碎石把裂隙填满了");
    assert.deepEqual((await snapshot()).inventory, inventory);
    await close();
    await actor(fissureId).click();
    assert.equal(await body.innerText(), "碎石已经填满了缝隙");
    assert.deepEqual(await page.locator("#worldModalOptions .world-option span").allTextContents(), ["离开"]);
    await close();
    assert.equal(await actorHp(spawnId) > 0, true);
    await defeatSpawn();
    await leaveScene();
    await rest();
    await reenter();
    assert.equal(await actor(spawnId).count(), 0);
    await actor(fissureId).click();
    assert.equal(await body.innerText(), "碎石已经填满了缝隙");
    await close();
    await leaveScene();

    await start(["quick"]);
    await page.evaluate(() => { CARD_LIBRARY.quick.damageElement = "explosion"; });
    await play("quick", fissureId);
    await close();
    await leaveScene();
    await rest();
    await rest();
    await reenter();
    assert.equal(await actorHp(fissureId), 0);
    assert.equal(await actor(spawnId).count(), 0);
    await leaveScene();

    await start(["quick"]);
    const hpBeforeRelease = (await snapshot()).hp;
    await page.evaluate(() => { Object.assign(state.player, { tolerance: 5, pain: 3 }); });
    await crossAt(.999, "-11");
    await modal.waitFor({ state: "visible" });
    assert.match(await body.innerText(), /伤害掷出 8 点。耐受耗尽，结算累积疼痛。实际扣除 11 HP/);
    assert.equal((await snapshot()).hp, hpBeforeRelease - 11);
    assert.deepEqual(await page.evaluate(() => [state.player.tolerance, state.player.pain]), [0, 0]);
    await button(/离开当前场景/).click();
    await page.waitForSelector("#mapScreen:not(.hidden)");

    await start(["quick"]);
    await page.evaluate(() => { world.hp = 1; });
    await crossAt(.999, "-1");
    await page.waitForSelector("#endOverlay.visible");
    assert.match(await page.locator("#endCopy").innerText(), /伤害掷出 8 点。实际扣除 1 HP/);
    assert.equal((await snapshot()).hp, 0);
    assert.equal((await snapshot()).flags.mudflatFound, undefined);
    await page.locator("#restartButton").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");

    await start(["cut"], 1);
    await leaveScene();
    await rest();
    await rest();
    await reenter();
    await page.evaluate((spawnId) => {
      actorById(spawnId).intents.forEach((entry) => { entry.countdown += 20; });
    }, spawnId);
    const drawer = page.locator("#toggleBattleHud");
    if (await drawer.getAttribute("aria-expanded") !== "true") await drawer.click();
    await page.click("#battleItems");
    await page.click('[data-battle-item="flammable"]');
    await page.click(".player-marker.eligible");
    await ready("rockySlope");
    assert.equal((await snapshot()).inventory.flammable, undefined);
    const beforeBurst = await snapshot();
    const enemyHpBeforeBurst = await actorHp(spawnId);
    await play("cut", "whiteFungus");
    const blastText = await body.innerText();
    assert.match(blastText, /^火苗迅速沿着菌毯蔓延，细碎的菌尘在火光中扬起，随即引发一阵剧烈的爆炸/);
    assert.match(blastText, /获得装备：锈剑 ×1/);
    assert.match(blastText, /爆炸的震动，带来了无数碎石把裂隙填满了/);
    assert.match(blastText, /获得道具：硝粉 ×4/);
    const afterBurst = await snapshot();
    assert.equal(afterBurst.hp, beforeBurst.hp - 25);
    assert.equal(afterBurst.inventory.flammable, 4);
    assert.equal(afterBurst.inventory.rustySword, (beforeBurst.inventory.rustySword || 0) + 1);
    assert.equal(await actorHp(spawnId), enemyHpBeforeBurst - 25);
    for (const id of ["whiteFungus", "thickFungus", "leeFissure"]) assert.equal(await actorHp(id), 0);
    assert.equal(await actor("woodBurl").count(), 0);
    assert.equal(await actor("rottingLeaves").count(), 0);
    await close();
    await defeatSpawn();
    await leaveScene();
    await rest();
    await reenter();
    assert.equal(await actor(spawnId).count(), 0);
    await inspectRemains("whiteFungus");
    assert.equal((await snapshot()).inventory.flammable, 4);
    await leaveScene();

    await start(["makeFire"], 1);
    await page.evaluate(() => {
      world.hp = 25;
      BattleBridge.refreshScenePlayer();
    });
    await play("makeFire", "whiteFungus", true);
    assert.match(await body.innerText(), /引发一阵剧烈的爆炸/);
    assert.match(await body.innerText(), /获得道具：硝粉 ×4/);
    assert.equal((await snapshot()).hp, 0);
    assert.equal((await snapshot()).inventory.flammable, 5);
    assert.equal(await actorHp("leeFissure"), 0);
    await close();
    await page.locator("#restartButton").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");

    await start(["quick"], 2);
    await page.evaluate(() => {
      world.equipment.brain = "lantern";
      BattleBridge.refreshScenePlayer();
    });
    const beforeThrow = await page.evaluate(() => ({ hp: state.player.hp, node: state.node, static: isTimelineStatic() }));
    assert.equal(beforeThrow.static, true);
    await drawer.click();
    const throwFire = page.locator('#battleSkills [data-skill="throwFire"]');
    await throwFire.click();
    assert.equal(await actor("whiteFungus").locator("..").evaluate((element) => element.classList.contains("eligible")), true);
    assert.equal(await actor("thickFungus").locator("..").evaluate((element) => element.classList.contains("eligible")), false);
    await actor("whiteFungus").click();
    assert.match(await body.innerText(), /引发一阵剧烈的爆炸/);
    assert.equal(await page.evaluate(() => state.node), beforeThrow.node);
    assert.equal((await snapshot()).hp, beforeThrow.hp - 25);
    assert.match(await body.innerText(), /获得道具：硝粉 ×4/);
    assert.equal((await snapshot()).inventory.flammable, 5);
    for (const id of ["whiteFungus", "thickFungus", "leeFissure"]) assert.equal(await actorHp(id), 0);
    await close();
    assert.equal(await throwFire.locator("small").innerText(), "CD 8");
    await leaveScene();
    console.log("PASS: lantern immediately triggers the configured blast while the timeline is static");

    const fieldNode = "humusFields";
    await start(["quick", "heavy"], 0, fieldNode);
    assert.equal(await actor("thickFungus").count(), 0);
    assert.equal(await actor("rottingLeaves").count(), 1);
    const burl = actor("woodBurl");
    const rewards = page.locator("#worldModalBody [data-reward-card]");
    assert.equal(await burl.locator(".unit-health").innerText(), "16");
    assert.match(await burl.getAttribute("aria-label"), /强韧/);
    await burl.click();
    assert.match(await body.innerText(), /厚实的外壳.*奇妙的芳香/);
    await close();
    const originalDeck = (await snapshot()).deck;
    await play("quick", "woodBurl");
    assert.equal(await actorHp("woodBurl"), 16);
    assert.equal(await modal.isVisible(), false);
    assert.equal((await snapshot()).deck.length, originalDeck.length);
    await play("heavy", "woodBurl");
    assert.equal(await burl.locator(".unit-health").innerText(), "已破坏");
    assert.match(await body.innerText(), /浓郁的香气，让你精神一振，你获得了灵感/);
    const candidates = await rewards.evaluateAll((cards) => cards.map((card) => card.dataset.rewardCard));
    assert.equal(candidates.length, 3);
    assert.equal(new Set(candidates).size, 3);
    await rewards.first().click();
    await modal.waitFor({ state: "hidden" });
    const chosen = (await snapshot()).deck;
    assert.equal(chosen.length, originalDeck.length + 1);
    assert.equal(chosen.at(-1).cardId, candidates[0]);
    assert.equal(chosen.at(-1).fatigue, 0);
    await leaveScene();
    await rest();
    await reenter(fieldNode);
    await burl.click();
    assert.equal(await body.innerText(), "香气物质已经挥发殆尽，没什么值得注意的");
    assert.equal(await rewards.count(), 0);
    assert.equal((await snapshot()).deck.length, chosen.length);
    await close();
    await leaveScene();

    await start(["focus", "focus", "focus", "heavy", "makeFire"], 0, fieldNode);
    const leaves = actor("rottingLeaves");
    assert.equal(await leaves.locator(".unit-health").innerText(), "1");
    assert.match(await leaves.getAttribute("aria-label"), /无敌/);
    await leaves.click();
    assert.match(await body.innerText(), /一堆腐叶，层层叠叠/);
    await close();
    const wormsBefore = (await snapshot()).inventory.worm || 0;
    let wormsFound = 0;
    for (const [roll, found, nextDay] of [[.05, false, true], [.09, true, false], [.05, false, false]]) {
      await page.evaluate((roll) => {
        window.sceneTestRandom = Math.random;
        Math.random = () => roll;
      }, roll);
      try {
        await play("focus", "rottingLeaves");
      } finally {
        await page.evaluate(() => { Math.random = window.sceneTestRandom; delete window.sceneTestRandom; });
      }
      const result = await body.innerText();
      if (found) {
        wormsFound++;
        assert.match(result, /获得道具：蠕虫 ×1/);
      } else {
        assert.match(result, /这次没找到什么/);
      }
      assert.equal((await snapshot()).inventory.worm || 0, wormsBefore + wormsFound);
      await close();
      if (nextDay) {
        await leaveScene();
        await rest();
        await reenter(fieldNode);
      }
    }
    await play("heavy", "rottingLeaves");
    assert.equal(await actorHp("rottingLeaves"), 1);
    assert.equal(await modal.isVisible(), false);
    await play("makeFire", "rottingLeaves");
    assert.equal(await leaves.count(), 0);
    assert.match(await body.innerText(), /火焰烧过腐叶/);
    assert.equal((await snapshot()).inventory.worm, wormsBefore + wormsFound);
    await close();
    await leaveScene();
    await rest();
    await reenter(fieldNode);
    assert.equal(await leaves.count(), 0);
    await leaveScene();

    const origin = process.env.DUNGEON_URL || "http://127.0.0.1:8765";
    await page.goto(new URL("/battle-scene-editor/index.html", origin).href);
    const sceneSelect = page.getByRole("combobox", { name: "选择场景" });
    await sceneSelect.selectOption({ label: "土石坡 · 菌株" });
    await page.getByRole("button", { name: "白色条株 · 物件", exact: true }).click();
    assert.equal(await page.getByLabel("物件类型").inputValue(), "whiteFungus");
    assert.equal(await page.getByText(/自愈 · 长休后恢复至满生命值/).count(), 1);
    assert.equal(await page.getByText(/受到火伤时对全场造成 25 点爆炸伤害/).count(), 1);
    await page.getByRole("button", { name: "添加物件", exact: true }).click();
    await page.getByLabel("物件类型").selectOption("whiteFungus");
    assert.equal(await page.getByRole("button", { name: "白色条株 · 物件", exact: true }).count(), 2);
    await sceneSelect.selectOption({ label: "腐叶原野" });
    assert.equal(await page.getByRole("button", { name: "坚硬木瘤 · 物件", exact: true }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "腐叶堆 · 物件", exact: true }).count(), 1);

    assert.deepEqual(errors, []);
    console.log("PASS rocky slope and fallen leaf field scenes, neutral objects, sprite clicks, focus, hardness, fire, one-time loot, violence-hit drops, daily self-healing, remains, fissure traversal, daily spawn, full-field fire bursts, one-time burl inspiration and cumulative leaf inspection");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
