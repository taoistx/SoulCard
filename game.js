"use strict";

const $ = (selector) => document.querySelector(selector);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CARD_LIBRARY = {
  quick: { id: "quick", name: "短促刺击", type: "attack", label: "暴力", cost: 1, icon: "╱", text: "造成 <strong>6</strong> 点伤害。", damage: 6, speed: "迅捷" },
  thrust: { id: "thrust", name: "穿甲突刺", type: "attack", label: "暴力", cost: 2, icon: "ϟ", text: "造成 <strong>12</strong> 点伤害。", damage: 12, speed: "标准" },
  heavy: { id: "heavy", name: "葬仪重斩", type: "attack", label: "暴力", cost: 4, icon: "†", text: "造成 <strong>36</strong> 点伤害。", damage: 36, speed: "迟缓" },
  guard: { id: "guard", name: "灰钢架势", type: "defense", label: "执念", cost: 1, icon: "◇", text: "获得 <strong>12</strong> 点格挡值，抵消受到的伤害。选择补充手牌时，格挡值全部清零。", block: 12, speed: "架势" },
//   evade: { id: "evade", name: "鸦步", type: "defense", label: "身法 · 即时", cost: 1, icon: "⌁", text: "弃 <strong>1</strong> 张手牌，闪避下一次攻击。无牌可弃则失败。", evade: true, discardCost: 1, immediate: true, speed: "即时" },
//   parry: { id: "parry", name: "听钟辨刃", type: "technique", label: "伎俩 · 即时", cost: 2, icon: "⌖", text: "弃 <strong>1</strong> 张手牌，招架下一次攻击并反击 <strong>13</strong> 点。无牌可弃则失败。", parry: true, discardCost: 1, immediate: true, speed: "反制" },
  delay: { id: "delay", name: "割裂时序", type: "ritual", label: "秘仪", cost: 1, icon: "◴", text: "结算时令目标意图延后 <strong>2</strong> 节点。", delay: 2, speed: "操时" },
  bleed: { id: "bleed", name: "刻血", type: "ritual", label: "秘仪", cost: 3, icon: "♢", text: "造成 <strong>2</strong> 点伤害；随后 4 个节点各造成 6 点。", damage: 2, bleed: 4, speed: "持续" },
  focus: { id: "focus", name: "观察", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "⊙", text: "下一张暴力牌伤害提高 <strong>50%</strong>。", outOfCombatText: "放入交互卡槽，观察目标、发现线索。具体结果取决于场景。", focus: .5, immediate: true, speed: "蓄势" },
  mend: { id: "mend", name: "饮下残露", type: "restoration", label: "恢复", cost: 3, icon: "♜", text: "结算时恢复 <strong>13</strong> 点生命。", heal: 13, speed: "迟缓" },
  adjust: { id: "adjust", name: "调整", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "↺", text: "抽 <strong>2</strong> 张牌。", draw: 2, speed: "调息" },
  adjustStance: { id: "adjustStance", name: "快速换架", type: "technique", label: "伎俩 · 即时", cost: 0, icon: "↻", text: "弃 <strong>1</strong> 张手牌，抽 <strong>2</strong> 张牌。", discardCost: 1, draw: 2, immediate: true, speed: "调息" },
  feint: { id: "feint", name: "佯攻", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "◌", text: "指定一张暴力牌，其消耗刻度 <strong>-2</strong>，打出后恢复。", feint: 2, immediate: true, speed: "诱敌" },
  recoverStance: { id: "recoverStance", name: "收势", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "⌒", text: "如果上一张打出的牌是暴力牌，抽 <strong>1</strong> 张牌。", drawIfPreviousAttack: 1, immediate: true, speed: "回锋" },
  preRead: { id: "preRead", name: "预读", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "☉", text: "查看牌堆顶 <strong>3</strong> 张，选择 <strong>1</strong> 张加入手牌，其余放回。", scry: 3, immediate: true, speed: "观测" },
  chase: { id: "chase", name: "追击", type: "attack", label: "暴力", cost: 1, icon: "⌁", text: "造成 <strong>10</strong> 点伤害。若拼刀胜出，该卡自动抽回手牌。", damage: 10, returnOnClashWin: true, speed: "追击" },
  sweep: { id: "sweep", name: "横扫", type: "attack", label: "暴力", cost: 1, icon: "≋", text: "最近的 <strong>3</strong> 只粪怪各受 <strong>3</strong> 点伤害；不溢出。", spreadDamage: 3, spreadTargets: 3, speed: "群攻" },
};

// World 层只传入 enemyId；战斗模块通过 BattleData 读取并解释对应 JSON。
let activeBattle = null;
let pendingBattleResolve = null;
let pendingBattleResult = null;
let battleStartPending = false;

function getBattleIntents() {
  return activeBattle.config.skills;
}

function getCombatModifiers() {
  return window.WorldGame?.getCombatModifiers?.() || {};
}

function getBattleDeckRecipe() {
  const recipe = activeBattle.cardInstances || window.WorldGame?.getBattleDeck?.() || PLAYER_DECK_RECIPE;
  const instances = window.CardInstances.copyDeck(recipe, CARD_LIBRARY);
  if (isGroupBattle()) instances.push({ instanceId: "temporary_sweep", cardId: "sweep", fatigue: 0, temporary: true });
  activeBattle.cardInstances = instances;
  return instances;
}

function getBattleCard(reference) {
  return window.CardInstances.describe(reference, CARD_LIBRARY);
}

function knowledgeDamage(amount) {
  return window.CardInstances.damageWithKnowledge(amount, activeBattle?.damageMultiplier ?? 1);
}

function isGroupBattle() {
  return Boolean(activeBattle?.config?.group);
}

function getIntentDamage(intent, futureEntry = null) {
  if (!isGroupBattle()) return intent.damage;
  if (intent.groupAction === "bite" && futureEntry) {
    const bands = window.GroupCombat.getBandCounts(state.enemy.group);
    for (const entry of state.enemy.intents) {
      if (entry === futureEntry) break;
      if (getBattleIntents()[entry.intentIndex].groupAction === "surge") {
        bands[0] += bands[1];
        bands[1] = bands[2];
        bands[2] = 0;
      }
    }
    return Math.min(2, bands[0]) * state.enemy.group.damagePerUnit;
  }
  return window.GroupCombat.getGroupEventDamage(state.enemy.group, intent.groupAction);
}

function isRitualCardLocked(card) {
  return card?.type === "ritual" && !getCombatModifiers().ritualUnlocked;
}

function addInsightWindows(blockStart) {
  if (!getCombatModifiers().insight) return;
  const candidates = shuffled([1, 2, 3, 4, 5, 6, 7, 8]);
  const count = Math.random() < .5 ? 2 : 3;
  candidates.slice(0, count).forEach((offset) => state.insightWindows.add(blockStart + offset));
}

function ensureInsightWindowsThrough(node) {
  if (!getCombatModifiers().insight) return;
  while (state.insightGeneratedThrough < node) {
    const blockStart = state.insightGeneratedThrough;
    addInsightWindows(blockStart);
    state.insightGeneratedThrough += 8;
  }
}

// 敌方意图队列大小
const ENEMY_INTENT_QUEUE_SIZE = 3;
// 默认敌方韧性
const DEFAULT_ENEMY_POISE = 3;
// 敌方意图中断持续时间
const ENEMY_BREAK_DURATION = 6;
// 补充手牌冷却时间
const REFILL_COOLDOWN = 5;
// 补充手牌目标手牌大小
const REFILL_TARGET_HAND_SIZE = 5;
// 补充手牌前是否弃掉全部当前手牌，再重新抽满
const REFILL_DISCARD_HAND_BEFORE_DRAW = true;
// 每个时间节点的推进间隔（毫秒），越短节奏越流畅
const NODE_STEP_MS = 160;
// 敌方攻击出手前的预警停顿
const ENEMY_TELL_MS = 110;
// 敌方攻击结算后的余韵停顿
const ENEMY_STRIKE_MS = 450;
// 卡牌结算后的短暂收尾停顿
const RESOLVE_GAP_MS = 130;

const DEFAULT_PLAYER_DECK_CONFIG = [
  { cardId: "quick", count: 2 },
  { cardId: "thrust", count: 2 },
  { cardId: "heavy", count: 1 },
  { cardId: "guard", count: 2 },
  { cardId: "evade", count: 1 },
  { cardId: "parry", count: 1 },
  { cardId: "delay", count: 1 },
  { cardId: "bleed", count: 1 },
  { cardId: "focus", count: 1 },
  { cardId: "mend", count: 2 },
  { cardId: "adjust", count: 2 },
  { cardId: "adjustStance", count: 1 },
  { cardId: "feint", count: 1 },
  { cardId: "recoverStance", count: 1 },
  { cardId: "preRead", count: 1 },
  { cardId: "chase", count: 1 },
];

const PLAYER_DECK_RECIPE = buildDeckRecipe(window.PLAYER_DECK_CONFIG || DEFAULT_PLAYER_DECK_CONFIG);

function buildDeckRecipe(deckConfig) {
  if (!Array.isArray(deckConfig)) {
    console.warn("玩家卡组配置必须是数组，已使用默认卡组。");
    return buildDeckRecipe(DEFAULT_PLAYER_DECK_CONFIG);
  }

  const deckRecipe = [];
  deckConfig.forEach((entry) => {
    const cardId = entry?.cardId ?? entry?.id;
    const count = Number(entry?.count ?? 1);

    if (!getBattleCard(cardId)) {
      console.warn(`玩家卡组配置忽略未知卡牌：${cardId}`);
      return;
    }
    if (!Number.isInteger(count) || count <= 0) {
      console.warn(`玩家卡组配置忽略无效数量：${cardId} x ${entry?.count}`);
      return;
    }

    for (let i = 0; i < count; i++) deckRecipe.push(cardId);
  });

  if (!deckRecipe.length) {
    console.warn("玩家卡组配置为空，已使用默认卡组。");
    return buildDeckRecipe(DEFAULT_PLAYER_DECK_CONFIG);
  }

  return deckRecipe;
}

const els = {
  game: $("#game"), hand: $("#hand"), timeline: $("#timeline"),
  battleStage: $("#battleStage"),
  timelineHint: $("#timelineHint"), combatLog: $("#combatLog"), deckCount: $("#deckCount"),
  discardCount: $("#discardCount"), actionBanner: $("#actionBanner"), damageFlash: $("#damageFlash"),
  enemyFlash: $("#enemyFlash"), introOverlay: $("#introOverlay"), endOverlay: $("#endOverlay"),
  endEyebrow: $("#endEyebrow"), endTitle: $("#endTitle"), endCopy: $("#endCopy"),
  resultNodes: $("#resultNodes"), resultCards: $("#resultCards"), startButton: $("#startButton"),
  restartButton: $("#restartButton"), enemyPose: $("#enemyPose"), enemyTarget: $("#enemyTarget"),
  playerDropZone: $("#playerDropZone"), dragHint: $("#dragHint"), refillButton: $("#refillButton"),
  vfxLayer: $("#vfxLayer"), mapScreen: $("#mapScreen"), mapHint: $("#mapHint"),
  escapeBattleButton: $("#escapeBattleButton"),
  innateButton: $("#innateButton"), innateIcon: $("#innateIcon"), innateName: $("#innateName"), innateCooldown: $("#innateCooldown"),
};

const PLAYER_MAX_HP = 60;

// JSON 尚未载入或当前位于 World 时，仅保留可安全拒绝输入的空闲状态。
let state = { active: false, choice: null };
let audioContext;
let dragState = null;
let enemyPoseTimer = null;
let battleStage = null;

const ENEMY_POSE_SOURCES = Object.freeze({
  idle: "assets/bell_idle.png",
  attack: "assets/bell_attack.png",
});
const ENEMY_POSE_VERSION = "bell-pose-20260909-2";
const enemyPoseLayers = new Map();

// 出牌动作队列：特效播完前不锁输入，玩家可连续出牌，结算按入队顺序依次播放
const actionQueue = [];
let processingActions = false;

const runState = { playerHp: PLAYER_MAX_HP, battlesWon: 0 };
let lastBattleWon = false;

function loadEnemyPose(pose, source) {
  const image = new Image();
  image.decoding = "async";
  image.onload = () => {
    enemyPoseLayers.set(pose, image.src);
    if (pose === "idle") drawEnemyPose("idle");
  };
  image.onerror = () => console.error(`Enemy pose failed to load: ${source}`);
  image.src = `${source}?v=${ENEMY_POSE_VERSION}`;
}

function drawEnemyPose(pose) {
  const source = enemyPoseLayers.get(pose);
  if (!source) return false;
  els.enemyPose.src = source;
  els.enemyTarget.classList.add("layer-ready");
  return true;
}

function resetEnemyPose() {
  if (enemyPoseTimer) clearTimeout(enemyPoseTimer);
  enemyPoseTimer = null;
  els.enemyTarget.classList.remove("enemy-attacking");
  drawEnemyPose("idle");
}

