const assert = require("node:assert/strict");
const { readdirSync } = require("node:fs");
const { join } = require("node:path");

(async () => {
  const h = await require("./sediment-browser.cjs")();
  const { browser, page, errors, fresh, move, rest, button, snapshot } = h;
  const base = process.env.DUNGEON_URL || "http://127.0.0.1:8765";
  const worldDirectory = join(__dirname, "../world-dialogues");
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${base}/npc-editor/index.html?projectFolder=world-dialogues&kind=world&id=site_mudflats`);
    await page.waitForSelector("#textWorkspace:not([hidden])");
    await page.selectOption("#dialogueKind", "world");
    const choices = await page.locator("#npcSelect option").evaluateAll((nodes) => nodes.map((node) => node.value));
    assert.ok(!choices.includes("world:salvageCamp"));
    const ownFiles = new Set(readdirSync(worldDirectory));
    for (const directory of ["archive", "runtime"]) {
      for (const file of readdirSync(join(worldDirectory, directory)).filter((name) => name.endsWith(".json"))) {
        if (!ownFiles.has(file)) assert.ok(!choices.includes(`world:${file.slice(0, -5)}`));
      }
    }
    const imported = readdirSync(worldDirectory).filter((name) => name.endsWith(".json"))
      .map((name) => require(join(worldDirectory, name))).filter((dialogue) => dialogue.editor?.obsidian);
    assert.ok(imported.length > 0);
    for (const dialogue of imported) {
      await page.selectOption("#npcSelect", `world:${dialogue.id}`);
      const visible = await page.inputValue("#dialogueTextInput");
      if (dialogue.nodes.root.body) assert.equal(visible, dialogue.nodes.root.body);
    }

    const expectSiteText = async (id) => {
      const dialogue = require(join(worldDirectory, `site_${id}.json`));
      await page.waitForSelector("#worldModal:not(.hidden)");
      assert.equal(await page.locator("#worldModalTitle").textContent(), dialogue.name);
      assert.equal(await page.locator("#worldModalBody").textContent(), dialogue.nodes.root.body);
    };
    const visitSite = async (id) => {
      await move(id);
      if (await button("继续").isVisible()) await button("继续").click();
      await expectSiteText(id);
    };
    const leaveScene = async () => {
      await page.waitForFunction(() => activeBattle?.scene && state.active);
      await page.click("#escapeBattleButton");
      await page.waitForSelector("#mapScreen:not(.hidden)");
    };
    await fresh();
    assert.equal(await page.evaluate(() => window.WorldDialogueData.get("salvageCamp")), null);
    await page.keyboard.press("e");
    await page.waitForSelector("#worldModal:not(.hidden)");
    assert.ok((await page.locator("#worldModalBody").innerText()).trim());
    await button("继续").click();
    await move("eddie");
    await button("继续").click();
    await leaveScene();
    for (const id of ["rockySlope", "humusFields"]) {
      await move(id);
      await button("继续").click();
      await leaveScene();
    }
    await move("crossroads");
    await button("进入战斗").waitFor();
    const before = await snapshot();
    assert.equal(before.npcs.lucy.locationNodeId, "crossroads");
    await button("进入战斗").click();
    await page.waitForFunction(() => state.active && activeBattle.scene && actorById("lucy"));
    assert.deepEqual(await page.evaluate(() => ({
      target: state.enemy.targetId,
      fleeing: actorById("lucy").intents.some(({ action }) => action === "flee"),
    })), { target: "lucy", fleeing: true });
    const after = await snapshot();
    assert.equal(after.stamina, before.stamina);
    assert.equal(after.day, before.day);
    await page.evaluate(() => {
      damageEnemy(1000, false, { fromAttack: true });
      checkpointScene();
      renderAll();
    });
    assert.equal((await snapshot()).flags.crossroadsMonsterKilled, true);
    await page.keyboard.press("Escape");
    await leaveScene();
    await rest();
    assert.equal((await snapshot()).day, 2);
    await visitSite("stoneMountainRoad");
    await move("passersByBonfire");
    await button("继续").click();
    await visitSite("shadyTrail");
    await visitSite("circularMountainFortress");
    await visitSite("caveSanctuary");
    await move("shadyTrail");
    await page.keyboard.press("e");
    await expectSiteText("shadyTrail");
    for (let day = 3; day <= 5; day++) await rest();
    await page.click("#longRestButton");
    await button(/闭眼/).click();
    assert.equal((await snapshot()).flags.becameDung, true);
    assert.equal(await page.locator("#worldModalTitle").textContent(), "第六次醒来");
    assert.deepEqual(errors, []);
    console.log("PASS: imported world dialogues, map dialogue entries and revisit, crossroads scene, and fifth-day ending");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
