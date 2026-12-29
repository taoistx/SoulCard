"use strict";

const ui = (id) => document.getElementById(id);
const form = ui("testForm");
const fields = form.elements;
const cards = Object.values(CARD_LIBRARY);
const defaultPlayerMaxHp = 66;
const maxOpeningHand = 10;
const dunglingPairId = "dungling_pair";
const equipmentSlots = ["leftHand", "rightHand", "body", "head", "feet", ...Object.keys(ACCESSORY_SLOTS)];
const otherHand = { leftHand: "rightHand", rightHand: "leftHand" };
const defaultDeck = expandDeckConfig(window.PLAYER_DECK_CONFIG, CARD_LIBRARY);
const cycleSetupCard = ["timeSlice", "delay"].find((id) => CARD_LIBRARY[id]?.cost === 0 && CARD_LIBRARY[id].delay > 0);
const battleItemIds = Object.keys(ITEM_LIBRARY).filter(id => ITEM_LIBRARY[id].battle);
const statusFields = [];
for (const [id, status] of Object.entries(BATTLE_STATUSES)) {
  if (status.painRate != null) {
    fields.painConversion.add(new Option(`${status.label} · ${status.painRate * 100}%`, id));
    continue;
  }
  const targets = status.target === "either" ? ["self", "enemy"] : [status.target];
  for (const target of targets) {
    const name = target + "-" + id;
    const label = document.createElement("label");
    const input = document.createElement("input");
    Object.assign(input, { name, type: "number", min: 0, max: 99, value: 0, required: true });
    label.append(`${target === "self" ? "玩家" : "对手"}${status.label}（刻）`, input);
    ui("statusDurations").append(label);
    statusFields.push({ name, id, target });
  }
}
for (const id of battleItemIds) {
  const label = document.createElement("label");
  label.title = ITEM_LIBRARY[id].description;
  const input = document.createElement("input");
  Object.assign(input, { name: id, type: "number", min: 0, max: 99, required: true });
  label.append(ITEM_LIBRARY[id].name, input);
  fields.pain.parentElement.parentElement.append(label);
}
const defaultFields = {
  windup: 4, stance: "hostile", breakRemaining: 0, wounds: 0, worms: 0, ignition: 0,
  interruptDamage: 0, tolerance: 0, pain: 0,
  painConversion: "", painConversionDuration: 10,
  ...Object.fromEntries(battleItemIds.map(id => [id, 1])),
};
const presets = {
  ambush: { fields: { stance: "neutral" }, hint: "攻击未敌对的目标，可看到偷袭追加的 10 点伤害。" },
  execute: { fields: { breakRemaining: 3, enemyHp: 45 }, hint: "对失衡目标打出处决，可验证五倍伤害和击杀回手。" },
  counterCut: { fields: { windup: 1 }, hint: "首招在 1 时刻后落下。击赢拼刀会取消收势，换成丧钟的高伤害技能可对照失败情况。" },
  chase: { fields: { windup: 1 }, hint: "与首招拼刀，胜出后这张追击会回手。" },
  clashTempo: { fields: { windup: 1 }, hand: ["quick"], hint: "先用短促刺击触发拼刀，再打出耗时变为 0 的一拍攻防。" },
  sweep: { enemy: "dung_swarm", hint: "掠食虫群登场后，观察横扫对最近三只的伤害。" },
  lingeringMind: { hand: ["iaiSlash"], hint: "先打残心，再打居合斩，观察收势期间的耐受累积。" },
  wayOfSword: { hand: ["iaiSlash"], hint: "先打剑之道，再打居合斩，对照 3 时刻收势带来的 15 点加伤。" },
  willpower: { enemy: "bell", fields: { playerHp: 12, pain: 10, windup: 3 },
    hand: ["quick"], hint: "先取得耐受，再用短促刺击推进时间，观察疼痛结算时的 1 点生命保护。" },
  hatred: { hand: ["cut"], hint: "先打恨意，再打切割，查看翻倍后的伤口层数。" },
  rage: { hand: ["thrust"], hint: "先打愤怒，再检查穿甲突刺的耗时和伤害。" },
  revenge: { fields: { pain: 8 }, hand: ["thrust"], hint: "玩家已有 8 点疼痛。打出报复后，用穿甲突刺查看追加伤害。" },
  unyielding: { fields: { pain: 8 }, hint: "以 8 点疼痛开场，打出不屈后查看耐受。" },
  meditate: { fields: { pain: 6 }, hint: "以 6 点疼痛开场，可立即支付冥想的代价。" },
  bruteSurvival: { hand: ["heavy"], hint: "先打蛮力求生，再检查葬仪重斩的耗时和收势。" },
  adrenaline: { hand: ["endure", "thrust"], hint: "打出激发肾上腺后，查看其他牌的耗时变化，并观察自伤。" },
  trudge: { fields: { windup: 6 }, hand: ["trudge", "quick", "quick"], hint: "连续打出两张拖行，再用两张短促刺击。第一击消耗 2 层蓄力，伤害 +14，第二击恢复原伤害。" },
  makeFire: { fields: { windup: 6 }, hint: "对敌人施加点燃，观察其每时刻受到的伤害。" },
  regulateBreath: { fields: { tolerance: 9, pain: 6 }, hint: "打出后检查起始耐受和疼痛是否清除。" },
  disrupt: { fields: { interruptDamage: 4 }, hint: "首招剩余 8 点韧性。打出干扰，削减 4 点，剩余 4 点。" },
  seizeMoment: { fields: { windup: 5 }, hint: "首招还剩 5 时刻，可直接验证捕捉时机的抽牌条件。" },
  transferPain: { fields: { pain: 9 }, hint: "将 9 点疼痛转移给对手。" },
  reversePain: { fields: { pain: 9 }, hint: "打出后观察 9 点疼痛转化为耐受。" },
  painCycle: {
    hand: cycleSetupCard ? [cycleSetupCard, "echo"] : ["echo"],
    hint: cycleSetupCard
      ? `对同一敌人依次打出${CARD_LIBRARY[cycleSetupCard].name}和苦痛轮回，用回响取回苦痛轮回，再施放第二段。`
      : "可先对目标施加一个零耗时效果，再施放苦痛轮回，用回响取回同一副本并施放第二段。",
  },
  fleshCurse: { hand: ["overdrawFuture"], hint: "先对敌人施加血肉诅咒，再打透支未来。每次自伤会给诅咒目标施加寄生。" },
  wormInfestation: { fields: { wounds: 5 }, hint: "目标已有 5 层伤口。查看伤害数值和伤口转化结果。" },
  wormBurst: { fields: { worms: 5 }, hint: "目标已有 5 层寄生。留意出牌期间自然消耗的层数，以及结算后的失衡。" },
  absorbWorm: { fields: { worms: 1, playerHp: 45 }, hint: "目标有 1 层寄生，玩家处于受伤状态，可直接验证消耗和治疗。" },
  glimpse: { hint: "牌库顶部预放了不同卡牌，便于验证挑选和剩余顺序。" },
  echo: { hand: ["cut"], hint: "先打切割，再打回响，验证同一张切割回手。" },
  overdrawFuture: { hand: ["quick", "thrust"], hint: "之后用其他牌推进时刻，观察每刻的伤害和抽牌。" },
  focus: { fields: { windup: 8 }, hand: ["quick", "quick", "quick"], hint: "观察目标后，连续打出三张短促刺击，比较每张牌的伤害。" },
  mend: { fields: { playerHp: 40 }, hint: "受伤开场，可直接观察回复量。" },
  adjustStance: { hand: ["quick"], hint: "起手有另一张牌可作弃牌代价。" },
  recoverStance: { hand: ["quick"], hint: "先打短促刺击，再打收势，可触发抽牌。" },
};