function showEnemyAttackPose(action) {
  if (battleStage) { battleStage.strike(action); return; }
  if (enemyPoseTimer) clearTimeout(enemyPoseTimer);
  drawEnemyPose("attack");
  els.enemyTarget.classList.remove("enemy-attacking");
  void els.enemyTarget.offsetWidth;
  els.enemyTarget.classList.add("enemy-attacking");
  enemyPoseTimer = setTimeout(resetEnemyPose, ENEMY_STRIKE_MS);
}

function loadEnemyLayer() {
  Object.entries(ENEMY_POSE_SOURCES).forEach(([pose, source]) => loadEnemyPose(pose, source));
}

function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// 敌方意图每次随机抽取数量
const ENEMY_INTENT_ROLL_SIZE = 3;

function rollEnemyIntents() {
  const rolled = [];
  const intents = getBattleIntents();
  for (let i = 0; i < ENEMY_INTENT_ROLL_SIZE; i++) {
    rolled.push(Math.floor(Math.random() * intents.length));
  }
  return shuffled(rolled);
}

function appendEnemyIntents(intents) {
  let countdown = intents.at(-1)?.countdown ?? 0;
  const battleIntents = getBattleIntents();
  const cycle = activeBattle.encounter?.attackCycle;
  if (cycle) {
    const intentIndex = getBattleIntents().findIndex((skill) => skill.id === cycle.skillId);
    if (intentIndex < 0) throw new Error("遭遇引用了未知攻击");
    intents.push({ intentIndex, countdown: countdown + cycle.interval, interruptDamage: 0 });
    return;
  }
  if (isGroupBattle()) {
    const sequence = (intents.at(-1)?.sequence ?? -1) + 1;
    const intentIndex = sequence % battleIntents.length;
    countdown += battleIntents[intentIndex].windup;
    intents.push({ intentIndex, countdown, sequence, interruptDamage: 0 });
    return;
  }
  for (const intentIndex of rollEnemyIntents()) {
    countdown += battleIntents[intentIndex].windup;
    intents.push({ intentIndex, countdown, interruptDamage: 0 });
  }
}

function buildEnemyIntentQueue() {
  const intents = [];
  if (isGroupBattle() || activeBattle.encounter?.attackCycle) {
    for (let i = 0; i < ENEMY_INTENT_QUEUE_SIZE; i++) appendEnemyIntents(intents);
  } else {
    appendEnemyIntents(intents);
  }
  return { intents };
}

function ensureEnemyIntentQueue() {
  while (state.enemy.intents.length < ENEMY_INTENT_QUEUE_SIZE) {
    appendEnemyIntents(state.enemy.intents);
  }
}

function getLeadEnemyEntry() {
  return state.enemy.intents[0];
}

function getLeadEnemyCountdown() {
  if (isEnemyBroken()) return Infinity;
  return getLeadEnemyEntry()?.countdown ?? Infinity;
}

function getEnemyEntryAt(countdown) {
  if (isEnemyBroken()) return null;
  return state.enemy.intents.find((entry) => entry.countdown === countdown);
}

function isEnemyBroken() {
  return !isGroupBattle() && Boolean(state?.enemy?.breakRemaining > 0);
}

function getEnemyMaxPoise() {
  return activeBattle.config.stats.poise ?? DEFAULT_ENEMY_POISE;
}

function getEffectiveCardCost(card, costDelta = 0) {
  if (card.fatigued) return 1;
  const baseCost = isEnemyBroken() ? 1 : card.cost;
  const weaponCost = isAttackCard(card) ? (getCombatModifiers().attackCost ?? 0) : 0;
  return Math.max(0, baseCost + costDelta + weaponCost);
}

function getHandCardCostDelta(handIndex) {
  return state.handCostDeltas?.[handIndex] ?? 0;
}

function getEffectiveHandCardCost(handIndex) {
  const card = getBattleCard(state.hand[handIndex]);
  return card ? getEffectiveCardCost(card, getHandCardCostDelta(handIndex)) : 0;
}

function getRefillCost() {
  return 1;
}

function shouldDiscardHandBeforeRefill() {
  return REFILL_DISCARD_HAND_BEFORE_DRAW && !getCombatModifiers().preserveHandOnRefill;
}

function resetEnemyPoise(reason = "") {
  if (isGroupBattle()) return;
  const maxPoise = getEnemyMaxPoise();
  if (state.enemy.poise >= maxPoise) return;
  state.enemy.poise = maxPoise;
  if (reason) addLog(reason, "damage");
}

function enterEnemyBreak() {
  state.enemy.poise = 0;
  state.enemy.breakRemaining = ENEMY_BREAK_DURATION;
  state.player.refillCooldown = 0;
  showBanner("BREAK", "break");
  playStatusVfx("break");
  pulseTone(210, .28, .075);
  shakeScreen();
  els.refillButton.classList.remove("refill-ready");
  void els.refillButton.offsetWidth;
  els.refillButton.classList.add("refill-ready");
  addLog(`拼刀耗尽韧性，${activeBattle.config.displayName}失衡 ${ENEMY_BREAK_DURATION} 个节点，期间补充手牌无冷却。`, "good");
  renderAll();
}

function resetState() {
  cancelChoice();
  cancelActiveDrag();
  resetEnemyPose();
  actionQueue.length = 0;
  const enemyPlan = buildEnemyIntentQueue();
  const cycle = activeBattle.encounter?.attackCycle;
  const firstOffset = cycle ? cycle.first - cycle.interval : 0;
  enemyPlan.intents.forEach((entry) => { entry.countdown += firstOffset + (activeBattle.openingDelay || 0); });
  const maxHp = activeBattle.playerMaxHp || PLAYER_MAX_HP;
  const groupConfig = activeBattle.config.group;
  const group = groupConfig ? window.GroupCombat.createEnemyGroup(groupConfig.unitCount, groupConfig.unitHp, groupConfig.damagePerUnit) : null;
  state = {
    active: false, node: 0, cardsPlayed: 0,
    player: { hp: Math.min(activeBattle.playerHp ?? runState.playerHp, maxHp), maxHp, block: 0, evade: false, parry: false, focus: 0, refillCooldown: 0 },
    enemy: { hp: group ? activeBattle.config.stats.maxHp : Math.max(1, activeBattle.config.stats.maxHp - (activeBattle.openingDamage || 0)), maxHp: activeBattle.config.stats.maxHp, group, intents: enemyPlan.intents, bleedTicks: 0, poise: getEnemyMaxPoise(), breakRemaining: 0 },
    deck: shuffled(getBattleDeckRecipe()), discard: [], hand: [], handCostDeltas: [],
    hoveredCard: null, hoveredHandIndex: null, logs: [], choice: null, lastPlayedCardId: null,
    innateCardId: getCombatModifiers().innateCardId || null, innateCooldown: 0,
    insightWindows: new Set(), insightGeneratedThrough: 0,
  };
  state.actors = BattleField.initialize(state.player, state.enemy, activeBattle.config, activeBattle.encounter);
  state.node = activeBattle.encounter?.node || 0;
  state.selection = null;
  state.itemMenu = false;
  ensureInsightWindowsThrough(state.node + 16);
  drawCards(REFILL_TARGET_HAND_SIZE);
  if (group && !state.hand.some((card) => card.cardId === "sweep")) {
    const sweepIndex = state.deck.findIndex((card) => card.cardId === "sweep");
    if (sweepIndex >= 0) {
      const sweep = state.deck.splice(sweepIndex, 1)[0];
      state.deck.push(state.hand[state.hand.length - 1]);
      state.hand[state.hand.length - 1] = sweep;
    }
  }
  els.game.classList.toggle("group-battle", Boolean(group));
  els.game.classList.remove("enemy-dead", "shake");
  els.endOverlay.classList.remove("visible");
  state.inspectedId = null;
  $("#battleLocation").textContent = activeBattle.locationLabel;
  renderAll();
  addLog(activeBattle.config.intro, "");
  if (!group && activeBattle.openingDamage) addLog(`你抢先刺中敌人，造成 ${activeBattle.config.stats.maxHp - state.enemy.hp} 点先制伤害。`, "good");
}

function drawCards(amount) {
  for (let i = 0; i < amount; i++) {
    if (!state.deck.length) {
      if (!state.discard.length) return;
      state.deck = shuffled(state.discard);
      state.discard = [];
      addLog("弃牌重归命运之手。", "good");
    }
    state.hand.push(state.deck.pop());
    state.handCostDeltas.push(0);
  }
}

function renderAll() {
  renderVitals();
  renderBattleActions();
  renderHand();
  renderLogs();
  renderInnateButton();
}

function renderVitals() {
  if (isGroupBattle()) state.enemy.hp = window.GroupCombat.getGroupCurrentHP(state.enemy.group);
  els.deckCount.textContent = state.deck.length;
  els.discardCount.textContent = state.discard.length;
  els.game.classList.toggle("enemy-broken", isEnemyBroken());
}

const STANCE_LABELS = { self: "自身", friendly: "友好", neutral: "中立", hostile: "敌对" };

function stanceOf(actor) {
  return actor === state.player ? "self" : actor.stance || "neutral";
}

function intentOf(actor, entry) {
  return actor === state.enemy ? getBattleIntents()[entry.intentIndex] : entry;
}

function appendText(parent, tag, value, className = "") {
  const node = document.createElement(tag);
  node.textContent = value;
  node.className = className;
  parent.append(node);
  return node;
}

function actorStatus(actor) {
  const parts = [];
  if (actor.group) {
    const bands = GroupCombat.getBandCounts(actor.group);
    parts.push("存活 " + GroupCombat.getAliveCount(actor.group), ...["贴身", "近距", "远距"].map((label, i) => label + " " + bands[i]));
  } else if (actor === state.enemy) parts.push(isEnemyBroken() ? "失衡 " + actor.breakRemaining + " 刻" : "韧性 " + actor.poise + "/" + getEnemyMaxPoise());
  if (actor.bleedTicks) parts.push("刻血 " + actor.bleedTicks);
  if (actor.evade) parts.push("鸦步待命");
  if (actor.parry) parts.push("招架待命");
  if (actor.focus) parts.push("窥隙 +" + formatPercent(actor.focus));
  return parts.join(" · ");
}

// The stage and the ruler read the same queued entry. Only the primary
// combatant uses indexed skills and the single-opponent interrupt mechanic.
function describeIntent(actor, entry) {
  const action = intentOf(actor, entry);
  const damage = actor === state.enemy ? getIntentDamage(action, entry) : action.damage || 0;
  const fleeing = action.action === "flee";
  const advancing = action.groupAction === "surge";
  const target = entry === actor.intents[0] && !fleeing && !advancing && actorById(actor.targetId);
  const icon = fleeing ? "flee" : advancing ? "surge" : "attack";
  const text = action.name + (target ? " → " + target.name : "");
  const interrupt = entry === actor.intents[0] && actor === state.enemy && !actor.group && damage > 0
    ? { current: entry.interruptDamage ?? 0, threshold: damage } : null;
  return { icon, name: action.name, text, damage, target, interrupt };
}

function timelineActorName(actor) {
  if (actor === state.player) return "你";
  if (actor.id === "dungling") return "粪怪";
  if (actor.id === "dung_swarm") return "怪群";
  return actor.name.split("（")[0];
}

function describeCardPreview(card, target, offset, slots) {
  if (!target || card.immediate) return null;
  if (slots.slice(0, offset).some((events) => events.some((event) =>
    event.icon !== "flee" || event.actor === target || state.actors.some((actor) => actor.targetId === event.actor.id)))) return null;
  if (state.actors.some((actor) => actor.bleedTicks)) return null;
  const attacks = offset > 0 ? slots[offset]?.filter((event) => event.icon === "attack" && event.damage > 0) || [] : [];
  const matching = attacks.find((event) => event.actor === target && event.target === state.player);
  if (matching && isAttackCard(card) && !card.spreadDamage) {
    const damage = getPreviewCardDamage(card, state.node + offset, target, true);
    const difference = damage - matching.damage;
    const outcome = difference > 0 ? "余势 " + difference : difference < 0 ? "承受余势 " + -difference : "互相弹开";
    const poise = target === state.enemy && !target.group ? (target.poise === 1 ? " · 韧性归零，失衡" : " · 韧性 " + target.poise + " → " + (target.poise - 1)) : "";
    return { kind: "clash", event: matching, text: "拼刀 " + damage + " 对 " + matching.damage + " · " + outcome + poise };
  }
  const incoming = card.block && attacks.find((event) => event.target === target);
  if (incoming) {
    return { kind: "guard", event: incoming, text: "同刻格挡 · 受击前生效" };
  }
  const lead = getLeadEnemyEntry();
  if (target !== state.enemy || target.group || isEnemyBroken() || !card.damage || !lead || offset >= lead.countdown) return null;
  const intent = slots[lead.countdown]?.find((event) => event.entry === lead && event.actor === target);
  if (!intent?.interrupt) return null;
  const damage = getPreviewCardDamage(card, state.node + offset, target);
  const contribution = getInterruptContribution(Math.max(0, damage - target.block));
  const { current, threshold } = intent.interrupt;
  const next = Math.min(current + contribution, threshold);
  const cancels = next >= threshold;
  return { kind: cancels ? "interrupt" : "progress", event: intent, next,
    text: (cancels ? "抢先打断" : "打断进度") + " " + current + " → " + next + "/" + threshold };
}

