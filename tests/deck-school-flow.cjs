const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, seed, button } = await require("./sediment-browser.cjs")();
  const threshold = (school, value) => ({ mode: "all", clauses: [{ source: "schoolPercent", school, operator: "gte", value }] });
  const actor = (id) => page.locator('[data-battle-actor="' + id + '"] .unit-status');
  const modal = page.locator("#worldModal");
  const takeAll = button("你拿下所有物品");
  const focus = page.locator('#hand [data-card-art="focus"]');
  const add = (id, count) => page.evaluate(({ id, count }) => {
    addCard(id, count);
    BattleBridge.refreshScenePlayer();
  }, { id, count });

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.route("**/battle-data/objects/thick_fungus.json", async (route) => {
      const response = await route.fetch();
      const config = await response.json();
      config.interactWhen = threshold("will", 30);
      await route.fulfill({ response, json: config });
    });
    await page.route("**/battle-data/objects/white_fungus.json", async (route) => {
      const response = await route.fetch();
      const config = await response.json();
      config.visibleWhen = threshold("will", 35);
      await route.fulfill({ response, json: config });
    });
    await page.route("**/world-dialogues/object_thickFungus.json", async (route) => {
      const response = await route.fetch();
      const dialogue = await response.json();
      dialogue.nodes.root.options.push({
        id: "takeAll", label: "你拿下所有物品", visibleWhen: threshold("technique", 30),
        effects: [{ type: "addItem", itemId: "rustySword", amount: 2 }],
      });
      await route.fulfill({ response, json: dialogue });
    });
    await page.route("**/card-catalog.js", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()) + "\nCARD_LIBRARY.focus.playWhen = " + JSON.stringify(threshold("technique", 30)) + ";\n" });
    });

    await seed("rockySlope");
    await page.waitForFunction(() => activeBattle?.scene && state.active && !processingActions);
    await actor("thickFungus").waitFor({ state: "visible" });
    assert.equal(await actor("thickFungus").getAttribute("aria-disabled"), "true");
    assert.equal(await actor("whiteFungus").count(), 0);
    await actor("thickFungus").dispatchEvent("click");
    assert.equal(await modal.isVisible(), false);
    assert.equal(await page.evaluate(() => BattleField.cardTargets(state.actors, CARD_LIBRARY.focus).some((target) => target.id === "thickFungus")), false);

    await add("persist", 2);
    assert.equal(await actor("thickFungus").getAttribute("aria-disabled"), null);
    assert.equal(await actor("whiteFungus").count(), 0);
    await actor("thickFungus").click();
    await modal.waitFor({ state: "visible" });
    assert.equal(await takeAll.count(), 0);
    await button(/离开.*回到现场/).click();

    await add("persist", 1);
    await actor("whiteFungus").waitFor({ state: "visible" });
    const drawer = page.locator("#toggleBattleHud");
    if (await drawer.getAttribute("aria-expanded") !== "true") await drawer.click();
    assert.match(await focus.getAttribute("aria-label"), /未满足出牌条件/);
    await focus.press("Enter");
    assert.equal(await page.evaluate(() => state.selection), null);

    await add("adjust", 2);
    assert.doesNotMatch(await focus.getAttribute("aria-label"), /未满足出牌条件/);
    await focus.press("Enter");
    await actor("thickFungus").click();
    await modal.waitFor({ state: "visible" });
    assert.match(await page.locator("#worldModalBody").innerText(), /坚硬/);
    await button(/离开.*回到现场/).click();
    await actor("thickFungus").click();
    await takeAll.click();
    assert.equal(await page.evaluate(() => world.inventory.rustySword), 2);

    await add("despair", 3);
    assert.equal(await actor("thickFungus").getAttribute("aria-disabled"), "true");
    assert.equal(await actor("whiteFungus").count(), 0);
    assert.equal(await page.evaluate(() => cardPlayRestriction(CARD_LIBRARY.focus)), "未满足出牌条件");
    assert.deepEqual(errors, []);
    console.log("PASS: live school percentages gate scene visibility, interaction, card play and object dialogue rewards");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
