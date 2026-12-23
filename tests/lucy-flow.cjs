const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, fresh, seed, move, rest, button, finishBattle } = await require("./sediment-browser.cjs")();
  await page.setViewportSize({ width: 1280, height: 720 });
  page.setDefaultTimeout(8500);
  const esc = page.locator("#escapeBattleButton");
  const unit = id => page.locator('[data-battle-actor="' + id + '"] .unit-status');
  const modalText = () => page.locator("#worldModalBody").innerText();
  const checkCage = async (feared) => {
    await page.evaluate(() => showWorldDialogue("event_emperorTerritory"));
    assert.match(await modalText(), /救救我/);
    assert.equal((await modalText()).includes("往后缩"), feared);
    await button("离开").click();
  };
  const npc = () => page.evaluate(() => world.npcs.lucy);
  const ready = () => page.waitForFunction(() => state.active && !processingActions);
  const leave = async () => {
    await esc.click();
    await page.waitForFunction(() => !pendingBattleResolve);
  };
  const tick = (count) => page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await advanceNode();
    if (activeBattle.scene) checkpointScene();
    renderAll();
  }, count);
  async function stones(fear = false, helped = true) {
    await seed("stoneBush", { lucyLocation: "stoneBush", lucyRescue: "fled", lucyHelped: helped, lucyFearsPlayer: fear });
    await ready();
  }
  async function answer(label, plan) {
    await stones();
    await button("别担心").click();
    await button("我还有事").click();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#worldModalOptions button").count(), 5);
    await button(label).click();
    if (plan === "follow") await button("保持沉默").click();
    await button("离开").click();
    assert.equal((await npc()).flags.plan, plan);
    await leave();
  }
  async function fight(id, roll) {
    await page.evaluate(({id, roll}) => {
      Math.random = () => roll;
      runBattle(id, "test", { prepaid: true });
    }, {id, roll});
    await ready();
  }
  try {
    await seed("stoneBush");
    await ready();
    assert.equal(await unit("lucy").count(), 0);
    assert.equal(await esc.isEnabled(), true);
    await leave();
    await stones(false, false);
    assert.equal(await page.locator("#worldModal").isVisible(), false);
    await unit("lucy").click();
    assert.equal(await button(/同行|跟着|别担心/).count(), 0);
    await button("离开").click();
    await leave();
    await rest();
    assert.equal((await npc()).hp, 14);

    await seed("crossroads");
    await button("进入战斗").click();
    await ready();
    await page.evaluate(() => {
      for (let i = 0; i < 3; i++) resolveCard(CARD_LIBRARY.delay, { target: state.enemy });
      checkpointScene();
    });
    assert.equal(Boolean((await npc()).flags.helped), false);
    await tick(6);
    assert.equal((await npc()).flags.helped, true);
    assert.equal((await npc()).locationNodeId, "stoneBush");

    await seed("crossroads");
    await button("进入战斗").click();
    await ready();
    await page.evaluate(() => {
      feedBattleFlesh(state.enemy);
      checkpointScene();
      renderAll();
    });
    await leave();
    await page.keyboard.press("e");
    await ready();
    await unit("lucyFootprints").click();
    await button("离开").click();
    await page.evaluate(() => { feedBattleFlesh(state.enemy); checkpointScene(); renderAll(); });
    await leave();
    await move("stoneBush");
    await button("跳过奖励").click();
    await button("别担心").click();
    await button("我还有事").click();
    await button("尽量躲起来").click();
    await button("保持沉默").click();
    await button("离开").click();
    await leave();
    await move("crossroads");
    await page.evaluate(() => { Math.random = () => .9; });
    await page.keyboard.press("e");
    await ready();
    assert.equal(await unit("lucy").count(), 1);
    assert.deepEqual(await page.evaluate(() => [
      actorById("lucy").intents[0].countdown, state.enemy.targetId, Boolean(crossroadsLucy()), getFlag("lucyPlan"),
    ]), [6, "player", false, "follow"]);
    await page.evaluate(() => { feedBattleFlesh(state.enemy); checkpointScene(); renderAll(); });
    await leave();
    assert.equal((await npc()).flags.plan, "follow");
    console.log("PASS real scene return with one companion and the surviving monster");

    await answer("尽量躲起来", "follow");
    assert.equal((await npc()).flags.toldToHide, true);
    await fight("dung_swarm", .1);
    assert.deepEqual(await page.evaluate(() => [state.enemy.targetId, actorById("lucy").intents[0].countdown]), ["lucy", 6]);
    assert.deepEqual(await page.evaluate(() => {
      resolveActorAttack(state.enemy, { name: "扑咬", groupAction: "bite" }, 3);
      renderAll();
      return [actorById("lucy").hp, state.enemy.targetId, state.player.hp];
    }), [13, "lucy", 40]);
    await page.evaluate(() => { damageEnemy(2, true, { fromCard: true }); });
    assert.equal(await page.evaluate(() => state.enemy.targetId), "player");
    await tick(6);
    assert.equal(await page.evaluate(() => actorById("lucy").departed), true);
    await finishBattle("Win");
    assert.equal((await npc()).flags.plan, "follow");
    assert.equal((await npc()).hp, 13);
    await fight("dungling", .1);
    assert.equal(await page.evaluate(() => state.enemy.targetId), "lucy");
    await page.evaluate(() => { damageParticipant(actorById("lucy"), 99, "test"); });
    assert.equal(await page.evaluate(() => state.enemy.targetId), "player");
    await finishBattle("Win");
    assert.equal((await npc()).hp, 0);
    await fight("dungling", .9);
    assert.equal(await page.evaluate(() => Boolean(actorById("lucy"))), false);
    await finishBattle("Win");
    console.log("PASS companion aggro, escape, return and death");

    await seed("crossroads");
    await button("进入战斗").click();
    await ready();
    await page.evaluate(() => {
      damageParticipant(actorById("lucy"), 1, "test", { fromPlayer: true });
      feedBattleFlesh(state.enemy);
      checkpointScene();
      renderAll();
    });
    assert.equal(await esc.isDisabled(), true);
    await tick(6);
    await leave();
    const survivor = await npc();
    assert.equal(survivor.flags.fearsPlayer, true);
    assert.equal(survivor.flags.helped, true);
    assert.equal(survivor.locationNodeId, "stoneBush");

    for (const helped of [true, false]) {
      await stones(true, helped);
      assert.equal(await esc.isDisabled(), true);
      assert.equal(await page.locator("#worldModal").isVisible(), false);
      await tick(5);
      assert.equal(await esc.isDisabled(), true);
      if (helped) await tick(1);
      else await page.evaluate(() => {
        damageParticipant(actorById("lucy"), 99, "test", { fromPlayer: true });
        checkpointScene();
        renderAll();
      });
      await leave();
      assert.equal((await npc()).flags.plan, helped ? "fugitive" : "none");
      await rest();
      assert.equal(Boolean((await npc()).flags.captured), helped);
      assert.equal((await npc()).hp, helped ? 16 : 0);
      if (helped) await checkCage(true);
    }
    console.log("PASS fear blocks early exit, death prevents capture");

    for (const [line, plan, dead, hp] of [
      ["黑水边", "camp", false, 2], ["黑水边", "camp", true, 0],
      ["连自己都保护不了", "cold", false, 2], ["各自想办法", "gentle", false, 0],
      ["听我的", "follow", false, 2],
    ]) {
      await answer(line, plan);
      await page.evaluate((dead) => {
        setNpcHp(world.npcs.lucy, 2, "test");
        if (dead) writeWorldFlag("eddieKilled", true);
      }, dead);
      await rest();
      const actor = await npc();
      assert.equal(actor.hp, hp);
      if (plan === "camp" && hp) assert.equal(actor.locationNodeId, "eddie");
      if (plan === "follow") assert.equal(actor.flags.agreedToObey, true);
      if (plan === "cold") {
        assert.equal(actor.flags.captured, true);
        await checkCage(false);
        await rest();
        assert.equal((await npc()).hp, hp);
      }
    }
    console.log("PASS all five first-meeting responses and long-rest priority");

    await seed("crossroads");
    await button("进入战斗").click();
    await ready();
    await tick(2);
    assert.equal(await page.evaluate(() => state.enemy.suppression.targetId), "lucy");
    await leave();
    await rest();
    assert.equal((await npc()).flags.rescue, "parasitized");
    await page.keyboard.press("e");
    await ready();
    assert.equal(await unit("lucyFungus").count(), 1);
    assert.equal(await unit("lucyFootprints").count(), 0);
    await leave();

    for (const [plan, dead, expected, location] of [
      ["camp", false, 5, "eddie"], ["camp", true, 5, "eddie"], ["follow", false, 5, "stoneBush"],
      ["gentle", false, 5, "stoneBush"], ["cold", false, 11, null], ["fugitive", false, 11, null],
    ]) {
      await page.evaluate(({plan, dead}) => {
        world = createInitialWorld();
        world.currentNodeId = "stoneBush";
        world.exploredNodes.add("stoneBush");
        const lucy = world.npcs.lucy;
        lucy.locationNodeId = plan === "fugitive" ? null : "stoneBush";
        Object.assign(lucy.flags, { plan, rescue: "fled", infected: true });
        lucy.cardInstances.push({ cardId: "humusSpore", instanceId: "spore_test", fatigue: 0 });
        setNpcHp(lucy, 11, "test");
        if (dead) writeWorldFlag("eddieKilled", true);
        renderWorld();
      }, {plan, dead});
      await rest();
      const actor = await npc();
      assert.equal(actor.hp, expected);
      assert.equal(actor.locationNodeId, location);
      assert.equal(actor.cardInstances[0].cardId, "humusSpore");
      if (plan === "camp") {
        await move("eddie");
        await button("继续").click();
        await ready();
        assert.equal(await unit("eddie").count(), dead ? 0 : 1);
        await unit("lucy").click();
        assert.match(await modalText(), dead ? /没人答应/ : /艾迪/);
        await button("离开").click();
        await leave();
        await rest();
        assert.equal((await npc()).hp, 0);
        assert.equal((await npc()).flags.remains, false);
      }
    }
    console.log("PASS failed rescue, camp arrival, infection and capture priority");

    for (const day of [2, 4]) {
      await fresh();
      for (let i = 1; i < day; i++) await rest();
      await page.evaluate(() => {
        world.currentNodeId = "crossroads";
        world.exploredNodes.add("crossroads");
        renderWorld();
        triggerNodeEvent(getCurrentNode(), { arrivalPaid: true });
      });
      await ready();
      await unit("lucyFungus").click();
      assert.equal((await modalText()).includes("救"), day === 2);
      await button("离开").click();
      await page.click("#toggleBattleHud");
      const focus = page.locator('#hand [data-card-art="focus"]').first();
      await focus.focus();
      await page.keyboard.press("Enter");
      if (await page.locator("#cancelTarget").isVisible()) await unit("lucyFungus").click();
      await button("离开").waitFor();
      assert.match(await modalText(), day === 2 ? /白色细丝/ : /不再起伏/);
      await button("离开").click();
      await ready();
      assert.deepEqual(await page.evaluate(() => {
        const fungus = actorById("lucyFungus");
        damageParticipant(fungus, 23, "test", { fromPlayer: true });
        damageParticipant(fungus, 23, "test", { fromPlayer: true });
        const hp = fungus.hp;
        damageParticipant(fungus, 24, "test", { fromPlayer: true });
        checkpointScene();
        renderAll();
        return [hp, fungus.hp, Boolean(state.enemy), Boolean(actorById("lucy"))];
      }), [24, 0, false, false]);
      await button(/关闭|离开/).click();
      await leave();
      assert.equal((await npc()).hp, 0);
      assert.equal((await npc()).hpHistory.at(-1).nodeId, "crossroads");
      await page.keyboard.press("e");
      await ready();
      await unit("lucyFungus").click();
      assert.match(await modalText(), day === 2 ? /断裂/ : /残骸/);
      await button("离开").click();
      await leave();
      assert.equal(await page.evaluate(() => world.deck.filter(c => c.cardId === "despair").length), day === 4 ? 1 : 0);
      if (day === 4) {
        await fight("dungling", .9);
        await page.evaluate(() => {
          if (!state.hand.some(c => c.cardId === "despair")) {
            const index = state.deck.findIndex(c => c.cardId === "despair");
            state.deck.push(...state.deck.splice(index, 1));
            drawCards(1);
          }
          renderAll();
        });
        const card = page.locator('#hand [data-card-art="despair"]');
        await card.focus();
        await page.keyboard.press("Enter");
        await ready();
        assert.equal(await page.evaluate(() => state.discard.some(c => c.cardId === "despair")), true);
        await finishBattle("Win");
        assert.equal(await page.evaluate(() => hasCard("despair")), true);
      }
    }
    console.log("PASS hard fungus threshold and mature-only card");
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(errors, await page.locator("body").innerText().then(t => t.slice(-650)));
    throw error;
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