function renderTimeline() {
  const selected = state.selection?.card;
  const hovered = state.hoveredCard && getBattleCard(state.hoveredCard);
  const card = selected || hovered;
  const index = selected ? state.hand.indexOf(selected.instance) : state.hoveredHandIndex;
  const cost = card && getEffectiveCardCost(card, getHandCardCostDelta(index));
  const slots = Array.from({ length: 9 }, () => []);
  for (const actor of state.actors.slice(1)) {
    if (!BattleField.present(actor)) {
      const arrival = actor.joinAt - state.node;
      if (actor.joinAt && actor.hp > 0 && !actor.departed && slots[arrival]) slots[arrival].push({ actor, icon: "arrival", name: "入场", text: "入场" });
      continue;
    }
    for (const entry of actor.intents) {
      const slot = slots[Math.max(0, entry.countdown) + (actor.breakRemaining || 0)];
      if (slot) slot.push({ actor, entry, ...describeIntent(actor, entry) });
    }
  }
  const legal = card ? BattleField.cardTargets(state.actors, card) : [];
  const target = actorById(dragState?.targetId || state.selection?.previewTargetId) || (legal.length === 1 ? legal[0] : null);
  const timing = card && (card.immediate ? "即时生效，推进 " + cost + " 刻" : "第 " + (state.node + cost) + " 刻结算");
  const forecast = card && !processingActions ? describeCardPreview(card, target, cost, slots) : null;
  let hint = state.playingCard ? state.playingCard.name + " · 结算中" : "指向手牌查看生效刻与出牌预演";
  if (card) hint = [card.name + (target ? " → " + timelineActorName(target) : legal.length > 1 ? " · 选择目标" : ""),
    processingActions ? "等待当前行动结算" : timing, forecast?.text].filter(Boolean).join(" · ");
  const action = state.playingCard;
  const preview = card && !processingActions;
  const end = preview ? cost : action ? action.end - state.node : -1;
  const landing = preview ? (card.immediate ? 0 : cost) : action ? action.landing - state.node : -1;
  const planName = preview ? card.name : action?.name;

  els.timeline.replaceChildren();
  els.timelineHint.textContent = hint;
  for (const [offset, events] of slots.entries()) {
    const tick = state.node + offset;
    const cell = appendText(els.timeline, "div", "", "turn-cell");
    cell.classList.toggle("current", offset === 0);
    cell.classList.toggle("preview-turn", offset === landing);
    const number = appendText(cell, "span", String(tick).padStart(2, "0"), "turn-number");
    if (!offset) number.setAttribute("aria-label", "当前刻度 " + tick);
    if (state.insightWindows.has(tick)) appendText(number, "small", "眼");
    const intents = appendText(cell, "div", "", "turn-intents");
    if (offset > 0 && offset <= state.enemy.breakRemaining) {
      intents.classList.add("turn-paused");
      if (offset === 1) appendText(intents, "small", "失衡 " + state.enemy.breakRemaining + " 刻", "turn-break");
    }
    for (const event of events.slice(0, 2)) {
      const chip = appendText(intents, "span", "", "turn-event");
      chip.dataset.stance = stanceOf(event.actor);
      if (forecast?.event === event) chip.dataset.forecast = forecast.kind;
      const line = appendText(chip, "span", "", "turn-event-name");
      appendHudIcon(line, event.icon);
      appendText(line, "span", event.name);
      if (event.icon === "attack") appendText(line, "b", event.damage);
      const source = appendText(chip, "small", "", "turn-source");
      appendText(source, "span", timelineActorName(event.actor));
      if (event.target) {
        const destination = appendText(source, "span", " → " + timelineActorName(event.target), "turn-target");
        destination.dataset.stance = stanceOf(event.target);
      }
      if (event.interrupt && events.length === 1) {
        const predicted = forecast?.event === event && forecast.next !== undefined ? " → " + forecast.next : "";
        appendText(chip, "small", "打断 " + event.interrupt.current + predicted + "/" + event.interrupt.threshold, "turn-interrupt");
      }
    }
    if (events.length > 2) appendText(intents, "small", "+" + (events.length - 2), "turn-overflow");
    const plan = appendText(cell, "div", "", "turn-plan");
    plan.classList.toggle("plan-in", offset > 0 && offset <= end);
    plan.classList.toggle("plan-out", offset < end);
    plan.classList.toggle("committed", Boolean(action));
    if (offset === landing || (landing !== end && offset === end && preview)) {
      const chip = appendText(plan, "span", "", "turn-cast");
      appendHudIcon(chip, offset === landing ? "preview" : "clock");
      appendText(chip, "span", offset === landing ? planName : "推进结束");
      if (forecast?.kind === "clash" || forecast?.kind === "guard") {
        appendText(intents, "span", forecast.kind === "clash" ? "拼刀" : "格挡", "turn-coupling");
      }
    }
    const details = events.map((event) => [event.actor.name, event.text, event.icon === "attack" ? "伤害 " + event.damage : "",
      event.interrupt ? "打断 " + event.interrupt.current + "/" + event.interrupt.threshold : ""].filter(Boolean).join(" · "));
    if (offset === landing) details.push(planName + (preview ? "（预演）" : "（已打出）"));
    if (!details.length) continue;
    const detail = "第 " + tick + " 刻 · " + details.join(" / ");
    cell.tabIndex = 0;
    cell.setAttribute("aria-label", detail);
    const show = () => { els.timelineHint.textContent = detail; };
    cell.onfocus = cell.onmouseenter = cell.onclick = show;
    cell.onmouseleave = () => { if (document.activeElement !== cell) els.timelineHint.textContent = hint; };
    cell.onblur = () => { els.timelineHint.textContent = hint; };
    cell.onkeydown = (event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.stopPropagation();
      event.preventDefault();
      show();
    };
  }
}

// Shared by battle cards and the World interaction picker; an absent effect stays blank.
function cardEffectsMarkup(card) {
  return `<div class="card-effects">
    <div class="card-effect card-effect-battle"><span class="card-effect-label">战斗效果</span><p>${card.text || ""}</p></div>
    <div class="card-effect card-effect-world"><span class="card-effect-label">战斗外效果</span><p>${card.outOfCombatText || ""}</p></div>
  </div>`;
}

function renderHand() {
  els.hand.innerHTML = "";
  renderRefillButton();
  if (state.choice?.kind === "deck") {
    renderDeckChoiceCards();
    return;
  }
  const handChoice = state.choice?.kind === "hand" ? state.choice : null;
  state.hand.forEach((cardId, index) => {
    const card = getBattleCard(cardId);
    const effectiveCost = getEffectiveHandCardCost(index);
    const ritualLocked = isRitualCardLocked(card);
    const targetCount = BattleField.cardTargets(state.actors, card).length;
    let targetLabel = targetsEnemy(card) ? "单位" : "自身";
    if (targetCount > 1) targetLabel = "指定单位";
    const button = document.createElement("button");
    const matchingEntry = getEnemyEntryAt(effectiveCost);
    const damageAtCard = matchingEntry ? getIntentDamage(getBattleIntents()[matchingEntry.intentIndex], matchingEntry) : 0;
    const clashReady = targetCount === 1 && state.enemy.targetId === "player" && !card.immediate && isAttackCard(card) && !card.spreadDamage && damageAtCard > 0;
    const guardReady = targetCount === 1 && state.enemy.targetId === "player" && !card.immediate && card.block && damageAtCard > 0;
    const interruptReady = targetCount === 1 && canCardInterruptLeadIntent(card, effectiveCost);
    const incomingBeforeCard = state.enemy.targetId === "player" && (isGroupBattle()
      ? state.enemy.intents.some((entry) => entry.countdown <= effectiveCost && getIntentDamage(getBattleIntents()[entry.intentIndex], entry) > 0)
      : effectiveCost >= getLeadEnemyCountdown());
    const risky = !card.immediate && incomingBeforeCard && !clashReady && !guardReady;
    const selectable = !handChoice || handChoice.filter(card, index);
    button.className = `card ${card.type}${risky ? " risky" : ""}${clashReady ? " clash-ready" : ""}${interruptReady ? " interrupt-ready" : ""}${ritualLocked ? " ritual-locked" : ""}${handChoice && selectable ? " choice-selectable" : ""}${handChoice && !selectable ? " choice-blocked" : ""}`;
    button.dataset.cardArt = card.id;
    button.disabled = !state.active || ritualLocked || (handChoice && !selectable);
    button.setAttribute("aria-label", ritualLocked ? `${card.name}，需要献祭心脏才能使用` : `${card.name}，消耗 ${effectiveCost} 个时间节点`);
    button.innerHTML = `
      <span class="card-time"><span>${effectiveCost}</span></span>
      <p class="card-type">${card.label}</p>
      <span class="card-art" aria-hidden="true"></span>
      <h3>${card.name}</h3>
      <p class="battle-card-description">${card.text || ""}</p>
      <span class="battle-card-footer"><span class="card-key">${index + 1}</span>
      <span class="card-speed">${ritualLocked ? "心脏仍在 · 无法使用" : interruptReady ? "可打断" : clashReady ? "拼刀" : guardReady ? "格挡" : risky ? "危险" : card.speed} · ${targetLabel}</span></span>`;
    button.addEventListener("mouseenter", () => previewCard(cardId, index));
    button.addEventListener("focus", () => previewCard(cardId, index));
    button.addEventListener("mouseleave", clearPreview);
    button.addEventListener("blur", clearPreview);
    if (handChoice) {
      button.addEventListener("pointerdown", (event) => event.preventDefault());
      button.addEventListener("click", (event) => {
        event.preventDefault();
        completeHandChoice(index);
      });
    } else {
      button.addEventListener("pointerdown", (event) => beginCardDrag(event, index, button));
      button.addEventListener("click", (event) => { if (event.detail === 0) playCard(index); });
    }
    els.hand.appendChild(button);
  });
}

function renderDeckChoiceCards() {
  state.choice.cards.forEach((cardId, index) => {
    const card = getBattleCard(cardId);
    const button = document.createElement("button");
    button.className = `card ${card.type} choice-selectable`;
    button.dataset.cardArt = card.id;
    button.setAttribute("aria-label", `选择 ${card.name}`);
    button.innerHTML = `
      <span class="card-time"><span>${getEffectiveCardCost(card)}</span></span>
      <p class="card-type">${card.label}</p>
      <span class="card-art" aria-hidden="true"></span>
      <h3>${card.name}</h3>
      <p class="battle-card-description">${card.text || ""}</p>
      <span class="battle-card-footer"><span class="card-key">${index + 1}</span>
      <span class="card-speed">预读 · 入手</span></span>`;
    button.addEventListener("mouseenter", () => previewCard(cardId, null));
    button.addEventListener("focus", () => previewCard(cardId, null));
    button.addEventListener("mouseleave", clearPreview);
    button.addEventListener("blur", clearPreview);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      completeDeckChoice(index);
    });
    els.hand.appendChild(button);
  });
}

function beginHandChoice(prompt, filter) {
  if (!state.active) return Promise.resolve(null);
  cancelActiveDrag();
  return new Promise((resolve) => {
    state.choice = { kind: "hand", prompt, filter, resolve };
    state.hoveredCard = null;
    state.hoveredHandIndex = null;
    els.dragHint.textContent = prompt;
    els.game.classList.add("choosing");
    renderAll();
  });
}

function beginDeckChoice(prompt, cards) {
  if (!state.active || !cards.length) return Promise.resolve(null);
  cancelActiveDrag();
  return new Promise((resolve) => {
    state.choice = { kind: "deck", prompt, cards, resolve };
    state.hoveredCard = null;
    state.hoveredHandIndex = null;
    els.dragHint.textContent = prompt;
    els.game.classList.add("choosing");
    renderAll();
  });
}

function completeHandChoice(index) {
  const choice = state.choice;
  if (choice?.kind !== "hand") return;
  const card = getBattleCard(state.hand[index]);
  if (!card || !choice.filter(card, index)) return;
  state.choice = null;
  els.game.classList.remove("choosing");
  state.hoveredCard = null;
  state.hoveredHandIndex = null;
  choice.resolve(index);
}

function completeDeckChoice(index) {
  const choice = state.choice;
  if (choice?.kind !== "deck" || index < 0 || index >= choice.cards.length) return;
  state.choice = null;
  els.game.classList.remove("choosing");
  state.hoveredCard = null;
  state.hoveredHandIndex = null;
  choice.resolve(index);
}

