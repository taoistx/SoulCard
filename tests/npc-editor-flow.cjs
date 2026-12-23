// Optional browser regression. Set PLAYWRIGHT_MODULE when Playwright is installed elsewhere.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.DUNGEON_URL || "http://127.0.0.1:8765";

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || "msedge" });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(`${base}/npc-editor/index.html?source=project`);
    await page.waitForSelector("#editorApp:not(.is-loading)");
    assert.deepEqual(JSON.parse(await page.locator("#sandboxItems").inputValue()), { dailyGoods: 1 });
    assert.equal(await page.locator('#itemIds option[value="dailyGoods"]').count(), 1);
    assert.equal(await page.locator('#itemIds option[value="mistWrapMaterial"]').count(), 0);
    assert.deepEqual(await page.evaluate(() => {
      const items = [defaultClause("item").itemId];
      const editor = effectsEditor([{ type: "setFlag", key: "test", value: true }], effects => items.push(effects[0].itemId));
      const type = editor.querySelector("select");
      for (const action of ["addItem", "removeItem"]) {
        type.value = action;
        type.dispatchEvent(new Event("change"));
      }
      return items;
    }), ["dailyGoods", "dailyGoods", "dailyGoods"]);
    assert.equal(await page.locator('#actionIds option[value="open_sacrifice"]').count(), 1);
    await page.selectOption("#npcSelect", "mor_frist");
    await page.click("#sandboxButton");
    await page.click("#startSandboxButton");
    assert.doesNotMatch(await page.locator("#previewOptions .help").innerText(), /献祭/);
    await page.click("#closeSandboxButton");
    await page.selectOption("#npcSelect", "eddie");
    const initialNodeCount = Object.keys(JSON.parse(readFileSync(require.resolve("../npc-dialogues/eddie.json"), "utf8")).nodes).length;
    assert.equal(await page.locator("#nodeList button").count(), initialNodeCount);
    await page.click("#addNodeButton");
    assert.equal(await page.locator("#nodeList button").count(), initialNodeCount + 1);
    await page.click("#undoButton");
    assert.equal(await page.locator("#nodeList button").count(), initialNodeCount);

    await page.click("#sandboxButton");
    const preview = page.locator("#previewBody");
    const choose = (name) => page.locator("#previewOptions").getByRole("button", { name, exact: true }).click();
    let defaultOpening;
    for (const flags of [{}, { eddieMet: true }, { wrapTested: true }]) {
      await page.fill("#sandboxFlags", JSON.stringify(flags));
      await page.click("#startSandboxButton");
      const opening = await preview.innerText();
      if (defaultOpening === undefined) defaultOpening = opening;
      else assert.equal(opening, defaultOpening);
      await choose("你知道我身上这些斑纹是怎么回事吗？");
      const report = await preview.innerText();
      assert.match(report, /你是喝到黑水了吧/);
      for (const [question, answer] of [["变异？变成什么？", /变成一滩烂肉吧/], ["怎么能治好", /山上的教堂去碰碰运气/]]) {
        await choose(question);
        assert.match(await preview.innerText(), answer);
        assert.equal(await page.evaluate(() => current().nodes[sandboxNodeId].optionList), "slice_reportChoices");
      }
      await choose("返回");
      assert.equal(await preview.innerText(), opening);
      assert.equal(await page.evaluate(() => sandboxNodeId), "root");
    }
    await page.click("#closeSandboxButton");

    await page.selectOption("#npcSelect", "event_lucySurvived");
    assert.equal(await page.locator('#npcSelect option[value="world:event_lucySurvived"]').count(), 0);
    await page.click("#sandboxButton");
    await page.fill("#sandboxFlags", "{}");
    await page.click("#startSandboxButton");
    await choose("别担心，安全了，你有受伤吗？");
    await choose("我还有事，先走了。");
    assert.equal(await page.locator("#previewOptions button").count(), 5);
    await choose("好，但遇到危险时，你尽量躲起来");
    assert.match(await page.locator("#sandboxLog").innerText(), /lucyToldToHide/);
    await page.click("#closeSandboxButton");
    await page.click("#validateButton");
    assert.match(await page.locator("#inspector").innerText(), /检查：0 错误，0 警告/);
    assert.equal(await page.locator("#exportButton").count(), 0);
    const exported = await page.evaluate(() => JSON.parse(JSON.stringify(current())));
    assert.equal(exported.kind, "npc");
    assert.equal(exported.nodes.textNode7.effects.find(effect => effect.key === "lucyPlan").value, "follow");
    await page.selectOption("#npcSelect", "lucy");
    await page.click("#validateButton");
    assert.match(await page.locator("#inspector").innerText(), /检查：0 错误，0 警告/);
    // 仅拦截保存请求，避免覆盖作者本地的文件。
    await page.route("**/__dialogue_editor/save*", route => route.fulfill({ json: { file: "event_lucySurvived.json", revision: "test" } }));
    await page.goto(new URL("/npc-editor/index.html?projectFolder=npc-dialogues", base).href);
    await page.waitForSelector("#editorApp:not(.is-loading)");
    await page.selectOption("#npcSelect", "event_lucySurvived");
    await page.click("#graphModeButton");
    const saving = page.waitForRequest(request => request.url().includes("/__dialogue_editor/save"));
    await page.click("#applyGraphButton");
    const saved = (await saving).postDataJSON();
    assert.equal(saved.file, "event_lucySurvived.json");
    assert.equal(saved.dialogue.kind, "npc");
    assert.deepEqual(saved.dialogue.optionLists, exported.optionLists);
    assert.deepEqual(saved.dialogue.nodes.textNode7.effects, exported.nodes.textNode7.effects);
    assert.deepEqual(errors, []);
    console.log("PASS: NPC editor graph history, sandbox, validation and current JSON (disk writes covered by dialogue-folder-flow)");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