let combatants;
let selected = CARD_LIBRARY.cut || cards[0];
let openingHand = [];
let lastSetup;
let battleFrame;

function costLabel(card) {
  return card.repeatCost ? `${card.cost} / ${card.repeatCost} 时刻` : `${card.cost} 时刻`;
}

function renderLibrary() {
  const search = ui("cardSearch").value.trim().toLowerCase();
  const school = ui("schoolFilter").value;
  const matches = cards.filter((card) => {
    const matchesSchool = !school || (card.school || "other") === school;
    return matchesSchool && (card.name.includes(search) || card.id.toLowerCase().includes(search));
  });
  ui("cardList").replaceChildren(...matches.map((card) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.cardId = card.id;
    button.setAttribute("aria-pressed", String(card === selected));
    const detail = document.createElement("small");
    detail.textContent = `${CARD_SCHOOL_LABELS[card.school] || card.typeLabel} · ${costLabel(card)}`;
    button.append(card.name, detail);
    return button;
  }));
  ui("noCards").hidden = matches.length > 0;
  updateLibraryActions();
}

function updateLibraryActions() {
  const hasVisibleSelection = Boolean(ui("cardList").querySelector('[aria-pressed="true"]'));
  const full = openingHand.length >= maxOpeningHand;
  ui("addOpeningCard").disabled = !combatants || !hasVisibleSelection || full;
  ui("addOpeningCard").textContent = full ? "起手已满" : "加入起手";
  ui("usePreset").disabled = !combatants || !hasVisibleSelection;
}