function cancelChoice(result = null) {
  if (!state?.choice) return;
  const choice = state.choice;
  state.choice = null;
  els.game.classList.remove("choosing");
  choice.resolve(result);
}

function renderRefillButton() {
  const cooldown = state.player.refillCooldown;
  const cooldownDisabled = !isEnemyBroken() && cooldown > 0;
  const discardHandBeforeRefill = shouldDiscardHandBeforeRefill();
  els.refillButton.disabled = !state.active || cooldownDisabled || Boolean(state.choice);
  els.refillButton.classList.toggle("cooling", cooldownDisabled);
  els.refillButton.classList.toggle("break-free", isEnemyBroken());
  if (cooldownDisabled) els.refillButton.classList.remove("refill-ready");
  els.refillButton.querySelector("small").textContent = isEnemyBroken() ? "无CD" : cooldownDisabled ? `CD ${cooldown}` : getRefillCost();
  els.refillButton.setAttribute("aria-label", cooldownDisabled
    ? `补充手牌冷却中，还剩 ${cooldown} 个时间节点`
    : `${discardHandBeforeRefill ? "弃掉当前手牌并重新抽到" : "保留当前手牌并抽到"} ${REFILL_TARGET_HAND_SIZE} 张，消耗 ${getRefillCost()} 个时间节点${isEnemyBroken() ? "，失衡期间不产生冷却" : ""}`);
}

function renderInnateButton() {
  const card = CARD_LIBRARY[state?.innateCardId];
  els.innateButton.classList.toggle("hidden", !card);
  if (!card) return;
  els.innateIcon.textContent = card.icon;
  els.innateName.textContent = card.name;
  els.innateCooldown.textContent = state.innateCooldown > 0 ? `CD ${state.innateCooldown}` : "READY · 0 时刻";
  els.innateButton.disabled = !state.active || state.innateCooldown > 0 || Boolean(state.choice);
}

function useInnateSkill(targetId) {
  const card = CARD_LIBRARY[state?.innateCardId];
  if (!card || !state.active || state.innateCooldown > 0 || state.choice) return;
  const target = requestCardTarget(card, targetId, useInnateSkill);
  if (!target) return;
  enqueueAction(async () => {
    if (state.innateCooldown > 0) return;
    showBanner(`内化 · ${card.name}`);
    playCardCastVfx(card, target);
    addLog(`身体记起「${card.name}」：不消耗时刻。`, "good");
    if (card.immediate) await applyImmediate(card, { previousCardId: state.lastPlayedCardId });
    else resolveCard(card, { effectiveCost: 0, target });
    state.innateCooldown = 5;
    state.lastPlayedCardId = card.id;
    renderAll();
    checkBattleEnd();
  });
}

function targetsEnemy(card) {
  return card.type === "attack" || Boolean(card.damage || card.delay || card.bleed);
}

function isAttackCard(card) {
  return card?.type === "attack" && Boolean(card.damage || card.spreadDamage);
}

function getPreviewCardDamage(card, targetNode = state.node, target = state.enemy, clash = false) {
  if (!card?.damage && !card?.spreadDamage) return 0;
  let damage = card.damage || card.spreadDamage;
  if (isAttackCard(card) && !card.spreadDamage) damage += getCombatModifiers().attackBonus ?? 0;
  if (isAttackCard(card) && state.player.focus) damage = Math.ceil(damage * (1 + state.player.focus));
  if (isAttackCard(card) && state.insightWindows.has(targetNode)) damage *= 2;
  if (clash && getCombatModifiers().doubleClashDamage) damage *= 2;
  const targetDamage = target === state.enemy ? knowledgeDamage(damage) : damage;
  return targetDamage * (card.spreadDamage && isGroupBattle() ? Math.min(card.spreadTargets, window.GroupCombat.getAliveCount(state.enemy.group)) : 1);
}

function getInterruptContribution(amount) {
  return Math.max(0, amount - state.enemy.poise);
}

function canCardInterruptLeadIntent(card, effectiveCost) {
  if (isGroupBattle() || !getLeadEnemyEntry()) return false;
  if (isEnemyBroken() || !card?.damage || effectiveCost >= getLeadEnemyCountdown()) return false;
  const entry = getLeadEnemyEntry();
  const intent = getBattleIntents()[entry.intentIndex];
  const contribution = getInterruptContribution(getPreviewCardDamage(card, state.node + effectiveCost));
  return contribution >= Math.max(0, intent.damage - (entry.interruptDamage ?? 0));
}

function formatPercent(value) {
  return `${Math.round(value * 100)}%`;
}

