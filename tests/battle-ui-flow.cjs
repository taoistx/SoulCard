const assert = require("node:assert/strict");
const dungling = require("../battle-data/combatants/dungling.json");
const swing = dungling.skills.find(({ id }) => id === "dungling_funeral_chime");

(async () => {
  const { browser, page, errors, fresh } = await require("./sediment-browser.cjs")();
  const unit = (id) => page.locator(`[data-battle-actor="${id}"]`);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await fresh();
    await page.evaluate(() => {
      window.hudBattle = BattleBridge.startBattle("dungling", {
        locationLabel: "腐叶路口", cardInstances: ["quick", "shieldGuard", "focus", "thrust"], items: { freshFlesh: 1 },
        playerHp: 66, playerMaxHp: 66,
        encounter: {
          opponent: { stance: "neutral", targetId: "guide", acceptsFlesh: true },
          participants: [{ id: "guide", name: "引路人", hp: 18, maxHp: 18, stance: "friendly",
            intents: [{ name: "离开路口", action: "flee", countdown: 2 }] }],
          attackCycle: { skillId: "dungling_funeral_chime", first: 2, interval: 3 },
        },
      });
    });
    await page.waitForFunction(() => state.active);
    // 展开过程中出现的提示框也应跟随时间轴，不能停在手牌上方挡住点击。
    await page.evaluate(() => {
      document.querySelector("#toggleBattleHud").click();
      document.querySelectorAll(".turn-cell")[2].focus({ preventScroll: true });
    });
    await page.waitForFunction(() => !document.querySelector(".battle-layout").getAnimations().length);
    assert.ok(await page.evaluate(() => {
      const tooltip = document.querySelector("#timelineTooltip");
      const tick = document.querySelectorAll(".turn-cell")[2];
      const aligned = !tooltip.hidden && Math.abs(tooltip.getBoundingClientRect().bottom - tick.getBoundingClientRect().top) < 1;
      tick.blur();
      return aligned;
    }), "the tooltip stays above its tick after the hand opens");
    assert.equal(await page.evaluate(() => {
      const field = document.querySelector("#battleStage").getBoundingClientRect();
      return [...document.querySelectorAll(".field-label")].every((label) => {
        const id = label.dataset.battleActor;
        const visual = id === state.enemy.id ? battleStage.getEnemyScreenPoint() : battleStage.participantPoint(actorById(id));
        const intent = label.querySelector(".overhead-intent").getBoundingClientRect();
        const status = label.querySelector(".unit-status").getBoundingClientRect();
        const center = field.top + visual.y;
        return status.bottom < center && intent.top > center && intent.left >= 0 && intent.right <= innerWidth;
      });
    }), true, "status above and intent below the figure in the 16:9 layout");
    assert.equal(await page.locator("#battleLocation").innerText(), "腐叶路口");
    assert.equal(await unit("guide").getAttribute("data-stance"), "friendly");
    assert.ok((await unit("dungling").locator(".unit-status").getAttribute("aria-label")).includes(swing.name + " → 引路人"));
    assert.equal(await unit("dungling").locator(".unit-name").evaluate((name) => getComputedStyle(name).color), "rgb(255, 255, 255)");
    const attack = unit("dungling").locator(".overhead-intent");
    const flee = unit("guide").locator(".overhead-intent");
    assert.equal(await attack.locator(".intent-damage").innerText(), String(swing.damage));
    assert.equal(await attack.locator(".intent-countdown").innerText(), "2");
    assert.equal(await attack.locator(".intent-countdown use").getAttribute("href"), "#hud-hourglass");
    assert.equal(await attack.locator(".intent-remaining").innerText(), String(swing.interruptThreshold));
    assert.equal(await attack.locator("progress").count(), 0);
    const ink = attack.locator(".intent-fill");
    assert.equal(await ink.locator("use").getAttribute("href"), "#hud-attack");
    assert.equal(await ink.evaluate((svg) => getComputedStyle(svg).clipPath), "inset(0% 0px 0px)");
    assert.ok(await attack.evaluate((card) => {
      const bounds = (name) => card.querySelector(name).getBoundingClientRect();
      const left = bounds(".intent-countdown");
      const right = bounds(".intent-remaining");
      const damage = bounds(".intent-damage");
      const icon = bounds(".intent-fill");
      return left.right < damage.left && right.left > damage.right && left.top >= damage.bottom &&
        right.top >= damage.bottom && Math.abs(damage.left + damage.right - icon.left - icon.right) < 2;
    }), "damage centered on the icon, countdown and reserve at the bottom corners");
    assert.equal(await flee.getAttribute("data-kind"), "flee");
    assert.equal(await flee.locator(".intent-countdown").innerText(), "2");
    assert.equal(await flee.locator(".intent-remaining").count(), 0);
    assert.equal(await flee.locator(".intent-damage, progress").count(), 0);
    await page.evaluate(() => {
      registerPreemptiveDamage(state.enemy.poise + 3);
      renderAll();
    });
    assert.equal(await attack.locator(".intent-remaining").innerText(), String(swing.interruptThreshold - 3));
    assert.equal(await ink.evaluate((svg) => svg.style.clipPath), "inset(25% 0px 0px)");
    await page.evaluate(() => {
      registerPreemptiveDamage(state.enemy.poise + 3);
      renderAll();
    });
    assert.equal(await attack.locator(".intent-remaining").innerText(), "6");
    assert.equal(await ink.evaluate(async (svg) => {
      await Promise.all(svg.getAnimations().map((animation) => animation.finished));
      return getComputedStyle(svg).clipPath;
    }), "inset(50% 0px 0px)");
    assert.equal(await attack.locator(".intent-damage").innerText(), String(swing.damage));
    assert.match(await attack.getAttribute("aria-label"), /韧性 6\/12/);
    const sameTick = page.locator(".turn-cell").nth(2);
    assert.deepEqual(await sameTick.locator(".turn-actors > span").allTextContents(), ["腐殖者", "引路人"]);
    assert.equal(await sameTick.locator('.turn-mark[data-stance="neutral"]').count(), 1);
    assert.equal(await sameTick.locator('.turn-mark[data-stance="friendly"]').count(), 1);
    assert.equal(await sameTick.locator(".turn-number").evaluate((number) => getComputedStyle(number).fontSize), "10px");
    const tooltip = page.locator("#timelineTooltip");
    await sameTick.locator(".turn-mark").first().hover();
    assert.equal(await tooltip.isVisible(), true);
    const actions = tooltip.locator(".timeline-tooltip-action");
    assert.equal(await actions.count(), 2);
    assert.equal(await actions.first().locator("strong").innerText(), swing.name);
    assert.deepEqual(await actions.first().locator(".timeline-tooltip-facts > span").allTextContents(),
      ["目标：引路人", "伤害：" + swing.damage]);
    assert.deepEqual(await actions.last().locator(".timeline-tooltip-facts > span").allTextContents(),
      ["目标：无", "伤害：—"]);
    await page.mouse.move(4, 4);
    assert.equal(await tooltip.isVisible(), false);
    await attack.click();
    assert.equal(await tooltip.isVisible(), true);
    assert.match(await page.locator("#timelineHint").innerText(), /第 2 刻.*腐殖者.*引路人/);
    await page.keyboard.press("Escape");
    assert.equal(await tooltip.isVisible(), false);
    await unit("guide").locator(".unit-status").click();
    assert.match(await page.locator("#unitDetail").innerText(), /友好.*离开路口/);
    assert.equal(await unit("guide").locator(".unit-status").getAttribute("aria-pressed"), "true");

    const player = unit("player");
    assert.equal(await player.locator(".unit-pain").count(), 0);
    await page.evaluate(() => { gainTolerance(state.player, 20); renderAll(); });
    assert.equal(await player.locator(".unit-pain-track > span").evaluate((fill) => fill.style.width), "0%");
    await page.evaluate(() => { BattleField.resolveHit(state.player, 16); renderAll(); });
    assert.equal(await player.locator(".unit-health").innerText(), "66/66 HP");
    assert.equal(await player.locator(".tolerance-text").innerText(), "耐受 4");
    assert.equal(await player.locator(".pain-text").innerText(), "疼痛 16");
    assert.match(await player.getAttribute("aria-label"), /耐受 4 · 疼痛 16/);
    assert.equal(await player.locator(".unit-pain").evaluate((row) => {
      const [tolerance, bar, pain] = [...row.children].map((part) => part.getBoundingClientRect());
      const fill = row.querySelector(".unit-pain-track > span").getBoundingClientRect();
      return tolerance.right < bar.left && bar.right < pain.left && fill.right === bar.right &&
        Math.abs(fill.width - bar.width * 0.8) < 1;
    }), true, "pain occupies 80% of the track from the right, between the two labels");
    await player.click();
    assert.match(await page.locator("#unitDetail").innerText(), /耐受 4 · 疼痛 16/);
    await page.evaluate(() => { clearAccumulatedPain(state.player); renderAll(); });
    assert.equal(await player.locator(".unit-pain-track > span").evaluate((fill) => fill.style.width), "0%");
    assert.equal(await player.locator(".pain-text").innerText(), "疼痛 0");
    await page.evaluate(() => { clearTolerance(state.player); renderAll(); });
    await player.click();
    assert.equal(await player.locator(".unit-pain").count(), 0);
    assert.equal(await player.locator(".unit-hp").isVisible(), true);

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
      await page.locator(".turn-cell .turn-mark").last().hover();
      assert.match(await tooltip.innerText(), /目标：引路人（暂定）/);
      const bounds = await tooltip.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width, "timeline tooltip fits at width " + width);
    }
    await page.getByRole("button", { name: "观察，消耗 1 个时间节点" }).hover();
    assert.equal(await page.locator(".turn-cell.current .turn-mark[data-stance=self]").count(), 0);
    const observationEnd = page.locator(".turn-cell").nth(1);
    assert.equal(await observationEnd.locator(".turn-number").innerText(), "01");
    assert.equal(await observationEnd.locator(".turn-mark[data-stance=self]").count(), 1);
    assert.match(await page.locator("#timelineHint").innerText(), /即时生效，推进 1 刻/);
    assert.equal(await page.locator("#hand .card-art").count(), 4);

    const thrust = page.getByRole("button", { name: "穿甲突刺，消耗 2 个时间节点" });
    await thrust.click();
    await unit("dungling").locator(".unit-status").hover();
    assert.equal(await sameTick.locator(".turn-clash").count(), 0);
    assert.equal(await sameTick.locator(".turn-mark").count(), 3);
    assert.equal(await page.locator("#timeline").evaluate((strip) => getComputedStyle(strip, "::after").height), "4px");
    assert.deepEqual(await sameTick.locator(".turn-mark").evaluateAll((marks) =>
      Object.fromEntries(marks.map((mark) => [mark.dataset.stance, [mark.offsetWidth, mark.offsetHeight]]))),
      { neutral: [10, 10], friendly: [10, 10], self: [14, 12] });
    await page.click("#cancelTarget");
    await page.evaluate(() => { state.enemy.targetId = "player"; renderAll(); });
    await thrust.click();
    await unit("dungling").locator(".unit-status").hover();
    assert.equal(await sameTick.locator(".turn-clash").count(), 1);
    assert.equal(await sameTick.locator(".turn-mark").count(), 0);
    assert.doesNotMatch(await sameTick.innerText(), /拼刀|穿甲突刺|伤害|打断|韧性/);
    await sameTick.focus();
    assert.equal(await actions.count(), 3);
    assert.equal(await actions.last().locator("strong").innerText(), "穿甲突刺");
    assert.match(await actions.last().innerText(), /预计伤害：\d+/);
    await unit("guide").locator(".unit-status").hover();
    assert.equal(await sameTick.locator(".turn-clash").count(), 0);
    assert.equal(await sameTick.locator('.turn-mark[data-stance="self"]').count(), 1);
    await page.click("#cancelTarget");
    await page.evaluate(() => { state.enemy.targetId = "guide"; renderAll(); });

    assert.equal(await page.evaluate(() => state.node), 0);
    await page.locator('#hand [data-card-art="shieldGuard"]').click();
    await page.waitForFunction(() => state.node === 1 && !processingActions);
    assert.ok(await page.evaluate(() => state.exhausted.some((card) => card.cardId === "shieldGuard")));
    assert.equal(await flee.locator(".intent-countdown").innerText(), "1");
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
    await page.route("**/battle-data/combatants/dungling.json", (route) => route.fulfill({
      json: { ...dungling, skills: dungling.skills.map((skill) =>
        skill.id === swing.id ? { ...skill, interruptThreshold: 4 } : skill) },
    }));
    await page.setViewportSize({ width: 1280, height: 720 });
    await fresh();
    await page.evaluate(() => {
      void BattleBridge.startBattle("dungling", {
        cardInstances: ["quick"],
        encounter: { attackCycle: { skillId: "dungling_funeral_chime", first: 3, interval: 3 } },
      });
    });
    await page.waitForFunction(() => state.active);
    assert.equal(await attack.locator(".intent-damage").innerText(), String(swing.damage));
    assert.equal(await attack.locator(".intent-remaining").innerText(), "4");
    await page.evaluate(() => {
      registerPreemptiveDamage(state.enemy.poise + 1);
      renderAll();
    });
    assert.equal(await attack.locator(".intent-remaining").innerText(), "3");
    const shatter = page.locator(".intent-shatter");
    assert.equal(await shatter.count(), 0);
    const pause = await page.addStyleTag({ content: ".intent-shatter, .intent-shard { animation-play-state: paused; }" });
    const quick = page.locator("#hand .card.interrupt-ready");
    await quick.click();
    const impact = page.locator('#vfxLayer canvas[data-impact="thrust"]');
    await Promise.all([impact.waitFor({ state: "attached" }), unit("dungling").locator(".unit-status").click()]);
    assert.equal(await page.locator("#game").evaluate((game) => game.getAnimations().length), 0,
      "the HUD stays steady on impact");
    await page.waitForFunction(() => !processingActions);
    assert.equal(await shatter.getAttribute("aria-hidden"), "true");
    assert.deepEqual(await shatter.locator(".intent-remaining").allTextContents(), ["0", "0"]);
    assert.equal(await shatter.locator(".intent-fill").count(), 0);
    assert.equal(await attack.isVisible(), false);
    assert.equal(await attack.locator(".intent-countdown").textContent(), "5");
    assert.equal(await shatter.evaluate((effect) => {
      const fade = effect.getAnimations().find((animation) => animation.animationName === "intent-shatter-fade");
      fade.currentTime = fade.effect.getTiming().duration * 0.6;
      const [left, right] = [...effect.children].map((shard) => getComputedStyle(shard).clipPath);
      return left.startsWith("polygon(") && right.startsWith("polygon(") && left !== right &&
        Number(getComputedStyle(effect).opacity) < 1;
    }), true, "the outgoing card splits into two fading pieces");
    await pause.evaluate((style) => style.remove());
    await shatter.waitFor({ state: "detached" });
    await impact.waitFor({ state: "detached" });
    await attack.waitFor({ state: "visible" });
    assert.equal(await attack.locator(".intent-countdown").innerText(), "5");
    assert.equal(await attack.locator(".intent-remaining").innerText(), "4");
    assert.equal(await ink.evaluate((svg) => getComputedStyle(svg).clipPath), "inset(0% 0px 0px)");

    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await page.evaluate(() => {
      const enemy = state.enemy;
      const lead = enemy.intents[0];
      addInterruptProgress(enemy, 4);
      renderAll();
      return enemy.intents[0] !== lead;
    }), true);
    assert.equal(await shatter.count(), 0);
    assert.equal(await attack.isVisible(), true);
    assert.deepEqual(await page.evaluate(() => {
      const before = state.player.hp;
      damagePlayer(2, "测试受击");
      return [before - state.player.hp, document.querySelectorAll(".battle-impact").length,
        document.querySelector("#battleStage").getAnimations().length];
    }), [2, 0, 0], "reduced motion keeps damage without the burst or camera kick");

    assert.deepEqual(errors, []);
    console.log("PASS: unit inspection, tolerance and pain proportions, intent shatter, simultaneous intents, responsive cards and labels, tap targeting, cancellation and departure");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
