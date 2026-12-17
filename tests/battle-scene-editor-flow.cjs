const assert = require("node:assert/strict");

(async () => {
  const { page, browser, errors, fresh, move, button } = await require("./sediment-browser.cjs")();
  const origin = process.env.DUNGEON_URL || "http://127.0.0.1:8765";
  const api = new URL("/__node_editor/battle_scenes", origin);
  const current = await (await fetch(api)).json();
  const save = (bundle, revision = current.revision) => fetch(api, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bundle, revision }),
  });
  try {
    assert.ok(current.revision);
    const removed = await save({ ...current.bundle, scenes: current.bundle.scenes.filter((scene) => scene.id !== "eddieCamp") });
    assert.equal(removed.status, 400);
    assert.match((await removed.json()).error, /eddieCamp/);
    const invalid = structuredClone(current.bundle);
    invalid.scenes.find((scene) => scene.id === "eddieCamp").units[0].position.x = 800;
    assert.equal((await save(invalid)).status, 400);
    assert.equal((await save(current.bundle, "stale")).status, 409);
    assert.deepEqual(await (await fetch(api)).json(), current);

    // Exercise the isolated editor round trip while keeping the checked-in sample intact.
    let stored = structuredClone(current.bundle), writes = 0;
    await page.route("**/__node_editor/battle_scenes", async (route) => {
      if (route.request().method() === "POST") {
        const posted = route.request().postDataJSON();
        assert.equal(posted.revision, "editor-" + writes);
        stored = posted.bundle;
        writes++;
        return route.fulfill({ json: { revision: "editor-" + writes } });
      }
      return route.fulfill({ json: { bundle: stored, revision: "editor-" + writes } });
    });
    const editorModule = /\/battle-scene-editor\/editor\.js(?:\?|$)/;
    await page.route(editorModule, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\nwindow.canDragEddie = (x, y) =>
        stage?.pickActor(x, y) === "eddie" && stage.groundPoint(x, y) && stage.groundPoint(x + 45, y + 8);` });
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(new URL("/battle-scene-editor/index.html", origin).href);
    await page.waitForSelector("#preview canvas");
    await page.locator("#units button").filter({ hasText: "打捞者 艾迪" }).click();
    const x = page.locator("#position-x");
    assert.equal(await x.inputValue(), "0");
    await page.locator('#preview .stage-label[data-battle-actor="eddie"]').waitFor();
    const point = await page.evaluate(() => {
      const canvas = document.querySelector("#preview canvas").getBoundingClientRect();
      const label = document.querySelector('#preview .stage-label[data-battle-actor="eddie"]').getBoundingClientRect();
      const x = label.left + label.width / 2;
      for (let y = label.bottom; y < canvas.bottom; y += 4) {
        if (window.canDragEddie(x, y)) return { x, y };
      }
    });
    assert.ok(point, "the projected Eddie sprite is selectable below its label");
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 45, point.y + 8, { steps: 8 });
    await page.mouse.up();
    assert.notEqual(await x.inputValue(), "0");
    await x.fill("1.25");
    await x.press("Tab");
    const z = await page.locator("#position-z").inputValue();
    await page.locator("#save").click();
    await page.waitForFunction(() => document.querySelector("#feedback").textContent === "已保存");
    assert.deepEqual(stored.scenes[0].units[0].position, { x: 1.25, z: Number(z) });
    await page.unroute(editorModule);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#units button").filter({ hasText: "打捞者 艾迪" }).click();
    assert.equal(await x.inputValue(), "1.25");
    assert.equal(await page.getByRole("button", { name: "删除场景" }).isDisabled(), true);

    await page.goto(new URL("/node-editor/index.html", origin).href);
    await page.locator("#nodeList button").filter({ hasText: "岸台营地" }).click();
    const mapScene = page.locator('select:has(option[value="eddieCamp"])');
    await mapScene.selectOption("eddieCamp");
    assert.equal(await mapScene.inputValue(), "eddieCamp");
    for (const name of ["index.html", "events.html"]) {
      await page.goto(new URL("/node-editor/" + name, origin).href);
      assert.equal(await page.locator("header nav a").count(), 2);
      assert.equal(await page.locator('a[href*="battle-scene-editor"], a[href*="npc-editor"]').count(), 0);
    }

    const campSetName = await page.evaluate(() => window.WORLD_EVENT_SET_BUNDLE.eventSets.eddieMeeting.name);
    const campSet = page.locator("#eventSetList button").filter({ hasText: campSetName });
    await campSet.click();
    assert.equal(await page.getByLabel("稳定 ID", { exact: true }).inputValue(), "eddieMeeting");
    assert.equal(await page.locator("#addActionButton").count(), 0);
    const kind = page.locator('#inspector select:has(option[value="npc"])');
    await page.locator("#addSceneButton").click();
    assert.equal(await kind.inputValue(), "scene");
    assert.equal(await page.locator('#inspector select:has(option[value="eddieCamp"])').inputValue(), "");
    await page.locator("#undoButton").click();

    await page.locator("#eventEntryList button").filter({ hasText: "战斗场景" }).click();
    await page.getByRole("button", { name: "删除元素" }).click();
    await page.locator("#addNpcButton").click();
    assert.equal(await kind.inputValue(), "npc");
    assert.deepEqual(await kind.locator("option:enabled").evaluateAll((options) => options.map((option) => option.value)), ["scene", "dialogue", "npc", "battle"]);
    const npc = page.locator('#inspector select:has(option[value="mor_frist"])');
    await npc.selectOption({ label: "灰袍人 莫尔 · mor_frist" });
    assert.equal(await npc.inputValue(), "mor_frist");

    let exportedEvents, eventWrites = 0;
    await page.route("**/__node_editor/save_world_events", async (route) => {
      exportedEvents = route.request().postDataJSON().source;
      eventWrites++;
      await route.fulfill({ json: { ok: true } });
    });
    await page.locator("#saveButton").click();
    await page.waitForFunction(() => document.querySelector("#dirtyState").textContent === "已保存");
    const campEntries = () => JSON.parse(exportedEvents.match(/window\.WORLD_EVENT_SET_BUNDLE\s*=\s*(\{[\s\S]*\});/)[1]).eventSets.eddieMeeting.entries;
    assert.deepEqual(campEntries(), [{ id: "npc", kind: "npc", weight: 1, npcId: "mor_frist" }]);

    // Exercise the exported event-set reference without a direct node binding.
    await page.route(/\/world-map\.js(?:\?|$)/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\ndelete window.WORLD_MAP_BUNDLE.map.nodes.find(node => node.id === "eddie").battleSceneId;` });
    });
    await page.route(/\/world-events\.js(?:\?|$)/, (route) => route.fulfill({ contentType: "text/javascript", body: exportedEvents }));
    await fresh();
    await move("eddie");
    await button("继续").click();
    await page.getByRole("button", { name: "向灰袍人 莫尔献祭身体" }).waitFor();
    assert.equal(await page.evaluate(() => Boolean(activeBattle)), false);

    await page.goto(new URL("/node-editor/events.html", origin).href);
    await campSet.click();
    await page.locator("#eventEntryList button").filter({ hasText: "NPC 对话" }).click();
    assert.equal(await npc.inputValue(), "mor_frist");
    await kind.selectOption("scene");
    await page.locator('#inspector select:has(option[value="eddieCamp"])').selectOption("eddieCamp");
    await page.locator("#saveButton").click();
    await page.waitForFunction(() => document.querySelector("#dirtyState").textContent === "已保存");
    assert.equal(eventWrites, 2);
    assert.deepEqual(campEntries(), [{ id: "npc", kind: "scene", weight: 1, battleSceneId: "eddieCamp" }]);

    await fresh();
    await move("eddie");
    await button("继续").click();
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    await page.locator('[data-battle-actor="eddie"] .unit-status').click();
    assert.equal(await page.locator("#worldModalTitle").innerText(), "打捞者 艾迪");
    await page.keyboard.press("Escape");
    await page.locator("#escapeBattleButton").click();
    await page.waitForSelector("#mapScreen:not(.hidden)");
    await page.keyboard.press("e");
    await page.waitForFunction(() => activeBattle?.scene && state.active);
    await page.locator('[data-battle-actor="eddie"] .unit-status').waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS 3D editing, map binding, and NPC/scene event-set export and runtime entry");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