function beginCardDrag(event, handIndex, source) {
  if (!state.active || state.choice || dragState || (event.button !== undefined && event.button !== 0)) return;
  const card = getBattleCard(state.hand[handIndex]);
  if (!card) return;
  event.preventDefault();

  const rect = source.getBoundingClientRect();
  const ghost = source.cloneNode(true);
  ghost.disabled = false;
  ghost.classList.add("drag-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.left = `${event.clientX}px`;
  ghost.style.top = `${event.clientY}px`;
  ghost.style.setProperty("--drag-tilt", "0deg");
  document.body.appendChild(ghost);
  source.classList.add("drag-source");

  dragState = {
    pointerId: event.pointerId,
    handIndex,
    card,
    source,
    ghost,
    pressX: event.clientX, pressY: event.clientY,
    startX: rect.left + rect.width / 2,
    startY: rect.top + rect.height / 2,
    x: event.clientX,
    y: event.clientY,
    valid: false,
  };

  els.game.classList.add("dragging");
  els.dragHint.textContent = "拖至释放区松手";
  state.hoveredCard = card.instance || card.id;
  state.hoveredHandIndex = handIndex;
  renderTimeline();
  updateDrag(event);
  window.addEventListener("pointermove", updateDrag, { passive: false });
  window.addEventListener("pointerup", finishCardDrag, { passive: false });
  window.addEventListener("pointercancel", cancelActiveDrag, { passive: false });
}

function updateDrag(event) {
  if (!dragState || (event.pointerId !== undefined && event.pointerId !== dragState.pointerId)) return;
  event.preventDefault?.();
  if (state.hoveredCard !== (dragState.card.instance || dragState.card.id)) {
    state.hoveredCard = dragState.card.instance || dragState.card.id;
    state.hoveredHandIndex = dragState.handIndex;
    renderTimeline();
  }
  dragState.x = event.clientX;
  dragState.y = event.clientY;
  const dx = event.clientX - dragState.startX;
  const dy = event.clientY - dragState.startY;
  const distance = Math.hypot(dx, dy);
  if (Math.hypot(event.clientX - dragState.pressX, event.clientY - dragState.pressY) >= 7) dragState.moved = true;
  const tilt = Math.max(-10, Math.min(10, dx / 18));
  dragState.ghost.style.left = `${event.clientX}px`;
  dragState.ghost.style.top = `${event.clientY}px`;
  dragState.ghost.style.setProperty("--drag-tilt", `${tilt}deg`);

  const nx = (event.clientX / window.innerWidth - .5) * 2;
  const ny = (event.clientY / window.innerHeight - .5) * 2;
  setParallax(nx, ny);

  const surface = document.elementFromPoint(event.clientX, event.clientY);
  const onField = els.battleStage.contains(surface);
  const targetButton = surface?.closest("[data-battle-actor]");
  const legal = BattleField.cardTargets(state.actors, dragState.card);
  const hitId = targetButton?.dataset.battleActor || (onField && battleStage?.pickActor(event.clientX, event.clientY));
  const actor = legal.find((unit) => unit.id === hitId);
  if (dragState.targetId !== actor?.id) {
    dragState.targetId = actor?.id;
    renderTimeline();
  }
  for (const button of $("#battleActors").children) {
    button.classList.toggle("eligible", legal.some((unit) => unit.id === button.dataset.battleActor));
    button.classList.toggle("drop-active", actor?.id === button.dataset.battleActor);
  }
  const target = els.playerDropZone;
  const targetRect = target.getBoundingClientRect();
  const useReleaseZone = onField && !hitId && legal.length === 1;
  dragState.valid = distance > 45 && (Boolean(actor) || (useReleaseZone && event.clientX >= targetRect.left && event.clientX <= targetRect.right &&
    event.clientY >= targetRect.top && event.clientY <= targetRect.bottom));

  dragState.ghost.classList.toggle("valid", dragState.valid);
  target.classList.toggle("drop-active", dragState.valid);
  if (dragState.valid && actor) {
    const tick = state.node + getEffectiveHandCardCost(dragState.handIndex);
    const damage = getPreviewCardDamage(dragState.card, tick, actor);
    els.dragHint.textContent = `${dragState.card.name} → ${actor.name} · 第 ${tick} 刻${damage ? " · 攻击 " + damage : ""}`;
  } else if (dragState.valid) els.dragHint.textContent = `松手释放「${dragState.card.name}」`;
  else els.dragHint.textContent = legal.length > 1 ? "拖至要作用的单位" : "拖至目标或释放区松手";
}

function finishCardDrag(event) {
  if (!dragState || (event.pointerId !== undefined && event.pointerId !== dragState.pointerId)) return;
  event.preventDefault?.();
  const { valid, card, ghost, startX, startY, handIndex, targetId } = dragState;

  const tapped = !dragState.moved && Math.hypot(event.clientX - dragState.pressX, event.clientY - dragState.pressY) < 7;
  if (!valid && !tapped) {
    ghost.classList.add("returning");
    ghost.style.left = `${startX}px`;
    ghost.style.top = `${startY}px`;
  }

  cleanupDrag(valid || tapped);
  if (valid || tapped) {
    playCard(handIndex, targetId);
  }
}

function cleanupDrag(committed = false) {
  if (!dragState) return;
  const { ghost, source } = dragState;
  source?.classList.remove("drag-source");
  for (const button of $("#battleActors").children) {
    button.classList.remove("drop-active");
    button.classList.toggle("eligible", Boolean(state.selection?.legal.some((actor) => actor.id === button.dataset.battleActor)));
  }
  els.playerDropZone.classList.remove("drop-active");
  els.game.classList.remove("dragging");
  window.removeEventListener("pointermove", updateDrag);
  window.removeEventListener("pointerup", finishCardDrag);
  window.removeEventListener("pointercancel", cancelActiveDrag);
  state.hoveredCard = null;
  state.hoveredHandIndex = null;
  renderTimeline();
  resetParallax();
  dragState = null;
  if (committed) ghost.remove();
  else setTimeout(() => ghost.remove(), 210);
}

function cancelActiveDrag() {
  if (!dragState) return;
  dragState.ghost.classList.add("returning");
  dragState.ghost.style.left = `${dragState.startX}px`;
  dragState.ghost.style.top = `${dragState.startY}px`;
  cleanupDrag(false);
}

function setParallax(nx, ny) {
  const aimBoost = dragState?.valid ? 1.35 : 1;
  els.game.style.setProperty("--bg-x", `${-nx * 7}px`);
  els.game.style.setProperty("--bg-y", `${-ny * 4}px`);
  els.game.style.setProperty("--mist-x", `${nx * 8}px`);
  els.game.style.setProperty("--mist-y", `${ny * 5}px`);
  els.game.style.setProperty("--enemy-x", `${nx * 19 * aimBoost}px`);
  els.game.style.setProperty("--enemy-y", `${ny * 10 * aimBoost}px`);
  els.game.style.setProperty("--fg-x", `${nx * 29}px`);
  els.game.style.setProperty("--fg-y", `${ny * 15}px`);
}

function resetParallax() {
  ["--bg-x", "--bg-y", "--mist-x", "--mist-y", "--enemy-x", "--enemy-y", "--fg-x", "--fg-y"]
    .forEach((property) => els.game.style.setProperty(property, "0px"));
}

function previewCard(cardId, handIndex = null) {
  state.hoveredCard = cardId;
  state.hoveredHandIndex = handIndex;
  renderTimeline();
}

function clearPreview() {
  if (dragState) {
    state.hoveredCard = dragState.card.instance || dragState.card.id;
    return;
  }
  state.hoveredCard = null;
  state.hoveredHandIndex = null;
  renderTimeline();
}

function addLog(text, tone = "") {
  if (!state) return;
  state.logs.unshift({ text, tone });
  state.logs = state.logs.slice(0, 3);
  renderLogs();
}

function renderLogs() {
  els.combatLog.replaceChildren(...state.logs.map((entry, index) => {
    const line = document.createElement("p");
    line.className = `log-entry ${entry.tone} ${index ? "old" : ""}`;
    line.textContent = entry.text;
    return line;
  }));
}

function showBanner(text, variant = "") {
  els.actionBanner.textContent = text;
  els.actionBanner.classList.remove("show");
  els.actionBanner.classList.toggle("clash-banner", variant === "clash");
  els.actionBanner.classList.toggle("break-banner", variant === "break");
  void els.actionBanner.offsetWidth;
  els.actionBanner.classList.add("show");
}

function getVfxPoint(element, x = .5, y = .5) {
  const bounds = element.getBoundingClientRect();
  const gameBounds = els.game.getBoundingClientRect();
  return {
    x: bounds.left - gameBounds.left + bounds.width * x,
    y: bounds.top - gameBounds.top + bounds.height * y,
  };
}

function stageImpactPoint(point) {
  const origin = getVfxPoint(els.battleStage, 0, 0);
  return { x: origin.x + point.x, y: origin.y + point.y };
}

function getEnemyImpactPoint() {
  if (battleStage) return stageImpactPoint(battleStage.getEnemyScreenPoint());
  return getVfxPoint(els.enemyTarget, .5, .28);
}

function actorImpactPoint(actor) {
  if (!actor || actor === state.enemy) return getEnemyImpactPoint();
  if (actor === state.player) return getPlayerImpactPoint();
  const stagePoint = battleStage?.participantPoint(actor);
  if (stagePoint) return stageImpactPoint(stagePoint);
  const marker = [...$("#battleActors").children].find((button) => button.dataset.battleActor === actor.id);
  return marker ? getVfxPoint(marker) : getEnemyImpactPoint();
}

function getPlayerImpactPoint() {
  if (battleStage) return getVfxPoint(els.battleStage, .5, .9);
  return getVfxPoint(els.playerDropZone, .5, .48);
}

function getPlayerDamageNumberPoint() {
  return getVfxPoint($('[data-battle-actor="player"] .unit-hp') || els.playerDropZone);
}

function getEnemyDamageNumberPoint() {
  if (battleStage) return stageImpactPoint(battleStage.getEnemyScreenPoint());
  return getVfxPoint(els.enemyTarget, .5, .31);
}

function spawnVfx(kind, point, options = {}) {
  if (!els.vfxLayer) return;
  while (els.vfxLayer.childElementCount >= 22) els.vfxLayer.firstElementChild?.remove();
  const node = document.createElement("i");
  node.className = `vfx ${kind}`;
  node.style.left = `${point.x}px`;
  node.style.top = `${point.y}px`;
  if (options.size) node.style.setProperty("--vfx-size", `${options.size}px`);
  if (options.rotation !== undefined) node.style.setProperty("--vfx-rotation", `${options.rotation}deg`);
  if (options.tone) node.style.setProperty("--vfx-tone", options.tone);
  els.vfxLayer.appendChild(node);
  setTimeout(() => node.remove(), options.duration ?? 760);
}

function spawnDamageNumber(target, amount) {
  if (!els.vfxLayer || amount <= 0) return;
  const point = target === "player" ? getPlayerDamageNumberPoint() : getEnemyDamageNumberPoint();
  const node = document.createElement("span");
  node.className = `damage-number damage-number-${target}`;
  node.textContent = `-${amount}`;
  node.style.left = `${point.x + (Math.random() - .5) * 24}px`;
  node.style.top = `${point.y}px`;
  els.vfxLayer.appendChild(node);
  setTimeout(() => node.remove(), 1280);
}

function spawnTrail(from, to, tone = "#d8c6af") {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const trail = document.createElement("i");
  trail.className = "vfx vfx-trail";
  trail.style.left = `${from.x}px`;
  trail.style.top = `${from.y}px`;
  trail.style.setProperty("--vfx-length", `${Math.max(42, Math.hypot(dx, dy))}px`);
  trail.style.setProperty("--vfx-rotation", `${Math.atan2(dy, dx) * 180 / Math.PI}deg`);
  trail.style.setProperty("--vfx-tone", tone);
  els.vfxLayer.appendChild(trail);
  setTimeout(() => trail.remove(), 520);
}

function playCardCastVfx(card, unit) {
  const player = getPlayerImpactPoint();
  const targetsEnemyNow = targetsEnemy(card);
  const target = actorImpactPoint(unit);
  const tone = card.type === "ritual" ? "#a576ad" : card.type === "defense" ? "#91b7cc" : card.type === "restoration" ? "#8cad7e" : "#d7c19e";
  spawnVfx("vfx-cast", target, { size: targetsEnemyNow ? 112 : 96, tone, duration: 620 });
  if (unit !== state.player) spawnTrail({ x: player.x, y: player.y + 55 }, target, tone);
}

function playPlayerAttackVfx(card, target) {
  const player = getPlayerImpactPoint();
  const enemy = actorImpactPoint(target);
  const heavy = getEffectiveCardCost(card) >= 4;
  spawnTrail({ x: player.x + 36, y: player.y + 38 }, enemy, heavy ? "#f0cfad" : "#e5d4bd");
  spawnVfx("vfx-slash", enemy, { size: heavy ? 230 : 170, rotation: heavy ? -18 : -31, tone: heavy ? "#f3d1ae" : "#e6ddcf", duration: 520 });
  spawnVfx("vfx-impact", enemy, { size: heavy ? 178 : 130, tone: heavy ? "#e6b486" : "#dfd2bd", duration: 620 });
}

function playEnemyAttackVfx(source, target, damage) {
  const enemy = actorImpactPoint(source);
  const player = actorImpactPoint(target);
  const size = Math.min(220, 94 + damage * 2);
  spawnVfx("vfx-enemy-tell", enemy, { size, tone: "#b63d42", duration: 680 });
  spawnTrail(enemy, { x: player.x, y: player.y + 4 }, "#cb4044");
}

function playStatusVfx(type, target = null) {
  const enemy = getEnemyImpactPoint();
  const player = getPlayerImpactPoint();
  const center = { x: (enemy.x + player.x) / 2, y: (enemy.y + player.y) / 2 };
  const effects = {
    evade: ["vfx-evade", player, 130, "#c7d4df"],
    parry: ["vfx-parry", player, 150, "#f1d1a0"],
    focus: ["vfx-focus", enemy, 158, "#d4a16e"],
    guard: ["vfx-guard", player, 148, "#8eb6ca"],
    delay: ["vfx-delay", enemy, 170, "#a379ba"],
    heal: ["vfx-heal", player, 148, "#91b780"],
    draw: ["vfx-draw", player, 138, "#d4b77a"],
    bleed: ["vfx-bleed", enemy, 142, "#b73a42"],
    clash: ["vfx-clash", center, 200, "#f0c98e"],
    break: ["vfx-clash", enemy, 260, "#ffd28b"],
    interrupt: ["vfx-interrupt", enemy, 230, "#f3c36f"],
  };
  const [kind, point, size, tone] = effects[type] || [];
  if (kind) spawnVfx(kind, target ? actorImpactPoint(target) : point, { size, tone });
}

function pulseTone(frequency = 130, duration = .08, volume = .035) {
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sawtooth";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(.0001, audioContext.currentTime + duration);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch (_) { /* Audio is optional. */ }
}

function actorById(id) {
  return state.actors?.find((actor) => actor.id === id);
}

function defaultCardTarget(card) {
  return targetsEnemy(card) ? state.enemy : state.player;
}

function requestCardTarget(card, targetId, select) {
  const legal = BattleField.cardTargets(state.actors, card);
  if (targetId) return legal.find((actor) => actor.id === targetId);
  if (!legal.length) {
    if (targetsEnemy(card) || card.block || card.heal) {
      addLog("当前没有可作用的目标。");
      return null;
    }
    return defaultCardTarget(card);
  }
  if (legal.length === 1) return legal[0];
  state.selection = { legal, select, label: card.name, card };
  state.itemMenu = false;
  renderBattleActions();
  $("#battleActors .eligible .unit-status, #battleActors .player-marker.eligible")?.focus();
  return null;
}

function renderBattleActions() {
  const hostiles = BattleField.hostiles(state.actors);
  els.escapeBattleButton.disabled = !state.active || processingActions || hostiles.length > 0;
  els.escapeBattleButton.title = hostiles.length ? "敌对：" + hostiles.map((actor) => actor.name).join("、") : "离开当前现场";
  els.escapeBattleButton.textContent = hostiles.length ? "敌对中 · 无法脱战" : "主动脱战";
  $("#battleItems").disabled = !state.active || processingActions || Boolean(state.choice);
  $("#battleItems").setAttribute("aria-expanded", String(state.itemMenu));
  $("#battleItemMenu").classList.toggle("hidden", !state.itemMenu);
  const amount = activeBattle.items.freshFlesh;
  const canFeed = state.actors.some((actor) => BattleField.present(actor) && actor.acceptsFlesh && !actor.pacified);
  $("#battleFlesh").textContent = `投出鲜肉 · 持有 ${amount} 份 · 消耗 1 时刻`;
  $("#battleFlesh").disabled = amount < 1 || !canFeed || processingActions;
  $("#battleActionHint").textContent = state.selection ? state.selection.label + " · 选择目标" : "";
  $(".target-selection").hidden = !state.selection;
  renderUnitMarkers();
  renderTimeline();
}

function activateUnit(actor) {
  if (!state.active || !BattleField.present(actor)) return;
  if (state.selection) {
    if (!state.selection.legal.includes(actor)) return;
    const selection = state.selection;
    state.selection = null;
    selection.select(actor.id);
    renderBattleActions();
  } else {
    state.inspectedId = state.inspectedId === actor.id ? null : actor.id;
    renderUnitMarkers();
  }
}

function appendHudIcon(parent, id) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#hud-" + id);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  parent.append(svg);
}

function renderIntentCard(marker, icon, category, damage, countdown, interrupt) {
  const card = appendText(marker, "button", "", "overhead-intent");
  card.type = "button";
  card.dataset.kind = icon;
  card.title = [category, damage == null ? "" : "伤害 " + damage, countdown + " 刻后",
    interrupt ? "打断 " + interrupt.current + "/" + interrupt.threshold : ""].filter(Boolean).join(" · ");
  card.setAttribute("aria-label", card.title + " · 查看时间轴");
  card.onclick = (event) => {
    event.stopPropagation();
    const cell = els.timeline.children[countdown];
    if (cell?.tabIndex === 0) cell.focus({ preventScroll: true });
    if (cell) {
      cell.scrollIntoView({ block: "nearest", inline: "nearest" });
      cell.click();
    } else els.timelineHint.textContent = card.title;
  };
  const main = appendText(card, "span", "", "intent-primary");
  if (damage == null) appendHudIcon(main, icon);
  else appendText(main, "b", damage, "intent-damage");
  const facts = appendText(card, "span", "", "intent-facts");
  if (damage != null) appendHudIcon(appendText(facts, "span", "", "intent-symbol"), icon);
  const clock = appendText(facts, "span", "", "intent-countdown");
  appendHudIcon(clock, "clock");
  appendText(clock, "b", countdown + " 刻");

  if (!interrupt) return;
  const footer = appendText(facts, "span", "", "intent-footer");
  const { current, threshold } = interrupt;
  footer.title = "打断进度 " + current + "/" + threshold;
  appendHudIcon(footer, "break");
  const bar = appendText(footer, "progress", "", "intent-progress");
  bar.max = threshold;
  bar.value = current;
  bar.setAttribute("aria-label", "打断进度");
  appendText(footer, "span", current + "/" + threshold);
}