function renderStartingHand() {
  ui("openingHand").replaceChildren(...openingHand.map((id, index) => {
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.remove = index;
    button.textContent = `${CARD_LIBRARY[id].name} ×`;
    button.setAttribute("aria-label", `移除起手牌 ${CARD_LIBRARY[id].name}`);
    row.append(button);
    return row;
  }));
  renderDeckAvailability();
  updateLibraryActions();
}

function hasBattleCards() {
  return openingHand.length > 0 || (fields.loadDefaultDeck.checked && defaultDeck.length > 0);
}

function renderDeckAvailability() {
  ui("emptyHand").hidden = openingHand.length > 0;
  ui("emptyHand").textContent = hasBattleCards() ? "将从默认卡组随机抽取起手牌。" : "请从卡牌库加入起手牌。";
  ui("launchBattle").disabled = !combatants || !hasBattleCards();
}

function updateTargetOptions() {
  const neutral = fields.stance.value === "neutral";
  fields.skill.disabled = neutral;
  fields.windup.disabled = neutral;
  fields.interruptDamage.disabled = neutral;
  fields.painConversionDuration.disabled = !fields.painConversion.value;
  for (const { name, target } of statusFields) {
    if (target === "enemy") fields[name].disabled = neutral;
  }
}

function updateOpeningSkills(enemy, chooseDefault = false) {
  const selectedSkill = chooseDefault ? null : fields.skill.value;
  const doom = fields.doom.valueAsNumber || 0;
  const skills = enemy.skills.filter((skill) => skill.effect !== "parasite");
  fields.skill.replaceChildren(...skills.map((skill) => {
    const damage = skill.groupAction === "bite" ? ` · 贴身数 × ${enemy.group.damagePerUnit} 伤害`
      : skill.groupAction === "encircle" ? ` · 前排每只一击，每刻 ${enemy.group.encircleDamagePerUnit} 伤害；不足 4 只打断`
        : skill.effect === "doubleClaw" ? ` · ${skill.damage} × 2 伤害`
          : skill.effect === "regurgitate" ? ` · ${skill.damage + doom} 伤害，需 ${skill.minDoom} 层耗亡`
            : skill.damage ? ` · ${skill.damage} 伤害` : "";
    const option = new Option(`${skill.name} · ${skill.windup} 时刻${damage}`, skill.id);
    option.disabled = skill.effect === "regurgitate" && doom < skill.minDoom;
    option.title = skill.description;
    return option;
  }));
  const available = skills.filter((skill) => skill.effect !== "regurgitate" || doom >= skill.minDoom);
  const next = available.find((skill) => skill.id === selectedSkill) || available.find((skill) => skill.damage > 0) || available[0];
  fields.skill.value = next.id;
  if (next.id !== selectedSkill) fields.windup.value = next.windup;
}

