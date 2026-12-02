const assert = require("node:assert/strict");
const { readdirSync } = require("node:fs");
const { join } = require("node:path");

(async () => {
  const h = await require("./sediment-browser.cjs")();
  const { browser, page, errors, fresh, move, dismiss, rest, button, snapshot, place, finishBattle } = h;
  const base = process.env.DUNGEON_URL || "http://127.0.0.1:8765";
  const worldDirectory = join(__dirname, "../world-dialogues");
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${base}/npc-editor/index.html?projectFolder=world-dialogues&kind=world&id=site_mudflats`);
    await page.waitForSelector("#textWorkspace:not([hidden])");
    await page.selectOption("#dialogueKind", "world");
    const choices = await page.locator("#npcSelect option").evaluateAll((nodes) => nodes.map((node) => node.value));
    const ownFiles = new Set(readdirSync(worldDirectory));
    for (const directory of ["archive", "runtime"]) {
      for (const file of readdirSync(join(worldDirectory, directory)).filter((name) => name.endsWith(".json"))) {
        if (!ownFiles.has(file)) assert.ok(!choices.includes(`world:${file.slice(0, -5)}`));
      }
    }
    const imported = readdirSync(worldDirectory).filter((name) => name.endsWith(".json"))
      .map((name) => require(join(worldDirectory, name))).filter((dialogue) => dialogue.editor?.obsidian);
    assert.equal(imported.length, 11);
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
      await expectSiteText(id);
    };
    await fresh();
    await page.keyboard.press("e");
    await page.waitForSelector("#worldModal:not(.hidden)");
    assert.ok((await page.locator("#worldModalBody").innerText()).trim());
    await move("eddie");
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    await page.click("#escapeBattleButton");
    await page.waitForSelector("#mapScreen:not(.hidden)");
    await visitSite("mudflats");
    await move("swarm_test");
    await page.waitForFunction(() => state.active && state.enemy.group);
    await finishBattle("Win");
    await visitSite("rockySlope");
    await visitSite("humusFields");
    await move("crossroads");
    await page.waitForSelector("#actionEventPanel:not(.hidden)");
    const before = await snapshot();
    assert.equal(before.npcs.lucy.locationNodeId, "crossroads");
    await place("focus", "field");
    assert.deepEqual(await snapshot(), before);
    await page.locator(".action-event-submit").evaluate((control) => { control.click(); control.click(); });
    await page.waitForSelector("#worldModal:not(.hidden)");
    const after = await snapshot();
    assert.equal(after.eventStates.lucyCrossroads.stage, "infected");
    assert.equal(after.npcs.lucy.flags.infected, true);
    const focus = before.deck.find((card) => card.cardId === "focus");
    assert.equal(after.deck.find((card) => card.instanceId === focus.instanceId).fatigue, focus.fatigue + 1);
    assert.equal(after.day, before.day);
    await button("继续").click();
    await page.click(".action-event-intervene");
    await page.waitForFunction(() => state.active && !activeBattle.scene && actorById("lucy"));
    await page.evaluate(() => { state.enemy.hp = 0; });
    await finishBattle("Win");
    assert.equal((await snapshot()).flags.crossroadsMonsterKilled, true);
    await dismiss();
    await rest();
    assert.equal((await snapshot()).day, 2);
    await visitSite("stoneMountainRoad");
    await move("passersByBonfire");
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
    console.log("PASS: imported world dialogues, seven map dialogue entries and revisit, group battle, crossroads, and fifth-day ending");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
