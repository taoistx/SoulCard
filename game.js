"use strict";

const $ = (selector) => document.querySelector(selector);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cardTestFrame = window.parent !== window && new URLSearchParams(window.location.search).get("card-test") === "1";

const BATTLE_ITEMS = Object.fromEntries(Object.entries(ITEM_LIBRARY)
  .filter(([, item]) => item.battle)
  .map(([id, item]) => [id, { ...item, ...item.battle, cost: 1 }]));

// World 层只传入 enemyId；战斗模块通过 BattleData 读取并解释对应 JSON。
let activeBattle = null;
let pendingBattleResolve = null;
let pendingBattleResult = null;
let battleStartPending = false;

function getBattleIntents(actor = state?.enemy) {
  if (actor?.npcModelId) {
    return activeBattle.combatants[actor.combatantId].skills.filter((skill) => actor.skillIds.includes(skill.id));
  }
  return actor?.combatant?.skills || activeBattle?.config?.skills || [];
}

function getCombatModifiers() {
  if (activeBattle?.cardTest) return activeBattle.cardTest.modifiers;
  return window.WorldGame?.getCombatModifiers?.() || {};
}

function getBattleDeckRecipe() {
  const recipe = activeBattle.cardInstances || window.WorldGame?.getBattleDeck?.() || PLAYER_DECK_RECIPE;
  const instances = window.CardInstances.copyDeck(recipe, CARD_LIBRARY);
  activeBattle.cardInstances = instances;
  return instances;
}

function getBattleCard(reference) {
  const card = window.CardInstances.describe(reference, CARD_LIBRARY);
  const cycle = card?.repeatCost && state.painCycles?.get(card.instance);
  return cycle ? { ...card, cost: card.repeatCost, targetId: cycle.targetId } : card;
}

function knowledgeDamage(amount, actor = state.enemy) {
  const multiplier = activeBattle?.scene
    ? activeBattle.scene.damageMultiplier?.(actor?.combatant?.id) ?? 1
    : activeBattle?.damageMultiplier ?? 1;
  return window.CardInstances.damageWithKnowledge(amount, multiplier);
}

function isGroupBattle() {
  return Boolean(activeBattle?.config?.group);
}

function projectedGroupBands(actor, beforeEntry = null) {
  const bands = window.GroupCombat.getBandCounts(actor.group);
  for (const entry of actor.intents) {
    if (entry === beforeEntry) break;
    if (getBattleIntents(actor)[entry.intentIndex].groupAction === "surge") {
      bands[0] += bands[1];
      bands[1] = bands[2];
      bands[2] = 0;
    }
  }
  return bands;
}

function ticksUntilIntent(actor, entry) {
  return Math.max(0, entry.countdown) + (actor.breakRemaining || 0);
}

function getIntentDamage(intent, futureEntry = null, actor = state.enemy) {
  const multiplier = futureEntry?.damageMultiplier ?? 1;
  if (!actor?.group) {
    if (!intent.damage) return 0;
    const doom = actor?.doom ?? 0;
    const bonus = (actor?.agitationBonus ?? 0) + (actor?.bloated && actor.tolerance > 0 ? 2 : 0);
    return BattleField.roundDamage((intent.damage + doom + bonus) * multiplier);
  }
  const bands = futureEntry ? projectedGroupBands(actor, futureEntry) : window.GroupCombat.getBandCounts(actor.group);
  return BattleField.roundDamage(window.GroupCombat.getGroupEventDamage(actor.group, intent.groupAction, bands) * multiplier);
}

function canClashWith(intent, damage) {
  return damage > 0 && intent.effect !== "suppress" && intent.effect !== "parasite" && intent.effect !== "feedOnPain";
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
const TIMELINE_PREVIEW_TICKS = 12;
// 默认敌方平衡点
const DEFAULT_ENEMY_POISE = 3;
// 敌方意图中断持续时间
const ENEMY_BREAK_DURATION = 5;
// 补充手牌冷却时间
const REFILL_COOLDOWN = 6;
const MIN_REFILL_COOLDOWN = 1;
// 起手和补牌的张数与手牌容量分别计算
const STARTING_HAND_SIZE = 5;
const REFILL_TARGET_HAND_SIZE = 5;
const MAX_HAND_SIZE = 10;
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
  { cardId: "endure", count: 1 },
  { cardId: "persist", count: 1 },
  { cardId: "willpower", count: 1 },
];

const PLAYER_DECK_RECIPE = buildDeckRecipe(window.PLAYER_DECK_CONFIG || DEFAULT_PLAYER_DECK_CONFIG);

function buildDeckRecipe(deckConfig) {
  if (!Array.isArray(deckConfig)) {
    console.warn("玩家卡组配置必须是数组，已使用默认卡组。");
    return expandDeckConfig(DEFAULT_PLAYER_DECK_CONFIG, CARD_LIBRARY);
  }

  const deckRecipe = expandDeckConfig(deckConfig, CARD_LIBRARY);
  if (!deckRecipe.length && deckConfig !== DEFAULT_PLAYER_DECK_CONFIG) {
    console.warn("玩家卡组配置为空，已使用默认卡组。");
    return expandDeckConfig(DEFAULT_PLAYER_DECK_CONFIG, CARD_LIBRARY);
  }

  return deckRecipe;
}

const els = {
  game: $("#game"), hand: $("#hand"), timeline: $("#timeline"),
  battleStage: $("#battleStage"),
  timelineHint: $("#timelineHint"), timelineTooltip: $("#timelineTooltip"),
  combatLog: $("#combatLog"), deckCount: $("#deckCount"), handCount: $("#handCount"),
  discardCount: $("#discardCount"), exhaustedCount: $("#exhaustedCount"), actionBanner: $("#actionBanner"), damageFlash: $("#damageFlash"),
  introOverlay: $("#introOverlay"), endOverlay: $("#endOverlay"),
  endEyebrow: $("#endEyebrow"), endTitle: $("#endTitle"), endCopy: $("#endCopy"),
  resultNodes: $("#resultNodes"), resultCards: $("#resultCards"), startButton: $("#startButton"),
  restartButton: $("#restartButton"), enemyPose: $("#enemyPose"), enemyTarget: $("#enemyTarget"),
  playerDropZone: $("#playerDropZone"), dragHint: $("#dragHint"), refillButton: $("#refillButton"),
  vfxLayer: $("#vfxLayer"), mapScreen: $("#mapScreen"), mapHint: $("#mapHint"),
  escapeBattleButton: $("#escapeBattleButton"),
  battleSkills: $("#battleSkills"),
};

const PLAYER_MAX_HP = 60;

// JSON 尚未载入或当前位于 World 时，仅保留可安全拒绝输入的空闲状态。
let state = { active: false, choice: null };
let audioContext;
let dragState = null;
let itemDrag = null;
let suppressItemClick = false;
let enemyPoseTimer = null;
let battleStage = null;
const intentCards = new WeakMap();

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

