const assert = require("node:assert/strict");

(async () => {
  const { browser, page, errors, fresh } = await require("./sediment-browser.cjs")();
  const unit = (id) => page.locator(`[data-battle-actor="${id}"]`);
  try {
    await fresh();
    await page.evaluate(() => {
      window.hudBattle = BattleBridge.startBattle("dungling", {
        locationLabel: "断堤路口", cardInstances: ["quick", "guard", "focus"], items: { freshFlesh: 1 },
        encounter: {
          opponent: { stance: "neutral", targetId: "guide", acceptsFlesh: true },
          participants: [{ id: "guide", name: "引路人", hp: 18, maxHp: 18, stance: "friendly",
            intents: [{ name: "离开路口", action: "flee", countdown: 2 }] }],
          attackCycle: { skillId: "dungling_iron_stomp", first: 2, interval: 3 },
        },
      });
    });
    await page.waitForFunction(() => state.active);
    assert.equal(await page.locator("#battleLocation").innerText(), "断堤路口");
    assert.equal(await unit("guide").getAttribute("data-stance"), "friendly");
    assert.match(await unit("dungling").locator(".unit-status").getAttribute("aria-label"), /铁靴践踏 → 引路人/);
    assert.equal(await unit("dungling").locator(".unit-name").evaluate((name) => getComputedStyle(name).color), "rgb(255, 255, 255)");
    const attack = unit("dungling").locator(".overhead-intent");
    const flee = unit("guide").locator(".overhead-intent");
    assert.equal(await attack.locator(".intent-damage").innerText(), "8");
    assert.equal(await attack.locator(".intent-countdown").innerText(), "2 刻");
    assert.equal(await attack.locator(".intent-footer").innerText(), "0/8");
    assert.equal(await flee.getAttribute("data-kind"), "flee");
    assert.equal(await flee.locator(".intent-countdown").innerText(), "2 刻");
    assert.equal(await flee.locator(".intent-footer").count(), 0);
    assert.equal(await flee.locator(".intent-damage, progress").count(), 0);
    await page.evaluate(() => {
      registerPreemptiveDamage(state.enemy.poise + 3);
      renderAll();
    });
    assert.equal(await attack.locator(".intent-footer").innerText(), "3/8");
    assert.equal(await attack.locator("progress").evaluate((bar) => bar.position), 3 / 8);
    const sameTick = page.locator(".turn-cell").nth(2);
    assert.deepEqual(await sameTick.locator(".turn-event-name > span").allTextContents(), ["铁靴践踏", "离开路口"]);
    await attack.click();
    assert.match(await page.locator("#timelineHint").innerText(), /铁靴践踏.*引路人.*离开路口/);
    await unit("guide").locator(".unit-status").click();
    assert.match(await page.locator("#unitDetail").innerText(), /友好.*离开路口/);
    assert.equal(await unit("guide").locator(".unit-status").getAttribute("aria-pressed"), "true");

    for (const [width, height] of [[390, 844], [844, 390], [900, 600], [1366, 768]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => {
        const [a, b] = [...document.querySelectorAll(".field-label")].map((el) => el.getBoundingClientRect());
        return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      });
      await page.waitForFunction(() => {
        const ruler = document.querySelector(".battle-timeline").getBoundingClientRect();
        return [...document.querySelectorAll(".field-label")].every((el) => el.getBoundingClientRect().bottom <= ruler.top)
          && document.querySelector(".battle-hand").getBoundingClientRect().top >= ruler.bottom;
      });
      const fits = await page.locator(".battle-layout").evaluate((layout) =>
        layout.scrollWidth <= layout.clientWidth && [...layout.querySelectorAll("#hand .card")].every((card) => {
          const description = card.querySelector(".battle-card-description");
          const footer = card.querySelector(".battle-card-footer");
          return description.offsetTop + description.offsetHeight <= footer.offsetTop + 1;
        }));
      assert.ok(fits, "layout and battle text fit at width " + width);
    }
    await page.getByRole("button", { name: "观察，消耗 1 个时间节点" }).hover();
    assert.equal(await page.locator(".turn-cell.current .turn-cast").innerText(), "观察");
    assert.match(await page.locator("#timelineHint").innerText(), /即时生效，推进 1 刻/);
    assert.equal(await page.locator("#hand .card-art").count(), 3);
    const guard = page.locator("#hand .card.defense");
    await guard.click();
    assert.match(await page.locator("#battleActionHint").innerText(), /灰钢架势/);
    await page.click("#cancelTarget");
    assert.equal(await page.evaluate(() => state.node), 0);
    await guard.click();
    await unit("guide").locator(".unit-status").click();
    await page.waitForFunction(() => !processingActions);
    assert.equal(await page.evaluate(() => state.node), 1);
    assert.match(await unit("guide").innerText(), /格挡/);
    assert.equal(await flee.locator(".intent-countdown").innerText(), "1 刻");
    await page.click("#battleItems");
    await page.click("#battleFlesh");
    await unit("dungling").click();
    await page.waitForFunction(() => !processingActions);
    assert.equal(await unit("guide").count(), 0);
    assert.equal(await attack.count(), 0);
    assert.match(await unit("dungling").innerText(), /进食/);
    await page.click("#escapeBattleButton");
    await page.click("#endOverlay.visible #restartButton");
    assert.equal((await page.evaluate(() => window.hudBattle)).result, "Escape");
    assert.deepEqual(errors, []);
    console.log("PASS: unit inspection, simultaneous intents, responsive cards and labels, tap targeting, cancellation and departure");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