function renderUnitMarkers() {
  const root = $("#battleActors");
  const actors = state.actors.filter(BattleField.present);
  root.classList.toggle("targeting", Boolean(state.selection));
  const markers = new Map([...root.children].map((button) => [button.dataset.battleActor, button]));
  const detail = $("#unitDetail");
  detail.textContent = "";
  for (const [id, button] of markers) {
    if (!actors.some((actor) => actor.id === id)) button.remove();
  }
  for (const actor of actors) {
    const player = actor === state.player;
    let button = markers.get(actor.id);
    if (!button) {
      button = document.createElement(player ? "button" : "div");
      if (player) button.type = "button";
      button.dataset.battleActor = actor.id;
      button.className = player ? "player-marker" : "field-label";
      root.append(button);
    }
    button.replaceChildren();
    button.dataset.stance = stanceOf(actor);
    button.classList.toggle("eligible", Boolean(state.selection?.legal.includes(actor)));
    button.onclick = () => activateUnit(actor);
    const previewTarget = (id) => {
      if (!state.selection?.card || !state.selection.legal.includes(actor) || state.selection.previewTargetId === id) return;
      state.selection.previewTargetId = id;
      renderTimeline();
    };
    button.onmouseenter = button.onfocusin = () => previewTarget(actor.id);
    button.onmouseleave = () => previewTarget(null);
    const next = actor.intents[0];
    let plan = "";
    if (actor.breakRemaining > 0) {
      plan = "失衡 · " + actor.breakRemaining + " 刻，补牌免冷却";
    } else if (next) {
      const intent = describeIntent(actor, next);
      const attacking = intent.icon === "attack";
      const interrupt = intent.interrupt;
      renderIntentCard(button, intent.icon, intent.text, attacking ? intent.damage : null, next.countdown, interrupt);
      plan = intent.text + " · " + next.countdown + " 刻";
      if (attacking) plan += " · 伤害 " + intent.damage;
      if (interrupt) plan += " · 打断 " + interrupt.current + "/" + interrupt.threshold;
    }
    const statusButton = player ? button : appendText(button, "button", "", "unit-status");
    statusButton.type = "button";
    const label = player ? "失名猎人" : actor.name;
    appendText(statusButton, "strong", label, "unit-name");
    const vitals = appendText(statusButton, "span", "", "unit-vitals");
    const bar = appendText(vitals, "span", "", "unit-hp");
    for (const unit of actor.group?.units || [actor]) {
      const track = appendText(bar, "i", "");
      track.title = unit.hp + "/" + unit.maxHp + " HP";
      appendText(track, "b", "").style.width = 100 * Math.max(0, unit.hp) / unit.maxHp + "%";
    }
    const hp = actor.hp + "/" + actor.maxHp + " HP" + (actor.block ? " · 格挡 " + actor.block : "");
    appendText(vitals, "span", hp, "unit-health");
    const status = actorStatus(actor);
    const visibleStatus = actor.pacified ? "正在进食" : status || (player && BattleField.hostiles(state.actors).length ? "敌对中 · 无法脱战" : "");
    if (visibleStatus) appendText(actor.group || player ? statusButton : vitals, "span", visibleStatus, "unit-state");
    const description = [label, STANCE_LABELS[stanceOf(actor)], plan, visibleStatus].filter(Boolean).join(" · ");
    statusButton.title = [label, hp, visibleStatus].filter(Boolean).join(" · ");
    statusButton.setAttribute("aria-label", description + " · " + hp);
    statusButton.setAttribute("aria-pressed", String(actor.id === state.inspectedId));
    if (actor.id === state.inspectedId && !state.selection) detail.textContent = description;
  }
  battleStage?.setLabels([...root.querySelectorAll(".field-label")]);
}

function useBattleItem(itemId, targetId) {
  const target = actorById(targetId);
  if (itemId !== "freshFlesh" || !state.active || processingActions || state.choice ||
      !activeBattle.items[itemId] || !BattleField.present(target) || !target.acceptsFlesh || target.pacified) return;
  state.selection = null;
  state.itemMenu = false;
  enqueueAction(async () => {
    activeBattle.items[itemId]--;
    activeBattle.itemsUsed[itemId] = (activeBattle.itemsUsed[itemId] || 0) + 1;
    showBanner("投出鲜肉");
    await advanceNode(null, null, () => {
      BattleField.feed(target);
      addLog(target.name + "低头进食，留在原地。使用鲜肉消耗 1 时刻。", "good");
    });
    renderAll();
    checkBattleEnd();
  });
}

function turnAgainstPlayer(actor) {
  if (!BattleField.present(actor) || (actor.stance === "hostile" && actor.targetId === "player" && !actor.pacified)) return;
  actor.stance = "hostile";
  actor.targetId = "player";
  actor.pacified = false;
  if (actor === state.enemy) ensureEnemyIntentQueue();
  addLog(actor.name + "转向你，显露敌意。", "damage");
}

function accountForDeparture(actor) {
  for (const other of state.actors) {
    if (other.targetId !== actor.id) continue;
    if (other.hostileOnTargetLoss) turnAgainstPlayer(other);
    else {
      other.targetId = null;
      other.intents.length = 0;
    }
  }
}

function playCard(handIndex, targetId) {
  if (state.choice?.kind === "hand") {
    completeHandChoice(handIndex);
    return;
  }
  if (state.choice?.kind === "deck") {
    completeDeckChoice(handIndex);
    return;
  }
  if (!state.active || handIndex < 0 || handIndex >= state.hand.length) return;
  const selectedCard = getBattleCard(state.hand[handIndex]);
  if (isRitualCardLocked(selectedCard)) {
    addLog(`你的心脏仍在跳动，秘仪拒绝回应「${selectedCard.name}」。`, "damage");
    renderLogs();
    return;
  }
  const target = requestCardTarget(selectedCard, targetId, (id) => {
    const index = state.hand.indexOf(selectedCard.instance);
    if (index >= 0) playCard(index, id);
  });
  if (!target) return;
  state.selection = null;
  const cardId = state.hand.splice(handIndex, 1)[0];
  const costDelta = state.handCostDeltas.splice(handIndex, 1)[0] ?? 0;
  state.hoveredCard = null;
  state.hoveredHandIndex = null;
  renderAll();
  enqueueAction(() => performCardPlay(cardId, costDelta, target.id));
}

function enqueueAction(action) {
  actionQueue.push(action);
  processActionQueue();
}

async function processActionQueue() {
  if (processingActions) return;
  processingActions = true;
  try {
    while (actionQueue.length) {
      const action = actionQueue.shift();
      try {
        await action();
      } finally {
        state.playingCard = null;
      }
      if (!state.active) { actionQueue.length = 0; break; }
    }
  } finally {
    processingActions = false;
    if (activeBattle && state.actors) renderBattleActions();
  }
}

async function performCardPlay(cardId, costDelta = 0, targetId) {
  let cardClashed = false;
  let cardBlockPreResolved = false;
  const card = getBattleCard(cardId);
  const target = targetId ? actorById(targetId) : defaultCardTarget(card);
  const effectiveCost = getEffectiveCardCost(card, costDelta);
  state.playingCard = { name: card.name, landing: state.node + (card.immediate ? 0 : effectiveCost), end: state.node + effectiveCost };
  const previousCardId = state.lastPlayedCardId;
  if (isGroupBattle()) state.cardKillCount = 0;
  state.cardsPlayed++;
  if (card.fatigued) {
    cardId.fatigue--;
    state.lastPlayedCardId = null;
  }
  state.discard.push(cardId);
  showBanner(card.name);
  playCardCastVfx(card, target);
  addLog(`你打出「${card.name}」，刻度推进 ${effectiveCost}。`, "good");
  pulseTone(180, .1, .025);

  if (card.immediate) await applyImmediate(card, { previousCardId });
  renderAll();

  for (let step = 0; step < effectiveCost; step++) {
    await wait(NODE_STEP_MS);
    if (!state.active) return;
    const resolvesNow = !card.immediate && step === effectiveCost - 1;
    const result = await advanceNode(resolvesNow ? card : null, target);
    cardClashed ||= result.clashed;
    cardBlockPreResolved ||= result.preResolvedBlock;
    if (!state.active) return;
  }

  if (!card.immediate && state.active) {
    resolveCard(card, { target, skipDamage: cardClashed, skipBlock: cardBlockPreResolved, effectiveCost });
    renderAll();
    await wait(RESOLVE_GAP_MS);
  }

  state.lastPlayedCardId = card.fatigued ? null : card.id;
  if (isGroupBattle() && state.active && window.GroupCombat.recordCardKills(state.enemy.group, state.cardKillCount)) {
    triggerGroupCollapse();
  }
  if (isGroupBattle()) state.cardKillCount = null;
  renderAll();
  checkBattleEnd();
}

function replenishHand() {
  if (!state.active || state.choice || (!isEnemyBroken() && state.player.refillCooldown > 0)) return;
  cancelActiveDrag();
  state.hoveredCard = null;
  enqueueAction(performReplenish);
}

async function performReplenish() {
  if (!isEnemyBroken() && state.player.refillCooldown > 0) return;
  const noCooldown = isEnemyBroken();
  const discardHandBeforeRefill = shouldDiscardHandBeforeRefill();
  showBanner("补充手牌");
  playStatusVfx("draw");
  if (state.player.block > 0 && !getCombatModifiers().retainBlockOnRefill) {
    state.player.block = 0;
    addLog("换气之间，灰钢架势崩解：格挡值全部清零。", "damage");
  } else if (state.player.block > 0) {
    addLog("重甲锁住了架势：补牌后格挡仍被保留。", "good");
  }
  if (discardHandBeforeRefill && state.hand.length > 0) {
    const discardedCount = state.hand.length;
    state.discard.push(...state.hand);
    state.hand.length = 0;
    state.handCostDeltas.length = 0;
    addLog(`你弃掉当前 ${discardedCount} 张手牌，重新整理牌堆。`, "good");
  }
  const cardsNeeded = Math.max(0, REFILL_TARGET_HAND_SIZE - state.hand.length);
  if (cardsNeeded > 0) {
    const handBeforeDraw = state.hand.length;
    drawCards(cardsNeeded);
    const cardsDrawn = state.hand.length - handBeforeDraw;
    addLog(cardsDrawn > 0
      ? `${discardHandBeforeRefill ? "你重新整理牌组，抽取" : "你稳住呼吸，补入"} ${cardsDrawn} 张手牌。`
      : "你试图补充手牌，但已无牌可抽。", "good");
  } else {
    addLog("手牌已足，无需抽牌。", "good");
  }
  pulseTone(145, .1, .025);
  renderAll();

  await wait(NODE_STEP_MS);
  if (!state.active) return;
  await advanceNode();
  if (!state.active) return;
  state.player.refillCooldown = noCooldown ? 0 : REFILL_COOLDOWN + (getCombatModifiers().refillCooldown ?? 0);
  if (noCooldown) addLog("失衡窗口仍在延续：本次补牌不进入冷却。", "good");
  renderAll();

  checkBattleEnd();
}

async function applyImmediate(card, context = {}) {
  if (card.discardCost && !await discardHandForCardCost(card)) return false;

  if (card.evade) {
    state.player.evade = true;
    playStatusVfx("evade");
    addLog("你的身影隐入鸦羽。", "good");
  }
  if (card.parry) {
    state.player.parry = true;
    playStatusVfx("parry");
    addLog("你开始倾听武器撕开空气的声音。", "good");
  }
  if (card.focus) {
    state.player.focus += card.focus;
    playStatusVfx("focus");
    addLog(`你仔细观察甲胄罅隙：下次攻击 +${formatPercent(card.focus)}。`, "good");
  }
  if (card.feint) {
    await applyFeint(card);
  }
  if (card.drawIfPreviousAttack) {
    const previousCard = CARD_LIBRARY[context.previousCardId];
    if (isAttackCard(previousCard)) {
      drawCards(card.drawIfPreviousAttack);
      playStatusVfx("draw");
      addLog(`你顺着上一击收势，抽取 ${card.drawIfPreviousAttack} 张牌。`, "good");
    } else {
      addLog("上一张并非暴力牌，收势没有抽牌。", "damage");
    }
  }
  if (card.scry) {
    await resolveScry(card);
  }
  if (card.draw) {
    drawCards(card.draw);
    playStatusVfx("draw");
    addLog(`你调整呼吸，抽取 ${card.draw} 张牌。`, "good");
  }
  return true;
}

async function applyFeint(card) {
  const hasTarget = state.hand.some((cardId, index) => isAttackCard(getBattleCard(cardId)) && getEffectiveHandCardCost(index) > 0);
  if (!hasTarget) {
    addLog("没有可被佯攻牵动的暴力牌。", "damage");
    return false;
  }

  const index = await beginHandChoice("选择一张暴力牌：消耗刻度 -1", (candidate, handIndex) =>
    isAttackCard(candidate) && getEffectiveHandCardCost(handIndex) > 0
  );
  if (index === null) return false;

  state.handCostDeltas[index] = getHandCardCostDelta(index) - card.feint;
  playStatusVfx("focus");
  addLog(`你以佯攻牵动节奏，「${getBattleCard(state.hand[index]).name}」消耗刻度 -${card.feint}。`, "good");
  return true;
}

async function discardHandForCardCost(card) {
  if (!card.discardCost) return true;
  if (state.hand.length < card.discardCost) {
    addLog(`「${card.name}」需要弃牌，但你已无牌可弃，效果失败。`, "damage");
    return false;
  }

  for (let i = 0; i < card.discardCost; i++) {
    const index = await beginHandChoice(`选择 ${card.discardCost - i} 张牌弃掉`, () => true);
    if (index === null) return false;
    const discardedId = state.hand.splice(index, 1)[0];
    state.handCostDeltas.splice(index, 1);
    state.discard.push(discardedId);
    addLog(`你弃掉「${getBattleCard(discardedId).name}」作为代价。`, "good");
  }
  return true;
}

function takeDeckTopCards(amount) {
  const cards = [];
  for (let i = 0; i < amount; i++) {
    if (!state.deck.length) {
      if (!state.discard.length) break;
      state.deck = shuffled(state.discard);
      state.discard = [];
      addLog("弃牌重归命运之手。", "good");
    }
    cards.push(state.deck.pop());
  }
  return cards;
}

function putCardsBackOnDeck(cards) {
  for (let i = cards.length - 1; i >= 0; i--) {
    state.deck.push(cards[i]);
  }
}