function getTestEnemy(id = fields.enemy.value) {
  return combatants[id === dunglingPairId ? "dungling" : id];
}

function chooseEnemy(id) {
  const enemy = getTestEnemy(id);
  fields.enemy.value = id;
  ui("doomCondition").hidden = fields.doom.disabled = !enemy.stats.doomLimit;
  fields.doom.value = 0;
  fields.doom.max = enemy.stats.doomLimit ?? 0;
  updateOpeningSkills(enemy, true);
  fields.enemyHp.value = enemy.stats.maxHp;
  fields.enemyHp.max = enemy.stats.maxHp;
  fields.enemyHp.disabled = Boolean(enemy.group);
  updateTargetOptions();
}

function updatePlayerHpLimit() {
  const { playerMaxHp, playerHp } = fields;
  if (!playerMaxHp.validity.valid) return;
  const maxHp = playerMaxHp.valueAsNumber;
  const currentHp = playerHp.valueAsNumber;
  const wasAtFullHp = currentHp === Number(playerHp.max);
  playerHp.max = maxHp;
  if (wasAtFullHp || currentHp > maxHp) playerHp.value = maxHp;
}

function applyPreset() {
  const preset = presets[selected.id] || {};
  chooseEnemy(preset.enemy || "dungling");
  if (!fields.playerMaxHp.validity.valid) fields.playerMaxHp.value = defaultPlayerMaxHp;
  const maxHp = fields.playerMaxHp.valueAsNumber;
  const { playerHp = maxHp, ...presetFields } = preset.fields || {};
  fields.playerHp.max = maxHp;
  fields.playerHp.value = Math.min(playerHp, maxHp);
  for (const [name, value] of Object.entries({ ...defaultFields, ...presetFields })) fields[name].value = value;
  for (const { name } of statusFields) fields[name].value = 0;
  updateTargetOptions();
  openingHand = [selected.id, ...(preset.hand || []).filter((id) => Object.hasOwn(CARD_LIBRARY, id))];
  renderStartingHand();
  ui("setupMessage").textContent = "";
}

function renderEquipmentEffects() {
  const list = ui("equipmentEffects");
  const equipped = new Set(equipmentSlots.map((slot) => fields[slot].value).filter(Boolean));
  list.replaceChildren(...Array.from(equipped, (id) => {
    const item = ITEM_LIBRARY[id];
    const entry = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = item.name;
    entry.append(name, ` · ${item.description}`);
    return entry;
  }));
  list.hidden = !equipped.size;
}

function changeEquipment(event) {
  const field = event.currentTarget;
  const opposite = fields[otherHand[field.name]];
  if (opposite) {
    if (ITEM_LIBRARY[field.value]?.slot === "bothHands") opposite.value = field.value;
    else if (ITEM_LIBRARY[opposite.value]?.slot === "bothHands") opposite.value = "";
  }
  renderEquipmentEffects();
}

function initializeEquipment() {
  for (const slot of equipmentSlots) {
    const compatible = otherHand[slot] ? ["hand", "bothHands"] : [Object.hasOwn(ACCESSORY_SLOTS, slot) ? "accessory" : slot];
    fields[slot].replaceChildren(new Option("未装备", ""), ...Object.entries(ITEM_LIBRARY)
      .filter(([, item]) => compatible.includes(item.slot))
      .map(([id, item]) => new Option(item.name + (item.slot === "bothHands" ? "（双手）" : ""), id)));
    fields[slot].addEventListener("change", changeEquipment);
  }
}