function showEnemyAttackPose(action, hitNumber) {
  if (battleStage) { battleStage.strike(action, hitNumber); return; }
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

function battleRandom() {
  if (!activeBattle?.cardTest) return Math.random();
  activeBattle.testRandomState = (Math.imul(activeBattle.testRandomState ?? 1, 1664525) + 1013904223) >>> 0;
  return activeBattle.testRandomState / 4294967296;
}

function shuffled(items, random = battleRandom) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// 敌方意图每次随机抽取数量
const ENEMY_INTENT_ROLL_SIZE = 3;

function feedAmount(actor) {
  const limit = actor.doomLimit ?? actor.combatant?.stats?.doomLimit ?? 0;
  return Math.min(state.player.pain, Math.max(0, limit - (actor.doom ?? 0)));
}

function enemySkillAvailable(actor, skill) {
  if (skill.effect === "feedOnPain") return feedAmount(actor) > 0;
  return skill.effect !== "regurgitate" || (actor.doom ?? 0) >= skill.minDoom;
}

function rollEnemyIntents(actor) {
  const rolled = [];
  const skills = getBattleIntents(actor);
  const intents = skills.flatMap((skill, index) =>
    skill.effect !== "parasite" && skill.effect !== "feedOnPain" && enemySkillAvailable(actor, skill) ? [index] : []);
  const feed = skills.findIndex((skill) => skill.effect === "feedOnPain" && enemySkillAvailable(actor, skill));
  const preferFeed = !actor.intents.length && feed >= 0;
  const count = ENEMY_INTENT_ROLL_SIZE - Number(preferFeed);
  for (let i = 0; i < count && intents.length; i++) {
    rolled.push(intents[Math.floor(battleRandom() * intents.length)]);
  }
  const actions = shuffled(rolled);
  if (preferFeed) actions.unshift(feed);
  return actions;
}

function enqueueEnemyIntent(actor, intentIndex, countdown, skill) {
  const hits = skill.groupAction === "encircle" ? projectedGroupBands(actor)[0]
    : skill.effect === "doubleClaw" ? 2 : 1;
  const combo = hits > 1 ? {} : null;
  for (let i = 0; i < hits; i++) {
    const entry = { intentIndex, countdown: countdown + i, interruptDamage: 0 };
    if (combo) {
      entry.combo = combo;
      entry.hitNumber = i + 1;
    }
    actor.intents.push(entry);
  }
}

function appendEnemyIntents(actor, encounter = {}) {
  const { intents, suppression } = actor;
  let countdown = intents.at(-1)?.countdown ?? 0;
  const battleIntents = getBattleIntents(actor);
  if (suppression) {
    const intentIndex = battleIntents.findIndex((skill) => skill.effect === "parasite");
    intents.push({ intentIndex, countdown: countdown + battleIntents[intentIndex].windup, interruptDamage: 0 });
    return;
  }
  const cycle = encounter.attackCycle;
  if (cycle) {
    const intentIndex = battleIntents.findIndex((skill) => skill.id === cycle.skillId);
    if (intentIndex < 0) throw new Error("遭遇引用了未知攻击");
    const skill = battleIntents[intentIndex];
    if (enemySkillAvailable(actor, skill) &&
        (!actor.group || GroupCombat.canUseGroupAction(skill.groupAction, projectedGroupBands(actor)))) {
      enqueueEnemyIntent(actor, intentIndex, countdown + cycle.interval, skill);
      return;
    }
  }
  if (actor.group) {
    const bands = projectedGroupBands(actor);
    const eligible = battleIntents.map((skill, index) => ({ skill, index })).filter(({ skill }) =>
      window.GroupCombat.canUseGroupAction(skill.groupAction, bands));
    if (!eligible.length) throw new Error("存活怪群没有可用行动");
    const { skill, index } = eligible[Math.floor(battleRandom() * eligible.length)];
    enqueueEnemyIntent(actor, index, countdown + skill.windup, skill);
    return;
  }
  for (const intentIndex of rollEnemyIntents(actor)) {
    const skill = battleIntents[intentIndex];
    enqueueEnemyIntent(actor, intentIndex, countdown + skill.windup, skill);
    countdown = intents.at(-1).countdown;
  }
}

function buildEnemyIntentQueue(actor, encounter) {
  const opening = encounter.openingIntent;
  if (opening) {
    const skills = getBattleIntents(actor);
    const intentIndex = skills.findIndex((skill) => skill.id === opening.skillId);
    if (intentIndex < 0) throw new Error("遭遇引用了未知首发技能");
    const skill = skills[intentIndex];
    if (!enemySkillAvailable(actor, skill) && !(activeBattle.cardTest && skill.effect === "feedOnPain")) {
      appendEnemyIntents(actor, encounter);
      return;
    }
    if (actor.group && !window.GroupCombat.canUseGroupAction(
      skill.groupAction, window.GroupCombat.getBandCounts(actor.group)
    )) {
      for (let i = 0; i < ENEMY_INTENT_QUEUE_SIZE; i++) appendEnemyIntents(actor, encounter);
      return;
    }
    enqueueEnemyIntent(actor, intentIndex, opening.windup ?? skill.windup, skill);
    appendEnemyIntents(actor, encounter);
    if (activeBattle?.cardTest && actor.group) appendEnemyIntents(actor, encounter);
  } else if (actor.group || encounter.attackCycle) {
    for (let i = 0; i < ENEMY_INTENT_QUEUE_SIZE; i++) appendEnemyIntents(actor, encounter);
  } else {
    appendEnemyIntents(actor, encounter);
  }
}

function ensureEnemyIntentQueue(actor = state.enemy) {
  const encounter = actor === state.enemy ? activeBattle.encounter : undefined;
  // 上一招可能刚给玩家造成疼痛。优先插入摄食，保留连击和后续行动的间隔。
  const next = actor.intents[0];
  if (next && !encounter?.attackCycle && !(next.hitNumber > 1) && feedAmount(actor) > 0) {
    const skills = getBattleIntents(actor);
    const feed = skills.findIndex((skill) => skill.effect === "feedOnPain");
    if (feed >= 0 && next.intentIndex !== feed) {
      const { windup } = skills[feed];
      for (const entry of actor.intents) entry.countdown += windup;
      actor.intents.unshift({ intentIndex: feed, countdown: windup, interruptDamage: 0 });
    }
  }
  while (actor.intents.length < ENEMY_INTENT_QUEUE_SIZE) {
    const count = actor.intents.length;
    appendEnemyIntents(actor, encounter);
    if (actor.intents.length === count) break;
  }
}

function cancelInvalidGroupIntents(actor, frontCleared = false) {
  if (!actor?.group) return false;
  const bands = window.GroupCombat.getBandCounts(actor.group);
  const lead = actor.intents[0];
  let removed = false;
  let interrupted = false;
  let trimmed = 0;
  for (let index = 0; index < actor.intents.length;) {
    const entry = actor.intents[index];
    const action = intentOf(actor, entry).groupAction;
    if ((action === "encircle" && frontCleared) || !GroupCombat.canUseGroupAction(action, bands)) {
      actor.intents.splice(index, 1);
      if (entry === lead) interrupted = true;
      removed = true;
      continue;
    }
    // 击次从首击算起，已结算的攻击也占用名额。前排减员只撤掉末尾的击次。
    if (action === "encircle" && entry.hitNumber > bands[0]) {
      actor.intents.splice(index, 1);
      trimmed++;
      continue;
    }
    if (action === "surge") {
      frontCleared = false;
      bands[0] += bands[1];
      bands[1] = bands[2];
      bands[2] = 0;
    }
    index++;
  }
  if (!removed && !trimmed) return false;
  if (trimmed) addLog(`前排减员，协群掠击取消末尾 ${trimmed} 击。`, "good");
  if (actor.intents[0] !== lead) battleStage?.settle();
  if (interrupted) {
    const action = intentOf(actor, lead).groupAction;
    shatterIntentCard(lead);
    showBanner(action === "encircle" ? "协群掠击被打断" : action === "bite" ? "扑咬取消" : "涌动取消", "interrupt");
    addLog(action === "encircle" ? "前排掠食虫不足 4 只，协群掠击被打断。" :
      action === "bite" ? "贴身阵线无人，扑咬取消。" : "后排已经无人，涌动取消。", "good");
    applyDisintegration(actor);
  } else if (removed) {
    addLog("阵线改变，无效的后续群体行动已取消。", "good");
  }
  if (window.GroupCombat.getAliveCount(actor.group)) ensureEnemyIntentQueue(actor);
  return true;
}

function getLeadEnemyEntry(actor = state.enemy) {
  return actor?.intents[0];
}

function getLeadEnemyCountdown(actor = state.enemy) {
  if (isActorBroken(actor)) return Infinity;
  return getLeadEnemyEntry(actor)?.countdown ?? Infinity;
}

function getEnemyEntryAt(countdown, actor = state.enemy) {
  if (isActorBroken(actor)) return null;
  return actor?.intents.find((entry) => entry.countdown === countdown);
}

function isActorBroken(actor) {
  return actor?.breakRemaining > 0;
}

function isEnemyBroken() {
  return activeBattle?.scene
    ? state.actors.some((actor) => BattleField.present(actor) && isActorBroken(actor))
    : isActorBroken(state?.enemy);
}

function isTimelineStatic() {
  return state.actionTimelineStatic ?? !state.actors.some((actor) => BattleField.present(actor) && actor.intents.length > 0);
}

function getEnemyMaxPoise(actor = state.enemy) {
  return actor?.combatant?.stats?.poise ?? DEFAULT_ENEMY_POISE;
}

function planCardPlay(card, costDelta = 0, innate = false) {
  const player = state.player;
  const timelineStatic = isTimelineStatic();
  const attack = isAttackCard(card);
  const modifiers = getCombatModifiers();
  const rage = attack && player.rage;
  const weaponCost = attack ? (modifiers.attackCost ?? 0) : 0;
  const baseCost = card.removeOnPlay ? 1 : card.cost + costDelta + weaponCost;
  let cost = Math.max(0, (innate ? 0 : baseCost) + (rage ? 1 : 0));
  if (!innate && !modifiers.steady) cost += modifiers.cumbersome || 0;
  let recovery = card.recovery || 0;
  if (attack && player.bruteSurvival) {
    recovery += Math.max(0, cost - 1);
    cost = 1;
  }
  if (attack) recovery = Math.max(0, recovery - (modifiers.recoveryReduction || 0));
  const adrenaline = player.adrenaline?.until > state.node;
  if (adrenaline) cost = Math.max(0, cost - 1);
  if (card.freeAfterClash && state.freeClashOnNextAction) cost = 0;
  cost = !innate && isEnemyBroken() ? Math.min(cost, 1) : cost + suppressionCost(player);
  if (!innate) cost += card.fatigue ?? 0;
  if (innate || timelineStatic) cost = recovery = 0;
  return { cost, recovery, timelineStatic, innate, adrenaline, rage, swordBonus: attack && player.wayOfSword ? recovery * 5 : 0,
    chargeStacks: !innate && card.school === CARD_SCHOOL.VIOLENCE ? player.charge || 0 : 0,
    debuffMultiplier: attack && player.hatred ? 2 : 1 };
}

function getEffectiveCardCost(card, costDelta = 0) {
  return planCardPlay(card, costDelta).cost;
}

function getHandCardCostDelta(handIndex) {
  return state.handCostDeltas?.[handIndex] ?? 0;
}

function getEffectiveHandCardCost(handIndex) {
  const card = getBattleCard(state.hand[handIndex]);
  return card ? getEffectiveCardCost(card, getHandCardCostDelta(handIndex)) : 0;
}

function minimumRefillCost() {
  const mods = getCombatModifiers();
  return mods.zeroRefill || (mods.zeroRefillOnBreak && isEnemyBroken()) ? 0 : MIN_REFILL_COOLDOWN;
}

function maxRefillCooldown(mods) {
  return REFILL_COOLDOWN + (mods.refillCooldown || 0) + (mods.steady ? 0 : mods.sluggish || 0);
}

function getRefillCost() {
  if (isTimelineStatic()) return 0;
  const cooldown = Math.max(minimumRefillCost(), state.player.refillCooldown);
  return isEnemyBroken() ? Math.min(MIN_REFILL_COOLDOWN, cooldown) : cooldown + suppressionCost(state.player);
}

function handCapacity() {
  return MAX_HAND_SIZE + (getCombatModifiers().handCapacity || 0);
}

function getRefillModifiers() {
  return isTimelineStatic() ? {} : getCombatModifiers();
}

function refillDrawTarget(mods = getRefillModifiers()) {
  return REFILL_TARGET_HAND_SIZE + (mods.preserveHandOnRefill ? 0 : mods.refillDraw || 0);
}

function shouldDiscardHandBeforeRefill(mods = getRefillModifiers()) {
  return REFILL_DISCARD_HAND_BEFORE_DRAW && !mods.preserveHandOnRefill;
}

function resetEnemyPoise(reason = "", actor = state.enemy) {
  if (!actor?.combatant || actor.group) return;
  const maxPoise = getEnemyMaxPoise(actor);
  if (actor.poise >= maxPoise) return;
  actor.poise = maxPoise;
  if (reason) addLog(reason, "damage");
}

function enterEnemyBreak(actor, source, record = true) {
  const newlyBroken = !isActorBroken(actor);
  actor.poise = 0;
  actor.breakRemaining = ENEMY_BREAK_DURATION + (getCombatModifiers().breakDuration || 0) + (actor.divineMolt ? 3 : 0);
  delete actor.divineMolt;
  showBanner("BREAK", "break");
  playStatusVfx("break", actor);
  pulseTone(210, .28, .075);
  shakeScreen();
  els.refillButton.classList.remove("refill-ready");
  void els.refillButton.offsetWidth;
  els.refillButton.classList.add("refill-ready");
  if (record) recordCombatEffect(actor, () => enterEnemyBreak(actor, source));
  addLog(`${source}使${actor.name}失衡 ${actor.breakRemaining} 刻，当前补牌耗时 ${getRefillCost()} 刻。`, "good");
  if (newlyBroken && hasBattleStatus(actor, "corrosion") && BattleField.present(actor)) {
    damageEnemy(actor.hp * 0.1, true, {
      knowledgeApplied: true, skipInterrupt: true, directHpLoss: true, recordEffect: false, sourceName: "腐蚀",
    }, actor);
  }
  renderAll();
}

function makeSceneActor(unit) {
  const config = activeBattle.combatants[unit.combatantId];
  if (config.kind === "object") return {
    id: unit.id, combatantId: config.id, name: config.displayName, position: unit.position,
    hp: Math.min(unit.hp ?? config.maxHp, config.maxHp), maxHp: config.maxHp, stance: "neutral",
    block: 0, intents: [], sceneUnit: unit, sceneObject: config, retainsRemains: unit.retainsRemains,
    departed: Boolean(unit.revealOnFlee),
  };
  const maxHp = unit.maxHp ?? config.stats?.maxHp ?? 1;
  return {
    id: unit.id, combatantId: config.id, name: unit.name ?? config.displayName, combatant: config,
    hp: Math.min(unit.hp ?? maxHp, maxHp), maxHp, position: unit.position, stance: "neutral",
    block: 0, poise: config.stats?.poise, breakRemaining: 0, intents: [],
    sceneUnit: unit, sceneUntargetable: unit.reaction === "ignore",
    acceptsFlesh: unit.reaction !== "ignore" && config.id === "dungling",
    ...(unit.npcModelId ? {
      npcModelId: unit.npcModelId, skillIds: [...unit.skillIds], cardInstances: structuredClone(unit.cardInstances),
      canEatFlesh: unit.canEatFlesh, supportBuildsTrust: unit.supportBuildsTrust,
    } : {}),
  };
}

// 逃跑意图沿用 NPC 模型的技能。同行只在真正发生战斗时开始计时。
function makeFleeingNpc(unit) {
  return {
    ...unit, block: 0, intents: [], stance: unit.fearFlight ? "hostile" : "friendly",
    sceneUnit: activeBattle.scene ? unit : undefined,
  };
}

function beginCompanionFlight(enemy) {
  const companion = state.actors.find((actor) => actor.companion);
  if (!companion?.hp || companion.fleeingThisBattle) return;
  companion.departed = false;
  companion.fleeingThisBattle = true;
  companion.intents = [{ ...companion.fleeSkill, countdown: companion.fleeSkill.windup }];
  if (enemy && (enemy.combatant?.id === "dungling" || enemy.group) && !enemy.suppression) {
    enemy.targetId = battleRandom() < .5 ? companion.id : "player";
    enemy.hostileOnTargetLoss = true;
    enemy.hostileWhenHit = true;
  }
}

function resetState() {
  clearCardMotion();
  cancelChoice();
  cancelActiveDrag();
  cancelItemDrag();
  resetEnemyPose();
  actionQueue.length = 0;
  const maxHp = activeBattle.playerMaxHp || PLAYER_MAX_HP;
  const config = activeBattle.config;
  const cardTest = activeBattle.cardTest;
  const groupConfig = config?.group;
  const group = groupConfig ? window.GroupCombat.createEnemyGroup(
    groupConfig.unitCount, groupConfig.unitHp, groupConfig.damagePerUnit, groupConfig.encircleDamagePerUnit
  ) : null;
  const sceneEnemy = activeBattle.scene?.enemy;
  const enemyMaxHp = sceneEnemy?.maxHp ?? config?.stats.maxHp;
  const neutralGroup = group && sceneEnemy?.startsHostile === false;
  const enemy = config && {
    hp: group ? enemyMaxHp : Math.max(1, Math.min(sceneEnemy?.hp ?? enemyMaxHp, enemyMaxHp - activeBattle.openingDamage)),
    maxHp: enemyMaxHp, group, intents: [],
    poise: config.stats.poise, breakRemaining: 0, combatant: config,
    ...(config.stats.doomLimit ? { doom: cardTest?.enemy?.doom ?? 0 } : {}),
  };
  const battleDeck = getBattleDeckRecipe();
  const deck = cardTest && !cardTest.shuffleDeck ? battleDeck.slice().reverse() : shuffled(battleDeck, Math.random);
  state = {
    active: false, node: 0, cardsPlayed: 0,
    player: { hp: Math.min(activeBattle.playerHp ?? runState.playerHp, maxHp), maxHp, block: 0,
      tolerance: 0, pain: 0, evade: false, parry: false, refillCooldown: MIN_REFILL_COOLDOWN },
    enemy, hudExpanded: true, sceneCombatants: new Set(),
    deck, discard: [], exhausted: [], hand: [], handCostDeltas: [],
    hoveredCard: null, hoveredHandIndex: null, logs: [], choice: null, lastPlayedCardId: null, lastOtherCard: null,
    painCycles: new Map(), combatEffects: new Map(), freeClashOnNextAction: false, shockTicks: 0,
    skillReadyAt: new Map(),
    insightWindows: new Set(), insightGeneratedThrough: 0,
    storySeen: new Set(activeBattle.encounter.storySeen), storyLine: "",
    nextSporeInstance: 0, nextItemActor: 0, nextGuardInstance: 0,
  };
  if (cardTest) Object.assign(state.player, cardTest.player);
  if (enemy && !neutralGroup) {
    buildEnemyIntentQueue(enemy, activeBattle.encounter);
    const cycle = activeBattle.encounter.attackCycle;
    const firstOffset = cycle ? cycle.first - cycle.interval : 0;
    enemy.intents.forEach((entry) => { entry.countdown += firstOffset + activeBattle.openingDelay; });
  }
  state.actors = BattleField.initialize(state.player, enemy, config, activeBattle.encounter);
  const testOpponents = [];
  if (cardTest) {
    testOpponents.push(enemy);
    if (cardTest.secondOpponent) {
      const second = { ...enemy, ...cardTest.secondOpponent, combatantId: config.id, intents: [] };
      enemy.name += " 1";
      buildEnemyIntentQueue(second, activeBattle.encounter);
      state.actors.push(second);
      testOpponents.push(second);
    }
    for (const opponent of testOpponents) {
      Object.assign(opponent, cardTest.enemy);
      if (opponent.breakRemaining) opponent.poise = 0;
      if (opponent.stance === "neutral") {
        opponent.intents.length = 0;
        opponent.targetId = null;
        opponent.hostileWhenHit = true;
      } else if (opponent.intents[0]) {
        opponent.intents[0].interruptDamage = cardTest.interruptDamage;
      }
    }
  }
  const scene = activeBattle.scene;
  if (scene) {
    if (enemy) {
      enemy.id = scene.enemy.id;
      enemy.sceneUnit = scene.enemy;
      enemy.combatantId = config.id;
      if (neutralGroup) {
        enemy.stance = "neutral";
        enemy.targetId = null;
        enemy.sceneUntargetable = sceneEnemy.reaction === "ignore";
        enemy.hostileWhenHit = sceneEnemy.reaction === "retaliate";
      } else {
        enemy.hostileWhenHit = activeBattle.encounter.opponent?.hostileWhenHit ?? false;
        state.sceneCombatants.add(enemy);
      }
    }
    for (const unit of scene.units) {
      // 剧情参与者已有逃跑等意图，沿用同一实例并绑定场景中的位置和交互。
      const participant = actorById(unit.id);
      if (participant) Object.assign(participant, { sceneUnit: unit, position: unit.position });
      else if (unit.fleeSkill) {
        const actor = makeFleeingNpc(unit);
        if (unit.fearFlight) actor.intents.push({ ...unit.fleeSkill, countdown: unit.fleeSkill.windup });
        state.actors.push(actor);
      } else state.actors.push(makeSceneActor(unit));
    }
  }
  if (!scene && activeBattle.companion) state.actors.push(makeFleeingNpc(activeBattle.companion));
  if (enemy && enemy.stance === "hostile") beginCompanionFlight(enemy);
  if (enemy?.suppression) {
    interruptFlee(actorById(state.enemy.suppression.targetId));
    ensureEnemyIntentQueue();
  }
  state.node = activeBattle.encounter?.node || 0;
  if (scene) {
    for (const actor of state.actors) {
      if (actor.sceneUnit?.startsHostile) turnAgainstPlayer(actor);
    }
    syncSceneNpcStances(scene);
  }
  state.selection = null;
  state.itemMenu = false;
  ensureInsightWindowsThrough(state.node + 16);
  if (cardTest) {
    const startingStatuses = [[state.player, cardTest.playerStatuses],
      ...testOpponents.map((opponent) => [opponent, cardTest.enemyStatuses])];
    for (const [actor, statuses] of startingStatuses) {
      for (const [id, duration] of Object.entries(statuses || {})) applyBattleStatus(actor, id, duration);
    }
    drawCards(cardTest.handSize ?? STARTING_HAND_SIZE);
  } else {
    const hasHostiles = BattleField.hostiles(state.actors).length > 0;
    state.hudExpanded = hasHostiles;
    drawOpeningHand(hasHostiles);
  }
  settleTimeline();
  els.game.classList.toggle("group-battle", Boolean(group));
  els.game.classList.remove("enemy-dead");
  els.vfxLayer.replaceChildren();
  els.endOverlay.classList.remove("visible");
  state.inspectedId = null;
  $("#battleLocation").textContent = activeBattle.locationLabel;
  renderAll();
  if (config?.intro && !neutralGroup) addLog(config.intro, "");
  if (!cardTest && !group && activeBattle.openingDamage) addLog(`你抢先刺中敌人，造成 ${activeBattle.config.stats.maxHp - state.enemy.hp} 点先制伤害。`, "good");
}

function drawOpeningHand(hasHostiles) {
  if (!hasHostiles) {
    const remaining = [];
    for (const copy of state.deck) {
      if (CARD_LIBRARY[copy.cardId].keywords?.includes(CARD_KEYWORD.LIFE)) state.hand.push(copy);
      else remaining.push(copy);
    }
    state.deck = remaining;
    state.hand.reverse();
    state.handCostDeltas.push(...state.hand.map(() => 0));
  }
  drawCards(Math.max(0, STARTING_HAND_SIZE - state.hand.length));
}

function generateShieldGuards() {
  const count = Math.min(getCombatModifiers().shieldGuards || 0, handCapacity() - state.hand.length);
  for (let i = 0; i < count; i++) {
    state.hand.push({ instanceId: `shield_guard_${++state.nextGuardInstance}`, cardId: "shieldGuard", fatigue: 0, temporary: true });
    state.handCostDeltas.push(0);
  }
}

function applyBattleOpening() {
  if (state.battleOpeningApplied || isTimelineStatic() || !BattleField.hostiles(state.actors).length) return;
  state.battleOpeningApplied = true;
  const mods = getCombatModifiers();
  if (mods.openAtMinimumRefill) state.player.refillCooldown = minimumRefillCost();
  else if (activeBattle.cardTest?.startRefillAtOne) state.player.refillCooldown = MIN_REFILL_COOLDOWN;
  else state.player.refillCooldown = maxRefillCooldown(mods);
  if (mods.openingFatigueRelief) {
    const affected = CardInstances.relieveDeckFatigue(activeBattle.cardInstances, mods.openingFatigueRelief);
    if (affected) {
      if (activeBattle.scene) state.openingReliefPending = true;
      addLog(`${ITEM_LIBRARY.healingBoots.name}使 ${affected} 张卡牌各减少 ${mods.openingFatigueRelief} 层透支。`, "good");
    }
  }
  drawCards(mods.openingDraw || 0);
  gainTolerance(state.player, mods.openingTolerance);
  state.player.protection = (state.player.protection || 0) + (mods.openingProtection || 0);
  generateShieldGuards();
}

function settleTimeline() {
  if (isTimelineStatic()) state.player.refillCooldown = MIN_REFILL_COOLDOWN;
  else applyBattleOpening();
}

function takeDeckTopCards(amount) {
  const cards = [];
  while (cards.length < amount) {
    if (!state.deck.length) {
      if (!state.discard.length) break;
      const count = state.discard.length;
      state.deck = shuffled(state.discard);
      state.discard.length = 0;
      showBanner("洗牌");
      addLog(`将弃牌堆的 ${count} 张牌洗入抽牌堆。`, "good");
    }
    cards.push(state.deck.pop());
  }
  return cards;
}

function drawCards(amount) {
  const cards = takeDeckTopCards(Math.min(amount, handCapacity() - state.hand.length));
  state.hand.push(...cards);
  if (state.active) {
    for (const copy of cards) pendingDeals.set(copy, els.deckCount);
  }
  state.handCostDeltas.push(...cards.map(() => 0));
  return cards.length;
}

function renderAll() {
  renderVitals();
  renderBattleActions();
  renderHand();
  renderLogs();
  renderBattleStory();
}

function battleConditionContext() {
  return {
    ...activeBattle.readConditionContext?.(),
    getCardSchoolPercent: (school) => CardSchools.percentInDeck(activeBattle.cardInstances, school, CARD_LIBRARY),
  };
}

function syncSceneObjectAccess() {
  if (!activeBattle?.scene) return;
  const runtime = window.NPCDialogueRuntime;
  for (const actor of state.actors) {
    const object = actor.sceneObject;
    if (!object || (object.visibleWhen == null && object.interactWhen == null)) continue;
    const context = battleConditionContext();
    actor.sceneHidden = !runtime.evaluateCondition(object.visibleWhen, context);
    actor.sceneUntargetable = !runtime.evaluateCondition(object.interactWhen, context);
  }
}

function renderVitals() {
  if (isGroupBattle()) state.enemy.hp = window.GroupCombat.getGroupCurrentHP(state.enemy.group);
  els.handCount.textContent = state.hand.length;
  els.deckCount.textContent = state.deck.length;
  els.discardCount.textContent = state.discard.length;
  els.exhaustedCount.textContent = state.exhausted.length;
  els.game.classList.toggle("enemy-broken", isEnemyBroken());
}

const STANCE_LABELS = { self: "自身", friendly: "友好", neutral: "中立", hostile: "敌对" };

function stanceOf(actor) {
  return actor === state.player ? "self" : actor.stance || "neutral";
}

function intentOf(actor, entry) {
  return actor.combatant ? getBattleIntents(actor)[entry.intentIndex] : entry;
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
  if (actor === state.player && getCombatModifiers().painRates?.buffering != null) parts.push("缓冲");
  const conversion = activePainConversion(actor);
  if (conversion) parts.push(BATTLE_STATUSES[conversion.id].label + " " + (conversion.until - state.node) + " 刻");
  if (actor.divineMolt) parts.push("下次失衡 +3 刻");
  if (actor.combatant?.stats?.doomLimit) parts.push(`耗亡 ${actor.doom ?? 0}/${actor.doomLimit ?? actor.combatant.stats.doomLimit}`);
  if (actor.bloated && actor.tolerance > 0) parts.push("膨胀 · 伤害 +2");
  if (actor.superArmor) parts.push("霸体");
  if (actor.agitationBonus) parts.push(`躁动 · 伤害 +${actor.agitationBonus}`);
  for (const [id, until] of Object.entries(actor.itemEffects || {})) {
    if (until > state.node) parts.push(BATTLE_ITEMS[id].status + " " + (until - state.node) + " 刻");
  }
  for (const [id, until] of Object.entries(actor.statuses || {})) {
    if (until > state.node) parts.push(BATTLE_STATUSES[id].label + " " + (until - state.node) + " 刻");
  }
  if (actor.protection) parts.push("防护 " + actor.protection);
  if (actor.group) {
    const bands = GroupCombat.getBandCounts(actor.group);
    parts.push("存活 " + GroupCombat.getAliveCount(actor.group), ...["贴身", "近距", "远距"].map((label, i) => label + " " + bands[i]));
  }
  for (const [status, label] of Object.entries(STACK_LABELS)) {
    if (status === "observation" && actor.hp <= 0) continue;
    if (actor[status]) parts.push(label + " " + actor[status]);
  }
  if (isActorBroken(actor) && actor.group) parts.push("失衡 " + actor.breakRemaining + " 刻");
  if (actor.evade) parts.push("鸦步待命");
  if (actor.parry) parts.push("招架待命");
  return parts;
}

function describeIntent(actor, entry) {
  const action = intentOf(actor, entry);
  const damage = getIntentDamage(action, entry, actor);
  const fleeing = action.action === "flee";
  const advancing = action.groupAction === "surge";
  const self = action.effect === "bloat" || action.effect === "agitate" || action.effect === "superArmor";
  const target = self ? actor : (entry === actor.intents[0] || actor.suppression) && !fleeing && !advancing && actorById(actor.targetId);
  const control = self || action.effect === "suppress" || action.effect === "feedOnPain";
  const icon = fleeing ? "flee" : advancing ? "surge" : control ? "control" : "attack";
  const text = action.name + (target ? " → " + target.name : "");
  const threshold = getInterruptThreshold(actor, action);
  let interrupt = null;
  if (entry === actor.intents[0] && actor.combatant && threshold > 0 &&
      (!actor.group || entry.interruptDamage > 0 || canInterruptGroupWithDamage(actor))) {
    const remaining = Math.max(0, threshold - (entry.interruptDamage ?? 0));
    // 韧性向上取整显示，图标按实际比例填色。
    const points = Math.ceil(remaining);
    interrupt = { threshold, points, fraction: remaining / threshold, label: `韧性 ${points}/${Math.ceil(threshold)}` };
  }
  return { name: action.name, icon, text, damage, target, interrupt,
    effectText: action.groupAction === "encircle" ? `第 ${entry.hitNumber} 击 · 前排不足 4 只打断`
      : action.effect === "suppress" ? "压制目标 · 行动 +1 刻" : action.effect && action.description };
}

function timelineActorName(actor) {
  if (actor === state.player) return "你";
  if (actor.group) return "怪群";
  return actor.name.split("（")[0];
}

function timelineClash(card, target, landing) {
  if (!canCardClash(card) || !BattleField.present(target)) return false;
  const entry = target.intents[0];
  if (!entry || target.targetId !== state.player.id || ticksUntilIntent(target, entry) !== landing) return false;
  const intent = describeIntent(target, entry);
  return intent.icon === "attack" && canClashWith(intentOf(target, entry), intent.damage);
}

let timelineTooltipCell = null;

function hideTimelineTooltip(cell = timelineTooltipCell) {
  if (!cell || cell !== timelineTooltipCell) return;
  cell.removeAttribute("aria-describedby");
  els.timelineTooltip.hidden = true;
  els.timelineTooltip.onmouseleave = null;
  timelineTooltipCell = null;
}

function positionTimelineTooltip(cell) {
  const tooltip = els.timelineTooltip;
  const bounds = cell.getBoundingClientRect();
  const width = tooltip.offsetWidth;
  const center = (bounds.left + bounds.right) / 2;
  const left = Math.max(8, Math.min(center - width / 2, document.documentElement.clientWidth - width - 8));
  // 展开时手牌栏仍在移动，提示框应随时间轴一起移动。
  const origin = tooltip.offsetParent?.getBoundingClientRect();
  if (!origin) return;
  tooltip.style.left = left - origin.left + "px";
  tooltip.style.top = Math.max(8, bounds.top - tooltip.offsetHeight) - origin.top + "px";
}

function showTimelineTooltip(cell, tick, actions, collision) {
  if (!actions.length || dragState || timelineTooltipCell === cell) return;
  hideTimelineTooltip();
  const tooltip = els.timelineTooltip;
  tooltip.replaceChildren();
  appendText(tooltip, "strong", "第 " + tick + " 刻", "timeline-tooltip-tick");
  for (const { actor, entry, card, target } of actions) {
    const row = appendText(tooltip, "div", "", "timeline-tooltip-action");
    const intent = entry && describeIntent(actor, entry);
    const name = card?.name || intent?.name || "入场";
    let targetName = "无";
    let damage = "—";
    const control = intent?.icon === "control";
    if (control || intent?.icon === "attack") {
      const currentTarget = intent.target || actorById(actor.targetId);
      targetName = BattleField.present(currentTarget)
        ? currentTarget.name + (intent.target ? "" : "（暂定）") : "待定";
      if (intent.damage != null) damage = String(intent.damage);
    } else if (card) {
      targetName = target?.name || "待选择";
      if (card.damage || card.spreadDamage) {
        damage = String(getPreviewDamageToTarget(card, tick, target, collision));
      }
    }
    appendText(row, "span", timelineActorName(actor), "timeline-tooltip-actor").dataset.stance = stanceOf(actor);
    appendText(row, "strong", name);
    const facts = appendText(row, "div", "", "timeline-tooltip-facts");
    appendText(facts, "span", "目标：" + targetName);
    if (!control) appendText(facts, "span", (card && damage !== "—" ? "预计伤害：" : "伤害：") + damage);
    if (intent?.effectText) appendText(facts, "span", intent.effectText, "timeline-control-fact");
  }
  tooltip.hidden = false;
  positionTimelineTooltip(cell);
  timelineTooltipCell = cell;
  cell.setAttribute("aria-describedby", tooltip.id);
}

function renderTimeline() {
  const timelineStatic = isTimelineStatic();
  const slotCount = TIMELINE_PREVIEW_TICKS + 1;
  const scrolling = els.timeline.classList.contains("timeline-scrolling");
  const skillSelected = Boolean(state.selection?.skillId);
  const selected = state.selection?.card;
  const hovered = !skillSelected && state.hoveredCard && getBattleCard(state.hoveredCard);
  const preview = !processingActions && (selected || hovered);
  const action = state.playingCard;
  const index = selected ? state.hand.indexOf(selected.instance) : state.hoveredHandIndex;
  const previewPlan = preview ? planCardPlay(preview, getHandCardCostDelta(index), skillSelected) : null;
  const end = previewPlan ? previewPlan.cost : action ? action.end - state.node : -1;
  const recovery = previewPlan?.recovery || 0;
  const legal = preview ? BattleField.cardTargets(state.actors, preview) : [];
  const previewTargetId = dragState?.targetId || state.selection?.previewTargetId;
  const target = preview ? legal.find((actor) => actor.id === previewTargetId) || (legal.length === 1 ? legal[0] : null) : action?.target;
  const card = skillSelected && preview ? { ...preview, plan: previewPlan } : preview || action?.card;
  const clash = !timelineStatic && (action || end > 0) && timelineClash(card, target, end);
  const slots = Array.from({ length: slotCount + Number(scrolling) }, () => []);
  for (const actor of state.actors.slice(1)) {
    if (!BattleField.present(actor)) {
      const arrival = actor.joinAt - state.node;
      if (actor.joinAt && actor.hp > 0 && !actor.departed) slots[arrival]?.push({ actor });
      continue;
    }
    for (const entry of actor.intents) {
      slots[ticksUntilIntent(actor, entry)]?.push({ actor, entry });
    }
  }
  slots[end]?.push({ actor: state.player, card, target });

  const hint = skillSelected ? "技能在当前刻立即生效"
    : timelineStatic ? (preview ? "时间轴静止，当前刻出牌 · 透支 +1" : "时间轴静止")
    : preview
    ? (preview.immediate ? "即时生效，推进 " + end + " 刻" : "第 " + (state.node + end) + " 刻出手") +
      (clash ? " · 拼刀" : "") + (recovery ? " · 收势 " + recovery + " 刻" : "")
    : action ? "行动结算中" : "";
  hideTimelineTooltip();
  els.timeline.replaceChildren();
  els.timeline.classList.toggle("timeline-static", timelineStatic);
  els.timeline.style.setProperty("--timeline-slot-count", slotCount);
  els.timeline.style.setProperty("--turn-progress", Math.max(0, Math.min(end, slotCount - 1)) / slotCount * 100 + "%");
  els.timelineHint.textContent = hint;
  for (const [offset, actions] of slots.entries()) {
    const actors = new Set(actions.map(({ actor }) => actor));
    const controllers = new Set(actions.filter(({ actor, entry }) => entry && intentOf(actor, entry).effect === "suppress")
      .map(({ actor }) => actor));
    const tick = state.node + offset;
    const current = offset === 0;
    const collision = offset === end && clash;
    const recovering = offset > end && offset <= end + recovery;
    const cell = appendText(els.timeline, "div", "", "turn-cell");
    cell.classList.toggle("current", current);
    cell.classList.toggle("preview-turn", offset === end);
    cell.classList.toggle("recovery-turn", recovering);
    const names = appendText(cell, "span", "", "turn-actors");
    const marks = appendText(cell, "span", "", "turn-marks");
    marks.setAttribute("aria-hidden", "true");
    if (collision) appendText(marks, "i", "", "turn-clash");
    for (const actor of actors) {
      const stance = stanceOf(actor);
      appendText(names, "span", timelineActorName(actor)).dataset.stance = stance;
      if (controllers.has(actor)) appendHudIcon(appendText(marks, "span", "", "turn-control"), "control");
      else if (!collision) appendText(marks, "i", "", "turn-mark").dataset.stance = stance;
    }
    const number = appendText(cell, "span", String(tick).padStart(2, "0"), "turn-number");
    if (current) appendText(cell, "small", timelineStatic ? "静止" : "当前", "turn-current-label");
    const insight = state.insightWindows.has(tick);
    if (insight) appendHudIcon(appendText(number, "span", "", "turn-insight"), "insight");
    if (offset === slotCount) {
      cell.inert = true;
      continue;
    }
    if (!current && !actors.size && !insight && !recovering) continue;
    const detail = ["第 " + tick + " 刻", current && (timelineStatic ? "静止" : "当前"), recovering && "收势", ...Array.from(actors, timelineActorName),
      controllers.size && "扑击 · 控制", insight && "窥隙", collision && "拼刀"].filter(Boolean).join(" · ");
    cell.tabIndex = 0;
    cell.setAttribute("role", "group");
    cell.setAttribute("aria-label", detail);
    const dismiss = () => {
      hideTimelineTooltip(cell);
      els.timelineHint.textContent = hint;
    };
    const show = () => {
      if (scrolling) return;
      els.timelineHint.textContent = detail;
      showTimelineTooltip(cell, tick, actions, collision);
      if (timelineTooltipCell === cell) {
        els.timelineTooltip.onmouseleave = (event) => {
          if (!cell.contains(event.relatedTarget) && document.activeElement !== cell) dismiss();
        };
      }
    };
    cell.onfocus = cell.onmouseenter = cell.onclick = show;
    cell.onmouseleave = (event) => {
      if (!els.timelineTooltip.contains(event.relatedTarget) && document.activeElement !== cell) dismiss();
    };
    cell.onblur = dismiss;
    cell.onkeydown = (event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.stopPropagation();
      event.preventDefault();
      show();
    };
  }
}

async function waitForTimelineStep() {
  const delay = wait(NODE_STEP_MS);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return delay;

  const strip = els.timeline;
  const slide = strip.animate({
    transform: ["translateX(0)", "translateX(calc(-100% / var(--timeline-slot-count)))"],
  }, { duration: NODE_STEP_MS, fill: "forwards" });
  slide.startTime = document.timeline.currentTime;
  strip.classList.add("timeline-scrolling");
  try {
    renderTimeline();
    await delay;
  } finally {
    slide.cancel();
    strip.classList.remove("timeline-scrolling");
    // The next tick replaces the strip at rest. Drop the extra preview cell.
    strip.children[TIMELINE_PREVIEW_TICKS + 1]?.remove();
  }
}

function cardDescriptionMarkup(text = "") {
  return text.replace(/(?:\d+\s*点)?耐受/g, '<span class="tolerance-text">$&</span>');
}

function cardBattleDescriptionMarkup(card, displayedDamage) {
  const keyword = card.keywords?.includes(CARD_KEYWORD.LIFE)
    ? '<strong title="进入无敌对单位的场景时，必定抽上手。">生活</strong> · ' : "";
  let text = card.text;
  if (displayedDamage != null) {
    text = text?.replace(/((?:造成|各受)\s+(?:<strong>)?)\d+(?=(?:<\/strong>)?\s+点伤害)/,
      (_, prefix) => prefix + displayedDamage);
  }
  return keyword + cardDescriptionMarkup(text);
}

// Shared by battle cards and the World interaction picker; an absent effect stays blank.
function cardEffectsMarkup(card) {
  return `<div class="card-effects">
    <div class="card-effect card-effect-battle"><span class="card-effect-label">战斗效果</span><p>${cardBattleDescriptionMarkup(card)}</p></div>
    <div class="card-effect card-effect-world"><span class="card-effect-label">战斗外效果</span><p>${cardDescriptionMarkup(card.outOfCombatText)}</p></div>
  </div>`;
}

// One card face for the hand, deck inspection and battle rewards.
function battleCardFaceMarkup(card, cost, key, footer, { attackCost } = {}) {
  const fatigue = card.fatigue
    ? `<strong class="card-fatigue" title="每层增加 1 时刻，时间轴正常推进时打出可清空。">透支${card.fatigue}</strong>` : "";
  let displayedDamage;
  if (attackCost != null && card.school === CARD_SCHOOL.VIOLENCE && isAttackCard(card)) {
    const { bonus, recoveryMultiplier } = attackDamageModifiers(card, attackCost, getCombatModifiers());
    displayedDamage = BattleField.roundDamage(((card.damage || card.spreadDamage) + bonus) * recoveryMultiplier);
  }
  return `<span class="card-time"><span>${cost}</span></span>
    <p class="card-type">${card.typeLabel ?? CARD_SCHOOL_LABELS[card.school] ?? "卡牌"}</p>
    <span class="card-art">${fatigue}</span>
    <h3>${card.name}</h3>
    <p class="battle-card-description">${cardBattleDescriptionMarkup(card, displayedDamage)}</p>
    <span class="battle-card-footer"><span class="card-key">${key}</span><span class="card-speed">${footer}</span></span>`;
}

function appendCardWorldEffect(container, card) {
  if (!card.outOfCombatText) return;
  const details = document.createElement("details");
  details.className = "collection-card-world";
  details.innerHTML = `<summary>战斗外效果</summary><p>${cardDescriptionMarkup(card.outOfCombatText)}</p>`;
  container.append(details);
}

// Track copies, not card types: a refill can shuffle the same copy straight back into play.
const pendingDeals = new Map();
const dealing = new Map();

function cardMotionEnabled() {
  return state.active && battleHudVisible() && !sceneOverlayOpen() &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function clearCardMotion() {
  pendingDeals.clear();
  for (const animation of dealing.values()) {
    animation.effect.target.classList.remove("dealing");
    animation.cancel();
  }
  dealing.clear();
  for (const node of document.querySelectorAll(".discard-flight")) node.remove();
  for (const counter of [els.deckCount, els.discardCount]) {
    for (const pulse of counter.getAnimations()) pulse.cancel();
  }
}

function pulsePile(counter, delay) {
  counter.animate([
    { scale: "1.55", color: counter === els.deckCount ? "#ffe09a" : "#ff927b", textShadow: "0 0 8px currentColor" },
    { scale: "1", color: "#c7a77e", textShadow: "none" },
  ], { delay, duration: 300, easing: "ease-out" });
}

function captureDiscard(index, origin) {
  const button = els.hand.children[index];
  if (!button || !cardMotionEnabled()) return null;
  // A hotkey can play a card before it lands. Measure the full face, not its scaled bounds.
  const flight = dealing.get(state.hand[index]);
  if (flight) {
    flight.cancel();
    dealing.delete(state.hand[index]);
    button.classList.remove("dealing");
  }
  const face = button.cloneNode(true);
  face.classList.remove("drag-source", "choice-selectable");
  return { face, rect: origin || button.getBoundingClientRect() };
}

function animateDiscards(cards) {
  if (!cards.length || !cardMotionEnabled()) return;
  const pile = els.discardCount.getBoundingClientRect();
  const hud = $("#battleHud").getBoundingClientRect();
  const stagger = Math.min(38, 160 / Math.max(1, cards.length - 1));
  cards.forEach(({ face, rect }, index) => {
    const dx = pile.left + pile.width / 2 - rect.left - rect.width / 2;
    const dy = pile.top + pile.height / 2 - rect.top - rect.height / 2;
    face.inert = true;
    face.classList.add("discard-flight");
    Object.assign(face.style, {
      left: `${rect.left - hud.left}px`, top: `${rect.top - hud.top}px`,
      width: `${rect.width}px`, height: `${rect.height}px`,
    });
    $("#battleHand").appendChild(face);
    const flight = face.animate([
      { transform: "none", opacity: 1 },
      { transform: `translate(${dx * .32}px, ${dy * .32 - 38}px) rotate(8deg) scale(.84)`, opacity: .96, offset: .42 },
      { transform: `translate(${dx}px, ${dy}px) rotate(24deg) scale(.09)`, opacity: 0 },
    ], { duration: 300, delay: (cards.length - 1 - index) * stagger, fill: "both", easing: "ease-in" });
    flight.onfinish = flight.oncancel = () => face.remove();
  });
  pulsePile(els.discardCount, 250);
}

function animateDeals() {
  if (!pendingDeals.size && !dealing.size) return;
  if (!cardMotionEnabled()) return clearCardMotion();
  for (const [copy, animation] of dealing) {
    if (!state.hand.includes(copy) || pendingDeals.has(copy)) {
      animation.cancel();
      dealing.delete(copy);
    }
  }
  const delay = $(".discard-flight") ? 260 : 0;
  const stagger = Math.min(56, 220 / Math.max(1, pendingDeals.size - 1));
  const draws = [];
  state.hand.forEach((copy, index) => {
    const button = els.hand.children[index];
    const active = dealing.get(copy);
    if (active) {
      // Timeline ticks rebuild the buttons while cards are still in the air.
      button.classList.add("dealing");
      active.effect.target = button;
      return;
    }
    const counter = pendingDeals.get(copy);
    if (!counter) return;
    draws.push({ copy, button, counter, pile: counter.getBoundingClientRect(), slot: button.getBoundingClientRect() });
  });
  pendingDeals.clear();
  draws.forEach(({ copy, button, counter, pile, slot }, index) => {
    const dx = pile.left + pile.width / 2 - slot.left - slot.width / 2;
    const dy = pile.top + pile.height / 2 - slot.top - slot.height / 2;
    button.classList.add("dealing");
    if (!index) pulsePile(counter, delay);
    const flight = button.animate([
      { transform: `translate(${dx}px, ${dy}px) rotate(-18deg) scale(.12)`, opacity: 0 },
      { transform: `translate(${dx * .36}px, ${dy * .36 - 54}px) rotate(-7deg) scale(.82)`, opacity: 1, borderColor: "#ffe1a3", offset: .56 },
      { transform: "translateY(-5px) scale(1.025)", offset: .86 },
      { transform: "none" },
    ], { duration: 380, delay: delay + index * stagger, fill: "backwards", easing: "cubic-bezier(.24,.58,.32,1)" });
    dealing.set(copy, flight);
    flight.onfinish = () => {
      flight.effect.target.classList.remove("dealing");
      if (dealing.get(copy) === flight) dealing.delete(copy);
    };
  });
}

function renderHand() {
  els.hand.innerHTML = "";
  const skipChoice = $("#skipHandChoice");
  skipChoice.hidden = !state.choice?.skipLabel;
  skipChoice.textContent = state.choice?.skipLabel ?? "";
  if (battleStartPending && !state.active) return;
  const shownCards = state.choice?.kind === "deck" ? state.choice.cards : state.hand;
  els.hand.style.setProperty("--hand-count", shownCards.length);
  renderRefillButton();
  if (state.choice?.kind === "deck") {
    clearCardMotion();
    renderDeckChoiceCards();
    return;
  }
  const handChoice = state.choice?.kind === "hand" ? state.choice : null;
  state.hand.forEach((cardId, index) => {
    const card = getBattleCard(cardId);
    const effectiveCost = getEffectiveHandCardCost(index);
    const ritualLocked = isRitualCardLocked(card);
    const restriction = cardPlayRestriction(card);
    const targets = BattleField.cardTargets(state.actors, card);
    const targetCount = targets.length;
    let targetLabel = targetsEnemy(card) ? "单位" : "自身";
    if (card.requiresTargetSelection || targetCount > 1) targetLabel = "指定单位";
    const button = document.createElement("button");
    const attackers = state.actors.filter((actor) => BattleField.present(actor) && actor.targetId === "player");
    const target = targets[0];
    const clashReady = targetCount === 1 && !card.immediate && timelineClash(card, target, effectiveCost);
    const defenseReady = targetCount === 1 && !card.immediate && (card.guard || card.block || card.tolerance) && attackers.some((actor) => {
      const entry = getEnemyEntryAt(effectiveCost, actor);
      return entry && getIntentDamage(intentOf(actor, entry), entry, actor) > 0;
    });
    const interruptReady = targetCount === 1 && canCardInterruptLeadIntent(card, effectiveCost, target);
    const incomingBeforeCard = attackers.some((actor) => !isActorBroken(actor) && actor.intents.some((entry) =>
      entry.countdown <= effectiveCost && getIntentDamage(intentOf(actor, entry), entry, actor) > 0));
    const risky = !card.immediate && incomingBeforeCard && !clashReady && !defenseReady;
    const selectable = !handChoice || handChoice.filter(card, index);
    button.className = `card battle-card-face ${card.type}${card.fatigue ? " fatigue" : ""}${risky ? " risky" : ""}${clashReady ? " clash-ready" : ""}${interruptReady ? " interrupt-ready" : ""}${ritualLocked ? " ritual-locked" : ""}${handChoice && selectable ? " choice-selectable" : ""}${handChoice && !selectable ? " choice-blocked" : ""}`;
    button.dataset.cardArt = card.id;
    if (card.school) button.dataset.school = card.school;
    button.disabled = !state.active || (handChoice ? !selectable : ritualLocked);
    const usage = ritualLocked ? "需要献祭心脏才能使用" : `消耗 ${effectiveCost} 个时间节点${restriction ? "，" + restriction : ""}`;
    button.setAttribute("aria-label", `${card.name}，${usage}${card.fatigue ? `，透支${card.fatigue}` : ""}`);
    button.innerHTML = battleCardFaceMarkup(card, effectiveCost, index < 10 ? (index + 1) % 10 : "",
      `${ritualLocked ? "心脏仍在 · 无法使用" : restriction || (interruptReady ? "可打断" : clashReady ? "拼刀" : defenseReady ? (card.guard || card.block ? "格挡" : "耐受") : risky ? "危险" : card.label)} · ${targetLabel}`,
      { attackCost: effectiveCost });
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
  animateDeals();
}

function renderDeckChoiceCards() {
  state.choice.cards.forEach((cardId, index) => {
    const card = getBattleCard(cardId);
    const button = document.createElement("button");
    button.className = `card battle-card-face ${card.type}${card.fatigue ? " fatigue" : ""} choice-selectable`;
    button.dataset.cardArt = card.id;
    if (card.school) button.dataset.school = card.school;
    button.setAttribute("aria-label", `选择 ${card.name}${card.fatigue ? `，透支${card.fatigue}` : ""}`);
    const cost = getEffectiveCardCost(card);
    button.innerHTML = battleCardFaceMarkup(card, cost, index + 1, "选择 · 入手", { attackCost: cost });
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

function beginHandChoice(prompt, filter, skipLabel) {
  if (!state.active) return Promise.resolve(null);
  cancelActiveDrag();
  return new Promise((resolve) => {
    state.choice = { kind: "hand", prompt, filter, skipLabel, resolve };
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
  const timelineStatic = isTimelineStatic();
  const mods = getRefillModifiers();
  const broken = isEnemyBroken();
  const cost = getRefillCost();
  const cooling = !broken && cost > minimumRefillCost();
  const discardHandBeforeRefill = shouldDiscardHandBeforeRefill(mods);
  const painEffect = mods.retainPainOnRefill ? "保留耐受和疼痛" : "清除疼痛，保留耐受";
  els.refillButton.disabled = !state.active || Boolean(state.choice) || Boolean(activeBattle?.scene && processingActions);
  els.refillButton.classList.toggle("cooling", cooling);
  if (cooling) els.refillButton.classList.remove("refill-ready");
  els.refillButton.querySelector("small").textContent = cost;
  els.refillButton.setAttribute("aria-label",
    `${discardHandBeforeRefill ? "弃掉当前手牌并重新抽到" : "保留当前手牌并抽到"} ${refillDrawTarget(mods)} 张，消耗 ${cost} 刻，${painEffect}${timelineStatic ? "，时间轴静止，补牌 CD 1" : broken ? "，敌人失衡" : ""}`);
}

const EQUIPMENT_SKILLS = {
  throwFire: {
    id: "throwFire", name: "投火", icon: "🔥", cooldown: 8, material: "flammable",
    description: "消耗 1 份硝粉，立即造成 5 点火焰伤害并施加 1 层点燃。可引爆白色条株。",
    canTarget: (actor) => actor.stance === "hostile" || sceneObjectFireBurstDamage(actor) > 0,
    apply(target) {
      dealEffectDamage(target, 5, this.name, { element: "fire", fromPlayer: true });
      changeCombatStacks(target, "ignition", 1);
      if (BattleField.present(target)) playStatusVfx("ignition", target);
    },
  },
};

function getBattleSkills() {
  const { skillIds = [], innateCardId } = getCombatModifiers();
  const skills = skillIds.map((id) => EQUIPMENT_SKILLS[id]).filter(Boolean);
  const card = CARD_LIBRARY[innateCardId];
  if (card) skills.push({
    id: "innate", name: card.name, icon: card.icon, cooldown: 5, description: "立即发动原卡效果。", card,
  });
  return skills;
}

function skillCooldownRemaining(id) {
  return Math.max(0, (state.skillReadyAt.get(id) ?? state.node) - state.node);
}

function battleSkillTargets(skill) {
  if (skill.card) return BattleField.cardTargets(state.actors, skill.card);
  return state.actors.filter((actor) => BattleField.present(actor) && !actor.sceneUntargetable &&
    !actor.itemId && actor !== state.player && skill.canTarget(actor));
}

function battleSkillRestriction(skill) {
  if (skill.material && !(activeBattle.items[skill.material] > 0)) return `缺${ITEM_LIBRARY[skill.material].name}`;
  return skill.card ? cardPlayRestriction(skill.card) : "";
}

function renderBattleSkills() {
  const panel = els.battleSkills;
  const skills = state.active && battleHudVisible() ? getBattleSkills() : [];
  panel.hidden = !skills.length;
  if (panel.childElementCount !== skills.length || skills.some((skill, index) => panel.children[index].dataset.skill !== skill.id)) {
    panel.replaceChildren();
    for (const skill of skills) {
      const button = appendText(panel, "button", "", "battle-skill");
      button.type = "button";
      button.dataset.skill = skill.id;
      appendText(button, "span", "", "battle-skill-icon").setAttribute("aria-hidden", "true");
      const label = appendText(button, "span", "");
      appendText(label, "strong", "");
      appendText(label, "small", "");
    }
  }
  skills.forEach((skill, index) => {
    const button = panel.children[index];
    const remaining = skillCooldownRemaining(skill.id);
    const restriction = battleSkillRestriction(skill) || (!battleSkillTargets(skill).length ? "无目标" : "");
    const status = remaining ? `CD ${remaining}` : restriction || "就绪";
    const name = skill.card ? `内化 · ${skill.name}` : skill.name;
    button.disabled = processingActions || Boolean(state.choice) || remaining > 0 || Boolean(restriction);
    button.toggleAttribute("data-cooling", remaining > 0);
    button.setAttribute("aria-pressed", String(state.selection?.skillId === skill.id));
    button.setAttribute("aria-label", `${name}，${status}`);
    button.title = `${name} · ${skill.description} 冷却 ${skill.cooldown} 刻。`;
    button.style.setProperty("--cooldown", remaining / skill.cooldown);
    button.querySelector(".battle-skill-icon").textContent = skill.icon;
    button.querySelector("strong").textContent = skill.name;
    button.querySelector("small").textContent = status;
  });
}

function useBattleSkill(skillId, targetId) {
  if (!state.active || !battleHudVisible() || sceneOverlayOpen() || processingActions || state.choice) return;
  if (!targetId && state.selection?.skillId === skillId) return cancelTargetSelection();
  syncScenePlayer();
  syncSceneObjectAccess();
  const skill = getBattleSkills().find(({ id }) => id === skillId);
  if (!skill || skillCooldownRemaining(skillId) || battleSkillRestriction(skill)) return;
  const legal = battleSkillTargets(skill);
  if (!targetId) {
    if (legal.length) {
      const card = skill.card && { ...skill.card, plan: planCardPlay(skill.card, 0, true) };
      selectBattleTarget(legal, skill.name, (id) => useBattleSkill(skillId, id), { card, skillId });
    }
    return;
  }
  const target = legal.find((actor) => actor.id === targetId);
  if (!target) return;
  state.selection = null;
  state.itemMenu = false;
  enqueueAction(async () => {
    const current = getBattleSkills().find(({ id }) => id === skillId);
    if (!current || current.card !== skill.card || skillCooldownRemaining(skillId) || battleSkillRestriction(current) ||
        !battleSkillTargets(current).includes(target)) return;

    const { card } = current;
    if (card) {
      const played = prepareCardPlay(card, target, 0, true);
      if (!played) return;
      showBanner(`内化 · ${card.name}`);
      playCardCastVfx(card, target);
      addLog(`身体记起「${card.name}」。`, "good");
      if (played.plan.adrenaline) damagePlayer(5, "激发肾上腺", { preserveBreakProgress: true });
      if (checkBattleEnd()) return;
      if (card.immediate) {
        if (!await applyImmediate(played, { target, previousCardId: state.lastPlayedCardId })) return;
      } else resolveCard(played, { effectiveCost: 0, target });
      state.lastPlayedCardId = card.id;
      state.lastOtherCard = null;
    } else {
      if (current.material) consumeBattleMaterial(current.material);
      showBanner(current.name);
      addLog(`使用技能「${current.name}」。`, "good");
      current.apply(target);
    }
    state.skillReadyAt.set(skillId, state.node + current.cooldown);
    checkBattleEnd();
  });
}

function targetsEnemy(card) {
  return card.type === "attack" || Boolean(card.target || card.damage || card.delay || card.wounds);
}

function isAttackCard(card) {
  return card?.type === "attack" && Boolean(card.damage || card.spreadDamage);
}

function canCardClash(card) {
  return isAttackCard(card) && !card.immediate && !card.spreadDamage;
}

function sceneObjectFireBurstDamage(target) {
  return BattleField.roundDamage(target?.sceneObject?.fireBurstDamage ?? 0);
}

function triggerSceneFireBurst(target, fromPlayer) {
  const burst = sceneObjectFireBurstDamage(target);
  if (!burst) return;
  state.ignitedObjectId = target.id;
  spawnVfx("vfx-impact", actorImpactPoint(target), { size: 280, tone: "#ecad67", duration: 620 });
  for (const actor of state.actors) {
    dealEffectDamage(actor, burst, "菌尘爆炸", { fromAttack: fromPlayer, element: "explosion", allGroupMembers: true });
  }
}

function cardDamageElement(card, node = state.node) {
  if (card.damageElement) return card.damageElement;
  if (isAttackCard(card) && card.school === CARD_SCHOOL.VIOLENCE && state.player.itemEffects?.flammable > node) return "fire";
}

function getPreviewCardDamage(card, targetNode = state.node, target = state.enemy, clash = false) {
  if (!card || (card.ignition && target === state.player)) return 0;
  const damage = calculateCardDamage(card, target, targetNode, clash);
  const burst = damage > 0 && cardDamageElement(card, targetNode) === "fire" && sceneObjectFireBurstDamage(target);
  if (burst) return burst;
  const targetDamage = target?.combatant ? knowledgeDamage(damage, target) : BattleField.roundDamage(damage);
  return targetDamage * (card.spreadDamage && isGroupBattle() ? Math.min(card.spreadTargets, window.GroupCombat.getAliveCount(state.enemy.group)) : 1);
}

function getPreviewDamageToTarget(card, tick, target, clash) {
  const damage = getPreviewCardDamage(card, tick, target ?? null, clash);
  if (!clash) return damage;
  const entry = getLeadEnemyEntry(target);
  return entry ? clashDamageToTarget(damage, getIntentDamage(intentOf(target, entry), entry, target)) : damage;
}

function getInterruptContribution(amount, actor = state.enemy, fromPlayer = true, node = state.node) {
  if (hasBattleStatus(actor, "softening", node)) return Math.max(0, amount);
  return Math.max(0, amount - (fromPlayer && getCombatModifiers().ignoreInterruptPoise ? 0 : actor.poise));
}

function getInterruptThreshold(actor, intent, node = state.node) {
  return (intent.interruptThreshold || 0) * (hasBattleStatus(actor, "dullness", node) ? 0.75 : 1);
}

function canInterruptGroupWithDamage(actor, node = state.node) {
  return hasBattleStatus(actor, "softening", node) || hasBattleStatus(actor, "dullness", node);
}

function canCardInterruptLeadIntent(card, effectiveCost, actor) {
  if (!actor?.combatant || !(card?.damage || card?.spreadDamage) || effectiveCost >= getLeadEnemyCountdown(actor)) return false;
  const entry = getLeadEnemyEntry(actor);
  if (!entry || isActorBroken(actor)) return false;
  const node = state.node + effectiveCost;
  if (actor.group && !canInterruptGroupWithDamage(actor, node)) return false;
  const interruptThreshold = getInterruptThreshold(actor, intentOf(actor, entry), node);
  if (!interruptThreshold) return false;
  let damage = getPreviewCardDamage(card, node, actor);
  // 击穿霸体时，用本次结算的全部疼痛预估打断，保留实际耐受。
  if (actor.superArmor) damage = BattleField.resolveHit({ ...actor }, damage).dealt;
  const contribution = getInterruptContribution(damage, actor, true, node);
  return contribution > 0 && contribution >= interruptThreshold - (entry.interruptDamage ?? 0);
}

function formatPercent(value) {
  return `${Math.round(value * 100)}%`;
}

function beginCardDrag(event, handIndex, source) {
  if (!state.active || state.choice || dragState || itemDrag || (event.button !== undefined && event.button !== 0)) return;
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
    pointerType: event.pointerType,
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
  window.addEventListener("blur", cancelActiveDrag);
}

function battlePointerTarget(x, y, cardTargets = null) {
  const surface = document.elementFromPoint(x, y);
  const onField = els.battleStage.contains(surface);
  const markerId = surface?.closest("[data-battle-actor]")?.dataset.battleActor;
  return { onField, actorId: markerId || (onField ? battleStage?.pickActor(x, y, cardTargets) : null) };
}

function syncActorOutline() {
  if (!battleStage) return;
  const aimId = dragState ? (dragState.valid ? dragState.targetId : null) : state.pointedActorId;
  const actor = state.active && !itemDrag && !sceneOverlayOpen() ? actorById(aimId) : null;
  const unit = BattleField.visible(actor) && !actor.itemId &&
    (!state.selection || BattleField.present(actor)) ? actor : null;
  const key = unit ? `${unit.id}:${stanceOf(unit)}` : null;
  if (key === state.outlineKey) return;
  state.outlineKey = key;
  const marker = unit && [...$("#battleActors").children].find((node) => node.dataset.battleActor === unit.id);
  if (marker) {
    const color = getComputedStyle(marker).getPropertyValue("--tone").trim();
    battleStage.setActorOutline(unit.id, color);
  } else battleStage.setActorOutline(null);
}

function trackBattlePointer(event) {
  if (!state.active || event.pointerType === "touch" || sceneOverlayOpen()) return;
  const { clientX: x, clientY: y } = event;
  state.battlePointer = { x, y };
  if (event.type === "pointermove") {
    battleStage?.setPointerFocus(x * 2 / window.innerWidth - 1, y * 2 / window.innerHeight - 1);
  }
  if (dragState || itemDrag) return;
  state.pointedActorId = battlePointerTarget(x, y).actorId;
  syncActorOutline();
}

// 指针停下后镜头还会跟进几帧，用最新的投影更新悬停和拖动目标。
function refreshBattleAim() {
  if (!state.active || !state.battlePointer || sceneOverlayOpen()) return;
  const { x, y } = state.battlePointer;
  if (dragState) return updateDragTarget(true);
  if (itemDrag) {
    if (itemDrag.ghost) updateItemDropHint(x, y);
    return;
  }
  state.pointedActorId = battlePointerTarget(x, y).actorId;
  syncActorOutline();
}

function clearBattlePointer() {
  state.battlePointer = null;
  state.pointedActorId = null;
  syncActorOutline();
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
  const travel = Math.hypot(event.clientX - dragState.pressX, event.clientY - dragState.pressY);
  if (travel >= 7) dragState.moved = true;
  const tilt = Math.max(-10, Math.min(10, dx / 18));
  dragState.ghost.style.left = `${event.clientX}px`;
  dragState.ghost.style.top = `${event.clientY}px`;
  dragState.ghost.style.setProperty("--drag-tilt", `${tilt}deg`);

  if (!battleStage) setParallax(event.clientX * 2 / window.innerWidth - 1, event.clientY * 2 / window.innerHeight - 1);
  updateDragTarget();
}

function updateDragTarget(cameraTurned = false) {
  if (!dragState) return;
  const { x, y, startX, startY } = dragState;
  const legal = BattleField.cardTargets(state.actors, dragState.card);
  const { onField, actorId: hitId } = battlePointerTarget(x, y, legal);
  if (cameraTurned && hitId === dragState.hitId && onField === dragState.onField) return;
  dragState.hitId = hitId;
  dragState.onField = onField;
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
  dragState.valid = Math.hypot(x - startX, y - startY) > 45 && (Boolean(actor) || (useReleaseZone &&
    x >= targetRect.left && x <= targetRect.right && y >= targetRect.top && y <= targetRect.bottom));

  syncActorOutline();
  dragState.ghost.classList.toggle("valid", dragState.valid);
  target.classList.toggle("drop-active", dragState.valid);
  if (dragState.valid && actor) {
    const tick = state.node + getEffectiveHandCardCost(dragState.handIndex);
    const clash = timelineClash(dragState.card, actor, tick - state.node);
    const damage = getPreviewDamageToTarget(dragState.card, tick, actor, clash);
    els.dragHint.textContent = `${dragState.card.name} → ${actor.name} · 第 ${tick} 刻${damage ? " · 攻击 " + damage : ""}`;
  } else if (dragState.valid) els.dragHint.textContent = `松手释放「${dragState.card.name}」`;
  else els.dragHint.textContent = legal.length > 1 ? "拖至要作用的单位" : "拖至目标或释放区松手";
}

function finishCardDrag(event) {
  if (!dragState || (event.pointerId !== undefined && event.pointerId !== dragState.pointerId)) return;
  event.preventDefault?.();
  if (dragState.moved) updateDrag(event);
  const { valid, ghost, startX, startY, handIndex, targetId } = dragState;

  const tapped = !dragState.moved && Math.hypot(event.clientX - dragState.pressX, event.clientY - dragState.pressY) < 7;
  if (!valid && !tapped) {
    ghost.classList.add("returning");
    ghost.style.left = `${startX}px`;
    ghost.style.top = `${startY}px`;
  }

  const origin = valid && !tapped ? ghost.getBoundingClientRect() : null;
  cleanupDrag(valid || tapped);
  if (valid || tapped) {
    playCard(handIndex, targetId, origin);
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
  window.removeEventListener("blur", cancelActiveDrag);
  state.hoveredCard = null;
  state.hoveredHandIndex = null;
  renderTimeline();
  if (!battleStage) resetParallax();
  state.pointedActorId = dragState.pointerType === "touch" || !state.battlePointer
    ? null : battlePointerTarget(dragState.x, dragState.y).actorId;
  dragState = null;
  syncActorOutline();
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
    line.classList.toggle("tolerance-text", entry.text.includes("耐受"));
    line.textContent = entry.text;
    return line;
  }));
}

function crossroadsLucy() {
  return actorById(activeBattle.encounter.story?.actorId);
}

function syncBattleSpeech() {
  const actor = state.active ? crossroadsLucy() : null;
  const barks = activeBattle?.encounter.story?.barks;
  let lines = null;
  if (barks && BattleField.present(actor)) {
    if (suppressionCost(actor)) lines = barks.suppressed;
    else if (actor.stance === "hostile") lines = barks.hostile;
    else if (actor.hp < actor.maxHp) lines = barks.injured;
    else if (state.enemy?.targetId === actor.id && BattleField.present(state.enemy)) lines = barks.threatened;
    else lines = barks.recovering;
  }
  if (state.speechLines === lines) return;
  clearTimeout(state.speechTimer);
  state.speechLines = lines;
  battleStage?.setSpeech(null, "");
  if (!lines?.length) return;

  const battle = state;
  let nextLine = 0;
  function speak() {
    if (state !== battle || !state.active || state.speechLines !== lines || !BattleField.present(actor)) return;
    battleStage?.setSpeech(actor.id, lines[nextLine++ % lines.length]);
    state.speechTimer = setTimeout(() => {
      battleStage?.setSpeech(null, "");
      state.speechTimer = setTimeout(speak, 3000);
    }, 4000);
  }
  state.speechTimer = setTimeout(speak, 1800);
}

function showStory(beat) {
  const line = activeBattle.encounter.story?.beats[beat];
  if (!line || state.storySeen.has(beat)) return;
  state.storySeen.add(beat);
  state.storyLine = line;
  renderBattleStory();
}

function renderBattleStory() {
  const panel = $("#battleStory");
  const text = $("#battleStoryText");
  panel.hidden = !state.storyLine;
  if (text.textContent === state.storyLine) return;
  text.textContent = state.storyLine;
  text.scrollTop = 0;
}

function showBanner(text, variant = "") {
  els.actionBanner.textContent = text;
  els.actionBanner.classList.remove("show");
  els.actionBanner.classList.toggle("clash-banner", variant === "clash");
  els.actionBanner.classList.toggle("break-banner", variant === "break");
  els.actionBanner.classList.toggle("control-banner", variant === "control");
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
  return getVfxPoint(els.playerDropZone, .5, battleStage ? .9 : .48);
}

function getPlayerDamageNumberPoint() {
  return getVfxPoint($('[data-battle-actor="player"] :is(.unit-hp,.unit-pain-track)') || els.playerDropZone);
}

function getEnemyDamageNumberPoint(unitId) {
  if (battleStage) return stageImpactPoint(battleStage.getEnemyScreenPoint(unitId));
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

function spawnDamageNumber(target, amount, { pain = false, unitId } = {}) {
  if (!els.vfxLayer || amount <= 0) return;
  const point = target === "player" ? getPlayerDamageNumberPoint() : target === "enemy" ? getEnemyDamageNumberPoint(unitId) : actorImpactPoint(target);
  const node = document.createElement("span");
  node.className = `damage-number damage-number-${target === "player" ? "player" : "enemy"}`;
  node.classList.toggle("damage-number-pain", pain);
  node.textContent = pain ? `疼痛 ${amount}` : `-${amount}`;
  const x = point.x + (Math.random() - .5) * 24;
  node.style.left = `${x}px`;
  node.style.top = `${point.y}px`;
  els.vfxLayer.appendChild(node);
  if (target === "player" && pain) {
    // 疼痛跳字较宽，弹跳放大时需要让开左侧边缘。
    node.style.left = `${Math.max(x, node.offsetWidth * 1.28 + 8)}px`;
  }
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
  if (isAttackCard(card)) return;
  const player = getPlayerImpactPoint();
  const targetsEnemyNow = targetsEnemy(card);
  const target = actorImpactPoint(unit);
  const tone = card.type === "ritual" ? "#a576ad" : card.type === "defense" ? "#91b7cc" : card.type === "restoration" ? "#8cad7e" : "#d7c19e";
  spawnVfx("vfx-cast", target, { size: targetsEnemyNow ? 112 : 96, tone, duration: 620 });
  if (unit !== state.player) spawnTrail({ x: player.x, y: player.y + 55 }, target, tone);
}

function playPlayerAttackVfx(card, target, hit, damage) {
  const points = hit.hit?.length && battleStage
    ? hit.hit.map((id) => stageImpactPoint(battleStage.getEnemyScreenPoint(id)))
    : [actorImpactPoint(target)];
  let kind = "slash";
  if (hit.immune || !damage) kind = "guard";
  else if (cardDamageElement(card) === "fire") kind = "fire";
  else if (card.spreadDamage) kind = "sweep";
  else if (damage >= 25) kind = "heavy";
  else if (card.id === "quick" || card.id === "thrust") kind = "thrust";
  BattleImpact.play(els.vfxLayer, points[0], kind);
  for (const point of points.slice(1)) BattleImpact.play(els.vfxLayer, point, "spark");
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
  if (type === "clash" || type === "parry" || type === "break") {
    const point = target ? actorImpactPoint(target) : enemy;
    if (type === "clash") {
      point.x = (point.x + player.x) / 2;
      point.y = (point.y + player.y) / 2;
    }
    BattleImpact.play(els.vfxLayer, type === "parry" ? player : point, "clash");
    return;
  }
  const effects = {
    evade: ["vfx-evade", player, 130, "#c7d4df"],
    focus: ["vfx-focus", enemy, 158, "#d4a16e"],
    guard: ["vfx-guard", player, 148, "#8eb6ca"],
    delay: ["vfx-delay", enemy, 170, "#a379ba"],
    heal: ["vfx-heal", player, 148, "#91b780"],
    draw: ["vfx-draw", player, 138, "#d4b77a"],
    ignition: ["vfx-ignition", enemy, 142, "#df7943"],
    interrupt: ["vfx-interrupt", enemy, 230, "#f3c36f"],
    suppress: ["vfx-suppress", player, 170, "#dab7fa"],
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
      const reason = card.minIntentTime ? `目标的行动至少需要剩余 ${card.minIntentTime} 时刻。` :
        card.requiresWorms ? "目标需要至少 1 层蠕虫寄生。" : "当前没有可作用的目标。";
      addLog(reason);
      renderLogs();
      return null;
    }
    return defaultCardTarget(card);
  }
  const requiresSelection = card.requiresTargetSelection || (activeBattle.scene &&
    (legal[0].sceneObject || legal[0].sceneUnit?.interaction) && targetsEnemy(card));
  if (legal.length === 1 && !requiresSelection) return legal[0];
  selectBattleTarget(legal, card.name, select, { card });
  return null;
}

function cancelTargetSelection() {
  state.selection = null;
  renderBattleActions();
}

function selectBattleTarget(legal, label, select, { card, skillId }) {
  state.selection = { legal, select, label, card, skillId };
  state.itemMenu = false;
  renderBattleActions();
  $("#battleActors .eligible .unit-status, #battleActors .player-marker.eligible")?.focus();
}

function battleHudVisible() {
  return Boolean(state.choice) || (state.hudExpanded ?? true);
}

function sceneOverlayOpen() {
  return $("#battleDeckDialog").open || Boolean(activeBattle?.scene?.isOverlayOpen?.());
}

function canMoveBattleCamera() {
  return state.active && !dragState && !itemDrag && !state.choice && !sceneOverlayOpen();
}

function showBattleDeck(itemId = null) {
  if (!state.active || processingActions || sceneOverlayOpen()) return;
  cancelActiveDrag();
  cancelItemDrag();
  hideTimelineTooltip();
  const locations = new Map();
  const instances = new Map(activeBattle.cardInstances.map((card) => [card.instanceId, card]));
  for (const [pile, label] of [["deck", "抽牌堆"], ["hand", "手牌"], ["discard", "弃牌堆"], ["exhausted", "移出区"]]) {
    for (const card of state[pile]) {
      instances.set(card.instanceId, card);
      locations.set(card.instanceId, label);
    }
  }
  showDeckCollection([...instances.values()], { locations, itemId });
}

function showDeckCollection(instances, { locations, itemId } = {}) {
  const item = BATTLE_ITEMS[itemId];
  const cards = [...instances].sort((a, b) => CARD_LIBRARY[a.cardId].name.localeCompare(CARD_LIBRARY[b.cardId].name, "zh-CN"));
  $("#battleDeckTitle").textContent = item ? `${item.name} · 选择卡牌` : "当前卡组";
  $("#battleDeckSummary").textContent = item ? item.description : `共 ${cards.length} 张 · 按卡名排列 · 每份副本单独显示基础费用与透支`;
  const list = $("#battleDeckCards");
  list.replaceChildren();
  for (const instance of cards) {
    if (item && !canApplyBattleItem(itemId, instance)) continue;
    const card = locations ? getBattleCard(instance) : window.CardInstances.describe(instance, CARD_LIBRARY);
    const entry = document.createElement("article");
    entry.className = "collection-entry";
    entry.dataset.instanceId = instance.instanceId;
    const face = document.createElement("div");
    face.className = `card battle-card-face collection-card battle-deck-card ${card.type}${card.fatigue ? " fatigue" : ""}`;
    face.dataset.cardArt = card.id;
    if (card.school) face.dataset.school = card.school;
    const footer = locations ? `${locations.get(instance.instanceId) || "本场卡组"}${instance.temporary ? " · 临时" : ""}` : "";
    const attackCost = locations ? getEffectiveCardCost(card, getHandCardCostDelta(state.hand.indexOf(instance))) : undefined;
    face.innerHTML = battleCardFaceMarkup(card, CARD_LIBRARY[instance.cardId].cost, "", footer, { attackCost });
    entry.append(face);
    if (item) {
      const number = activeBattle.cardInstances.indexOf(instance) + 1;
      const after = Math.max(0, instance.fatigue - item.fatigueRelief);
      const use = appendText(entry, "button", `副本 ${number} · 透支 ${instance.fatigue} → ${after}`, "deck-item-use");
      use.addEventListener("click", () => {
        $("#battleDeckDialog").close();
        useBattleItem(itemId, { target: instance });
      });
    } else appendCardWorldEffect(entry, card);
    list.append(entry);
  }
  if (!list.childElementCount) list.textContent = item ? "当前没有透支的卡牌。" : "当前卡组为空。";
  $("#battleDeckDialog").showModal();
}

function renderBattleHud() {
  const expanded = battleHudVisible();
  const hand = $("#battleHand");
  const commands = $("#battleCommands");
  const toggle = $("#toggleBattleHud");
  if (!expanded) {
    clearCardMotion();
    if (hand.contains(document.activeElement) || commands.contains(document.activeElement)) toggle.focus({ preventScroll: true });
  }
  hand.inert = commands.inert = !expanded;
  toggle.setAttribute("aria-expanded", String(expanded));
  toggle.setAttribute("aria-label", expanded ? "收起手牌" : "展开手牌");
  toggle.disabled = !state.active || Boolean(state.choice);
  $(".battle-layout").classList.toggle("hud-closed", !expanded);
}

function toggleBattleHud() {
  if (!state.active || sceneOverlayOpen() || state.choice) return;
  state.hudExpanded = !battleHudVisible();
  if (!state.hudExpanded) {
    cancelActiveDrag();
    cancelItemDrag();
    state.selection = null;
    state.itemMenu = false;
    state.hoveredCard = null;
    state.hoveredHandIndex = null;
  }
  renderAll();
}

function renderBattleActions() {
  syncSceneObjectAccess();
  const hostiles = BattleField.hostiles(state.actors);
  $("#viewBattleDeck").disabled = !state.active || processingActions;
  renderBattleHud();
  renderBattleSkills();
  const leaveStatus = $("#battleExitStatus");
  let leaveText = "";
  if (state.active) {
    if (hostiles.length) leaveText = "有敌对单位 · 无法离开";
    else if (processingActions) leaveText = "无敌对单位 · 行动结算中";
    else if (state.choice) leaveText = "无敌对单位 · 等待选择";
    else leaveText = "无敌对单位 · 可以离开";
  }
  if (leaveStatus.textContent !== leaveText) leaveStatus.textContent = leaveText;
  leaveStatus.toggleAttribute("data-hostile", hostiles.length > 0);
  els.escapeBattleButton.disabled = !state.active || processingActions || Boolean(state.choice) || hostiles.length > 0;
  els.escapeBattleButton.title = hostiles.length ? "敌对：" + hostiles.map((actor) => actor.name).join("、") : "离开当前现场";
  $("#battleItems").disabled = !state.active || processingActions || Boolean(state.choice);
  $("#battleItems").setAttribute("aria-expanded", String(state.itemMenu));
  $("#battleItemMenu").classList.toggle("hidden", !state.itemMenu);
  let hasItems = false;
  const itemButtons = $("#battleItemMenu").querySelectorAll("[data-battle-item]");
  for (const button of itemButtons) {
    const itemId = button.dataset.battleItem;
    const amount = activeBattle.items[itemId] || 0;
    const cost = getBattleItemCost(BATTLE_ITEMS[itemId]);
    button.querySelector("small").textContent = `×${amount} · ${cost} 刻`;
    button.setAttribute("aria-label", `${BATTLE_ITEMS[itemId].name}，持有 ${amount} 份，消耗 ${cost} 刻`);
    button.disabled = !state.active || amount < 1 || processingActions || Boolean(state.choice);
    button.hidden = amount < 1;
    hasItems ||= amount > 0;
  }
  $("#battleItemsEmpty").hidden = hasItems;
  const aimingSkill = Boolean(state.selection?.skillId);
  els.game.classList.toggle("aiming-skill", aimingSkill);
  $("#battleActionHint").textContent = aimingSkill
    ? state.selection.label + " · 选择目标 · 右键或 Esc 取消"
    : state.selection
    ? state.selection.label + (state.selection.place ? " · 选择单位或战场空地" : " · 选择目标") : "";
  $(".target-selection").hidden = !state.selection;
  renderUnitMarkers();
  renderTimeline();
}

function canTalkToSceneUnit(actor) {
  const kind = actor.sceneUnit?.interaction?.kind;
  if (!kind || kind === "none" || BattleField.hostiles(state.actors).length) return false;
  return actor !== crossroadsLucy() || !BattleField.present(state.enemy);
}

function activateUnit(actor) {
  syncSceneObjectAccess();
  if (!state.active || processingActions || state.choice || sceneOverlayOpen() || !BattleField.visible(actor)) return;
  if (actor.sceneObject && actor.sceneUntargetable) return;
  if (state.selection) {
    if (!state.selection.legal.includes(actor)) return;
    const selection = state.selection;
    state.selection = null;
    selection.select(actor.id);
    renderBattleActions();
  } else if (actor.sceneObject || canTalkToSceneUnit(actor)) {
    clearBattlePointer();
    activeBattle.scene.onInteract(actor.sceneUnit);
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
  return svg;
}

function shatterIntentCard(entry, depleted = false) {
  const card = intentCards.get(entry);
  const marker = card?.parentElement;
  if (!card?.isConnected || marker.classList.contains("intent-shattering") ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const layout = card.closest(".battle-layout");
  const bounds = card.getBoundingClientRect();
  const origin = layout.getBoundingClientRect();
  const effect = appendText(layout, "div", "", "intent-shatter");
  effect.setAttribute("aria-hidden", "true");
  effect.style.left = `${bounds.left - origin.left}px`;
  effect.style.top = `${bounds.top - origin.top}px`;
  effect.style.width = `${bounds.width}px`;
  effect.style.height = `${bounds.height}px`;
  for (const side of ["left", "right"]) {
    const shard = appendText(effect, "div", "", `overhead-intent intent-shard intent-shard-${side}`);
    shard.dataset.kind = card.dataset.kind;
    shard.append(...Array.from(card.children, (part) => part.cloneNode(true)));
    if (depleted) {
      const remaining = shard.querySelector(".intent-remaining");
      if (remaining) remaining.textContent = "0";
      shard.querySelector(".intent-fill")?.remove();
    }
  }

  const animation = effect.getAnimations().find((item) => item.animationName === "intent-shatter-fade");
  if (!animation) {
    effect.remove();
    return;
  }
  marker.classList.add("intent-shattering");
  const cleanup = () => {
    effect.remove();
    marker.classList.remove("intent-shattering");
  };
  animation.finished.then(cleanup, cleanup);
}

function renderIntentCard(marker, entry, icon, category, damage, interrupt) {
  const { countdown } = entry;
  const previousFill = intentCards.get(entry)?.querySelector(".intent-fill");
  const card = appendText(marker, "button", "", "overhead-intent");
  intentCards.set(entry, card);
  card.type = "button";
  card.dataset.kind = icon;
  card.title = [category, icon === "control" && "控制", damage == null ? "" : "伤害 " + damage, countdown + " 刻后",
    interrupt?.label].filter(Boolean).join(" · ");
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
  const symbol = icon === "control" ? "grasp" : icon;
  appendHudIcon(main, symbol).classList.add("intent-outline");
  // 同一意图会在每刻重绘，沿用填色图层，让尚未结束的下降动画继续播放。
  const fill = previousFill || appendHudIcon(main, symbol);
  if (previousFill) main.append(fill);
  fill.classList.add("intent-fill");
  const previousClip = fill.style.clipPath;
  fill.style.clipPath = `inset(${(1 - (interrupt?.fraction ?? 1)) * 100}% 0 0)`;
  const clip = fill.style.clipPath;
  if (previousClip && previousClip !== clip && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    fill.animate({ clipPath: [previousClip, clip] }, { duration: 180, easing: "ease-out" });
  }
  if (damage != null) appendText(main, "b", damage, "intent-damage");
  if (icon === "control") appendText(main, "b", "控制", "intent-control");
  const clock = appendText(card, "span", "", "intent-countdown");
  appendHudIcon(clock, "hourglass");
  appendText(clock, "b", countdown);
  if (interrupt) appendText(card, "b", interrupt.points, "intent-remaining");
}

function renderUnitMarkers() {
  const root = $("#battleActors");
  const actors = state.actors.filter(BattleField.visible);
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
      if (actor.itemId) button.dataset.item = actor.itemId;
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
    const broken = isActorBroken(actor);
    let plan = "";
    if (broken) {
      plan = `失衡 · ${actor.breakRemaining} 刻，补牌耗时 ${getRefillCost()} 刻`;
    } else if (next) {
      const intent = describeIntent(actor, next);
      const attacking = intent.icon === "attack";
      const interrupt = intent.interrupt;
      renderIntentCard(button, next, intent.icon, intent.text, attacking ? intent.damage : null, interrupt);
      plan = intent.text + " · " + next.countdown + " 刻";
      if (attacking && intent.damage != null) plan += " · 伤害 " + intent.damage;
      if (interrupt) plan += " · " + interrupt.label;
    }
    const statusButton = player ? button : appendText(button, "button", "", "unit-status");
    statusButton.type = "button";
    const label = player ? "失名猎人" : actor.name;
    appendText(statusButton, "strong", label, "unit-name");
    const suppression = suppressionCost(actor) ? "被压制 · 行动 +1 刻" : "";
    if (suppression) {
      const badge = appendText(statusButton, "span", "", "unit-suppression");
      appendHudIcon(badge, "control");
      appendText(badge, "span", suppression);
    }
    const vitals = appendText(statusButton, "span", "", "unit-vitals");
    const object = actor.sceneObject;
    const tolerance = actor.pacified ? 0 : actor.tolerance || 0;
    const pain = actor.pain || 0;
    const pendingTolerance = tolerance > 0 && actor.suppression?.startedAt === state.node;
    const showPain = tolerance > 0 ? !pendingTolerance : activeBattle.cardTest && pain > 0;
    const showPainBar = tolerance > 0 || showPain;
    const toleranceLabel = showPainBar ? `耐受 ${tolerance}${pendingTolerance ? "（下刻生效）" : ""}` : "";
    const painLabel = showPain ? `疼痛 ${pain}` : "";
    const destroyed = object && actor.hp === 0;
    const traits = [object?.hard && "强韧", object?.invulnerable && "无敌", object?.unstable && "不稳定",
      object?.selfHealing && "自愈", object && actor.sceneUntargetable && "未满足交互条件"].filter(Boolean);
    if (object && actor.sceneUntargetable) statusButton.setAttribute("aria-disabled", "true");
    const hp = object ? (destroyed ? "已破坏" : String(actor.hp)) :
      actor.sceneUntargetable ? "" : actor.hp + "/" + actor.maxHp + " HP" + (actor.block ? " · 格挡 " + actor.block : "");
    if (object) {
      vitals.classList.add("object-vitals");
      vitals.classList.toggle("destroyed", destroyed);
      appendText(vitals, "span", hp, "unit-health");
      for (const trait of traits) appendText(vitals, "span", trait, "unit-state");
    } else if (hp) {
      if (actor.group || !showPainBar) {
        const bar = appendText(vitals, "span", "", "unit-hp");
        for (const unit of actor.group?.units || [actor]) {
          const track = appendText(bar, "i", "");
          track.title = unit.hp + "/" + unit.maxHp + " HP";
          appendText(track, "b", "").style.width = 100 * Math.max(0, unit.hp) / unit.maxHp + "%";
        }
      }
      appendText(vitals, "span", hp, "unit-health");
    } else {
      vitals.hidden = true;
    }
    if (showPainBar) {
      const painRow = appendText(statusButton, "span", "", "unit-pain");
      appendText(painRow, "span", toleranceLabel, "tolerance-text");
      const track = appendText(painRow, "span", "", "unit-pain-track");
      track.setAttribute("aria-hidden", "true");
      appendText(track, "span", "").style.width = `${showPain ? 100 * pain / (tolerance + pain) : 0}%`;
      if (showPain) appendText(painRow, "span", painLabel, "pain-text");
    }
    let poiseStatus = "";
    if (actor.combatant && actor.stance === "hostile" && (!actor.group || hasBattleStatus(actor, "corrosion")) && !actor.pacified && !actor.sceneUntargetable) {
      poiseStatus = broken ? "失衡 " + actor.breakRemaining + " 刻" : "平衡点 " + actor.poise + "/" + getEnemyMaxPoise(actor);
      const poiseRow = appendText(statusButton, "span", "", "unit-poise");
      poiseRow.setAttribute("aria-hidden", "true");
      if (broken) appendText(poiseRow, "span", poiseStatus, "unit-state");
      for (let point = 0; point < actor.poise; point++) appendText(poiseRow, "span", "", "unit-poise-dot");
    }
    const status = actor.pacified
      ? ["正在进食" + (actorById(actor.targetId)?.itemId ? " · 朝向新鲜血肉" : "")]
      : actorStatus(actor);
    if (actor.pacified && actor.hp > 0 && actor.observation) status.push(`被观察 ${actor.observation}`);
    const statusLine = status.join(" · ");
    if (statusLine) {
      appendText(actor.group || player || actor.sceneObject ? statusButton : vitals, "span", statusLine, "unit-state");
    }
    const visibleStatus = [statusLine, toleranceLabel, painLabel].filter(Boolean).join(" · ");
    const canTalk = !state.selection && canTalkToSceneUnit(actor);
    const summary = [label, STANCE_LABELS[stanceOf(actor)], canTalk && "对话", object && "物件", ...traits, plan, suppression, !broken && poiseStatus]
      .filter(Boolean).join(" · ");
    const description = visibleStatus ? summary + " · " + visibleStatus : summary;
    const healthDescription = object && !destroyed ? `生命 ${hp}` : hp;
    statusButton.title = [label, healthDescription, ...traits, suppression, poiseStatus, visibleStatus].filter(Boolean).join(" · ");
    statusButton.setAttribute("aria-label", actor.itemId ? description : [description, healthDescription].filter(Boolean).join(" · "));
    statusButton.setAttribute("aria-pressed", String(actor.id === state.inspectedId));
    if (actor.id === state.inspectedId && !state.selection) {
      detail.textContent = summary;
      if (visibleStatus) {
        detail.append(" · ");
        const detailStatus = appendText(detail, "span", statusLine, "unit-state");
        if (showPainBar) {
          if (statusLine) detailStatus.append(" · ");
          appendText(detailStatus, "span", toleranceLabel, "tolerance-text");
          if (showPain) {
            detailStatus.append(" · ");
            appendText(detailStatus, "span", painLabel, "pain-text");
          }
        }
      }
    }
  }
  battleStage?.setLabels([...root.querySelectorAll(".field-label")]);
  syncActorOutline();
  syncBattleSpeech();
}

function acceptsBattleFlesh(actor) {
  return BattleField.present(actor) && !actor.sceneUntargetable && actor.acceptsFlesh && !actor.pacified;
}

function canApplyBattleItem(itemId, target) {
  if (BATTLE_ITEMS[itemId]?.target === "card") return target?.fatigue > 0 && activeBattle.cardInstances.includes(target);
  if (!BattleField.present(target) || target.sceneUntargetable) return false;
  const item = BATTLE_ITEMS[itemId];
  if (!item) return false;
  if (item.target === "self") return target === state.player;
  if (item.target === "enemy") {
    if (!target.combatant || target.pacified || stanceOf(target) !== "hostile") return false;
    if (target.group && !item.statusId) return false;
    if (itemId === "divineMolt") return !target.divineMolt;
    return true;
  }
  return (acceptsBattleFlesh(target) ||
    ((target === state.player || target.canEatFlesh) && target.hp < target.maxHp));
}

// 这里只记下针对腐殖者的干预，真正脱险后才由路口结算为获救。
function noteCrossroadsAid(actor) {
  const survivor = crossroadsLucy();
  if (actor === state.enemy && BattleField.present(survivor) && actor.targetId === survivor.id) {
    survivor.helpedByPlayer = true;
  }
}

function feedBattleFlesh(actor, baitId = null) {
  if (!acceptsBattleFlesh(actor)) return;
  const target = actorById(actor.suppression?.targetId);
  const freedLucy = target && target === crossroadsLucy() && target.stance !== "hostile";
  noteCrossroadsAid(actor);
  if (actor.suppression) releaseSuppression({ resumeIntents: false }, actor);
  BattleField.feed(actor, baitId);
  actor.tolerance = 0;
  BattleField.clearPain(actor);
  addLog(actor.name + "低头进食，留在原地。", "good");
  if (freedLucy) showStory("lure");
}

function landBattleItem(itemId, target, ground) {
  const item = BATTLE_ITEMS[itemId];
  if (item.fatigueRelief) {
    const removed = Math.min(target.fatigue, item.fatigueRelief);
    target.fatigue -= removed;
    addLog(`「${CARD_LIBRARY[target.cardId].name}」清除 ${removed} 层透支，剩余 ${target.fatigue} 层。`, "good");
    return;
  }
  if (item.statusId) return applyBattleStatus(target, item.statusId, 10);
  if (item.status) {
    (target.itemEffects ||= {})[itemId] = state.node + 10;
    addLog(`${target.name}获得${item.status}，持续 10 刻。`, "good");
    return;
  }
  if (itemId === "worm") return changeCombatStacks(target, "worms", 1);
  if (itemId === "rotBalm") return changeCombatStacks(target, "painDamping", 1);
  if (itemId === "divineMolt") {
    target.divineMolt = true;
    return;
  }
  if (ground) {
    let id;
    do { id = `item_${++state.nextItemActor}`; } while (actorById(id));
    const bait = { id, itemId, name: BATTLE_ITEMS[itemId].name, stance: "neutral", hp: 1, maxHp: 1, block: 0, intents: [] };
    state.actors.push(bait);
    battleStage?.addItemActor(bait, ground);
    addLog(bait.name + "落在战场上。", "good");
    const eater = state.actors.find(acceptsBattleFlesh);
    if (eater) feedBattleFlesh(eater, id);
  } else if (acceptsBattleFlesh(target)) {
    feedBattleFlesh(target);
  } else {
    const healed = Math.min(BATTLE_ITEMS[itemId].heal, target.maxHp - target.hp);
    target.hp += healed;
    if (healed) recordBattleNpcHp(target, "battle_item");
    playStatusVfx("heal", target);
    addLog(`${target.name}食用新鲜血肉，恢复 ${healed} 点生命。`, "good");
  }
}

function getBattleItemCost(item) {
  return isTimelineStatic() ? 0 : item.cost + suppressionCost(state.player);
}

function useBattleItem(itemId, { target, ground }) {
  const item = BATTLE_ITEMS[itemId];
  if (!item || !state.active || !battleHudVisible() || sceneOverlayOpen() || processingActions || state.choice) return;
  syncScenePlayer();
  if ((ground && item.target !== "flesh") || !activeBattle.items[itemId] || (!ground && !canApplyBattleItem(itemId, target))) return;
  state.selection = null;
  state.itemMenu = false;
  enqueueAction(async () => {
    const cost = getBattleItemCost(item);
    state.freeClashOnNextAction = false;
    const land = () => {
      if (!ground && !canApplyBattleItem(itemId, target)) {
        addLog(item.name + "未能作用于目标。");
        return;
      }
      consumeBattleMaterial(itemId);
      landBattleItem(itemId, target, ground);
    };
    showBanner(item.name);
    addLog(`使用「${item.name}」，消耗 ${cost} 时刻。`, "good");
    renderBattleActions();
    if (cost === 0) land();
    for (let step = 1; step <= cost && state.active; step++) {
      await waitForTimelineStep();
      await advanceNode(null, null, step === cost ? land : null);
    }
    renderAll();
    checkBattleEnd();
  });
}

function battleItemDrop(itemId, x, y) {
  const surface = document.elementFromPoint(x, y);
  const onField = els.battleStage.contains(surface);
  const actorId = surface?.closest("[data-battle-actor]")?.dataset.battleActor ||
    (onField && battleStage?.pickActor(x, y));
  if (actorId) {
    const target = actorById(actorId);
    return canApplyBattleItem(itemId, target) ? { target } : null;
  }
  const ground = itemId === "freshFlesh" && onField && battleStage?.groundPoint(x, y);
  return ground ? { ground } : null;
}

function updateItemDrag(event) {
  if (event.pointerId !== itemDrag?.pointerId) return;
  if (!itemDrag.ghost && Math.hypot(event.clientX - itemDrag.x, event.clientY - itemDrag.y) < 7) return;
  event.preventDefault();
  const { itemId } = itemDrag;
  if (!itemDrag.ghost) {
    itemDrag.ghost = appendText(document.body, "span", BATTLE_ITEMS[itemId].icon, "battle-item-ghost");
    itemDrag.ghost.setAttribute("aria-hidden", "true");
    els.game.classList.add("dragging");
  }
  const { ghost } = itemDrag;
  ghost.style.left = `${event.clientX}px`;
  ghost.style.top = `${event.clientY}px`;
  updateItemDropHint(event.clientX, event.clientY);
}

function updateItemDropHint(x, y) {
  const { itemId, ghost } = itemDrag;
  const drop = battleItemDrop(itemId, x, y);
  ghost.classList.toggle("valid", Boolean(drop));
  for (const marker of $("#battleActors").children) {
    marker.classList.toggle("drop-active", drop?.target?.id === marker.dataset.battleActor);
  }
  els.dragHint.textContent = drop?.target ? `松手使用 · ${drop.target.name}` :
    drop?.ground ? "松手投到空地" : itemId === "freshFlesh" ? "拖到可接收的单位或战场空地" :
    BATTLE_ITEMS[itemId].target === "self" ? "拖到自己身上" : "拖到敌方单位";
}

function cancelItemDrag() {
  if (!itemDrag) return;
  if (itemDrag.ghost) {
    itemDrag.ghost.remove();
    els.game.classList.remove("dragging");
    for (const marker of $("#battleActors").children) marker.classList.remove("drop-active");
  }
  itemDrag = null;
  window.removeEventListener("pointermove", updateItemDrag);
  window.removeEventListener("pointerup", finishItemDrag);
  window.removeEventListener("pointercancel", cancelItemDrag);
}

function finishItemDrag(event) {
  if (event.pointerId !== itemDrag?.pointerId) return;
  const { itemId, ghost } = itemDrag;
  cancelItemDrag();
  if (!ghost) return;
  suppressItemClick = true;
  setTimeout(() => { suppressItemClick = false; }, 0);
  const drop = battleItemDrop(itemId, event.clientX, event.clientY);
  if (drop) useBattleItem(itemId, drop);
}

function beginItemDrag(event, itemId) {
  if (event.button !== 0 || !state.active || processingActions || state.choice || dragState || itemDrag) return;
  clearBattlePointer();
  itemDrag = { itemId, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  window.addEventListener("pointermove", updateItemDrag, { passive: false });
  window.addEventListener("pointerup", finishItemDrag);
  window.addEventListener("pointercancel", cancelItemDrag);
}

function suppressionCost(actor) {
  return Number(Boolean(actor && suppressionSources(actor).length));
}

function suppressionSources(target) {
  return state.actors.filter((actor) => actor.suppression?.targetId === target.id);
}

function interruptFlee(actor) {
  const index = actor?.intents.findIndex((entry) => entry.action === "flee" && (entry.windup ?? actor.fleeWindup) > 0);
  if (index >= 0) {
    [actor.interruptedFlee] = actor.intents.splice(index, 1);
    if (index === 0) changeCombatStacks(actor, "ignition", -1);
  }
}

function resistEnemyDebuff(target, effect) {
  if (target !== state.player) return false;
  const mods = getCombatModifiers();
  if ((effect === "压制" && mods.suppressionImmunity) || (state.recovering && mods.recoveryImmunity)) {
    addLog(`你免疫了${effect}。`, "good");
    return true;
  }
  if (!target.protection) return false;
  target.protection--;
  addLog(`1 层防护抵消了${effect}。`, "good");
  return true;
}

function beginSuppression(enemy, target) {
  if (resistEnemyDebuff(target, "压制")) return;
  const alreadySuppressed = suppressionCost(target);
  enemy.suppression = { targetId: target.id, startedAt: state.node, pendingPlayerAggro: false };
  const tolerance = 10;
  enemy.tolerance = (enemy.tolerance || 0) + tolerance;
  enemy.intents.length = 0;
  interruptFlee(target);
  if (!alreadySuppressed && target.intents[0]) target.intents[0].countdown++;
  showBanner(`${timelineActorName(target)}被压制`, "control");
  spawnTrail(actorImpactPoint(enemy), actorImpactPoint(target), "#c4a7e2");
  playStatusVfx("suppress", target);
  battleStage?.setSuppressedActor(target, { sourceId: enemy.id });
  addLog(`${enemy.name}压制了${target.name}，获得 ${tolerance} 点耐受，下刻生效。`, "damage");
  if (target === crossroadsLucy() && target.stance !== "hostile") showStory("pounced");
}

function releaseSuppression({ fromAttack = false, resumeIntents = true } = {}, enemy = state.enemy) {
  const suppression = enemy.suppression;
  if (!suppression) return;
  const target = actorById(suppression.targetId);
  enemy.suppression = null;
  battleStage?.setSuppressedActor(null, { sourceId: enemy.id });
  enemy.intents.length = 0;
  if (target?.interruptedFlee && !suppressionCost(target)) {
    if (BattleField.present(target)) {
      const flee = target.interruptedFlee;
      target.intents.unshift({ ...flee, countdown: flee.windup ?? target.fleeWindup });
    }
    delete target.interruptedFlee;
  }
  if (target) addLog(`${target.name}解除压制。`, "good");
  if (!resumeIntents || !BattleField.present(enemy)) return;
  if (suppression.pendingPlayerAggro) {
    const wasFacingPlayer = enemy.targetId === "player";
    turnAgainstPlayer(enemy);
    if (fromAttack && !wasFacingPlayer && enemy.targetId === "player" &&
        target === crossroadsLucy() && BattleField.present(target) && target.stance !== "hostile") {
      showStory("aggro");
    }
  }
  if (!enemy.pacified) ensureEnemyIntentQueue(enemy);
}

function addHumusSpore(target) {
  if (resistEnemyDebuff(target, "寄生")) return;
  let instanceId;
  do {
    instanceId = `spore_${++state.nextSporeInstance}`;
  } while (activeBattle.cardInstances.some((card) => card.instanceId === instanceId) ||
    state.exhausted.some((card) => card.instanceId === instanceId) ||
    state.actors.some((actor) => actor.cardInstances?.some((card) => card.instanceId === instanceId)));
  const instance = { instanceId, cardId: "humusSpore", fatigue: 0 };
  if (target === state.player) {
    activeBattle.cardInstances.push(instance);
    activeBattle.addedSpores.add(instance);
    state.deck.push(instance);
  } else {
    (target.cardInstances ||= []).push(instance);
  }
  addLog(`${target.name}的牌组加入了「腐殖孢子」。`, "damage");
}

function turnAgainstPlayer(actor) {
  if (!BattleField.present(actor) || actor.sceneObject || (actor.stance === "hostile" && actor.targetId === "player" && !actor.pacified)) return;
  actor.stance = "hostile";
  noteCrossroadsAid(actor);
  if (actor.suppression) {
    if (actor.suppression.targetId !== "player") actor.suppression.pendingPlayerAggro = true;
    return;
  }
  actor.targetId = "player";
  actor.pacified = false;
  if (actor.combatant?.combatEnabled) ensureEnemyIntentQueue(actor);
  if (activeBattle.scene) {
    state.sceneCombatants.add(actor);
    beginCompanionFlight(actor);
  }
  if (state.active) applyBattleOpening();
  addLog(actor.name + "转向你，显露敌意。", "damage");
}

function accountForDeparture(actor) {
  for (const source of suppressionSources(actor)) releaseSuppression({}, source);
  for (const other of state.actors) {
    if (other.targetId !== actor.id) continue;
    if (other.hostileOnTargetLoss) turnAgainstPlayer(other);
    else {
      other.targetId = null;
      other.intents.length = 0;
    }
  }
}

function playCard(handIndex, targetId, origin) {
  if (sceneOverlayOpen()) return;
  if (state.choice?.kind === "hand") {
    completeHandChoice(handIndex);
    return;
  }
  if (state.choice?.kind === "deck") {
    completeDeckChoice(handIndex);
    return;
  }
  if (!state.active || !battleHudVisible() || (activeBattle.scene && processingActions) || handIndex < 0 || handIndex >= state.hand.length) return;
  syncScenePlayer();
  const selectedCard = getBattleCard(state.hand[handIndex]);
  if (!selectedCard) return;
  if (isRitualCardLocked(selectedCard)) {
    addLog(`你的心脏仍在跳动，秘仪拒绝回应「${selectedCard.name}」。`, "damage");
    renderLogs();
    return;
  }
  const restriction = cardPlayRestriction(selectedCard);
  if (restriction) {
    addLog(`「${selectedCard.name}」${restriction}。`, "damage");
    renderLogs();
    return;
  }
  const target = requestCardTarget(selectedCard, targetId, (id) => {
    const index = state.hand.indexOf(selectedCard.instance);
    if (index >= 0) playCard(index, id);
  });
  if (!target) return;
  state.selection = null;
  const discard = captureDiscard(handIndex, origin);
  const instance = state.hand.splice(handIndex, 1)[0];
  const costDelta = state.handCostDeltas.splice(handIndex, 1)[0] ?? 0;
  state.hoveredCard = null;
  state.hoveredHandIndex = null;
  renderAll();
  enqueueAction(() => performCardPlay(instance, costDelta, target.id, discard));
}

function enqueueAction(action) {
  actionQueue.push(action);
  processActionQueue();
}

async function processActionQueue() {
  if (processingActions) return;
  processingActions = true;
  cancelItemDrag();
  try {
    while (actionQueue.length) {
      const action = actionQueue.shift();
      // 本次行动按开始时的时间轴状态结算。
      state.actionTimelineStatic = isTimelineStatic();
      if (state.actionTimelineStatic) state.player.refillCooldown = MIN_REFILL_COOLDOWN;
      try {
        // 玩家伤口按行动结算一次，收势和震荡额外经过的时刻不重复结算。
        if (state.player.wounds) {
          dealEffectDamage(state.player, state.player.wounds, "伤口");
          if (checkBattleEnd()) break;
        }
        await action();
      } finally {
        delete state.actionTimelineStatic;
        state.playingCard = null;
      }
      if (!state.active) { actionQueue.length = 0; break; }
      settleTimeline();
    }
  } finally {
    processingActions = false;
    if (state.active && activeBattle) {
      if (activeBattle.scene) checkpointScene();
      renderAll();
    } else if (activeBattle && state.actors) renderBattleActions();
  }
}

function consumeBattleMaterial(itemId) {
  activeBattle.items[itemId]--;
  activeBattle.itemsUsed[itemId] = (activeBattle.itemsUsed[itemId] || 0) + 1;
}

function settlePlayedCardFatigue(card) {
  const copy = card.instance;
  if (!copy) return;
  if (card.plan?.timelineStatic) {
    copy.fatigue++;
    addLog(`「${card.name}」增加 1 层透支。`);
  } else if (copy.fatigue) {
    copy.fatigue = 0;
    addLog(`「${card.name}」的透支已清空。`, "good");
  }
}

function prepareCardPlay(card, target, costDelta, innate = false) {
  const restriction = cardPlayRestriction(card);
  if (restriction || !BattleField.cardTargets(state.actors, card).includes(target)) {
    addLog(`「${card.name}」${restriction || "的目标已不满足出牌条件"}。`, "damage");
    return null;
  }
  const plan = planCardPlay(card, costDelta, innate);
  state.freeClashOnNextAction = false;
  if (plan.chargeStacks) {
    state.player.charge = 0;
    addLog(`「${card.name}」消耗 ${plan.chargeStacks} 层蓄力。`, "good");
  }
  if (isAttackCard(card)) {
    for (const buff of ["rage", "wayOfSword", "hatred", "bruteSurvival"]) delete state.player[buff];
  }
  if (card.material) consumeBattleMaterial(card.material);
  if (card.painCost) spendPain(state.player, card.painCost);
  if (card.requiresWorms) changeCombatStacks(target, "worms", -card.requiresWorms);
  return { ...card, plan };
}

async function advanceForCard(card, target) {
  const result = { clashed: false, clashWon: false, preResolvedDefense: false };
  for (let step = 1; step <= card.plan.cost && state.active; step++) {
    await waitForTimelineStep();
    if (!state.active) break;
    const landing = !card.immediate && step === card.plan.cost;
    const tick = await advanceNode(landing ? card : null, target);
    Object.assign(result, tick);
  }
  return result;
}

async function recoverFromCard(card, clashWon) {
  const recovery = card.plan.recovery;
  if (!recovery || (clashWon && card.cancelRecoveryOnClashWin) || checkBattleEnd()) return;
  const lingeringMind = state.player.lingeringMind;
  delete state.player.lingeringMind;
  addLog(`「${card.name}」收势 ${recovery} 时刻。`);
  state.recovering = true;
  try {
    for (let step = 0; step < recovery && state.active; step++) {
      await waitForTimelineStep();
      if (state.active) await advanceNode(null, null, lingeringMind ? () => gainTolerance(state.player, 5) : null);
    }
  } finally {
    state.recovering = false;
  }
}

function discardResolvingCard() {
  const play = state.playingCard;
  if (!play?.discardOnFinish) return;
  play.discardOnFinish = false;
  state.discard.push(play.card.instance);
  if (play.discardFlight) animateDiscards([play.discardFlight]);
}

async function performCardPlay(instance, costDelta = 0, targetId, discardFlight) {
  const selected = getBattleCard(instance);
  const target = targetId ? actorById(targetId) : defaultCardTarget(selected);
  const card = prepareCardPlay(selected, target, costDelta);
  if (!card) {
    if (state.hand.length < handCapacity()) {
      state.hand.push(instance);
      state.handCostDeltas.push(costDelta);
    } else state.deck.push(instance);
    renderAll();
    return;
  }
  const effectiveCost = card.plan.cost;
  state.playingCard = { card, target, end: state.node + effectiveCost,
    discardOnFinish: !card.exhaust && !card.removeOnPlay, discardFlight };
  const previousCardId = state.lastPlayedCardId;
  state.cardsPlayed++;
  if (card.exhaust || card.removeOnPlay) state.exhausted.push(instance);
  if (card.removeOnPlay) {
    settlePlayedCardFatigue(card);
    activeBattle.cardInstances = activeBattle.cardInstances.filter((copy) => copy !== instance);
    if (!activeBattle.addedSpores.delete(instance)) activeBattle.removedCards.add(instance.instanceId);
  }
  try {
    showBanner(card.name);
    playCardCastVfx(card, target);
    addLog(`你打出「${card.name}」，刻度推进 ${effectiveCost}。`, "good");
    pulseTone(180, .1, .025);

    if (hasBattleStatus(state.player, "poison")) {
      const { dealt } = BattleField.resolveHit(state.player, 2, { directHpLoss: true });
      addLog(`中毒使你失去 ${dealt} 点生命。`, "damage");
      spawnDamageNumber("player", dealt);
      if (checkBattleEnd()) return;
    }
    if (card.plan.adrenaline) damagePlayer(5, "激发肾上腺", { preserveBreakProgress: true });
    if (checkBattleEnd()) return;
    if (card.immediate) await applyImmediate(card, { target, previousCardId });
    renderAll();

    const resolution = await advanceForCard(card, target);
    if (!state.active) return;
    if (!card.immediate && !card.removeOnPlay && !(card.beforeEnemyActions && effectiveCost > 0)) {
      resolveCard(card, { target, skipDamage: resolution.clashed, skipDefense: resolution.preResolvedDefense, effectiveCost });
      if (card.scry && !checkBattleEnd()) await resolveScry(card);
      renderAll();
      await wait(RESOLVE_GAP_MS);
    }

    state.lastPlayedCardId = card.id;
    if (card.id !== "echo") state.lastOtherCard = card.instance;
    await recoverFromCard(card, resolution.clashWon);
  } finally {
    discardResolvingCard();
  }
  renderAll();
  checkBattleEnd();
}

function replenishHand() {
  if (!state.active || !battleHudVisible() || sceneOverlayOpen() || (activeBattle.scene && processingActions) || state.choice) return;
  syncScenePlayer();
  cancelActiveDrag();
  state.hoveredCard = null;
  enqueueAction(performReplenish);
}

async function performReplenish() {
  const timelineStatic = isTimelineStatic();
  const mods = getRefillModifiers();
  state.freeClashOnNextAction = false;
  const cost = getRefillCost();
  const discardHandBeforeRefill = shouldDiscardHandBeforeRefill(mods);
  showBanner("补充手牌");
  playStatusVfx("draw");
  if (mods.refillDamage) {
    damagePlayer(mods.refillDamage, "荆棘头冠", { preserveBreakProgress: true });
    if (checkBattleEnd()) return;
  }
  if (state.player.block > 0 && !mods.retainBlockOnRefill) {
    state.player.block = 0;
    addLog("换气之间，灰钢架势崩解：格挡值全部清零。", "damage");
  } else if (state.player.block > 0) {
    addLog("重甲锁住了架势：补牌后格挡仍被保留。", "good");
  }
  if (!mods.retainPainOnRefill && clearAccumulatedPain(state.player)) {
    addLog("补充手牌，疼痛清零，保留剩余耐受。", "good");
  }
  if (discardHandBeforeRefill && state.hand.length > 0) {
    const discardedCount = state.hand.length;
    clearCardMotion();
    animateDiscards(state.hand.map((_, index) => captureDiscard(index)).filter(Boolean));
    state.discard.push(...state.hand);
    state.hand.length = 0;
    state.handCostDeltas.length = 0;
    addLog(`你将 ${discardedCount} 张手牌放入弃牌堆。`, "good");
  }
  const cardsNeeded = Math.max(0, refillDrawTarget(mods) - state.hand.length);
  if (cardsNeeded > 0) {
    const cardsDrawn = drawCards(cardsNeeded);
    addLog(cardsDrawn > 0
      ? `你补入 ${cardsDrawn} 张手牌。`
      : "抽牌堆与弃牌堆皆空，无法补牌。", "good");
  } else {
    addLog("手牌已足，无需抽牌。", "good");
  }
  pulseTone(145, .1, .025);
  renderAll();

  for (let step = 0; step < cost && state.active; step++) {
    await waitForTimelineStep();
    await advanceNode();
  }
  if (!state.active) return;
  if (timelineStatic) {
    state.player.refillCooldown = MIN_REFILL_COOLDOWN;
  } else {
    state.player.refillCooldown = maxRefillCooldown(mods);
    if (mods.refillArmor) grantBlock(state.player, mods.refillArmor);
    if (mods.refillProtection) state.player.protection = (state.player.protection || 0) + mods.refillProtection;
    generateShieldGuards();
  }
  renderAll();

  checkBattleEnd();
}

async function applyImmediate(card, context = {}) {
  if (card.discardCost && !await discardHandForCardCost(card)) return false;
  settlePlayedCardFatigue(card);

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
  if (card.observationStacks) {
    const target = context.target;
    changeCombatStacks(target, "observation", card.observationStacks);
    if (target.sceneObject?.observe) state.observedObjectId = target.id;
    playStatusVfx("focus", target);
  }
  if (card.drawIfPreviousAttack) {
    const previousCard = CARD_LIBRARY[context.previousCardId];
    if (isAttackCard(previousCard)) {
      drawCardEffect(card.drawIfPreviousAttack, "你顺着上一击收势");
    } else {
      addLog("上一张并非暴力牌，收势没有抽牌。", "damage");
    }
  }
  if (card.scry) {
    await resolveScry(card);
  }
  if (card.draw) {
    drawCardEffect(card.draw, "你调整呼吸");
  }
  return true;
}

function drawCardEffect(amount, description) {
  if (state.hand.length >= handCapacity()) {
    addLog("手牌已满，无法抽牌。");
    return;
  }
  const drawn = drawCards(amount);
  if (drawn > 0) {
    recordCombatEffect(state.player, () => drawCardEffect(drawn, description));
    playStatusVfx("draw");
    addLog(`${description}，抽取 ${drawn} 张牌。`, "good");
  } else {
    addLog("抽牌堆与弃牌堆皆空，无法抽牌。");
  }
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
    discardHandCard(index, "作为代价");
  }
  return true;
}

function discardHandCard(index, reason) {
  const discard = captureDiscard(index);
  if (discard) animateDiscards([discard]);
  const instance = state.hand.splice(index, 1)[0];
  state.handCostDeltas.splice(index, 1);
  state.discard.push(instance);
  addLog(`你弃掉「${getBattleCard(instance).name}」${reason}。`, "good");
}

function putCardsBackOnDeck(cards) {
  for (let i = cards.length - 1; i >= 0; i--) {
    state.deck.push(cards[i]);
  }
}

async function resolveScry(card) {
  if (state.hand.length >= handCapacity()) {
    addLog("手牌已满，预读无法取牌。");
    return false;
  }
  const seenCards = takeDeckTopCards(card.scry);
  if (!seenCards.length) {
    addLog("抽牌堆与弃牌堆皆空，无牌可查看。", "damage");
    return false;
  }

  const remaining = [...seenCards];
  const chosen = [];
  const count = Math.min(card.scryChoices || 1, seenCards.length, handCapacity() - state.hand.length);
  for (let i = 0; i < count; i++) {
    const index = await beginDeckChoice(`${card.name} · 选择 ${count - i} 张牌加入手牌`, remaining);
    if (index === null) {
      putCardsBackOnDeck(seenCards);
      return false;
    }
    chosen.push(remaining.splice(index, 1)[0]);
  }
  putCardsBackOnDeck(remaining);
  state.hand.push(...chosen);
  for (const copy of chosen) pendingDeals.set(copy, els.deckCount);
  state.handCostDeltas.push(...chosen.map(() => 0));
  playStatusVfx("draw");
  addLog(`${card.name}取走${chosen.map((copy) => `「${getBattleCard(copy).name}」`).join("、")}。`, "good");
  return true;
}

function observationDamageBonus(card, target) {
  return !card.plan?.innate && card.school === CARD_SCHOOL.VIOLENCE && target?.observation > 0 ? 0.5 : 0;
}

function attackDamageModifiers(card, cost, modifiers) {
  let bonus = (modifiers.attackBonus || 0) - (card.spreadDamage && modifiers.humanSynergy ? 1 : 0);
  if (card.school === CARD_SCHOOL.VIOLENCE) bonus += (card.plan?.chargeStacks ?? state.player.charge ?? 0) * 7;
  if (cost === 1) bonus += modifiers.fastDamage || 0;
  return { bonus, recoveryMultiplier: card.recovery ? 1 + (modifiers.recoveryDamageBonus || 0) : 1 };
}

function calculateCardDamage(card, target, node, clash) {
  let damage = card.damage || card.spreadDamage || 0;
  if (card.ambushBonus && target && (isActorBroken(target) || target.stance !== "hostile")) damage += card.ambushBonus;
  if (card.brokenMultiplier && isActorBroken(target)) damage *= card.brokenMultiplier;
  if (!isAttackCard(card)) return damage;
  const player = state.player;
  const plan = card.plan || planCardPlay(card, getHandCardCostDelta(state.hoveredHandIndex));
  const modifiers = getCombatModifiers();
  const { bonus, recoveryMultiplier } = attackDamageModifiers(card, plan.cost, modifiers);
  damage += bonus;
  damage += plan.swordBonus;
  if (player.revenge?.until >= node) damage += player.pain || 0;
  if (card.school === CARD_SCHOOL.VIOLENCE && player.itemEffects?.flammable > node) damage += 2;
  if (modifiers.doubleBrokenDamage && isActorBroken(target)) damage *= 2;
  damage *= recoveryMultiplier;
  if (plan.rage) damage *= 2;
  const observationBonus = observationDamageBonus(card, target);
  if (observationBonus) damage *= 1 + observationBonus;
  if (state.insightWindows.has(node)) damage *= 2;
  if (clash && modifiers.doubleClashDamage) damage *= 2;
  return damage;
}

function consumeCardDamage(card, options = {}) {
  const damage = calculateCardDamage(card, options.target, state.node, options.clash);
  if (isAttackCard(card) && observationDamageBonus(card, options.target)) {
    changeCombatStacks(options.target, "observation", -1);
    addLog(`你抓住了${options.target.name}的破绽，攻击伤害提高。`, "good");
  }
  if (isAttackCard(card) && state.insightWindows.has(state.node)) {
    addLog("灵视标出的破绽在此刻张开：攻击伤害翻倍。", "good");
  }
  if (options.clash && isAttackCard(card) && getCombatModifiers().doubleClashDamage) {
    addLog("双手剑吃住碰撞，拼刀伤害翻倍。", "good");
  }
  if (options.knowledgeApplied === false) return damage;
  return options.target?.combatant ? knowledgeDamage(damage, options.target) : BattleField.roundDamage(damage);
}

function applyCardDefense(card, target) {
  if (card.block) {
    const block = card.block + (getCombatModifiers().blockBonus ?? 0);
    grantBlock(target, block);
  }
  if (card.tolerance) gainTolerance(target, card.tolerance, card.survivePainRelease);
}

function grantBlock(target, amount) {
  target.block += amount;
  recordCombatEffect(target, () => grantBlock(target, amount));
  if (target.supportBuildsTrust && target.stance === "neutral") target.stance = "friendly";
  playStatusVfx("guard", target);
  addLog(`${target.name}获得 ${amount} 点格挡值。`, "good");
}

function finishAttackEffects(card, target, effectiveCost, hit) {
  if (card.returnOnKill && (target.hp <= 0 || hit?.killed?.length)) returnPlayedCardToHand(card, "击杀后回手");
  if (!BattleField.present(target)) return;
  if (target.sceneObject) {
    if (target.sceneObject.carveOnViolenceHit && card.school === CARD_SCHOOL.VIOLENCE && hit?.dealt > 0) {
      state.carvedObjectId = target.id;
    }
    return;
  }
  const hookWounds = isAttackCard(card) && effectiveCost === 1 && hit?.dealt > 0 ? getCombatModifiers().fastWounds || 0 : 0;
  changeCombatStacks(target, "wounds", ((card.wounds || 0) + hookWounds) * (card.plan?.debuffMultiplier ?? 1));
  changeCombatStacks(target, "ignition", card.ignition);
}

function resolveCard(card, options = {}) {
  const target = options.target || defaultCardTarget(card);
  if (!BattleField.present(target)) {
    addLog(card.name + "的目标已离场。");
    return;
  }
  settlePlayedCardFatigue(card);
  if (!options.skipDefense && (card.block || card.tolerance)) {
    applyCardDefense(card, target);
  }
  let hit;
  if (card.damage && !options.skipDamage && !(card.ignition && target === state.player)) {
    const damage = consumeCardDamage(card, { target });
    const canDirectHit = canCardClash(card);
    if (target.combatant) {
      hit = damageEnemy(damage, true, { fromCard: true, knowledgeApplied: true, canDirectHit }, target);
    } else {
      if (target.hostileWhenHit) turnAgainstPlayer(target);
      else if (target.supportBuildsTrust && !target.hostileOnPlayerDamage && target.stance === "friendly") target.stance = "neutral";
      hit = damageParticipant(target, damage, card.name, { fromPlayer: true, canDirectHit, element: cardDamageElement(card) });
    }
    playPlayerAttackVfx(card, target, hit, damage);
    finishAttackEffects(card, target, options.effectiveCost, hit);
  }
  if (card.spreadDamage && isGroupBattle()) {
    const damagePerTarget = consumeCardDamage(card, { target, knowledgeApplied: false });
    hit = damageEnemySpread(card.spreadTargets, damagePerTarget);
    playPlayerAttackVfx(card, target, hit, damagePerTarget);
    finishAttackEffects(card, target, options.effectiveCost, hit);
  }
  if (card.delay && target.hp > 0) {
    if (target.intents.length) noteCrossroadsAid(target);
    shiftIntent(target, card.delay);
    playStatusVfx("delay", target);
    addLog(`${target.name}的意图队列被撕开，整体延后 ${card.delay} 个节点。`, "good");
  }
  if (card.heal) healActor(target, card.heal, card.name);
  if (card.effect && BattleField.present(target)) applySpecialCardEffect(card, target);
  if (card.refillCooldownReduction) {
    state.player.refillCooldown = Math.max(minimumRefillCost(), state.player.refillCooldown - card.refillCooldownReduction);
  }
  if (card.draw && state.player.hp > 0) drawCardEffect(card.draw, `「${card.name}」生效`);
  return hit;
}

function recordBattleNpcHp(actor, source) {
  if (actor.npcModelId) (actor.npcHpChanges ||= []).push({ hp: actor.hp, source, node: state.node });
}

function damageParticipant(target, amount, sourceName, { fromPlayer = false, canDirectHit = false, element } = {}) {
  amount = BattleField.roundDamage(amount);
  if (amount > 0 && !target.sceneObject) recordCombatEffect(target, () => damageParticipant(target, amount, sourceName, { fromPlayer, element }));
  const hit = BattleField.resolveHit(target, amount, { canDirectHit, element });
  if (hit.immune) {
    addLog(target.sceneObject.invulnerable ? `「${sourceName}」无法伤到${target.name}。` : `${target.name}太坚硬，挡住了「${sourceName}」。`);
    return hit;
  }
  const { dealt } = hit;
  if (dealt) {
    recordBattleNpcHp(target, "battle_damage");
    if (!target.sceneObject) battleStage?.hitParticipant(target, dealt);
  }
  addLog(sourceName + "命中" + target.name + "，造成 " + dealt + " 点伤害。", dealt ? "damage" : "good");
  if (target.hp === 0) {
    if (dealt && fromPlayer && target === crossroadsLucy()) showStory("lucyKilled");
    target.intents.length = 0;
    accountForDeparture(target);
  } else if (dealt && fromPlayer && target.hostileOnPlayerDamage && target.stance !== "hostile") {
    target.stance = "hostile";
    if (target === crossroadsLucy()) showStory("lucyHostile");
  }
  if (dealt > 0 && element === "fire") triggerSceneFireBurst(target, fromPlayer);
  return hit;
}

async function advanceNode(resolvingCard = null, cardTarget = null, itemEffect = null) {
  const result = await resolveBattleTick(resolvingCard, cardTarget, itemEffect);
  while (state.active && state.shockTicks > 0) {
    state.shockTicks--;
    if (state.playingCard?.end > state.node) state.playingCard.end++;
    await waitForTimelineStep();
    if (state.active) await resolveBattleTick();
  }
  return result;
}

async function resolveBattleTick(resolvingCard, cardTarget, itemEffect) {
  state.node++;
  state.combatEffects = new Map();
  ensureInsightWindowsThrough(state.node + 8);
  const result = { clashed: false, clashWon: false, preResolvedDefense: false };
  if (state.player.refillCooldown > minimumRefillCost()) state.player.refillCooldown--;
  const brokenActors = new Set(state.actors.filter(isActorBroken));
  // 只结算本刻开始时已有的寄生，保留道具刚施加的层数。
  const infestedActors = new Set(state.actors.filter(actor => actor.worms > 0));
  const joined = BattleField.tick(state.actors, state.node);
  for (const actor of state.actors) {
    if (!actor.suppression) continue;
    const waiting = actorById(actor.suppression.targetId)?.intents[0];
    if (waiting?.action === "flee") waiting.countdown = Math.max(0, waiting.countdown);
  }
  for (const actor of joined) addLog(actor.name + "进入现场。");
  // Items land on their paid tick, before attacks due on that same tick.
  if (itemEffect) itemEffect();
  pulseTone(75 + Math.max(0, 4 - getLeadEnemyCountdown()) * 18, .07, .018);

  tickCardEffects(joined, brokenActors, infestedActors);
  if (checkBattleEnd()) return result;
  if (resolvingCard?.beforeEnemyActions) resolveCard(resolvingCard, { target: cardTarget });

  renderVitals();
  renderUnitMarkers();
  renderTimeline();

  // Resolve every due actor on this tick. Defense and clash effects apply only once.
  for (const actor of state.actors.slice(1)) {
    if (!BattleField.present(actor) || joined.includes(actor)) continue;
    const primary = actor === state.enemy;
    if (brokenActors.has(actor)) {
      if (actor.breakRemaining === 0) {
        actor.poise = getEnemyMaxPoise(actor);
        showBanner("压迫回归");
        addLog(actor.name + "重新稳住攻势，平衡点恢复。", "damage");
      }
      continue;
    }
    if (isActorBroken(actor)) continue;
    const entry = actor.intents[0];
    if (!entry) continue;
    const intent = intentOf(actor, entry);
    if (primary && actor.group &&
        !window.GroupCombat.canUseGroupAction(intent.groupAction, window.GroupCombat.getBandCounts(actor.group))) {
      cancelInvalidGroupIntents(actor);
      renderAll();
      continue;
    }
    let damage = getIntentDamage(intent, entry, actor);
    if (primary && damage && entry.countdown === 1) battleStage?.telegraph(intent.groupAction, entry.hitNumber);
    if (entry.countdown > 0) continue;
    if (intent.action === "flee" && suppressionCost(actor)) continue;
    dealEffectDamage(actor, actor.wounds, "伤口", { skipInterrupt: true });
    if (!BattleField.present(actor)) {
      if (checkBattleEnd()) return result;
      continue;
    }
    if (actor.intents[0] !== entry) {
      renderAll();
      continue;
    }
    damage = getIntentDamage(intent, entry, actor);
    if (intent.action === "flee") {
      changeCombatStacks(actor, "ignition", -1);
      actor.departed = true;
      actor.intents.length = 0;
      for (const object of state.actors) {
        if (object.sceneUnit?.revealOnFlee === actor.id) object.departed = false;
      }
      addLog(actor.name + "逃离了战场。", "good");
      if (actor === crossroadsLucy()) showStory("lucyFled");
      accountForDeparture(actor);
      continue;
    }
    if (primary && damage) battleStage?.telegraph(intent.groupAction, entry.hitNumber);
    await wait(ENEMY_TELL_MS);
    if (!state.active) return result;
    if (actor.intents[0] !== entry) {
      renderAll();
      continue;
    }
    damage = getIntentDamage(intent, entry, actor);
    if (primary && actor.group &&
        !window.GroupCombat.canUseGroupAction(intent.groupAction, window.GroupCombat.getBandCounts(actor.group))) {
      cancelInvalidGroupIntents(actor);
      renderAll();
      continue;
    }
    if (!result.preResolvedDefense && (resolvingCard?.block || resolvingCard?.tolerance) &&
        damage && cardTarget?.id === actor.targetId && BattleField.present(cardTarget)) {
      settlePlayedCardFatigue(resolvingCard);
      applyCardDefense(resolvingCard, cardTarget);
      result.preResolvedDefense = true;
    }
    const { clash, guarded, shock } = resolveActorAttack(actor, intent, damage,
      result.clashed || (resolvingCard?.guard && result.preResolvedDefense) ? null : resolvingCard, cardTarget) || {};
    result.preResolvedDefense ||= Boolean(guarded);
    result.clashed ||= Boolean(clash);
    result.clashWon ||= clash === "win";
    changeCombatStacks(actor, "ignition", -1);
    if (actor.intents[0] === entry) {
      actor.intents.shift();
      const next = actor.intents[0];
      if (entry.combo && next?.combo === entry.combo) next.interruptDamage = entry.interruptDamage;
    }
    if (!primary && suppressionCost(actor) && actor.intents[0]) actor.intents[0].countdown++;
    if (actor.combatant?.combatEnabled && !actor.pacified && BattleField.present(actor)) ensureEnemyIntentQueue(actor);
    renderAll();
    if (checkBattleEnd()) return result;
    if (shock) {
      await resolveShock();
      if (!state.active) return result;
      renderAll();
    }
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
    addLog(`掠食虫群整体前进一步：贴身 ${bands[0]} / 近距 ${bands[1]} / 远距 ${bands[2]}。`, "damage");
    return;
  }
  if (primary && isGroupBattle() && !damage) {
    showBanner(`${intent.name}落空`);
    addLog("贴身阵线无人，扑咬落空。", "good");
    return;
  }
  if (intent.effect === "bloat") {
    showBanner(intent.name);
    actor.bloated = true;
    gainTolerance(actor, 20);
    return;
  }
  if (intent.effect === "superArmor") {
    showBanner(intent.name);
    actor.superArmor = true;
    gainTolerance(actor, 16);
    addLog(`${actor.name}获得霸体，耐受被击穿前韧性不会削减。`, "damage");
    return;
  }
  if (intent.effect === "agitate") {
    showBanner(intent.name);
    actor.agitationBonus = (actor.agitationBonus ?? 0) + 2;
    addLog(`${actor.name}获得躁动，攻击伤害 +${actor.agitationBonus}。`, "damage");
    return;
  }
  const target = actorById(actor.targetId);
  if (!BattleField.present(target)) return;
  if (primary) showEnemyAttackPose(intent.groupAction, actor.intents[0]?.hitNumber);
  pulseTone(55, .26, .075);
  if (intent.effect === "suppress") {
    beginSuppression(actor, target);
    return;
  }
  showBanner(intent.name);
  if (intent.effect === "feedOnPain") {
    const amount = feedAmount(actor);
    if (!amount) {
      addLog(`${actor.name}的摄食落空。`, "good");
      return;
    }
    state.player.pain -= amount;
    actor.doom = (actor.doom ?? 0) + amount;
    addLog(`${actor.name}偷取了玩家 ${amount} 点疼痛，获得 ${amount} 层耗亡。`, "damage");
    return;
  }
  playEnemyAttackVfx(actor, target, damage ?? 0);
  const parasite = intent.effect === "parasite";
  const canDirectHit = canClashWith(intent, damage);
  if (target !== state.player) {
    if (parasite) addHumusSpore(target);
    const hit = target.combatant
      ? damageEnemy(damage, true, { knowledgeApplied: true, attackHit: true, canDirectHit }, target)
      : damageParticipant(target, damage, intent.name, { canDirectHit });
    applyEnemyDirectHit(actor, intent, target, hit);
    return hit;
  }
  if (resolvingCard?.guard && cardTarget === target && damage > 0) {
    settlePlayedCardFatigue(resolvingCard);
    const absorbed = Math.min(resolvingCard.guard, damage);
    addLog(`格挡抵消了「${intent.name}」的 ${absorbed} 点伤害。`, "good");
    BattleImpact.play(els.vfxLayer, getPlayerImpactPoint(), "guard");
    if (parasite) addHumusSpore(target);
    const hit = damagePlayerFromIntent(actor, intent, damage - absorbed, canDirectHit);
    return { ...hit, guarded: true };
  }
  if (canDirectHit && cardTarget === actor && canCardClash(resolvingCard)) {
    const clash = resolveClash(intent, resolvingCard, actor, damage) ? "win" : "clash";
    return { clash, directHit: false };
  }
  if (state.player.evade) {
    state.player.evade = false;
    if (actor.combatant) resetEnemyPoise("闪避打断了连续拼刀节奏，敌人平衡点恢复。", actor);
    playStatusVfx("evade");
    addLog(intent.name + "落空。", "good");
  } else if (state.player.parry) {
    state.player.parry = false;
    if (actor.combatant) resetEnemyPoise("招架打断了连续拼刀节奏，敌人平衡点恢复。", actor);
    playStatusVfx("parry");
    addLog("完美招架！你击中了" + actor.name + "。", "good");
    if (actor.combatant) damageEnemy(13, true, { fromAttack: true }, actor);
    else damageParticipant(actor, 13, "招架", { fromPlayer: true });
  } else {
    if (parasite) addHumusSpore(target);
    if (actor.combatant && resolvingCard?.block && cardTarget === target) resetEnemyPoise("格挡打断了连续拼刀节奏，敌人平衡点恢复。", actor);
    return damagePlayerFromIntent(actor, intent, damage, canDirectHit);
  }
}

function applyEnemyDirectHit(actor, intent, target, hit) {
  if (!hit.directHit) return;
  if (intent.effect === "woundOnHit" && !resistEnemyDebuff(target, "伤口")) changeCombatStacks(target, "wounds", 1);
  if (intent.effect === "spitSpore") addHumusSpore(target);
  if (intent.effect === "regurgitate") {
    actor.doomLimit = (actor.doomLimit ?? actor.combatant.stats.doomLimit) + 10;
    addLog(`${actor.name}的耗亡上限提高到 ${actor.doomLimit}。`, "damage");
  }
}

function damagePlayerFromIntent(actor, intent, damage, canDirectHit, clash = false) {
  const player = state.player;
  const unblocked = damage > player.block;
  const source = clash ? `${intent.name}余势` : intent.name;
  const hit = damagePlayer(damage, source, { source: actor, preserveBreakProgress: clash || !actor.combatant, canDirectHit });
  applyEnemyDirectHit(actor, intent, player, hit);
  if (!BattleField.present(player)) return hit;
  if (intent.effect === "venomStrike" && hit.dealt > 0 && !resistEnemyDebuff(player, BATTLE_STATUSES.painSensitivity.label)) {
    applyBattleStatus(player, "painSensitivity", 15);
  }
  if (intent.effect === "shock" && !clash && unblocked && !resistEnemyDebuff(player, "震荡")) return { ...hit, shock: true };
  return hit;
}

async function resolveShock() {
  const index = state.hand.length ? await beginHandChoice("震荡 · 选择一张手牌弃掉，或略过 2 刻", () => true, "略过 2 刻") : null;
  if (!state.active) return;
  if (index !== null) {
    discardHandCard(index, "解除震荡");
    return;
  }
  state.shockTicks += 2;
  addLog("震荡使你略过 2 刻。", "damage");
}

function clashDamageToTarget(playerDamage, enemyDamage) {
  const mods = getCombatModifiers();
  if (mods.fullClashDamage) return playerDamage;
  return Math.max(0, playerDamage - enemyDamage) * (mods.doubleClashRemainder ? 2 : 1);
}

function resolveClash(intent, card, attacker = state.enemy, enemyDamage = getIntentDamage(intent)) {
  enemyDamage = BattleField.roundDamage(enemyDamage);
  settlePlayedCardFatigue(card);
  const playerDamage = consumeCardDamage(card, { clash: true, target: attacker });
  const remainder = playerDamage - enemyDamage;
  showBanner("拼刀", "clash");
  playStatusVfx("clash", attacker === state.enemy ? null : attacker);
  shakeScreen();
  pulseTone(175, .16, .05);
  state.freeClashOnNextAction = true;

  const mods = getCombatModifiers();
  const won = remainder > 0 || Boolean(mods.alwaysWinClash);
  const outgoing = clashDamageToTarget(playerDamage, enemyDamage);
  if (attacker.combatant && (hasBattleStatus(attacker, "corrosion") || (won && !mods.fullClashDamage && !attacker.group))) {
    reducePoise(attacker, "拼刀");
  }
  if (won) {
    addLog(`拼刀！「${card.name}」压过${intent.name}，造成 ${outgoing} 点伤害。`, "good");
  }
  if (outgoing > 0) {
    const hit = attacker.combatant
      ? damageEnemy(outgoing, true, { fromCard: true, knowledgeApplied: true, attackHit: false }, attacker)
      : damageParticipant(attacker, outgoing, card.name, { fromPlayer: true });
    finishAttackEffects(card, attacker, card.plan?.cost, hit);
  }
  if (won && card.returnOnClashWin) returnPlayedCardToHand(card);
  if (!won && remainder < 0) {
    const incoming = Math.abs(remainder);
    addLog(`拼刀！${intent.name}压过「${card.name}」，残伤 ${incoming} 点。`, "damage");
    damagePlayerFromIntent(attacker, intent, incoming, false, true);
  } else if (!won) {
    addLog(`拼刀！「${card.name}」与${intent.name}互相弹开。`, "good");
    pulseTone(110, .12, .035);
  }
  return won;
}

function returnPlayedCardToHand(card, reason = "乘胜追回手牌") {
  const play = state.playingCard;
  const returningFromPlay = play?.discardOnFinish && play.card.instance === card.instance;
  const discardIndex = state.discard.indexOf(card.instance);
  if (!returningFromPlay && discardIndex < 0) return;
  if (state.hand.length >= handCapacity()) {
    addLog(`手牌已满，「${card.name}」留在弃牌堆。`);
    return;
  }
  if (returningFromPlay) {
    play.discardOnFinish = false;
  } else {
    state.discard.splice(discardIndex, 1);
    pendingDeals.set(card.instance, els.discardCount);
  }
  state.hand.push(card.instance);
  state.handCostDeltas.push(0);
  playStatusVfx("draw");
  addLog(`「${card.name}」${reason}。`, "good");
}

function registerPreemptiveDamage(amount, fromAttack = false, actor = state.enemy) {
  if (actor.group && !canInterruptGroupWithDamage(actor)) return false;
  return addInterruptProgress(actor, getInterruptContribution(amount, actor, fromAttack), { fromAttack });
}

function applyPanic(actor, entry) {
  if (!entry || actor.intents[0] !== entry || !BattleField.present(actor) || !hasBattleStatus(actor, "panic")) return;
  entry.countdown++;
  // Keep later actions in order if repeated delays close the gap between them.
  for (let i = 1; i < actor.intents.length; i++) {
    const next = actor.intents[i];
    const minimum = actor.intents[i - 1].countdown + 1;
    if (next.countdown >= minimum) break;
    next.countdown = minimum;
  }
  addLog(`恐慌使${actor.name}的「${intentOf(actor, entry).name}」延后 1 刻。`, "good");
}

function applyDisintegration(actor) {
  if (!hasBattleStatus(actor, "disintegration")) return;
  dealEffectDamage(actor, 1, "质解", { skipInterrupt: true, recordEffect: false });
}

function addInterruptProgress(actor, contribution, { fromAttack = false, allowDue = false, replay = null } = {}) {
  if (actor.superArmor) return false;
  const entry = getLeadEnemyEntry(actor);
  if (!entry || isActorBroken(actor) || (!allowDue && entry.countdown <= 0) || !BattleField.present(actor)) return false;
  const intent = intentOf(actor, entry);
  const threshold = getInterruptThreshold(actor, intent);
  if (!(threshold > 0 && contribution > 0)) return false;
  recordCombatEffect(actor, replay ?? (() => addInterruptProgress(actor, contribution, { fromAttack, allowDue })));
  entry.interruptDamage = (entry.interruptDamage ?? 0) + contribution;
  if (entry.interruptDamage < threshold) return false;

  shatterIntentCard(entry, true);
  actor.intents.shift();
  while (entry.combo && actor.intents[0]?.combo === entry.combo) actor.intents.shift();
  changeCombatStacks(actor, "ignition", -1, false);
  if (actor.combatant?.combatEnabled && !actor.pacified) ensureEnemyIntentQueue(actor);
  showBanner("攻击打断", "interrupt");
  playStatusVfx("interrupt", actor);
  shakeScreen();
  pulseTone(230, .18, .055);
  addLog(`「${intent.name}」韧性耗尽，行动被打断！`, "good");
  const lucy = crossroadsLucy();
  if (fromAttack && intent.effect === "suppress" && BattleField.present(lucy) &&
      actor === state.enemy && actor.targetId === lucy.id && lucy.stance !== "hostile") showStory("interrupted");
  applyDisintegration(actor);
  return true;
}

function commitGroupDamage(result, dramatic = true, canDirectHit = false, sourceName = "") {
  state.enemy.hp = window.GroupCombat.getGroupCurrentHP(state.enemy.group);
  if (result.dealt > 0) spawnDamageNumber("enemy", result.dealt, { unitId: result.hit[0] });
  battleStage?.hit(result.hit, result.dealt);
  battleStage?.kill(result.killed);
  if (dramatic && result.dealt > 0) {
    addLog(sourceName ? `${activeBattle.config.displayName}因${sourceName}受到 ${result.dealt} 点伤害。` :
      `${activeBattle.config.displayName}受到 ${result.dealt} 点伤害。`, "damage");
    shakeScreen(result.dealt);
    pulseTone(95, .1, .04);
  }
  if (result.killed.length) {
    showBanner(`击杀 ${result.killed.length} 只 · 存活 ${window.GroupCombat.getAliveCount(state.enemy.group)}`);
    const refilled = window.GroupCombat.refillFrontline(state.enemy.group);
    if (refilled) {
      battleStage?.updateFormation();
      showBanner("阵线自动补位");
      addLog(`前排清空：存活怪自动前进一排，贴身 ${refilled[0]} / 近距 ${refilled[1]} / 远距 ${refilled[2]}。`, "damage");
    }
    addLog(`${result.killed.length} 只掠食虫倒下，贴身扑咬 ${GroupCombat.getGroupEventDamage(state.enemy.group, "bite")} 点。`, "good");
    cancelInvalidGroupIntents(state.enemy, Boolean(refilled));
  }
  renderVitals();
  renderUnitMarkers();
  renderTimeline();
  return { ...result, directHit: canDirectHit && result.dealt > 0 };
}

function damageEnemySpread(targetCount, damagePerTarget) {
  return damageEnemy(knowledgeDamage(damagePerTarget), true, {
    fromCard: true, knowledgeApplied: true, spreadTargets: targetCount, recordEffect: false,
  });
}

function damageEnemy(amount, dramatic = true, options = {}, enemy = state.enemy) {
  amount = options.knowledgeApplied ? BattleField.roundDamage(amount) : knowledgeDamage(amount, enemy);
  const fromAttack = Boolean(options.fromCard || options.fromAttack);
  const lead = getLeadEnemyEntry(enemy);
  const panicEntry = amount > 0 && (options.attackHit ?? fromAttack) && hasBattleStatus(enemy, "panic")
    ? lead : null;
  if (amount > 0 && options.recordEffect !== false) {
    recordCombatEffect(enemy, () => damageEnemy(amount, dramatic, {
      ...options, knowledgeApplied: true, skipInterrupt: true, canDirectHit: false,
    }, enemy));
  }
  if (enemy.group) {
    const spreadTargets = options.allGroupMembers ? window.GroupCombat.getAliveCount(enemy.group) : options.spreadTargets;
    const result = spreadTargets
      ? window.GroupCombat.applySpreadDamage(enemy.group, spreadTargets, amount)
      : window.GroupCombat.applySequentialDamage(enemy.group, amount);
    if (result.dealt && enemy.hostileWhenHit && fromAttack) turnAgainstPlayer(enemy);
    const hit = commitGroupDamage(result, dramatic, options.canDirectHit, options.sourceName);
    if (!options.skipInterrupt && getLeadEnemyEntry(enemy) === lead) registerPreemptiveDamage(hit.dealt, fromAttack, enemy);
    applyPanic(enemy, panicEntry);
    return hit;
  }
  const bypassTolerance = enemy.suppression?.startedAt === state.node;
  const hadTolerance = !options.directHpLoss && !bypassTolerance && enemy.tolerance > 0;
  const previousPain = enemy.pain || 0;
  const hit = BattleField.resolveHit(enemy, amount, {
    bypassTolerance, canDirectHit: options.canDirectHit, directHpLoss: options.directHpLoss, element: options.element,
  });
  if (enemy.superArmor && enemy.tolerance === 0) {
    delete enemy.superArmor;
    addLog(`${enemy.name}的耐受耗尽，霸体解除。`, "good");
  }
  if (enemy.bloated && enemy.tolerance === 0) {
    delete enemy.bloated;
    addLog(`${enemy.name}的耐受耗尽，膨胀解除。`, "good");
  }
  amount = hit.dealt;
  if (amount) recordBattleNpcHp(enemy, "battle_damage");
  if (enemy === state.enemy) {
    battleStage?.hit([0], amount);
    if (enemy.hp <= 0) battleStage?.kill([0]);
  } else battleStage?.hitParticipant(enemy, amount);
  const damageTarget = enemy === state.enemy ? "enemy" : enemy;
  const painGained = (enemy.pain || 0) - previousPain;
  if (amount > 0) spawnDamageNumber(damageTarget, amount);
  if (painGained > 0) {
    spawnDamageNumber(damageTarget, painGained, { pain: true });
    addLog(`${enemy.name}将伤害转为疼痛，剩余 ${enemy.tolerance} 点耐受。`, "good");
  } else if (dramatic && amount) {
    const damageText = hadTolerance ? `耐受耗尽，疼痛结算为 ${amount} 点伤害` : `受到 ${amount} 点伤害`;
    const message = options.directHpLoss ? `${options.sourceName}使${enemy.name}失去 ${amount} 点生命。`
      : `${enemy.name}${damageText}。${bypassTolerance ? "耐受从下一刻开始生效。" : ""}`;
    addLog(message, "damage");
    shakeScreen(amount);
    pulseTone(95, .1, .04);
  }
  if (!options.skipInterrupt) registerPreemptiveDamage(amount, fromAttack, enemy);
  applyPanic(enemy, panicEntry);
  if (fromAttack && (enemy.hostileWhenHit || (amount > 0 && (enemy.sceneUnit?.reaction === "retaliate" || (activeBattle.scene && enemy === state.enemy))))) turnAgainstPlayer(enemy);
  if (enemy.hp <= 0 || (hadTolerance && enemy.tolerance === 0)) releaseSuppression({ fromAttack }, enemy);
  if (activeBattle.scene && enemy.hp <= 0) {
    enemy.intents.length = 0;
    accountForDeparture(enemy);
  }
  renderVitals();
  return hit;
}

function playerPainRate() {
  const rates = { ...getCombatModifiers().painRates };
  const conversion = activePainConversion(state.player);
  if (conversion) rates.painConversion = BATTLE_STATUSES[conversion.id].painRate;
  return Object.values(rates).reduce((rate, factor) => rate * factor, 1);
}

function damagePlayer(amount, sourceName, options = {}) {
  amount = BattleField.roundDamage(amount);
  if (!(amount > 0)) return { dealt: 0, directHit: false };
  const player = state.player;
  recordCombatEffect(player, () => damagePlayer(amount, sourceName, { ...options, canDirectHit: false }));
  const previousBlock = player.block;
  const hadTolerance = player.tolerance > 0;
  const damping = player.painDamping;
  const hit = BattleField.resolveHit(player, amount, { canDirectHit: options.canDirectHit, painRate: playerPainRate() });
  if (player.painDamping < damping) addLog("消耗 1 层钝感，本次疼痛伤害减半。", "good");
  const { dealt } = hit;
  const absorbed = previousBlock - player.block;
  if (absorbed) addLog(`护甲吸收了 ${absorbed} 点伤害。`, "good");
  if (amount <= absorbed) {
    addLog(`${sourceName}被灰钢完全挡下。`, "good");
    BattleImpact.play(els.vfxLayer, getPlayerImpactPoint(), "guard");
    pulseTone(110, .12, .035);
    return hit;
  }
  const curse = player.fleshCurse;
  if (curse?.until >= state.node) changeCombatStacks(curse.target, "worms", 1);
  if (!options.preserveBreakProgress) {
    resetEnemyPoise("被敌人命中，敌人平衡点恢复。", options.source);
  }
  if (player.tolerance > 0) {
    addLog(`${sourceName}命中：伤害转为疼痛，剩余 ${player.tolerance} 点耐受。`, "good");
    return hit;
  }
  const damageText = hadTolerance ? `耐受耗尽，疼痛结算为 ${dealt} 点伤害。` : `受到 ${dealt} 点伤害。`;
  addLog(`${sourceName}命中：${damageText}`, "damage");
  if (dealt > 0) {
    spawnDamageNumber("player", dealt);
    const flash = els.damageFlash;
    flash.classList.remove("hit");
    void flash.offsetWidth;
    flash.classList.add("hit");
    BattleImpact.play(els.vfxLayer, getPlayerImpactPoint(), "hurt");
    shakeScreen(dealt);
  }
  return hit;
}

let impactShake;
function shakeScreen(damage = 20) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const strength = Math.min(6, 1 + damage * .2);
  impactShake?.cancel();
  impactShake = els.battleStage.animate([
    { transform: "none" },
    { transform: `translate(${-strength}px, ${strength * .45}px)`, offset: .12 },
    { transform: `translate(${strength * .55}px, ${-strength * .32}px)`, offset: .34 },
    { transform: `translate(${-strength * .2}px, 0)`, offset: .6 },
    { transform: "none" },
  ], { duration: 130 + strength * 14, easing: "ease-out" });
}

function checkBattleEnd() {
  if (!state.active) return true;
  const secondOpponentId = activeBattle.cardTest?.secondOpponent?.id;
  if (!activeBattle.scene && state.enemy.hp <= 0 && !BattleField.hostiles(state.actors).length &&
      !(secondOpponentId && BattleField.present(actorById(secondOpponentId)))) {
    finishBattle(true);
    return true;
  }
  if (state.player.hp <= 0) {
    finishBattle(false);
    return true;
  }
  return false;
}

function createBattleReward(options) {
  if (options.scene || options.cardTest || typeof options.claimCardReward !== "function" || !Array.isArray(options.cardRewardPool)) return null;
  const pool = [...new Set(options.cardRewardPool)];
  if (pool.length < 3 || pool.some((id) => typeof id !== "string" || !Object.hasOwn(CARD_LIBRARY, id))) return null;
  return { pool, claim: options.claimCardReward, candidates: null, status: "pending", selected: null };
}

function drawCardRewardChoices(pool) {
  const remaining = [...pool];
  const choices = [];
  while (choices.length < 3 && remaining.length) {
    const index = Math.floor(Math.random() * remaining.length);
    choices.push(remaining.splice(index, 1)[0]);
  }
  return choices;
}

function createCardRewardEntry(card, { onClaim, claimed = false }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `card battle-card-face collection-card battle-reward-card ${card.type}`;
  button.dataset.cardArt = card.id;
  button.dataset.rewardCard = card.id;
  button.dataset.school = card.school || "";
  button.classList.toggle("claimed", claimed);
  button.disabled = !onClaim;
  button.setAttribute("aria-label", `领取${card.name}`);
  button.innerHTML = battleCardFaceMarkup(card, card.cost, "", claimed ? "已获得" : onClaim ? "点击领取" : "");
  if (onClaim) button.addEventListener("click", onClaim);

  const entry = document.createElement("div");
  entry.className = "collection-entry";
  entry.append(button);
  appendCardWorldEffect(entry, card);
  return entry;
}

function renderBattleReward() {
  const reward = pendingBattleResult?.result === "Win" ? activeBattle?.cardReward : null;
  const panel = $("#battleRewards");
  const cards = $("#battleRewardCards");
  panel.hidden = !reward;
  els.endOverlay.classList.toggle("has-card-reward", Boolean(reward));
  els.restartButton.disabled = Boolean(reward && reward.status !== "claimed" && reward.status !== "skipped");
  cards.replaceChildren();
  if (!reward) return;
  reward.candidates ??= drawCardRewardChoices(reward.pool);
  const choosing = reward.status === "pending";
  $("#skipBattleReward").hidden = !choosing;
  $("#battleRewardStatus").textContent = choosing ? "选择一张卡牌加入牌组，或跳过奖励。" :
    reward.status === "claimed" ? `已获得「${CARD_LIBRARY[reward.selected].name}」，已加入牌组。` : "已跳过奖励。";
  for (const id of reward.candidates) {
    cards.append(createCardRewardEntry(CARD_LIBRARY[id], {
      onClaim: choosing ? () => claimBattleReward(id) : null,
      claimed: id === reward.selected,
    }));
  }
}

function claimBattleReward(cardId) {
  const reward = activeBattle?.cardReward;
  if (pendingBattleResult?.result !== "Win" || !reward || reward.status !== "pending" || !reward.candidates?.includes(cardId)) return;
  reward.status = "claiming";
  let claimed = false;
  try {
    claimed = reward.claim(cardId) === true;
  } catch (error) {
    console.error("领取战斗卡牌奖励失败", error);
  }
  reward.status = claimed ? "claimed" : "pending";
  reward.selected = claimed ? cardId : null;
  renderBattleReward();
  if (claimed) els.restartButton.focus();
  else $("#battleRewardStatus").textContent = "领取未成功，请重试或跳过奖励。";
}

function encounterSnapshot() {
  const enemy = state.enemy;
  return {
    node: state.node,
    opponent: { hp: Math.max(0, enemy.hp), stance: enemy.stance, targetId: enemy.targetId,
      pacified: Boolean(enemy.pacified), intents: structuredClone(enemy.intents),
      suppression: structuredClone(enemy.suppression), tolerance: enemy.tolerance, pain: enemy.pain,
      ...(enemy.superArmor ? { superArmor: true } : {}),
      ...(enemy.combatant.stats.doomLimit ? { doom: enemy.doom, doomLimit: enemy.doomLimit } : {}),
      ...(enemy.bloated ? { bloated: true } : {}), ...(enemy.agitationBonus ? { agitationBonus: enemy.agitationBonus } : {}) },
    participants: structuredClone(state.actors.slice(2).filter((actor) => !actor.itemId && !actor.sceneObject)),
    storySeen: [...state.storySeen],
  };
}

function finishBattle(outcome, { sceneExit = false, defeatText } = {}) {
  if (!state.active) return;
  if (outcome === "Escape" && (processingActions || state.choice || (!sceneExit && BattleField.hostiles(state.actors).length))) return;
  discardResolvingCard();
  const result = outcome === true ? "Win" : outcome === false ? "Lose" : outcome;
  if (activeBattle.scene && result !== "Win") {
    if (result === "Escape" || sceneExit) syncScenePlayer();
    checkpointScene(result);
  }
  const won = result === "Win";
  $("#battleDeckDialog").close();
  state.active = false;
  cancelActiveDrag();
  clearCardMotion();
  syncBattleSpeech();
  cancelChoice();
  cancelItemDrag();
  actionQueue.length = 0;
  lastBattleWon = won;
  pendingBattleResult = { result, playerHp: Math.max(0, state.player.hp), cardFatigue: Object.fromEntries(activeBattle.cardInstances.filter((card) => !card.temporary).map((card) => [card.instanceId, card.fatigue])) };
  pendingBattleResult.itemsUsed = { ...activeBattle.itemsUsed };
  if (!activeBattle.scene && activeBattle.companion) {
    const actor = actorById(activeBattle.companion.id);
    pendingBattleResult.companion = { hp: actor.hp, cardInstances: actor.cardInstances, npcHpChanges: actor.npcHpChanges };
  }
  if (activeBattle.addedSpores.size) pendingBattleResult.addedCardIds = [...activeBattle.addedSpores].map((card) => card.cardId);
  if (activeBattle.removedCards.size) pendingBattleResult.removedCardIds = [...activeBattle.removedCards];
  if (!activeBattle.scene && activeBattle.encounter.participants) pendingBattleResult.scene = encounterSnapshot();
  if (activeBattle.scene && result === "Escape") {
    returnBattleResult();
    return;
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
    els.endCopy.textContent = defeatText ?? "本阶段将失败交回世界处理；未来可以在这里接入“失败但剧情继续”。";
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
  if (activeBattle.cardTest) {
    els.endCopy.textContent = "可返回配置，或在上方重开同一局面。";
    els.restartButton.textContent = "返回配置";
  }
  renderBattleReward();
  renderAll();
  setTimeout(() => els.endOverlay.classList.add("visible"), result === "Escape" ? 120 : 700);
}

function syncSceneNpcStances(scene) {
  for (const actor of state.actors) {
    if (actor.sceneObject) continue;
    const stance = scene.readNpcStance?.(actor.sceneUnit);
    if (!Object.hasOwn(STANCE_LABELS, stance) || stance === "self" || actor.dialogueStance === stance || !BattleField.present(actor)) continue;
    actor.dialogueStance = stance;
    if (stance === "hostile") {
      actor.sceneUntargetable = false;
      turnAgainstPlayer(actor);
    } else {
      actor.stance = stance;
      actor.targetId = null;
      actor.intents.length = 0;
      actor.sceneUntargetable = actor.sceneUnit.reaction === "ignore";
    }
  }
}

function syncScenePlayer() {
  const scene = activeBattle?.scene;
  if (!scene || processingActions) return;
  const player = scene.readPlayer();
  for (const actor of state.actors) {
    if (!actor.npcModelId || !scene.readNpc) continue;
    const npc = scene.readNpc(actor.npcModelId);
    actor.hp = npc.hp;
    actor.maxHp = npc.maxHp;
    actor.skillIds = npc.skillIds;
    actor.cardInstances = npc.cardInstances;
  }
  state.player.maxHp = player.maxHp;
  state.player.hp = Math.min(player.hp, player.maxHp);
  activeBattle.items = { ...player.items };
  const incoming = new Map(player.deck.map((card) => [card.instanceId, card]));
  const current = new Set(activeBattle.cardInstances.map((card) => card.instanceId));
  const keep = (card) => card.temporary || incoming.has(card.instanceId);
  for (let index = state.hand.length - 1; index >= 0; index--) {
    if (keep(state.hand[index])) continue;
    state.hand.splice(index, 1);
    state.handCostDeltas.splice(index, 1);
  }
  state.deck = state.deck.filter(keep);
  state.discard = state.discard.filter(keep);
  state.exhausted = state.exhausted.filter((card) => CARD_LIBRARY[card.cardId].removeOnPlay || keep(card));
  activeBattle.cardInstances = activeBattle.cardInstances.filter(keep);
  for (const card of activeBattle.cardInstances) {
    const entry = incoming.get(card.instanceId);
    if (!entry) continue;
    // 场景开战后，首次行动写回前的世界快照仍含减免前的透支。
    card.fatigue = state.openingReliefPending ? Math.min(card.fatigue, entry.fatigue) : entry.fatigue;
  }
  for (const entry of player.deck) {
    if (current.has(entry.instanceId)) continue;
    const card = { ...entry };
    activeBattle.cardInstances.push(card);
    state.deck.push(card);
  }
  syncSceneNpcStances(scene);
  syncSceneObjectAccess();
  settleTimeline();
}

function checkpointScene(outcome) {
  const scene = activeBattle.scene;
  const hostiles = BattleField.hostiles(state.actors);
  // 路口腐殖者最初以露西为目标，对玩家中立时遭遇仍未结束。
  const hasEncounter = Boolean(activeBattle.encounter.participants);
  const combatEnded = outcome !== "Lose" && !hostiles.length && state.sceneCombatants.size > 0 &&
    !(hasEncounter && BattleField.present(state.enemy));
  const won = combatEnded && [...state.sceneCombatants].every((actor) => actor.hp <= 0);
  const namedBattle = activeBattle.namedSceneBattle;
  if (combatEnded) {
    const companion = state.actors.find((actor) => actor.companion);
    if (companion) {
      companion.intents.length = 0;
      delete companion.interruptedFlee;
      companion.fleeingThisBattle = false;
    }
    state.sceneCombatants.clear();
    state.battleOpeningApplied = false;
    state.player.protection = 0;
    state.player.wounds = 0;
    for (let i = state.hand.length - 1; i >= 0; i--) {
      if (!state.hand[i].temporary || state.hand[i].cardId !== "shieldGuard") continue;
      state.hand.splice(i, 1);
      state.handCostDeltas.splice(i, 1);
    }
    for (const pile of ["discard", "deck", "exhausted"]) {
      state[pile] = state[pile].filter((card) => !(card.temporary && card.cardId === "shieldGuard"));
    }
    for (const card of state.exhausted) {
      if (!CARD_LIBRARY[card.cardId].removeOnPlay) state.discard.push(card);
    }
    state.exhausted.length = 0;
    if (won) showBanner("敌对单位已击败", "break");
  }
  if (won && hasEncounter) {
    const survivor = crossroadsLucy();
    if (survivor) {
      survivor.intents.length = 0;
      survivor.hostileOnPlayerDamage = false;
    }
    state.storyLine = "";
  }
  const snapshot = hasEncounter ? encounterSnapshot() : undefined;
  if (won && hasEncounter) activeBattle.encounter = {};
  scene.onCheckpoint({
    encounter: snapshot, exiting: outcome === "Escape",
    playerHp: Math.max(0, state.player.hp), won: won && !namedBattle,
    observedObjectId: state.observedObjectId,
    ignitedObjectId: state.ignitedObjectId,
    carvedObjectId: state.carvedObjectId,
    deck: activeBattle.cardInstances.filter((card) => !card.temporary).map((card) => ({ ...card })),
    itemsUsed: { ...activeBattle.itemsUsed },
    units: state.actors.filter((actor) => actor.sceneUnit).map((actor) => ({
      id: actor.id, hp: Math.max(0, actor.hp), departed: Boolean(actor.departed), namedBattle: Boolean(actor.namedSceneBattle),
      ...(actor.npcModelId ? { cardInstances: actor.cardInstances, npcHpChanges: actor.npcHpChanges } : {}),
    })),
  });
  state.openingReliefPending = false;
  delete state.observedObjectId;
  delete state.ignitedObjectId;
  delete state.carvedObjectId;
  for (const actor of state.actors) delete actor.npcHpChanges;
  activeBattle.itemsUsed = {};
  activeBattle.addedSpores.clear();
  activeBattle.removedCards.clear();
  if (namedBattle && (combatEnded || outcome === "Lose" || outcome === "Escape")) {
    activeBattle.namedSceneBattle = null;
    namedBattle.resolve({ result: outcome === "Lose" ? "Lose" : namedBattle.actor.hp <= 0 ? "Win" : "Escape",
      playerHp: Math.max(0, state.player.hp), sceneHandled: true });
  }
}

function engageSceneCombatant(enemyId, options) {
  if (processingActions || BattleField.hostiles(state.actors).length || activeBattle.namedSceneBattle) {
    throw new Error("现场战斗仍在结算");
  }
  const config = activeBattle.combatants[enemyId];
  if (!config?.combatEnabled || config.group) throw new Error(`无法在此场景发起 ${enemyId} 的对话战斗`);
  syncScenePlayer();
  const candidates = state.actors.filter((actor) => actor.combatantId === enemyId && BattleField.present(actor));
  let actor = candidates.find((unit) => unit.id === options.sceneActorId) || candidates[0];
  if (actor?.npcModelId && !getBattleIntents(actor).length) throw new Error("该 NPC 当前没有可用战斗技能");
  if (!actor) {
    if (state.actors.some((unit) => unit.combatantId === enemyId && unit.hp <= 0)) throw new Error("该单位已被击败");
    let id = enemyId;
    while (actorById(id)) id += "_";
    actor = makeSceneActor({ id, combatantId: enemyId, position: { x: 1, z: -3.55 }, reaction: "retaliate" });
    state.actors.push(actor);
    battleStage.addParticipant(actor);
  }
  actor.namedSceneBattle = true;
  actor.sceneUntargetable = false;
  turnAgainstPlayer(actor);
  addLog(config.intro);
  renderAll();
  return new Promise((resolve) => { activeBattle.namedSceneBattle = { actor, resolve }; });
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
  if (options.engageScene && activeBattle?.scene && state.active) return engageSceneCombatant(enemyId, options);
  if (pendingBattleResolve || battleStartPending) throw new Error("A battle is already active.");
  battleStartPending = true;
  try {
    const config = enemyId || !options.scene ? await window.BattleData.getCombatant(enemyId) : null;
    if (config && !config.combatEnabled) throw new Error(`战斗角色 ${enemyId} 当前未启用战斗。`);
    const cardTest = cardTestFrame && options.cardTest ? structuredClone(options.cardTest) : null;
    if (cardTest) cardTest.modifiers = { ...getEquipmentCombatModifiers(cardTest.equipment), ritualUnlocked: true };
    activeBattle = {
      enemyId, config, scene: options.scene, companion: options.companion, combatants: await window.BattleData.ready,
      cardTest,
      locationLabel: options.locationLabel || "遭遇战",
      cardReward: createBattleReward(options),
      encounter: structuredClone(options.encounter || {}),
      items: { ...options.items },
      itemsUsed: {},
      addedSpores: new Set(),
      removedCards: new Set(),
      playerHp: options.playerHp ?? PLAYER_MAX_HP,
      playerMaxHp: options.playerMaxHp ?? PLAYER_MAX_HP,
      readConditionContext: options.readConditionContext,
      cardInstances: options.cardInstances ? window.CardInstances.copyDeck(options.cardInstances, CARD_LIBRARY) : null,
      openingDelay: Math.max(0, Math.floor(options.openingDelay || 0)),
      openingDamage: Number.isFinite(options.openingDamage) ? BattleField.roundDamage(options.openingDamage) : 0,
      damageMultiplier: Number.isFinite(options.damageMultiplier) && options.damageMultiplier >= 1 ? options.damageMultiplier : 1,
    };
    pendingBattleResult = null;
    renderBattleReward();
    els.mapScreen.classList.add("hidden");
    // 在场景显示前完成手牌布局，避免从上次的展开状态滑入收纳状态。
    resetState();
    els.game.classList.remove("hidden");
    els.game.classList.add("three-stage-active");
    els.game.scrollTop = 0;
    try {
      const { createBattleStage } = await import("./battle-stage.js?v=card-bounds");
      battleStage = await createBattleStage(els.battleStage, config, state.enemy?.group, state.actors.slice(config ? 2 : 1), {
        authored: Boolean(options.scene), actorId: state.enemy?.id, position: options.scene?.enemy?.position,
        fallOnDeathActorId: cardTest?.secondOpponent?.id,
        canMoveCamera: canMoveBattleCamera,
        onCameraTurn: refreshBattleAim,
      });
      battleStage.setSuppressedActor(actorById(state.enemy?.suppression?.targetId), { immediate: true });
    } catch (error) {
      throw new Error("3D 战斗舞台无法初始化，请确认浏览器支持 WebGL。", { cause: error });
    }
    state.active = true;
    if (battleHudVisible()) {
      for (const copy of state.hand) pendingDeals.set(copy, els.deckCount);
    }
    renderAll();
    options.scene?.onReady?.();
    pulseTone(90, .18, .04);
    return new Promise((resolve) => {
      pendingBattleResolve = resolve;
      if (activeBattle.cardTest) window.dispatchEvent(new Event("card-test-ready"));
    });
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
  const reward = activeBattle?.cardReward;
  if (pendingBattleResult.result === "Win" && reward && reward.status !== "claimed" && reward.status !== "skipped") return;
  const resolve = pendingBattleResolve;
  $("#battleDeckDialog").close();
  const result = pendingBattleResult;
  pendingBattleResolve = null;
  pendingBattleResult = null;
  els.endOverlay.classList.remove("visible");
  els.game.classList.add("hidden");
  els.game.classList.remove("three-stage-active", "group-battle");
  impactShake?.cancel();
  // 战斗界面会复用，保留 show 会在下次显示时重播上一场的提示。
  els.actionBanner.className = "action-banner";
  els.actionBanner.textContent = "";
  els.vfxLayer.replaceChildren();
  battleStage?.dispose();
  battleStage = null;
  activeBattle = null;
  resolve(result);
}

window.BattleBridge = Object.freeze({
  startBattle: beginWorldBattle,
  refreshScenePlayer: () => {
    if (!activeBattle?.scene || !state.active || processingActions || sceneOverlayOpen()) return;
    syncScenePlayer();
    renderAll();
  },
  removeSceneObject: (id, hostileReplacement = null) => {
    if (!activeBattle?.scene || !state.active || processingActions || state.choice) return false;
    const actor = actorById(id);
    if (!actor?.sceneObject || !BattleField.present(actor)) return false;
    if (hostileReplacement) {
      const config = activeBattle.combatants[hostileReplacement.combatantId];
      if (!config?.combatEnabled || config.group || actorById(hostileReplacement.id)) return false;
      const enemy = makeSceneActor(hostileReplacement);
      state.actors.push(enemy);
      battleStage.addParticipant(enemy);
      turnAgainstPlayer(enemy);
    }
    actor.hp = 0;
    actor.departed = true;
    accountForDeparture(actor);
    renderAll();
    return true;
  },
  resolveScenePlayerDamage: async (amount, source) => {
    if (!activeBattle?.scene || !state.active || processingActions || state.choice) return null;
    syncScenePlayer();
    const player = state.player;
    const previousBlock = player.block;
    const previousTolerance = player.tolerance;
    const previousPain = player.pain || 0;
    const hit = damagePlayer(amount, source, { preserveBreakProgress: true });
    const painGained = Math.max(0, (player.pain || 0) - previousPain);
    if (painGained) spawnDamageNumber("player", painGained, { pain: true });
    renderAll();
    await wait(650);
    return {
      hp: player.hp, hpLost: hit.dealt, blocked: previousBlock - player.block,
      toleranceSpent: previousTolerance - player.tolerance, painGained,
    };
  },
  leaveSceneThroughInteraction: ({ defeatText } = {}) => {
    if (!activeBattle?.scene || !state.active || processingActions || state.choice) return false;
    const outcome = activeBattle.scene.readPlayer().hp > 0 ? "Escape" : "Lose";
    finishBattle(outcome, { sceneExit: true, defeatText });
    return true;
  },
  getCardCatalog: () => CARD_LIBRARY,
  getDefaultDeck: () => [...PLAYER_DECK_RECIPE],
  showRunDeck: (instances) => showDeckCollection(instances),
});
if (cardTestFrame) {
  els.game.classList.add("hidden");
  els.introOverlay.classList.remove("visible");
  els.escapeBattleButton.closest(".battle-exit-controls").classList.add("hidden");
  window.addEventListener("pagehide", () => {
    state.active = false;
    cancelChoice();
    battleStage?.dispose();
  });
}
$("#toggleBattleHud").addEventListener("click", toggleBattleHud);
$("#skipHandChoice").addEventListener("click", () => {
  if (state.choice?.skipLabel) cancelChoice();
});
$("#cancelTarget").addEventListener("click", cancelTargetSelection);
els.game.addEventListener("contextmenu", (event) => {
  if (!state.active || !state.selection?.skillId || sceneOverlayOpen()) return;
  event.preventDefault();
  cancelTargetSelection();
});
els.game.addEventListener("pointermove", trackBattlePointer);
els.battleStage.addEventListener("wheel", (event) => {
  if (event.defaultPrevented) trackBattlePointer(event);
});
function leaveBattleView() {
  if (!state.active) return;
  battleStage?.setPointerFocus();
  if (dragState) {
    dragState.valid = false;
    dragState.targetId = null;
  }
  clearBattlePointer();
}
els.game.addEventListener("pointerleave", leaveBattleView);
window.addEventListener("blur", leaveBattleView);
els.battleStage.addEventListener("click", (event) => {
  const id = battleStage?.pickActor(event.clientX, event.clientY);
  if (!state.active || sceneOverlayOpen()) return;
  if (id) activateUnit(actorById(id));
  else if (state.selection?.skillId) cancelTargetSelection();
  else if (state.selection?.place) {
    const ground = battleStage?.groundPoint(event.clientX, event.clientY);
    if (ground) state.selection.place(ground);
  }
});
els.startButton.addEventListener("click", startGame);
els.refillButton.addEventListener("click", replenishHand);
els.battleSkills.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-skill]");
  if (button) useBattleSkill(button.dataset.skill);
});
els.escapeBattleButton.addEventListener("click", () => {
  if (!sceneOverlayOpen()) finishBattle("Escape");
});
$("#battleItems").addEventListener("click", () => {
  cancelItemDrag();
  state.itemMenu = !state.itemMenu;
  state.selection = null;
  renderBattleActions();
});
for (const [itemId, item] of Object.entries(BATTLE_ITEMS)) {
  const button = appendText($("#battleItemMenu"), "button", "", "battle-item");
  button.type = "button";
  if (itemId === "freshFlesh") button.id = "battleFlesh";
  button.dataset.battleItem = itemId;
  button.title = item.description;
  appendText(button, "span", item.icon, "battle-item-icon").setAttribute("aria-hidden", "true");
  appendText(button, "span", item.name, "battle-item-name");
  appendText(button, "small", "");
  if (item.target !== "card") button.addEventListener("pointerdown", (event) => beginItemDrag(event, itemId));
  button.addEventListener("click", () => {
    if (!state.active || sceneOverlayOpen() || suppressItemClick) return;
    syncScenePlayer();
    if (item.target === "card") {
      state.itemMenu = false;
      state.selection = null;
      renderBattleActions();
      return showBattleDeck(itemId);
    }
    const legal = state.actors.filter((actor) => canApplyBattleItem(itemId, actor));
    if (!legal.length && item.target !== "flesh") {
      addLog("「" + item.name + "」当前没有可用目标。");
      return;
    }
    state.selection = {
      legal, label: item.name,
      select: (id) => useBattleItem(itemId, { target: actorById(id) }),
      place: item.target === "flesh" ? (ground) => useBattleItem(itemId, { ground }) : null,
    };
    state.itemMenu = false;
    renderBattleActions();
    ($("#battleActors .eligible .unit-status, #battleActors .player-marker.eligible") || $("#cancelTarget")).focus();
  });
}
els.restartButton.addEventListener("click", () => {
  els.restartButton.blur();
  returnBattleResult();
});

$("#viewBattleDeck").addEventListener("click", () => showBattleDeck());
$("#closeBattleDeck").addEventListener("click", () => $("#battleDeckDialog").close());

$("#skipBattleReward").addEventListener("click", () => {
  const reward = activeBattle?.cardReward;
  if (pendingBattleResult?.result !== "Win" || !reward?.candidates || reward.status !== "pending") return;
  reward.status = "skipped";
  renderBattleReward();
  els.restartButton.focus();
});

window.addEventListener("resize", () => {
  clearCardMotion();
  if (timelineTooltipCell) positionTimelineTooltip(timelineTooltipCell);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideTimelineTooltip();
  if (isMapActive()) {
    if ((event.key === "Enter" || event.key === " ") && els.introOverlay.classList.contains("visible")) startGame();
    return;
  }
  if (sceneOverlayOpen()) return;
  if (event.key === "Escape" && dragState) {
    cancelActiveDrag();
    return;
  }
  if (event.key === "Escape" && (state.choice?.kind === "deck" || state.choice?.skipLabel)) {
    cancelChoice();
    return;
  }
  if (event.key === "Escape" && (state.selection || state.itemMenu || itemDrag)) {
    cancelItemDrag();
    state.itemMenu = false;
    cancelTargetSelection();
    return;
  }
  if (event.key === " " && event.target.closest("[data-battle-actor], .battle-commands, .battle-header, .battle-skills, #escapeBattleButton, #cancelTarget")) return;
  if (battleHudVisible() && /^[0-9]$/.test(event.key)) playCard((Number(event.key) || 10) - 1);
  if ((event.key === "Enter" || event.key === " ") && els.introOverlay.classList.contains("visible")) startGame();
  else if (event.key === " " && !els.endOverlay.classList.contains("visible")) {
    // 收起时也要阻止空格触发按钮的默认点击，由 replenishHand 判断能否补牌。
    event.preventDefault();
    replenishHand();
  }
  if (event.key.toLowerCase() === "r" && els.endOverlay.classList.contains("visible")) {
    els.restartButton.click();
  } else if (event.key.toLowerCase() === "r" && !event.ctrlKey && !event.metaKey && !event.altKey && canMoveBattleCamera()) {
    battleStage?.resetCamera();
    clearBattlePointer();
  }
});