async function resolveScry(card) {
  const seenCards = takeDeckTopCards(card.scry);
  if (!seenCards.length) {
    addLog("牌堆与弃牌堆皆空，预读无牌可取。", "damage");
    return false;
  }

  const index = await beginDeckChoice(`预读牌堆顶 ${seenCards.length} 张：选择 1 张加入手牌`, seenCards);
  if (index === null) {
    putCardsBackOnDeck(seenCards);
    return false;
  }

  const chosenId = seenCards[index];
  const remaining = seenCards.filter((_, cardIndex) => cardIndex !== index);
  putCardsBackOnDeck(remaining);
  state.hand.push(chosenId);
  state.handCostDeltas.push(0);
  playStatusVfx("draw");
  addLog(`你预读命运，取走「${getBattleCard(chosenId).name}」。`, "good");
  return true;
}

function consumeCardDamage(card, options = {}) {
  let damage = card.damage;
  if (isAttackCard(card)) damage += getCombatModifiers().attackBonus ?? 0;
  if (isAttackCard(card) && state.player.focus) {
    damage = Math.ceil(damage * (1 + state.player.focus));
    state.player.focus = 0;
    addLog("罅隙被命中，攻击伤害提高。", "good");
  }
  if (isAttackCard(card) && state.insightWindows.has(state.node)) {
    damage *= 2;
    addLog("灵视标出的破绽在此刻张开：攻击伤害翻倍。", "good");
  }
  if (options.clash && isAttackCard(card) && getCombatModifiers().doubleClashDamage) {
    damage *= 2;
    addLog("双手剑吃住碰撞，拼刀伤害翻倍。", "good");
  }
  return options.target && options.target !== state.enemy ? damage : knowledgeDamage(damage);
}

function applyCardBlock(card, target = state.player) {
  const block = card.block + (getCombatModifiers().blockBonus ?? 0);
  target.block += block;
  if (target.supportBuildsTrust && target.stance === "neutral") target.stance = "friendly";
  playStatusVfx("guard", target);
  addLog(`${target.name}获得 ${block} 点格挡值。`, "good");
}

function resolveCard(card, options = {}) {
  const target = options.target || defaultCardTarget(card);
  if (!BattleField.present(target)) {
    addLog(card.name + "的目标已离场。");
    return;
  }
  if (card.block && !options.skipBlock) {
    applyCardBlock(card, target);
  }
  if (card.damage && !options.skipDamage) {
    const damage = consumeCardDamage(card, { target });
    playPlayerAttackVfx(card, target);
    if (target.hostileWhenHit) turnAgainstPlayer(target);
    else if (target.supportBuildsTrust && target.stance === "friendly") target.stance = "neutral";
    if (target === state.enemy) {
      damageEnemy(damage, true, { fromCard: true, knowledgeApplied: true });
    } else damageParticipant(target, damage, card.name);
  }
  if (card.spreadDamage && isGroupBattle()) {
    let damagePerTarget = card.spreadDamage;
    if (state.player.focus) {
      damagePerTarget = Math.ceil(damagePerTarget * (1 + state.player.focus));
      state.player.focus = 0;
      addLog("罅隙被命中，横扫伤害提高。", "good");
    }
    if (state.insightWindows.has(state.node)) damagePerTarget *= 2;
    playPlayerAttackVfx(card, target);
    damageEnemySpread(card.spreadTargets, damagePerTarget);
  }
  if (isAttackCard(card) && options.effectiveCost === 1 && getCombatModifiers().bleedOnFastAttack && target.hp > 0) {
    target.bleedTicks += 1;
    playStatusVfx("bleed", target);
    addLog("匕首划开浅伤：附加 1 层流血。", "damage");
  }
  if (card.bleed && target.hp > 0) {
    target.bleedTicks += card.bleed;
    playStatusVfx("bleed", target);
    addLog(`刻血嵌入铁甲，将持续 ${card.bleed} 个节点。`, "damage");
  }
  if (card.delay && target.hp > 0) {
    target.intents.forEach((entry) => entry.countdown += card.delay);
    playStatusVfx("delay", target);
    addLog(`${target.name}的意图队列被撕开，整体延后 ${card.delay} 个节点。`, "good");
  }
  if (card.heal) {
    const healed = Math.min(card.heal, target.maxHp - target.hp);
    target.hp += healed;
    if (healed && target.supportBuildsTrust && target.stance === "neutral") target.stance = "friendly";
    playStatusVfx("heal", target);
    addLog(`残露缝合${target.name}的伤口，恢复 ${healed} 点生命。`, "good");
    pulseTone(260, .14, .02);
  }
  if (card.draw) {
    drawCards(card.draw);
    playStatusVfx("draw");
    addLog(`你调整呼吸，抽取 ${card.draw} 张牌。`, "good");
  }
}

function damageParticipant(target, amount, sourceName) {
  const dealt = BattleField.hit(target, amount);
  addLog(sourceName + "命中" + target.name + "，造成 " + dealt + " 点伤害。", dealt ? "damage" : "good");
  if (target.hp === 0) {
    target.intents.length = 0;
    accountForDeparture(target);
  }
}

async function advanceNode(resolvingCard = null, cardTarget = null, itemEffect = null) {
  state.node++;
  if (state.innateCooldown > 0) state.innateCooldown--;
  ensureInsightWindowsThrough(state.node + 8);
  const result = { clashed: false, preResolvedBlock: false };
  if (state.player.refillCooldown > 0) state.player.refillCooldown--;
  const wasBroken = isEnemyBroken();
  const joined = BattleField.tick(state.actors, state.node);
  for (const actor of joined) addLog(actor.name + "进入现场。");
  // Items land on their paid tick, before attacks due on that same tick.
  if (itemEffect) itemEffect();
  pulseTone(75 + Math.max(0, 4 - getLeadEnemyCountdown()) * 18, .07, .018);

  if (state.enemy.bleedTicks > 0) {
    state.enemy.bleedTicks--;
    playStatusVfx("bleed");
    damageEnemy(6, false);
    addLog(`刻血随时间撕裂伤口：${knowledgeDamage(6)} 点伤害。`, "damage");
    if (checkBattleEnd()) return result;
  }

  renderVitals();
  renderUnitMarkers();
  renderTimeline();

  // Resolve every due actor on this tick. A block or a clash spends the card effect once.
  for (const actor of state.actors.slice(1)) {
    if (!BattleField.present(actor) || joined.includes(actor)) continue;
    const primary = actor === state.enemy;
    if (!primary && actor.bleedTicks > 0) {
      actor.bleedTicks--;
      damageParticipant(actor, 6, "刻血");
      if (!BattleField.present(actor)) continue;
    }
    if (primary && wasBroken) {
      if (actor.breakRemaining === 0) {
        actor.poise = getEnemyMaxPoise();
        showBanner("压迫回归");
        addLog(actor.name + "重新稳住攻势，韧性恢复。", "damage");
      }
      continue;
    }
    const entry = actor.intents[0];
    if (!entry) continue;
    const intent = primary ? getBattleIntents()[entry.intentIndex] : entry;
    const damage = primary ? getIntentDamage(intent) : intent.damage || 0;
    if (primary && damage && entry.countdown === 1) battleStage?.telegraph(intent.groupAction);
    if (entry.countdown > 0) continue;
    if (intent.action === "flee") {
      actor.departed = true;
      actor.intents.length = 0;
      addLog(actor.name + "逃离了战场。", "good");
      accountForDeparture(actor);
      continue;
    }
    if (primary && damage) battleStage?.telegraph(intent.groupAction);
    await wait(ENEMY_TELL_MS);
    if (!state.active) return result;
    if (!result.preResolvedBlock && resolvingCard?.block && damage && cardTarget?.id === actor.targetId && BattleField.present(cardTarget)) {
      applyCardBlock(resolvingCard, cardTarget);
      result.preResolvedBlock = true;
    }
    const clashed = resolveActorAttack(actor, intent, damage, result.clashed ? null : resolvingCard, cardTarget);
    result.clashed ||= clashed;
    actor.intents.shift();
    if (primary && !actor.pacified) ensureEnemyIntentQueue();
    renderAll();
    if (checkBattleEnd()) return result;
    await wait(ENEMY_STRIKE_MS);
    battleStage?.settle();
  }
  return result;
}

function resolveActorAttack(actor, intent, damage, resolvingCard, cardTarget) {
  const primary = actor === state.enemy;
  if (primary && isGroupBattle() && intent.groupAction === "surge") {
    const bands = window.GroupCombat.advanceFrontline(actor.group);
    battleStage?.updateFormation();
    showBanner("涌动 · 阵线前压");
    playStatusVfx("delay");
    addLog(`粪怪群整体前进一步：贴身 ${bands[0]} / 近距 ${bands[1]} / 远距 ${bands[2]}。`, "damage");
    return false;
  }
  if (primary && isGroupBattle() && !damage) {
    showBanner(`${intent.name}落空`);
    addLog(intent.groupAction === "encircle" ? "存活粪怪不足 4 只，包围落空。" : "贴身阵线无人，扑咬落空。", "good");
    return false;
  }
  const target = actorById(actor.targetId);
  if (!BattleField.present(target)) return false;
  if (primary) showEnemyAttackPose(intent.groupAction);
  showBanner(intent.name);
  playEnemyAttackVfx(actor, target, damage);
  pulseTone(55, .26, .075);
  if (target !== state.player) {
    if (target === state.enemy) damageEnemy(damage, true, { knowledgeApplied: true });
    else damageParticipant(target, damage, intent.name);
  } else if (cardTarget === actor && isAttackCard(resolvingCard) && !resolvingCard.spreadDamage) {
    resolveClash(intent, resolvingCard, actor, damage);
    return true;
  } else if (state.player.evade) {
    state.player.evade = false;
    if (primary) resetEnemyPoise("闪避打断了连续拼刀节奏，敌人韧性恢复。");
    playStatusVfx("evade");
    addLog(intent.name + "落空。", "good");
  } else if (state.player.parry) {
    state.player.parry = false;
    if (primary) resetEnemyPoise("招架打断了连续拼刀节奏，敌人韧性恢复。");
    playStatusVfx("parry");
    addLog("完美招架！你击中了" + actor.name + "。", "good");
    if (primary) damageEnemy(13);
    else damageParticipant(actor, 13, "招架");
  } else {
    if (primary && resolvingCard?.block && cardTarget === target) resetEnemyPoise("格挡打断了连续拼刀节奏，敌人韧性恢复。");
    damagePlayer(damage, intent.name, { preserveBreakProgress: !primary });
  }
  return false;
}

function resolveClash(intent, card, attacker = state.enemy, enemyDamage = getIntentDamage(intent)) {
  const playerDamage = consumeCardDamage(card, { clash: true, target: attacker });
  const remainder = playerDamage - enemyDamage;
  showBanner("拼刀", "clash");
  playStatusVfx("clash");
  if (attacker === state.enemy) registerClashStagger();
  shakeScreen();
  pulseTone(175, .16, .05);

  if (remainder > 0) {
    addLog(`拼刀！「${card.name}」压过${intent.name}，余势 ${remainder} 点。`, "good");
    if (attacker === state.enemy) damageEnemy(remainder, true, { fromCard: true, knowledgeApplied: true });
    else damageParticipant(attacker, remainder, card.name);
    if (card.returnOnClashWin) returnPlayedCardToHand(card);
  } else if (remainder < 0) {
    const incoming = Math.abs(remainder);
    addLog(`拼刀！${intent.name}压过「${card.name}」，残伤 ${incoming} 点。`, "damage");
    damagePlayer(incoming, `${intent.name}余势`, { preserveBreakProgress: true });
  } else {
    addLog(`拼刀！「${card.name}」与${intent.name}互相弹开。`, "good");
    pulseTone(110, .12, .035);
  }
}

function returnPlayedCardToHand(card) {
  const discardIndex = state.discard.indexOf(card.instance);
  if (discardIndex < 0) return;
  const instance = state.discard.splice(discardIndex, 1)[0];
  state.hand.push(instance);
  state.handCostDeltas.push(0);
  playStatusVfx("draw");
  addLog(`「${card.name}」乘胜追回手牌。`, "good");
}

function registerClashStagger() {
  if (isEnemyBroken() || isGroupBattle()) return;
  state.enemy.poise = Math.max(0, state.enemy.poise - 1);
  addLog(`拼刀撼动守卫：韧性降至 ${state.enemy.poise}/${getEnemyMaxPoise()}。`, "good");
  if (state.enemy.poise <= 0) enterEnemyBreak();
}

function registerPreemptiveDamage(amount) {
  if (isGroupBattle()) return false;
  const entry = getLeadEnemyEntry();
  if (!entry || isEnemyBroken() || entry.countdown <= 0 || state.enemy.hp <= 0) return false;
  const intent = getBattleIntents()[entry.intentIndex];
  const contribution = getInterruptContribution(amount);
  if (contribution <= 0) return false;
  entry.interruptDamage = (entry.interruptDamage ?? 0) + contribution;
  if (entry.interruptDamage < intent.damage) return false;

  state.enemy.intents.shift();
  ensureEnemyIntentQueue();
  showBanner("攻击打断", "interrupt");
  playStatusVfx("interrupt");
  shakeScreen();
  pulseTone(230, .18, .055);
  addLog(`抢攻累计 ${entry.interruptDamage} 点打断值，「${intent.name}」被打断！`, "good");
  return true;
}