function renderSelectedCard() {
  const preset = presets[selected.id];
  const missingCompanion = preset?.hand?.some((id) => !Object.hasOwn(CARD_LIBRARY, id));
  const hint = missingCompanion ? "" : preset?.hint;
  ui("testCardName").textContent = selected.name;
  ui("testCardSchool").textContent = selected.typeLabel || CARD_SCHOOL_LABELS[selected.school];
  ui("testCardCost").textContent = costLabel(selected);
  ui("testCardEffect").innerHTML = selected.text;
  ui("testCardHint").textContent = hint ? `预设玩法 · ${hint}` : "";
  ui("testCardHint").hidden = !hint;
}

function readSetup() {
  const enemy = getTestEnemy();
  const skill = enemy.skills.find(({ id }) => id === fields.skill.value);
  const windup = fields.windup.disabled ? defaultFields.windup : fields.windup.valueAsNumber;
  const firstCard = CARD_LIBRARY[openingHand[0]];
  const statuses = { self: {}, enemy: {} };
  if (fields.painConversion.value) {
    statuses.self[fields.painConversion.value] = fields.painConversionDuration.valueAsNumber;
  }
  for (const { name, id, target } of statusFields) {
    const field = fields[name];
    if (!field.disabled && field.valueAsNumber > 0) statuses[target][id] = field.valueAsNumber;
  }
  return {
    enemyId: enemy.id,
    options: {
      locationLabel: `战斗测试 · ${firstCard?.name || "默认卡组"}`,
      playerMaxHp: fields.playerMaxHp.valueAsNumber,
      playerHp: fields.playerHp.valueAsNumber,
      openingDamage: enemy.group ? 0 : enemy.stats.maxHp - fields.enemyHp.valueAsNumber,
      encounter: { openingIntent: { skillId: skill.id, windup } },
      cardInstances: [...openingHand, ...(fields.loadDefaultDeck.checked ? defaultDeck : [])],
      items: Object.fromEntries(battleItemIds.map(id => [id, fields[id].valueAsNumber])),
      cardTest: {
        handSize: openingHand.length || undefined,
        shuffleDeck: fields.loadDefaultDeck.checked && openingHand.length === 0,
        startRefillAtOne: fields.startRefillAtOne.checked,
        equipment: Object.fromEntries(equipmentSlots.map((slot) => [slot, fields[slot].value])),
        player: { tolerance: fields.tolerance.valueAsNumber, pain: fields.pain.valueAsNumber },
        playerStatuses: statuses.self,
        enemyStatuses: statuses.enemy,
        ...(fields.enemy.value === dunglingPairId ? {
          secondOpponent: { id: "dungling_2", name: `${enemy.displayName} 2` },
        } : {}),
        enemy: {
          stance: fields.stance.value,
          breakRemaining: fields.breakRemaining.valueAsNumber,
          wounds: fields.wounds.valueAsNumber,
          worms: fields.worms.valueAsNumber,
          ignition: fields.ignition.valueAsNumber,
          ...(enemy.stats.doomLimit ? { doom: fields.doom.valueAsNumber } : {}),
        },
        interruptDamage: fields.interruptDamage.valueAsNumber,
      },
    },
  };
}

function showSetup(message = "") {
  battleFrame?.remove();
  battleFrame = null;
  ui("match").hidden = true;
  ui("setup").hidden = false;
  ui("setupMessage").textContent = message;
  ui("launchBattle").focus();
}

function launchBattle() {
  const { enemyId, options } = lastSetup;
  const frame = document.createElement("iframe");
  frame.title = "战斗测试现场";
  frame.src = "../index.html?card-test=1";
  battleFrame = frame;
  ui("setup").hidden = true;
  ui("match").hidden = false;
  ui("loadingBattle").hidden = false;
  ui("repeatBattle").disabled = true;
  frame.addEventListener("load", async () => {
    if (battleFrame !== frame) return;
    try {
      const battleWindow = frame.contentWindow;
      battleWindow.addEventListener("card-test-ready", () => {
        ui("loadingBattle").hidden = true;
        ui("repeatBattle").disabled = false;
        frame.focus();
      }, { once: true });
      const result = await battleWindow.BattleBridge.startBattle(enemyId, options);
      if (battleFrame === frame) {
        const outcome = { Win: "胜利", Lose: "失败", Escape: "离场" };
        showSetup(`上局测试：${outcome[result.result]} · 剩余 ${result.playerHp} 点生命`);
      }
    } catch (error) {
      if (battleFrame === frame) showSetup(`无法启动战斗：${error.message}`);
    }
  }, { once: true });
  ui("battleHost").replaceChildren(frame);
}

