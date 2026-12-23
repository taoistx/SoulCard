const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, fresh, snapshot, move, button, rest } = await require("./sediment-browser.cjs")();
  const title = page.locator("#worldModalTitle");
  const modal = page.locator("#worldModal");
  const body = page.locator("#worldModalBody");
  const corpse = "strandedCorpse";
  const satchel = "floatingSatchel";
  const shore = "mudflats2"; // 泥滩1，土石坡通往黑水岸的首个节点。
  const rocks = "mudflats1Copy", waters = "mudflats3";
  const { scenes } = require("../battle-scenes/scenes.json");
  const unitsAt = async (nodeId, type) => {
    const sceneId = await page.evaluate(id => NODE_BY_ID.get(id).battleSceneId, nodeId);
    return scenes.find(scene => scene.id === sceneId).units.filter(unit => unit.combatantId === type);
  };
  let location = shore, debris, offshoot;
  const actor = (id) => page.locator(`[data-battle-actor="${id}"] .unit-status`);
  const hp = (id) => page.evaluate((id) => actorById(id).hp, id);
  const close = () => button(/离开.*回到现场/).click();
  const ready = (id) => page.waitForFunction((id) => world.currentNodeId === id && state.active && activeBattle?.scene && !processingActions, id);
  const accessoryIds = ["executionerBone", "assassinNotes", "wrappedStatue"];

  async function leave() {
    await page.locator("#escapeBattleButton").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
  }

  async function reenter() {
    await page.keyboard.press("e");
    await ready(location);
  }

  async function start(cards, nodeId = shore, followRoute = false) {
    location = nodeId;
    await fresh();
    await page.evaluate((cards) => {
      world.deck = cards.map((cardId, index) => ({ instanceId: `mudflat_${index}`, cardId, fatigue: 0 }));
      world.inventory.flammable = 1;
    }, cards);
    if (followRoute) {
      await move("eddie");
      if (await button("继续").isVisible()) await button("继续").click();
      await ready("eddie");
      await leave();
      await move("rockySlope");
      await button("继续").click();
      await ready("rockySlope");
      await actor("leeFissure").click();
      await button(/尝试穿过缝隙/).click();
      await button(/离开当前场景/).click();
      await page.waitForSelector("#mapScreen:not(.hidden)");
      await move(shore);
      assert.equal(await title.innerText(), "灵感");
      await button("跳过奖励").click();
      await button("继续").click();
    } else {
      await page.evaluate((id) => {
        world.currentNodeId = id;
        world.exploredNodes.add(id);
        triggerNodeEvent(getCurrentNode(), { arrivalPaid: true });
      }, location);
    }
    await ready(location);
  }

  async function play(cardId, target) {
    const drawer = page.locator("#toggleBattleHud");
    if (await drawer.getAttribute("aria-expanded") !== "true") await drawer.click();
    await page.locator(`#hand [data-card-art="${cardId}"]`).first().click();
    await actor(target).click();
    await ready(location);
  }

  async function chooseWithRolls(label, ...rolls) {
    await button(label).evaluate((choice, rolls) => {
      const random = Math.random;
      Math.random = () => rolls.length ? rolls.shift() : random();
      try { choice.click(); } finally { Math.random = random; }
    }, rolls);
  }

  async function salvage(...rolls) {
    await actor(debris).click();
    await chooseWithRolls("捞起", ...rolls);
    assert.equal(await actor(debris).count(), 0);
    assert.equal(await button("捞起").count(), 0);
  }

  async function claim(itemId, label, hint) {
    const inventory = (await snapshot()).inventory;
    await actor(satchel).click();
    assert.match(await body.innerText(), /行囊漂浮在离岸不远的水面上/);
    const choice = button(new RegExp(`拿取 ${label}`));
    assert.ok((await choice.innerText()).includes(hint));
    await choice.click();
    assert.match(await body.innerText(), /黑水沿着敞开的袋口灌入/);
    assert.ok((await body.innerText()).includes(`获得饰品：${label}`));
    assert.equal(await actor(satchel).count(), 0);
    const after = (await snapshot()).inventory;
    for (const id of accessoryIds) assert.equal(after[id] || 0, (inventory[id] || 0) + Number(id === itemId));
    await close();
  }

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await start(["makeFire", "cut", "cut", "heavy"], shore, true);
    assert.equal((await snapshot()).flags.mudflatFound, true);
    assert.equal(await actor(corpse).locator(".unit-health").innerText(), "18");
    assert.equal(await actor(satchel).locator(".unit-health").innerText(), "1");
    assert.match(await actor(satchel).getAttribute("aria-label"), /不稳定/);
    const centerOf = (id) => page.evaluate((id) => {
      const bounds = document.querySelector("#battleStage").getBoundingClientRect();
      const center = battleStage.participantPoint(actorById(id));
      return { x: bounds.x + center.x, y: bounds.y + center.y };
    }, id);
    await actor(corpse).click();
    assert.equal(await title.innerText(), "搁浅的尸体");
    const corpseDescription = await body.innerText();
    assert.match(corpseDescription, /头颅已被什么东西啃食掉/);
    assert.match(corpseDescription, /暴力卡.*未打碎尸体.*新鲜血肉 ×1/);
    await close();

    const freshFlesh = (await snapshot()).inventory.freshFlesh || 0;
    await play("makeFire", corpse);
    assert.equal(await modal.isVisible(), false);
    assert.ok(await hp(corpse) < 18);
    assert.equal((await snapshot()).inventory.freshFlesh || 0, freshFlesh);
    for (const cuts of [1, 2]) {
      await play("cut", corpse);
      assert.ok(await hp(corpse) > 0);
      assert.match(await body.innerText(), /从尸体身上割下部分血肉/);
      assert.equal((await snapshot()).inventory.freshFlesh, freshFlesh + cuts);
      await close();
    }
    await play("heavy", corpse);
    assert.equal(await hp(corpse), 0);
    assert.match(await body.innerText(), /尸体.*打成浆糊/);
    assert.equal((await snapshot()).inventory.freshFlesh, freshFlesh + 2);
    await close();
    assert.equal(await actor(corpse).locator(".unit-health").innerText(), "已破坏");
    await actor(corpse).click();
    assert.equal(await body.innerText(), "碎肉和泥水混合在一起，已经难以辨认");
    await close();

    await claim("executionerBone", "行刑人之骨", "敌人失衡持续时间 +1 刻");
    await leave();
    await rest();
    await reenter();
    assert.equal(await actor(satchel).count(), 0);
    assert.equal(await actor(corpse).locator(".unit-health").innerText(), "已破坏");
    await leave();

    for (const [id, label, hint] of [
      ["assassinNotes", "刺客笔记", "敌人失衡时，补卡 CD 可衰减至 0"],
      ["wrappedStatue", "缠布雕像", "战斗开始时获得 10 点耐受"],
    ]) {
      await start(["quick"]);
      await claim(id, label, hint);
      await leave();
      await reenter();
      assert.equal(await actor(satchel).count(), 0);
      await leave();
    }

    await start(["quick", "quick"]);
    const inventory = (await snapshot()).inventory;
    await page.evaluate((id) => {
      const object = actorById(id);
      object.sceneObject = { ...object.sceneObject, hard: true };
    }, corpse);
    await play("quick", corpse);
    assert.equal(await hp(corpse), 18);
    assert.equal(await modal.isVisible(), false);
    assert.deepEqual((await snapshot()).inventory, inventory);
    await play("quick", satchel);
    assert.match(await body.innerText(), /在你的攻击下，行囊沉入到了深不见底的黑水/);
    assert.equal(await actor(satchel).count(), 0);
    assert.deepEqual((await snapshot()).inventory, inventory);
    await close();
    await leave();
    await reenter();
    assert.equal(await actor(satchel).count(), 0);

    await start(["quick"], waters);
    const [first, second] = await unitsAt(waters, "floatingDebris");
    debris = first.id;
    offshoot = debris + ":offshoot";
    assert.equal(await actor(debris).locator(".unit-health").innerText(), "1");
    assert.match(await actor(debris).getAttribute("aria-label"), /漂浮杂物.*不稳定/);
    const beforeLook = (await snapshot()).inventory;
    const point = await centerOf(debris);
    await page.mouse.click(point.x, point.y);
    assert.equal(await title.innerText(), "漂浮杂物");
    assert.match(await body.innerText(), /水上漂浮着裹在黑色粘液中的杂物/);
    assert.ok(await button("捞起").isEnabled());
    await close();
    assert.equal(await hp(debris), 1);
    assert.equal(await actor(offshoot).count(), 0);
    assert.deepEqual((await snapshot()).inventory, beforeLook);
    await play("quick", debris);
    assert.match(await body.innerText(), /沉入了黑水/);
    await close();
    await leave();
    await reenter();
    assert.equal(await actor(debris).count(), 0);
    assert.equal(await actor(offshoot).count(), 0);
    assert.deepEqual((await snapshot()).inventory, inventory);

    await start(["quick", "heavy"]);
    await leave();
    location = rocks;
    await move(rocks);
    assert.equal(await button("跳过奖励").count(), 0, "普通揭示边不发放灵感");
    await button("继续").click();
    await ready(rocks);
    const [{ id: holes }] = await unitsAt(rocks, "rockHoles");
    // 清掉泥滩2的虫群，便于验证采集后离场、长休与回访。
    await page.evaluate(() => {
      damageEnemy(9999, false, { allGroupMembers: true }, state.enemy);
      checkpointScene();
      renderAll();
    });
    const beforeInspect = (await snapshot()).inventory;
    const hpBeforeLook = (await snapshot()).hp;
    const rockPoint = await centerOf(holes);
    await page.mouse.click(rockPoint.x, rockPoint.y);
    assert.equal(await title.innerText(), "岩石孔洞");
    assert.match(await body.innerText(), /填满黑色粘液的孔洞[\s\S]*有什么东西在游动/);
    assert.ok(await button("伸手进去").isEnabled());
    await close();
    assert.equal((await snapshot()).hp, hpBeforeLook);
    assert.deepEqual((await snapshot()).inventory, beforeInspect);
    assert.equal(await actor(holes).locator(".unit-health").innerText(), "36");
    assert.match(await actor(holes).getAttribute("aria-label"), /岩石孔洞.*强韧.*不稳定/);
    assert.doesNotMatch(await actor(holes).getAttribute("aria-label"), /无敌/);
    await play("quick", holes);
    assert.equal(await hp(holes), 36);
    assert.deepEqual((await snapshot()).inventory, beforeInspect);
    assert.equal(await modal.isVisible(), false);
    const beforeReach = await snapshot();
    for (const [roll, damage, count] of [[0, 6, 1], [.9999, 10, 2]]) {
      const health = (await snapshot()).hp;
      await actor(holes).click();
      await chooseWithRolls("伸手进去", roll);
      await page.getByText(/获得道具：生液凝体 ×1/).waitFor();
      assert.match(await body.innerText(), /蠕动.*黑色液体.*凝固成团/);
      assert.ok((await body.innerText()).includes(`受到 ${damage} 点伤害。实际扣除 ${damage} HP`));
      await close();
      const afterReach = await snapshot();
      assert.equal(afterReach.hp, health - damage);
      assert.deepEqual(afterReach.inventory, { ...beforeReach.inventory, livingFluidClot: count });
      assert.equal(await hp(holes), 36);
    }
    await leave();
    await reenter();
    assert.equal((await snapshot()).hp, beforeReach.hp - 16);
    assert.equal((await snapshot()).inventory.livingFluidClot, 2);
    await leave();
    await rest();
    const rested = await snapshot();
    assert.equal(rested.inventory.livingFluidClot, undefined);
    assert.deepEqual([rested.hp, rested.maxHp], [42, 42]);
    await reenter();
    await play("heavy", holes);
    assert.match(await body.innerText(), /获得道具：生液凝体 ×2/);
    assert.equal(await actor(holes).count(), 0);
    assert.equal(await button("伸手进去").count(), 0);
    assert.deepEqual((await snapshot()).inventory, { ...rested.inventory, livingFluidClot: 2 });
    await close();
    await leave();
    await reenter();
    assert.equal(await actor(holes).count(), 0);
    assert.equal((await snapshot()).inventory.livingFluidClot, 2);
    await leave();
    await rest();
    await reenter();
    assert.equal(await actor(holes).count(), 0);
    assert.equal((await snapshot()).maxHp, 44);
    assert.equal((await snapshot()).inventory.livingFluidClot, undefined);

    await start(["quick"], rocks);
    await page.evaluate(() => { world.hp = 3; });
    await actor(holes).click();
    await chooseWithRolls("伸手进去", 0);
    await page.waitForSelector("#endOverlay.visible");
    assert.match(await page.locator("#endCopy").innerText(), /受到 6 点伤害。实际扣除 3 HP/);
    assert.equal((await snapshot()).hp, 0);

    for (const [roll, amount] of [[0, 1], [.5, 2], [.9999, 3]]) {
      await start(["quick"], waters);
      await page.evaluate(() => addItem("dailyGoods", 2));
      const before = (await snapshot()).inventory;
      await salvage(.5, roll);
      assert.ok((await body.innerText()).includes(`日常物品 ×${amount}`));
      assert.deepEqual((await snapshot()).inventory, { ...before, dailyGoods: 2 + amount });
      assert.equal(await actor(offshoot).count(), 0);
      await close();
      await leave();
      await rest();
      await reenter();
      assert.equal(await actor(debris).count(), 0);
      assert.equal(await actor(offshoot).count(), 0);
      assert.equal((await snapshot()).inventory.dailyGoods, 2 + amount);
    }
    assert.equal(await hp(second.id), 1, "同一泥滩的另一件漂浮杂物仍独立存在");

    await start(["quick", "quick"], waters);
    const beforeFight = (await snapshot()).inventory;
    await salvage(.4999);
    assert.match(await body.innerText(), /渐渐化成了人形/);
    assert.deepEqual((await snapshot()).inventory, beforeFight);
    await close();
    assert.match(await actor(offshoot).getAttribute("aria-label"), /黑水衍体.*敌对/);
    assert.ok(await page.locator("#escapeBattleButton").isDisabled());
    await page.evaluate(({ debris, offshoot }) => {
      const enemy = actorById(offshoot);
      if (enemy.combatantId !== "blackwater_offshoot" || enemy.targetId !== "player" || !enemy.intents.length ||
          enemy.position.x !== actorById(debris).position.x || enemy.position.z !== actorById(debris).position.z) {
        throw new Error("黑水衍体应在杂物原位生成并准备攻击玩家");
      }
    }, { debris, offshoot });
    const maxHp = await hp(offshoot);
    await play("quick", offshoot);
    const injured = await hp(offshoot);
    assert.ok(injured > 0 && injured < maxHp);
    // 用已有场景出口模拟中途离场，验证独立于裂隙每日刷新的存活状态。
    await page.evaluate(() => BattleBridge.leaveSceneThroughInteraction());
    await page.waitForSelector("#mapScreen:not(.hidden)");
    await rest();
    await reenter();
    assert.equal(await hp(offshoot), injured);
    assert.equal(await actor(debris).count(), 0);
    await page.evaluate((id) => {
      damageEnemy(9999, false, { fromAttack: true }, actorById(id));
      checkpointScene();
      renderAll();
    }, offshoot);
    await leave();
    await rest();
    await reenter();
    assert.equal(await actor(offshoot).count(), 0);
    assert.equal(await actor(debris).count(), 0);
    assert.deepEqual(errors, []);
    console.log("PASS mudflats arrival, corpse, satchel, rock holes, debris inspection, destruction, 1–3 goods and persistent hostile offshoot");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