function commitGroupDamage(result, dramatic = true, fromCard = false) {
  state.enemy.hp = window.GroupCombat.getGroupCurrentHP(state.enemy.group);
  if (result.dealt > 0) spawnDamageNumber("enemy", result.dealt);
  battleStage?.hit(result.hit);
  battleStage?.kill(result.killed);
  if (fromCard && Number.isInteger(state.cardKillCount)) state.cardKillCount += result.killed.length;
  if (dramatic && result.dealt > 0) {
    addLog(`${activeBattle.config.displayName}受到 ${result.dealt} 点伤害。`, "damage");
    hitEffect("enemy");
    pulseTone(95, .1, .04);
  }
  if (result.killed.length) {
    showBanner(`击杀 ${result.killed.length} 只 · 存活 ${window.GroupCombat.getAliveCount(state.enemy.group)}`);
    addLog(`${result.killed.length} 只粪怪倒下，包围威胁现为 ${window.GroupCombat.getGroupEventDamage(state.enemy.group, "encircle")} 点；贴身扑咬 ${window.GroupCombat.getGroupEventDamage(state.enemy.group, "bite")} 点。`, "good");
  }
  renderVitals();
  renderUnitMarkers();
  renderTimeline();
  return result;
}

function damageEnemySpread(targetCount, damagePerTarget) {
  const result = window.GroupCombat.applySpreadDamage(state.enemy.group, targetCount, knowledgeDamage(damagePerTarget));
  return commitGroupDamage(result, true, true);
}

function damageEnemy(amount, dramatic = true, options = {}) {
  if (!options.knowledgeApplied) amount = knowledgeDamage(amount);
  if (isGroupBattle()) {
    const result = window.GroupCombat.applySequentialDamage(state.enemy.group, amount);
    return commitGroupDamage(result, dramatic, Boolean(options.fromCard));
  }
  amount = BattleField.hit(state.enemy, amount);
  battleStage?.hit([0]);
  if (state.enemy.hp <= 0) battleStage?.kill([0]);
  spawnDamageNumber("enemy", amount);
  if (dramatic) {
    addLog(`${activeBattle.config.displayName}受到 ${amount} 点伤害。`, "damage");
    hitEffect("enemy");
    pulseTone(95, .1, .04);
  }
  registerPreemptiveDamage(amount);
  renderVitals();
}

function triggerGroupCollapse() {
  state.enemy.intents.forEach((entry) => { entry.countdown += 3; });
  state.player.refillCooldown = 0;
  window.GroupCombat.retreatFrontline(state.enemy.group);
  battleStage?.updateFormation();
  battleStage?.collapse();
  showBanner("群体崩溃", "break");
  playStatusVfx("break");
  addLog("三只粪怪接连倒下：阵线后退，敌方事件延后 3 时刻，补牌冷却刷新。", "good");
  renderAll();
}

function damagePlayer(amount, sourceName, options = {}) {
  let incoming = amount;
  const absorbed = Math.min(incoming, state.player.block);
  state.player.block -= absorbed;
  incoming -= absorbed;
  if (absorbed) addLog(`护甲吸收了 ${absorbed} 点伤害。`, "good");
  if (incoming > 0) {
    if (!options.preserveBreakProgress) {
      resetEnemyPoise("被敌人命中，敌人韧性恢复。");
    }
    state.player.hp -= incoming;
    spawnDamageNumber("player", incoming);
    addLog(`${sourceName}命中：受到 ${incoming} 点伤害。`, "damage");
    hitEffect("player");
  } else {
    addLog(`${sourceName}被灰钢完全挡下。`, "good");
    playStatusVfx("guard");
    pulseTone(110, .12, .035);
  }
}

function hitEffect(target) {
  const flash = target === "player" ? els.damageFlash : els.enemyFlash;
  flash.classList.remove("hit");
  void flash.offsetWidth;
  flash.classList.add("hit");
  spawnVfx("vfx-impact", target === "player" ? getPlayerImpactPoint() : getEnemyImpactPoint(), {
    size: target === "player" ? 170 : 146,
    tone: target === "player" ? "#d75155" : "#ebd9bf",
  });
  shakeScreen();
}

function shakeScreen() {
  els.game.classList.remove("shake");
  void els.game.offsetWidth;
  els.game.classList.add("shake");
  setTimeout(() => els.game.classList.remove("shake"), 360);
}

function checkBattleEnd() {
  if (!state.active) return true;
  if (state.enemy.hp <= 0 && !BattleField.hostiles(state.actors).length) {
    finishBattle(true);
    return true;
  }
  if (state.player.hp <= 0) {
    finishBattle(false);
    return true;
  }
  return false;
}

function finishBattle(outcome) {
  if (!state.active) return;
  if (outcome === "Escape" && (processingActions || BattleField.hostiles(state.actors).length)) return;
  const result = outcome === true ? "Win" : outcome === false ? "Lose" : outcome;
  const won = result === "Win";
  state.active = false;
  cancelChoice();
  actionQueue.length = 0;
  lastBattleWon = won;
  pendingBattleResult = { result, playerHp: Math.max(0, state.player.hp), cardFatigue: Object.fromEntries(activeBattle.cardInstances.filter((card) => !card.temporary).map((card) => [card.instanceId, card.fatigue])) };
  pendingBattleResult.itemsUsed = { ...activeBattle.itemsUsed };
  if (activeBattle.encounter.participants) {
    pendingBattleResult.scene = {
      node: state.node,
      opponent: { hp: Math.max(0, state.enemy.hp), stance: state.enemy.stance, targetId: state.enemy.targetId,
        pacified: Boolean(state.enemy.pacified), intents: structuredClone(state.enemy.intents) },
      participants: structuredClone(state.actors.slice(2)),
    };
  }
  els.game.classList.toggle("enemy-dead", won);
  if (won) {
    runState.battlesWon++;
    runState.playerHp = Math.max(1, state.player.hp);
    els.endEyebrow.textContent = "战斗胜利";
    els.endTitle.textContent = `${activeBattle.config.displayName}倒下了`;
    els.endCopy.textContent = "伤势会原样带回世界。是否长休，由你决定。";
    els.restartButton.innerHTML = `回到地图 <span>↗</span>`;
  } else if (result === "Lose") {
    runState.playerHp = 0;
    els.endEyebrow.textContent = "你已死去";
    els.endTitle.textContent = "血肉留在了这里";
    els.endCopy.textContent = "本阶段将失败交回世界处理；未来可以在这里接入“失败但剧情继续”。";
    els.restartButton.innerHTML = `承认死亡 <span>↻</span>`;
  } else {
    runState.playerHp = Math.max(1, state.player.hp);
    els.endEyebrow.textContent = "脱离战斗";
    els.endTitle.textContent = "你逃回了雾里";
    els.endCopy.textContent = "你离开了现场，伤势与消耗将带回世界。";
    els.restartButton.innerHTML = `回到地图 <span>↗</span>`;
  }
  els.resultNodes.textContent = state.node;
  els.resultCards.textContent = state.cardsPlayed;
  renderAll();
  setTimeout(() => els.endOverlay.classList.add("visible"), result === "Escape" ? 120 : 700);
}

function isMapActive() {
  return !els.mapScreen.classList.contains("hidden");
}

async function startGame() {
  els.introOverlay.classList.remove("visible");
  els.startButton.blur();
  if (await window.WorldGame?.startNewRun() === false) return;
  pulseTone(90, .18, .04);
}

async function beginWorldBattle(enemyId, options = {}) {
  if (pendingBattleResolve || battleStartPending) throw new Error("A battle is already active.");
  battleStartPending = true;
  try {
    const config = await window.BattleData.getCombatant(enemyId);
    if (!config.combatEnabled) throw new Error(`战斗角色 ${enemyId} 当前未启用战斗。`);
    activeBattle = {
      enemyId, config, locationLabel: options.locationLabel || "遭遇战",
      encounter: structuredClone(options.encounter || {}),
      items: { freshFlesh: options.items?.freshFlesh || 0 },
      itemsUsed: {},
      playerHp: options.playerHp ?? PLAYER_MAX_HP,
      playerMaxHp: options.playerMaxHp ?? PLAYER_MAX_HP,
      cardInstances: options.cardInstances ? window.CardInstances.copyDeck(options.cardInstances, CARD_LIBRARY) : null,
      openingDelay: Math.max(0, Math.floor(options.openingDelay || 0)),
      openingDamage: Number.isFinite(options.openingDamage) ? Math.max(0, Math.floor(options.openingDamage)) : 0,
      damageMultiplier: Number.isFinite(options.damageMultiplier) && options.damageMultiplier >= 1 ? options.damageMultiplier : 1,
    };
    pendingBattleResult = null;
    els.mapScreen.classList.add("hidden");
    els.game.classList.remove("hidden");
    els.game.classList.add("three-stage-active");
    els.game.scrollTop = 0;
    resetState();
    try {
      const { createBattleStage } = await import("./battle-stage.js");
      battleStage = await createBattleStage(els.battleStage, config, state.enemy.group, state.actors.slice(2));
    } catch (error) {
      throw new Error("3D 战斗舞台无法初始化，请确认浏览器支持 WebGL。", { cause: error });
    }
    state.active = true;
    renderAll();
    pulseTone(90, .18, .04);
    return new Promise((resolve) => { pendingBattleResolve = resolve; });
  } catch (error) {
    if (state) state.active = false;
    battleStage?.dispose();
    battleStage = null;
    els.game.classList.add("hidden");
    els.game.classList.remove("three-stage-active", "group-battle");
    els.mapScreen.classList.remove("hidden");
    activeBattle = null;
    throw error;
  } finally {
    battleStartPending = false;
  }
}

function returnBattleResult() {
  if (!pendingBattleResolve || !pendingBattleResult) return;
  const resolve = pendingBattleResolve;
  const result = pendingBattleResult;
  pendingBattleResolve = null;
  pendingBattleResult = null;
  els.endOverlay.classList.remove("visible");
  els.game.classList.add("hidden");
  els.game.classList.remove("three-stage-active", "group-battle");
  battleStage?.dispose();
  battleStage = null;
  resolve(result);
}

window.BattleBridge = Object.freeze({
  startBattle: beginWorldBattle,
  getCardCatalog: () => CARD_LIBRARY,
  getDefaultDeck: () => [...PLAYER_DECK_RECIPE],
});
$("#cancelTarget").addEventListener("click", () => {
  state.selection = null;
  renderBattleActions();
});
els.battleStage.addEventListener("click", (event) => {
  const id = battleStage?.pickActor(event.clientX, event.clientY);
  if (id) activateUnit(actorById(id));
});
els.startButton.addEventListener("click", startGame);
els.refillButton.addEventListener("click", replenishHand);
els.innateButton.addEventListener("click", () => useInnateSkill());
els.escapeBattleButton.addEventListener("click", () => {
  finishBattle("Escape");
});
$("#battleItems").addEventListener("click", () => {
  state.itemMenu = !state.itemMenu;
  state.selection = null;
  renderBattleActions();
});
$("#battleFlesh").addEventListener("click", () => {
  const legal = state.actors.filter((actor) => BattleField.present(actor) && actor.acceptsFlesh && !actor.pacified);
  state.selection = { legal, label: "投出鲜肉", select: (id) => useBattleItem("freshFlesh", id) };
  state.itemMenu = false;
  renderBattleActions();
  $("#battleActors .eligible .unit-status, #battleActors .player-marker.eligible")?.focus();
});
els.restartButton.addEventListener("click", () => {
  els.restartButton.blur();
  returnBattleResult();
});

document.addEventListener("keydown", (event) => {
  if (isMapActive()) {
    if ((event.key === "Enter" || event.key === " ") && els.introOverlay.classList.contains("visible")) startGame();
    return;
  }
  if (event.key === "Escape" && (state.selection || state.itemMenu)) {
    state.selection = null;
    state.itemMenu = false;
    renderBattleActions();
    return;
  }
  if (event.key === " " && event.target.closest("[data-battle-actor], .battle-commands, .battle-header, #cancelTarget")) return;
  if (/^[1-9]$/.test(event.key)) playCard(Number(event.key) - 1);
  if ((event.key === "Enter" || event.key === " ") && els.introOverlay.classList.contains("visible")) startGame();
  else if (event.key === " " && !els.endOverlay.classList.contains("visible")) {
    event.preventDefault();
    replenishHand();
  }
  if (event.key.toLowerCase() === "r" && els.endOverlay.classList.contains("visible")) {
    els.restartButton.click();
  }
});
