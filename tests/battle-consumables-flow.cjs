const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, fresh, snapshot, button, dismiss, rest } = await require("./sediment-browser.cjs")();
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(new URL("/card-tester/index.html", process.env.DUNGEON_URL || "http://127.0.0.1:8765").href);
    await page.waitForSelector("#launchBattle:enabled");
    assert.equal(await page.inputValue('[name="worm"]'), "1");
    await fresh();
    await dismiss();
    await page.evaluate(() => {
      addItem("clarityDew", 2);
      world.deck[0].fatigue = 1;
    });
    await page.click("#characterButton");
    const dew = page.locator('[data-item-use="clarityDew"]');
    await dew.click();
    await button(/取消/).click();
    assert.equal((await snapshot()).inventory.clarityDew, 2);
    await dew.click();
    await button(/副本 1 .*透支 1 → 0/).click();
    assert.equal((await snapshot()).deck[0].fatigue, 0);
    assert.equal((await snapshot()).inventory.clarityDew, 1);
    assert.ok(await dew.isDisabled());
    await page.click("#closeCharacterButton");
    assert.equal(await page.evaluate(() => {
      addItem("freshFlesh");
      world.hp = 33;
      useItem("freshFlesh");
      return world.hp;
    }), 38);
    await page.evaluate(() => {
      BattleBridge.startBattle("dungling", {
        playerHp: 45, playerMaxHp: 66, cardInstances: Array(12).fill("quick"),
        items: Object.fromEntries(Object.keys(BATTLE_ITEMS).map(id => [id, 1])),
      });
    });
    await page.waitForFunction(() => state.active);
    await page.click("#battleItems");
    const menu = await page.locator("#battleItemMenu").boundingBox();
    assert.ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= 1280 && menu.y + menu.height <= 720);
    assert.equal(await page.locator("[data-battle-item]:visible").count(), 10);
    assert.match(await page.locator('[data-battle-item="venomClaw"]').getAttribute("title"), /平衡点-1/);
    assert.match(await page.locator('[data-battle-item="alkaliSalt"]').getAttribute("title"), /平衡点.*韧性/);
    await page.click('[data-battle-item="sporePowder"]');
    await page.click(".player-marker.eligible");
    await page.waitForFunction(() => !processingActions && activeBattle.itemsUsed.sporePowder === 1);
    const initialPoise = await page.evaluate(() => state.enemy.poise);
    const enemyStatus = page.locator('[data-battle-actor="dungling"] .unit-status');
    assert.ok((await enemyStatus.getAttribute("aria-label")).includes(`平衡点 ${initialPoise}/${initialPoise}`));
    await page.click("#battleItems");
    await page.click('[data-battle-item="worm"]');
    await page.click("#battleActors .eligible .unit-status");
    await page.waitForFunction(() => !processingActions && activeBattle.itemsUsed.worm === 1);
    assert.deepEqual(await page.evaluate(() => [state.enemy.worms, state.enemy.poise]), [1, initialPoise]);
    assert.deepEqual(await page.evaluate(async () => {
      await advanceNode();
      return [state.enemy.worms, state.enemy.poise];
    }), [0, initialPoise - 1]);
    assert.match(await page.locator("#combatLog").textContent(), /蠕虫寄生.*平衡点-1/);
    const result = await page.evaluate(() => {
      const p = state.player, e = state.enemy, card = getBattleCard(state.hand[0]);
      const use = (id, target) => {
        if (!canApplyBattleItem(id, target)) throw Error(id);
        landBattleItem(id, target);
      };
      const canUseBeforePain = canApplyBattleItem("rotBalm", p);
      p.tolerance = 20;
      damagePlayer(6, "测试");
      const pain = p.pain;
      use("rotBalm", p);
      const afterBalm = [canUseBeforePain, p.pain, actorStatus(p).includes("钝感 1")];
      world.equipment.body = "ironArmor";
      const rates = [playerPainRate()];
      const startNode = state.node;
      state.node++;
      use("sporePowder", p);
      rates.push(playerPainRate());
      damagePlayer(8, "叠加测试");
      const combined = p.pain;
      const release = [damagePlayer(6, "疼痛结算").dealt, p.painDamping];
      const labels = actorStatus(p).filter(label => /缓冲|神经麻木/.test(label));
      world.equipment.body = "asceticRobe";
      const robeRates = [playerPainRate()];
      world.equipment.body = "ironArmor";
      state.node = p.painConversion.until - 1;
      rates.push(playerPainRate());
      state.node++;
      rates.push(playerPainRate());
      world.equipment.body = "asceticRobe";
      robeRates.push(playerPainRate());
      world.equipment.body = null;
      rates.push(playerPainRate());
      state.node = startNode;
      const base = getPreviewCardDamage(card);
      use("flammable", p);
      const fire = [9, 10].map(n => getPreviewCardDamage(card, state.node + n) - base);
      use("alkaliSalt", e);
      const interrupt = getInterruptContribution(2, e);
      use("erosionDust", e);
      changeCombatStacks(e, "wounds", 2);
      e.poise = 2;
      use("venomClaw", e);
      resolveClash({ name: "测试" }, card, e, 10);
      const poise = e.poise;
      use("divineMolt", e);
      reducePoise(e, "失衡测试");
      const extra = e.breakRemaining - ENEMY_BREAK_DURATION;
      return { rates, robeRates, combined, labels, pain, afterBalm, release, fire, interrupt, wounds: e.wounds, poise, extra,
        wrong: canApplyBattleItem("worm", p) };
    });
    assert.deepEqual(result, { rates: [0.375, 0.375, 0.375, 0.75, 1], robeRates: [0.25, 0.5], combined: 6,
      labels: ["缓冲", "神经麻木 10 刻"], pain: 3, afterBalm: [true, 3, true], release: [4, 0], fire: [2, 0], interrupt: 2,
      wounds: 3, poise: 1, extra: 3, wrong: false });
    assert.match(await enemyStatus.locator(".unit-poise").textContent(), /失衡/);
    assert.equal(await page.evaluate(() => {
      enterEnemyBreak(state.enemy, "测试");
      return state.enemy.breakRemaining - ENEMY_BREAK_DURATION;
    }), 0);
    await page.evaluate(() => {
      activeBattle.cardInstances[0].fatigue = 1;
      activeBattle.cardInstances[1].fatigue = 3;
    });
    const chooseDew = async () => {
      await page.click("#battleItems");
      await page.click('[data-battle-item="clarityDew"]');
    };
    await chooseDew();
    assert.equal(await page.locator(".deck-item-use").count(), 2);
    await page.click("#closeBattleDeck");
    assert.equal(await page.evaluate(() => activeBattle.items.clarityDew), 1);
    await chooseDew();
    await page.getByRole("button", { name: /副本 2 · 透支 3 → 1/ }).click();
    await page.waitForFunction(() => !processingActions && activeBattle.itemsUsed.clarityDew === 1);
    assert.deepEqual(await page.evaluate(() => {
      const [a, b] = activeBattle.cardInstances;
      state.enemy.stance = "neutral";
      finishBattle("Escape");
      return [pendingBattleResult.cardFatigue[a.instanceId], pendingBattleResult.cardFatigue[b.instanceId],
        pendingBattleResult.itemsUsed.clarityDew];
    }), [1, 1, 1]);
    await fresh();
    assert.deepEqual((await snapshot()).inventory, {});
    await page.evaluate(() => {
      addItem("livingFluidClot", 2);
      addItem("marrowCore", 3);
      addItem("marrowFluid");
      addItem("lingeringFortune");
      addItem("lingeringFortune");
      world.hp = 20;
    });
    await dismiss();
    await page.click("#characterButton");
    const clot = page.locator("#inventoryList .inventory-item").filter({ hasText: "生液凝体" });
    assert.match(await clot.innerText(), /生液凝体 ×2[\s\S]*长休至次日时自动消耗全部，每份使生命上限提高 1 点/);
    assert.equal(await clot.locator("button").count(), 0);
    const fortune = page.locator("#inventoryList .inventory-item").filter({ hasText: "余幸" });
    assert.match(await fortune.innerText(), /余幸 ×2[\s\S]*升级卡牌/);
    assert.equal(await fortune.locator("button").count(), 0);
    assert.equal(await page.evaluate(() => Object.hasOwn(BATTLE_ITEMS, "lingeringFortune")), false);
    await page.click("#closeCharacterButton");
    await page.click("#longRestButton");
    assert.match(await page.innerText("#worldModalBody"), /将自动消耗生液凝体 ×2，生命上限 \+2.*蓝量上限 \+3/);
    assert.equal((await snapshot()).inventory.livingFluidClot, 2);
    await button(/长休到次日/).click();
    assert.match(await page.innerText("#worldModalBody"), /已消耗生液凝体 ×2，生命上限 \+2/);
    const rested = await snapshot();
    assert.deepEqual([rested.day, rested.hp, rested.maxHp, rested.maxMana], [2, 42, 42, 3]);
    assert.deepEqual(rested.inventory, { marrowFluid: 1, lingeringFortune: 2 });
    await rest();
    const dayThree = await snapshot();
    assert.deepEqual([dayThree.day, dayThree.maxHp, dayThree.maxMana], [3, 42, 3]);
    await page.evaluate(() => {
      addItem("livingFluidClot");
      addItem("marrowCore", 2);
    });
    await rest();
    const dayFour = await snapshot();
    assert.deepEqual([dayFour.day, dayFour.hp, dayFour.maxHp, dayFour.maxMana], [4, 43, 43, 5]);
    assert.deepEqual(dayFour.inventory, { marrowFluid: 1, lingeringFortune: 2 });
    await page.evaluate(() => {
      world.sacrificed.leftHand = true;
      renderWorld();
    });
    assert.equal((await snapshot()).maxHp, 37);
    await page.evaluate(() => WorldGame.startNewRun());
    const newRun = await snapshot();
    assert.deepEqual(newRun.inventory, {});
    assert.deepEqual([newRun.day, newRun.hp, newRun.maxHp, newRun.maxMana], [1, 40, 40, 0]);
    await fresh();
    const reset = await snapshot();
    assert.deepEqual([reset.hp, reset.maxHp, reset.maxMana], [40, 40, 0]);
    assert.deepEqual(errors, []);
    console.log("PASS: battle consumables");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
