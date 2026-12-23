const assert = require("node:assert/strict");
const lucyName = require("../npc-data/models.json").models.lucy.name;
const lucyDialogueName = require("../npc-dialogues/lucy.json").name;

(async () => {
  const { page, browser, errors, fresh, move, button, rest } = await require("./sediment-browser.cjs")();
  const origin = process.env.DUNGEON_URL || "http://127.0.0.1:8765";
  const escape = page.locator("#escapeBattleButton");
  const unit = (id) => page.locator(`[data-battle-actor="${id}"] .unit-status`);
  const lucy = () => page.evaluate(() => WorldGame.getNpcState("lucy"));
  const sceneReady = () => page.waitForFunction(() => activeBattle?.scene && state.active);
  const mapReady = () => page.waitForSelector("#mapScreen:not(.hidden)");
  const hpPairs = (npc) => npc.hpHistory.map(({ from, to }) => [from, to]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await fresh();
    const initial = await lucy();
    assert.deepEqual([initial.id, initial.name, initial.combatantId, initial.dialogueId], ["lucy", lucyName, "lucy", "lucy"]);
    assert.equal(initial.locationNodeId, "crossroads");
    assert.equal(initial.hp, 16);
    assert.equal(initial.hasHumusSpore, false);
    assert.deepEqual(initial.skillIds, []);
    const fleeSkill = { id: "lucy_flee", name: "逃跑", action: "flee", windup: 6 };
    assert.deepEqual(initial.skills, [fleeSkill]);

    await move("eddie");
    await button("继续").click();
    await sceneReady();
    assert.equal(await unit("lucy").count(), 0);
    await escape.click();
    await mapReady();
    for (const id of ["rockySlope", "humusFields"]) {
      await move(id);
      await button("继续").click();
      await sceneReady();
      await escape.click();
      await mapReady();
    }
    await move("crossroads");
    await button("进入战斗").click();
    await sceneReady();
    await unit("lucy").waitFor();
    assert.equal(await unit("lucy").locator(".unit-name").textContent(), lucyName);
    const fleeIntents = await page.evaluate(() => {
      const actor = actorById("lucy");
      const [opening] = structuredClone(actor.intents);
      actor.intents[0].countdown--;
      beginSuppression(state.enemy, actor);
      const paused = actor.interruptedFlee;
      releaseSuppression({ resumeIntents: false });
      return { opening, paused, resumed: actor.intents[0] };
    });
    assert.deepEqual(fleeIntents, {
      opening: { ...fleeSkill, countdown: 6 },
      paused: { ...fleeSkill, countdown: 5 },
      resumed: { ...fleeSkill, countdown: 6 },
    });
    await page.evaluate(() => {
      const actor = actorById("lucy");
      damageParticipant(actor, 5, "测试");
      addHumusSpore(actor);
      landBattleItem("freshFlesh", actor);
      damageParticipant(actor, 10, "测试");
      checkpointScene();
    });
    await escape.click();
    await mapReady();
    const escaped = await lucy();
    assert.equal(escaped.hp, 6);
    assert.equal(escaped.hasHumusSpore, true);
    assert.equal(escaped.cardInstances.length, 1);
    assert.equal(escaped.flags.infected, true);
    assert.deepEqual(hpPairs(escaped), [[16, 11], [11, 16], [16, 6]]);
    assert.ok(escaped.hpHistory.every(({ nodeId, day, battleNode }) =>
      nodeId === "crossroads" && day === 1 && Number.isInteger(battleNode)));

    await page.keyboard.press("e");
    await unit("lucy").waitFor();
    assert.deepEqual(await page.evaluate(() => {
      const actor = actorById("lucy");
      return [actor.hp, actor.cardInstances[0].instanceId];
    }), [6, escaped.cardInstances[0].instanceId]);
    await page.evaluate(() => {
      feedBattleFlesh(state.enemy);
      checkpointScene();
      renderAll();
    });
    await escape.click();
    await mapReady();
    assert.equal((await lucy()).locationNodeId, "stoneBush");
    assert.deepEqual(hpPairs(await lucy()), hpPairs(escaped));
    await page.evaluate(() => WorldGame.setFlag("lucyfootstep", true));
    await move("stoneBush");
    await button("跳过奖励").click();
    await sceneReady();
    assert.match(await unit("lucy").innerText(), /6\/16 HP/);
    assert.equal(await page.evaluate(() => actorById("lucy").cardInstances[0].instanceId), escaped.cardInstances[0].instanceId);
    await button("别担心").click();
    await button("你有什么打算").click();
    await button("离开").click();
    await unit("lucy").click();
    assert.match(await page.locator("#worldModalBody").innerText(), /孢子/);
    assert.equal(await page.locator("#worldModalTitle").innerText(), lucyDialogueName);
    assert.equal(await button(/韧膜|包扎|同行/).count(), 0);
    await page.keyboard.press("Escape");
    await escape.click();
    await mapReady();
    await rest();
    assert.equal((await lucy()).hp, 0);
    assert.equal((await lucy()).hpHistory.at(-1).source, "humusSpore");
    await page.keyboard.press("e");
    await sceneReady();
    assert.equal(await unit("lucy").count(), 0);
    await unit("lucyRemains").click();
    assert.match(await page.locator("#worldModalBody").innerText(), /冷了/);

    await fresh();
    assert.deepEqual(await lucy(), initial);
    await rest();
    const trapped = await lucy();
    assert.equal(trapped.flags.fungus, true);
    assert.equal(trapped.locationNodeId, null);
    assert.equal(trapped.hp, 16);
    assert.deepEqual(trapped.hpHistory, []);

    const api = new URL("/__node_editor/battle_scenes", origin);
    const current = await (await fetch(api)).json();
    const campLucy = current.bundle.scenes.find(({ id }) => id === "eddieCamp").units.find(({ id }) => id === "lucy");
    const invalid = structuredClone(current.bundle);
    invalid.scenes.find(({ id }) => id === "eddieCamp").units.find(({ id }) => id === "lucy").npcModelId = "unknown";
    const response = await fetch(api, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bundle: invalid, revision: current.revision }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /无效 NPC 数据模型/);

    let saved = current.bundle;
    await page.route("**/__node_editor/battle_scenes", (route) => {
      if (route.request().method() === "POST") saved = route.request().postDataJSON().bundle;
      return route.fulfill({ json: { bundle: saved, revision: "model-test" } });
    });
    await page.goto(new URL("/battle-scene-editor/index.html", origin).href);
    await page.locator("#preview canvas").waitFor();
    const chooseLucy = async () => {
      await page.locator("#scenes").selectOption("eddieCamp");
      await page.locator("#units button").filter({ hasText: lucyName }).click();
    };
    await chooseLucy();
    const model = page.getByLabel("NPC 数据模型");
    assert.equal(await model.inputValue(), "lucy");
    assert.equal(await model.locator("option:checked").textContent(), lucyName === "lucy" ? "lucy" : `${lucyName} · lucy`);
    assert.equal(await page.getByText("逃跑 · 6 刻", { exact: true }).isVisible(), true);
    assert.equal(await page.getByLabel("对话树").inputValue(), "lucy");
    assert.equal(await page.getByLabel("最大 HP").count(), 0);
    await model.selectOption("");
    await model.selectOption("lucy");
    await page.locator("#position-x").fill("1.25");
    await page.locator("#position-x").press("Tab");
    await page.locator("#save").click();
    await page.waitForFunction(() => document.querySelector("#feedback").textContent === "已保存");
    const entry = saved.scenes.find(({ id }) => id === "eddieCamp").units.find(({ id }) => id === "lucy");
    assert.deepEqual(entry, { id: "lucy", npcModelId: "lucy", position: { x: 1.25, z: campLucy.position.z }, reaction: "neutral" });
    await page.reload();
    await chooseLucy();
    assert.equal(await model.inputValue(), "lucy");
    assert.equal(await page.locator("#position-x").inputValue(), "1.25");
    assert.deepEqual(errors, []);
    console.log("PASS NPC model across battle, travel, infection, death and editor reload");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