function openInvalidField(event) {
  const details = event.target.closest("details");
  if (details) details.open = true;
}

async function initialize() {
  if (!selected) {
    renderLibrary();
    ui("setupMessage").textContent = "卡牌库当前没有启用的卡牌。";
    return;
  }
  initializeEquipment();
  for (const [id, label] of Object.entries(CARD_SCHOOL_LABELS)) ui("schoolFilter").add(new Option(label, id));
  ui("schoolFilter").add(new Option("其他", "other"));
  ui("cardSearch").addEventListener("input", renderLibrary);
  ui("cardSearch").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) event.preventDefault();
  });
  ui("schoolFilter").addEventListener("change", renderLibrary);
  ui("cardList").addEventListener("click", (event) => {
    const button = event.target.closest("[data-card-id]");
    if (!button || selected.id === button.dataset.cardId) return;
    ui("cardList").querySelector("[aria-pressed='true']")?.setAttribute("aria-pressed", "false");
    selected = CARD_LIBRARY[button.dataset.cardId];
    button.setAttribute("aria-pressed", "true");
    renderSelectedCard();
    updateLibraryActions();
  });
  ui("addOpeningCard").addEventListener("click", () => {
    openingHand.push(selected.id);
    renderStartingHand();
  });
  ui("openingHand").addEventListener("click", (event) => {
    const remove = event.target.closest("[data-remove]");
    if (!remove) return;
    const index = Number(remove.dataset.remove);
    openingHand.splice(index, 1);
    renderStartingHand();
    const buttons = [...ui("openingHand").querySelectorAll("button")];
    const next = buttons[index] || buttons.at(-1) || ui("cardList").querySelector('[aria-pressed="true"]') || ui("cardSearch");
    next.focus();
  });
  ui("usePreset").addEventListener("click", applyPreset);
  fields.enemy.addEventListener("change", () => chooseEnemy(fields.enemy.value));
  fields.skill.addEventListener("change", () => {
    const skill = getTestEnemy().skills.find(({ id }) => id === fields.skill.value);
    fields.windup.value = skill.windup;
  });
  fields.doom.addEventListener("input", () => updateOpeningSkills(getTestEnemy()));
  fields.stance.addEventListener("change", updateTargetOptions);
  fields.playerMaxHp.addEventListener("change", updatePlayerHpLimit);
  fields.painConversion.addEventListener("change", updateTargetOptions);
  fields.loadDefaultDeck.addEventListener("change", renderDeckAvailability);
  form.addEventListener("invalid", openInvalidField, true);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!combatants || !hasBattleCards()) return;
    lastSetup = readSetup();
    launchBattle();
  });
  ui("repeatBattle").addEventListener("click", launchBattle);
  ui("backToSetup").addEventListener("click", () => showSetup());
  renderLibrary();
  renderSelectedCard();
  combatants = await window.BattleData.ready;
  fields.enemy.replaceChildren(...Object.values(combatants).filter((actor) => actor.combatEnabled).map((actor) => new Option(actor.displayName, actor.id)));
  const dungling = combatants.dungling;
  if (dungling?.combatEnabled) fields.enemy.add(new Option(`两只独立${dungling.displayName}`, dunglingPairId));
  applyPreset();
}

initialize().catch((error) => {
  ui("setupMessage").textContent = `无法载入战斗数据：${error.message}`;
});
