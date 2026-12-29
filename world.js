"use strict";

// 这是 Vertical Slice 的 World 层：明确的数据与分支，不引入通用事件图或规则引擎。
const $w = (selector) => document.querySelector(selector);
const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_MAP_VIEW_WIDTH = 1000;
const DEFAULT_MAP_VIEW_HEIGHT = 680;
const MAP_MARGIN = 70;
const CAMERA_SAFE_MARGIN = 120;
const MAX_STAMINA = 99;
function validateConditionConfig(group, field, errors) {
  if (!group) return;
  if (!["all", "any"].includes(group.mode) || !Array.isArray(group.clauses)) {
    errors.push(`${field} 条件组格式无效`);
    return;
  }
  group.clauses.forEach((clause, index) => {
    if (!clause || typeof clause.source !== "string" || typeof clause.operator !== "string") errors.push(`${field}.clauses[${index}] 条件无效`);
  });
}

function validateWorldConfiguration(mapBundle, eventBundle) {
  const errors = [];
  if (!mapBundle || mapBundle.schemaVersion !== 3) return ["缺少受支持的 WORLD_MAP_BUNDLE（schemaVersion 必须为 3）"];
  if (!eventBundle || eventBundle.schemaVersion !== 1 || !eventBundle.eventSets) return ["缺少受支持的 WORLD_EVENT_SET_BUNDLE"];
  const map = mapBundle.map;
  if (!map || typeof map !== "object") return ["map 必须是对象"];
  if (!Array.isArray(map.nodes) || !map.nodes.length) errors.push("nodes 必须是非空数组");
  if (!Array.isArray(map.edges)) errors.push("edges 必须是数组");

  const eventSetIds = new Set(Object.keys(eventBundle.eventSets));
  Object.entries(eventBundle.eventSets).forEach(([setId, set]) => {
    if (!set || typeof set.name !== "string" || !set.name.trim()) errors.push(`事件集 ${setId} 缺少名称`);
    if (!Array.isArray(set?.entries) || !set.entries.length) errors.push(`事件集 ${setId} 至少需要一个元素`);
    const entryIds = new Set();
    (set?.entries || []).forEach((entry, index) => {
      const field = `事件集 ${setId}.entries[${index}]`;
      if (typeof entry?.id !== "string" || !entry.id) errors.push(`${field} 缺少 id`);
      if (entryIds.has(entry?.id)) errors.push(`${field} id 重复：${entry.id}`);
      entryIds.add(entry?.id);
      if (!["npc", "dialogue", "battle", "scene"].includes(entry?.kind)) errors.push(`${field} kind 无效`);
      if (!Number.isFinite(entry?.weight) || entry.weight <= 0) errors.push(`${field} weight 必须大于 0`);
      if (entry?.kind === "npc" && typeof entry.npcId !== "string") errors.push(`${field} 缺少 npcId`);
      if (entry?.kind === "dialogue" && (typeof entry.dialogueId !== "string" || !entry.dialogueId)) errors.push(`${field} 引用了未知世界对话`);
      if (entry?.kind === "battle" && typeof entry.enemyId !== "string") errors.push(`${field} 缺少 enemyId`);
      if (entry?.kind === "scene" && (typeof entry.battleSceneId !== "string" || !entry.battleSceneId.trim())) errors.push(`${field} 缺少 battleSceneId`);
      validateConditionConfig(entry?.when, `${field}.when`, errors);
    });
  });

  const nodeIds = new Set();
  (Array.isArray(map.nodes) ? map.nodes : []).forEach((node) => {
    if (typeof node?.id !== "string" || !node.id) errors.push("节点 id 必须是非空字符串");
    if (nodeIds.has(node?.id)) errors.push(`节点 id 重复：${node.id}`);
    nodeIds.add(node?.id);
    if (typeof node?.label !== "string" || !node.label) errors.push(`节点 ${node?.id || "(空)"} 缺少 label`);
    if (!Number.isFinite(node?.x) || node.x < 0) errors.push(`节点 ${node?.id || "(空)"} x 必须大于等于 0`);
    if (!Number.isFinite(node?.y) || node.y < 0) errors.push(`节点 ${node?.id || "(空)"} y 必须大于等于 0`);
    if (typeof node?.eventSetId !== "string" || !eventSetIds.has(node.eventSetId)) errors.push(`节点 ${node?.id || "(空)"} 引用了未知事件集`);
    if (node?.revealFlag !== undefined) errors.push(`节点 ${node.id} 的 revealFlag 请迁移到指向它的连线`);
    if (node?.battleSceneId !== undefined && (typeof node.battleSceneId !== "string" || !node.battleSceneId.trim())) errors.push(`节点 ${node.id} battleSceneId 无效`);
    if (node?.fog !== undefined && typeof node.fog !== "boolean") errors.push(`节点 ${node.id} fog 必须是布尔值`);
  });
  if (!nodeIds.has(map.startNodeId)) errors.push("startNodeId 必须指向现有节点");
  (Array.isArray(map.edges) ? map.edges : []).forEach((edge, index) => {
    if (!nodeIds.has(edge?.from)) errors.push(`edges[${index}].from 指向未知节点`);
    if (!nodeIds.has(edge?.to)) errors.push(`edges[${index}].to 指向未知节点`);
    if (edge?.from === edge?.to) errors.push(`edges[${index}] 不能连接自身`);
    if (edge?.revealFlag !== undefined && (typeof edge.revealFlag !== "string" || !edge.revealFlag.trim())) errors.push(`edges[${index}].revealFlag 无效`);
    validateConditionConfig(edge?.activeWhen, `edges[${index}].activeWhen`, errors);
  });
  return [...new Set(errors)];
}

migrateNodeRevealFlags(window.WORLD_MAP_BUNDLE?.map);
const MAP_CONFIG_ERRORS = validateWorldConfiguration(window.WORLD_MAP_BUNDLE, window.WORLD_EVENT_SET_BUNDLE);
const WORLD_MAP_BUNDLE = MAP_CONFIG_ERRORS.length ? {
  schemaVersion: 3,
  map: {
    meta: { eyebrow: "地图配置错误", title: "无法载入地图" },
    startNodeId: "start",
    nodes: [{ id: "start", icon: "!", label: "配置错误", x: 0, y: 0, eventSetId: "error" }],
    edges: [],
  },
} : window.WORLD_MAP_BUNDLE;
const WORLD_MAP = WORLD_MAP_BUNDLE.map;
const WORLD_NODES = WORLD_MAP.nodes.map((node) => ({ icon: "?", description: "", ...node }));
const WORLD_EDGES = WORLD_MAP.edges || [];
const NODE_BY_ID = new Map(WORLD_NODES.map((node) => [node.id, node]));
const WORLD_EVENT_SETS = MAP_CONFIG_ERRORS.length ? {} : window.WORLD_EVENT_SET_BUNDLE.eventSets;

const BODY_SLOTS = [
  ["leftHand", "左手", "装备位"],
  ["rightHand", "右手", "装备位"],
  ["body", "身体", "装备位"],
  ["head", "头", "装备位"],
  ["feet", "鞋", "装备位"],
  ...Object.entries(ACCESSORY_SLOTS).map(([slotId, label]) => [slotId, label, "饰品位"]),
];

const elsWorld = {
  mapScreen: $w("#mapScreen"),
  game: $w("#game"),
  mapSvg: $w("#mapSvg"),
  mapContent: $w("#mapContent"),
  ground: $w("#worldGround"),
  edges: $w("#worldEdges"),
  nodes: $w("#worldNodes"),
  player: $w("#mapPlayer"),
  prompt: $w("#interactionPrompt"),
  mapHint: $w("#mapHint"),
  eyebrow: $w("#worldEyebrow"),
  title: $w("#worldTitle"),
  day: $w("#worldDay"),
  daysLeft: $w("#daysLeft"),
  hp: $w("#worldHp"),
  hpFill: $w("#worldHpFill"),
  stamina: $w("#worldStamina"),
  staminaFill: $w("#worldStaminaFill"),
  flagCount: $w("#flagCount"),
  modal: $w("#worldModal"),
  modalKicker: $w("#worldModalKicker"),
  modalTitle: $w("#worldModalTitle"),
  modalBody: $w("#worldModalBody"),
  modalOptions: $w("#worldModalOptions"),
  characterButton: $w("#characterButton"),
  viewWorldDeck: $w("#viewWorldDeck"),
  deckDialog: $w("#battleDeckDialog"),
  longRestButton: $w("#longRestButton"),
  characterPanel: $w("#characterPanel"),
  closeCharacterButton: $w("#closeCharacterButton"),
  humanSynergy: $w("#humanSynergy"),
  bodySlots: $w("#bodySlots"),
  inventoryList: $w("#inventoryList"),
  deckSummary: $w("#deckSummary"),
  focusPlayerButton: $w("#focusPlayerButton"),
};

const connectedMapNodes = WORLD_NODES.filter((node) => node.id === WORLD_MAP.startNodeId || WORLD_EDGES.some((e) => e.from === node.id || e.to === node.id));
const mapExtent = {
  width: Math.max(DEFAULT_MAP_VIEW_WIDTH, ...connectedMapNodes.map((node) => node.x + MAP_MARGIN * 2)),
  height: Math.max(DEFAULT_MAP_VIEW_HEIGHT, ...connectedMapNodes.map((node) => node.y + MAP_MARGIN * 2)),
};
const camera = { x: 0, y: 0, width: DEFAULT_MAP_VIEW_WIDTH, height: DEFAULT_MAP_VIEW_HEIGHT };
let mapDrag = null;
let suppressMapClick = false;
let cameraAnimationFrame = null;

function mapPoint(node) {
  return { x: MAP_MARGIN + node.x, y: mapExtent.height - MAP_MARGIN - node.y };
}

function clampCamera() {
  camera.x = Math.max(0, Math.min(camera.x, Math.max(0, mapExtent.width - camera.width)));
  camera.y = Math.max(0, Math.min(camera.y, Math.max(0, mapExtent.height - camera.height)));
}

function applyCamera() {
  clampCamera();
  elsWorld.mapSvg.setAttribute("viewBox", `${camera.x} ${camera.y} ${camera.width} ${camera.height}`);
}

function animateCameraTo(x, y) {
  if (cameraAnimationFrame) cancelAnimationFrame(cameraAnimationFrame);
  const start = { x: camera.x, y: camera.y };
  camera.x = x;
  camera.y = y;
  clampCamera();
  const target = { x: camera.x, y: camera.y };
  camera.x = start.x;
  camera.y = start.y;
  const startedAt = performance.now();
  const frame = (now) => {
    const progress = Math.min(1, (now - startedAt) / 240);
    const eased = 1 - Math.pow(1 - progress, 3);
    camera.x = start.x + (target.x - start.x) * eased;
    camera.y = start.y + (target.y - start.y) * eased;
    applyCamera();
    if (progress < 1) cameraAnimationFrame = requestAnimationFrame(frame);
    else cameraAnimationFrame = null;
  };
  cameraAnimationFrame = requestAnimationFrame(frame);
}

function focusCameraOnNode(node, forceCenter = false) {
  if (!node) return;
  if (forceCenter) {
    camera.width = DEFAULT_MAP_VIEW_WIDTH;
    camera.height = DEFAULT_MAP_VIEW_HEIGHT;
  }
  const point = mapPoint(node);
  const left = camera.x + CAMERA_SAFE_MARGIN;
  const right = camera.x + camera.width - CAMERA_SAFE_MARGIN;
  const top = camera.y + CAMERA_SAFE_MARGIN;
  const bottom = camera.y + camera.height - CAMERA_SAFE_MARGIN;
  if (forceCenter || point.x < left || point.x > right || point.y < top || point.y > bottom) {
    animateCameraTo(point.x - camera.width / 2, point.y - camera.height / 2);
  }
}

function configureMapFrame() {
  elsWorld.ground.setAttribute("x", 0);
  elsWorld.ground.setAttribute("y", 0);
  elsWorld.ground.setAttribute("width", mapExtent.width);
  elsWorld.ground.setAttribute("height", mapExtent.height);
  const terrain = elsWorld.mapSvg.querySelector(".world-terrain");
  if (terrain) {
    terrain.setAttribute("x", 0);
    terrain.setAttribute("y", 0);
    terrain.setAttribute("width", mapExtent.width);
    terrain.setAttribute("height", mapExtent.height);
    terrain.removeAttribute("clip-path");
  }
  applyCamera();
  elsWorld.eyebrow.textContent = WORLD_MAP.meta?.eyebrow || "未命名区域";
  elsWorld.title.textContent = WORLD_MAP.meta?.title || "未命名地图";
}

configureMapFrame();

const WORLD_STARTING_HP = 40;
let world = createInitialWorld();
let currentTarget = null;
let interactionLocked = false;
let worldModalDismissible = true;
let battleScenes = new Map();
let battleSceneObjects = new Map();
let activeWorldScene = null;
const WORLD_DATA_READY = Promise.all([window.NpcDialogueData.ready, window.WorldDialogueData.ready, window.BattleData.ready, window.NpcModels.ready]).then(async ([npc, worldDialogues, combatants, models]) => {
  if (!Object.hasOwn(models, "lucy")) throw new Error("腐叶路口缺少lucy的 NPC 数据模型");
  const sceneEntries = Object.values(WORLD_EVENT_SETS).flatMap((set) => set.entries.filter((entry) => entry.kind === "scene"));
  if (sceneEntries.length || WORLD_NODES.some((node) => node.battleSceneId)) {
    const bundle = await window.BattleSceneData.load();
    const errors = window.BattleSceneData.validate(bundle, { combatants, npc, world: worldDialogues, models });
    if (errors.length) throw new Error(errors.join("；"));
    battleScenes = new Map(bundle.scenes.map((scene) => [scene.id, scene]));
    battleSceneObjects = new Map(Object.entries(combatants).filter(([, config]) => config.kind === "object"));
    for (const node of WORLD_NODES) {
      if (node.battleSceneId && !battleScenes.has(node.battleSceneId)) throw new Error(`节点 ${node.id} 引用了未知战斗场景 ${node.battleSceneId}`);
    }
    for (const entry of sceneEntries) {
      if (!battleScenes.has(entry.battleSceneId)) throw new Error(`事件元素 ${entry.id} 引用了未知战斗场景 ${entry.battleSceneId}`);
    }
  }
  for (const set of Object.values(WORLD_EVENT_SETS)) for (const entry of set.entries) {
    if (entry.kind === "dialogue" && !window.WorldDialogueData.get(entry.dialogueId)) throw new Error(`未知世界对话：${entry.dialogueId}`);
  }
});
let worldDataError = null;
WORLD_DATA_READY.catch((error) => { worldDataError = error; });

function createInitialWorld() {
  const deck = window.BattleBridge.getDefaultDeck().map((cardId, index) => ({ instanceId: `card_${index + 1}`, cardId, fatigue: 0 }));
  return {
    day: 1,
    hp: WORLD_STARTING_HP,
    maxHp: WORLD_STARTING_HP,
    maxHpBonus: 0,
    maxMana: 0,
    currentNodeId: WORLD_MAP.startNodeId,
    exploredNodes: new Set([WORLD_MAP.startNodeId]),
    startDescriptionSeen: false,
    flags: {},
    npcs: window.NpcModels.createStates(),
    inventory: {},
    eddieStock: { dailyGoods: 10 },
    equipment: Object.fromEntries(BODY_SLOTS.map(([slotId]) => [slotId, null])),
    sacrificed: {},
    deck,
    nextCardInstance: deck.length + 1,
    knowledge: {},
    eventStates: {},
    battleScenes: {},
    innateCardId: null,
    stamina: MAX_STAMINA,
    maxStamina: MAX_STAMINA,
    battlesWon: 0,
    dailyEventRolls: {},
    dailyNpcLocations: {},
  };
}

function getCurrentNode() {
  return NODE_BY_ID.get(world.currentNodeId) || NODE_BY_ID.get(WORLD_MAP.startNodeId);
}

function getFlag(key) {
  const npcId = npcIdForFlag(key);
  if (npcId) {
    const npc = world.npcs[npcId];
    const suffix = key.slice(npcId.length);
    return suffix === "Location" ? npc.locationNodeId : npc.flags[npcFlagName(suffix)];
  }
  return world.flags[key];
}

function npcIdForFlag(key) {
  if (typeof key !== "string") return undefined;
  return Object.keys(world.npcs).find((id) => key.startsWith(id) && /^[A-Z]/.test(key[id.length] || ""));
}

function npcFlagName(suffix) {
  return suffix[0].toLowerCase() + suffix.slice(1);
}

function writeWorldFlag(key, value, source = "flag") {
  const npcId = npcIdForFlag(key);
  if (!npcId) { world.flags[key] = value; return; }
  const npc = world.npcs[npcId];
  const suffix = key.slice(npcId.length);
  if (suffix === "Location") npc.locationNodeId = npc.hp > 0 ? value : null;
  else if (suffix === "Killed" && value === true) {
    if (npcId === "lucy") markLucyKilled(source);
    else setNpcHp(npc, 0, source);
  } else if (suffix !== "Killed" || npc.hp > 0) npc.flags[npcFlagName(suffix)] = value;
}

function setFlag(key, value = true) {
  writeWorldFlag(key, value);
  renderWorld();
  return value;
}

function removeFlag(key) {
  const npcId = npcIdForFlag(key);
  if (!npcId) delete world.flags[key];
  else {
    const npc = world.npcs[npcId], suffix = key.slice(npcId.length);
    if (suffix === "Location") delete npc.locationNodeId;
    else delete npc.flags[npcFlagName(suffix)];
  }
  renderWorld();
}

function setNpcHp(npc, value, source, battleNode, nodeId = npc.locationNodeId) {
  if (!Number.isFinite(value) || npc.hp === 0) return;
  const hp = Math.max(0, Math.min(value, npc.maxHp));
  if (hp === npc.hp) return;
  npc.hpHistory.push({
    day: world.day, nodeId, source, from: npc.hp, to: hp,
    ...(battleNode === undefined ? {} : { battleNode }),
  });
  npc.hp = hp;
  if (hp === 0) {
    npc.flags.killed = true;
    npc.locationNodeId = null;
  }
}

function npcBattleState(npc) {
  return {
    ...npc.abilities,
    npcModelId: npc.id, combatantId: npc.combatantId, name: npc.name, hp: npc.hp, maxHp: npc.maxHp,
    skillIds: [...npc.skillIds], cardInstances: structuredClone(npc.cardInstances),
  };
}

function commitNpcBattle(npc, actor) {
  for (const change of actor.npcHpChanges || []) setNpcHp(npc, change.hp, change.source, change.node);
  setNpcHp(npc, actor.hp, "battle");
  if (Array.isArray(actor.cardInstances)) npc.cardInstances = structuredClone(actor.cardInstances);
}

function npcStateSnapshot(npc) {
  return { ...structuredClone(npc), hasHumusSpore: npc.cardInstances.some((card) => card.cardId === "humusSpore") };
}

function worldFlagsSnapshot() {
  const flags = { ...world.flags };
  for (const npc of Object.values(world.npcs)) {
    flags[`${npc.id}Location`] = npc.locationNodeId;
    for (const [key, value] of Object.entries(npc.flags)) flags[npc.id + key[0].toUpperCase() + key.slice(1)] = value;
  }
  return flags;
}

function hasItem(itemId, amount = 1) {
  return (world.inventory[itemId] || 0) >= amount;
}

function addItem(itemId, amount = 1) {
  world.inventory[itemId] = (world.inventory[itemId] || 0) + amount;
  renderWorld();
}

function removeItem(itemId, amount = 1) {
  if (!hasItem(itemId, amount)) return false;
  world.inventory[itemId] -= amount;
  if (ITEM_LIBRARY[itemId]?.slot) {
    const slots = Object.keys(world.equipment).filter((slot) => world.equipment[slot] === itemId);
    const copiesInUse = ITEM_LIBRARY[itemId].slot === "bothHands" ? slots.slice(0, 1) : slots;
    for (const slot of copiesInUse.slice(world.inventory[itemId])) clearEquipmentSlot(slot);
  }
  if (world.inventory[itemId] <= 0) delete world.inventory[itemId];
  renderWorld();
  return true;
}

function isCard(cardId) {
  return Object.hasOwn(window.BattleBridge.getCardCatalog(), cardId);
}

function addCard(cardId, amount = 1) {
  if (!isCard(cardId)) return false;
  for (let index = 0; index < amount; index++) world.deck.push({ instanceId: `card_${world.nextCardInstance++}`, cardId, fatigue: 0 });
  renderWorld();
  return true;
}

function hasCard(cardId, amount = 1) {
  return world.deck.filter((card) => card.cardId === cardId).length >= amount;
}

function removeCard(cardId, amount = 1) {
  if (!hasCard(cardId, amount)) return false;
  const removed = new Set(world.deck.filter((card) => card.cardId === cardId).slice(0, amount).map((card) => card.instanceId));
  world.deck = world.deck.filter((card) => !removed.has(card.instanceId));
  renderWorld();
  return true;
}

function getMaxHp() {
  const sacrificeCost = Object.keys(world.sacrificed).length === 0 ? 0 : 6;
  return WORLD_STARTING_HP - sacrificeCost + world.maxHpBonus;
}

function syncMaxHp() {
  const previousMax = world.maxHp;
  world.maxHp = getMaxHp();
  if (world.maxHp > previousMax) world.hp += world.maxHp - previousMax;
  world.hp = Math.min(world.hp, world.maxHp);
}

function isWorldActive() {
  return !elsWorld.mapScreen.classList.contains("hidden");
}

function isOverlayOpen() {
  return elsWorld.deckDialog.open || isWorldShopOpen() || !elsWorld.modal.classList.contains("hidden") || !elsWorld.characterPanel.classList.contains("hidden");
}

function canSpendStamina(amount = 1) {
  return world.stamina >= amount;
}

function spendStamina(amount = 1) {
  if (!canSpendStamina(amount)) return false;
  world.stamina -= amount;
  renderWorld();
  return true;
}

function staminaHint(text, amount = 1) {
  return canSpendStamina(amount) ? `${text} · 体力 -${amount}` : "体力不足";
}

function evaluateWorldCondition(condition) {
  if (!condition) return true;
  return window.NPCDialogueRuntime.evaluateCondition(condition, getNpcDialogueContext());
}

function assignNpcLocationForToday(npcId, nodeId) {
  if (!npcId || !nodeId) return true;
  if (Object.hasOwn(world.npcs, npcId)) return world.npcs[npcId].locationNodeId === nodeId;
  const existing = world.dailyNpcLocations[npcId];
  if (existing && existing !== nodeId) return false;
  world.dailyNpcLocations[npcId] = nodeId;
  return true;
}

function getNpcLocationForToday(npcId) {
  if (Object.hasOwn(world.npcs, npcId)) return world.npcs[npcId].locationNodeId;
  return getFlag(`${npcId}Location`) || world.dailyNpcLocations[npcId] || null;
}

function canRevealThrough(edge) {
  return world.exploredNodes.has(edge.from) && (!edge.revealFlag || Boolean(getFlag(edge.revealFlag)));
}

function isNodeAvailable(node) {
  if (!node) return false;
  if (world.exploredNodes.has(node.id) || node.id === WORLD_MAP.startNodeId) return true;
  return WORLD_EDGES.some((edge) => edge.to === node.id && canRevealThrough(edge));
}

// 迷雾只过滤地图显示，不改写揭示状态或已揭示节点的可达性。
function isNodeVisibleOnMap(node) {
  if (!isNodeAvailable(node)) return false;
  const current = getCurrentNode();
  if (!current?.fog || node.id === current.id) return true;
  return edgesForNode(current.id).some((edge) =>
    (edge.from === node.id || edge.to === node.id) && isEdgeRevealed(edge));
}

function isEventEntryResolved(entry, node = null) {
  if (!entry) return false;
  if (entry.kind === "battle") return Boolean(getFlag(`${entry.battleSourceId || `${node?.id || "node"}_${entry.id}`}Killed`));
  if (entry.kind === "npc") {
    if (entry.npcId === "eddie") return Boolean(getFlag("eddieKilled"));
    if (entry.npcId === "chris") return Boolean(getFlag("chrisGone"));
    if (entry.npcId === "bell") return Boolean(getFlag("bellKilled") || getFlag("bellSpared"));
  }
  return false;
}

function isBattleSceneResolved(node, sceneId) {
  const scene = battleScenes.get(sceneId);
  const saved = world.battleScenes[node.id]?.[sceneId];
  if (!scene || !saved) return false;
  const enemies = scene.units.filter((unit) => unit.startsHostile);
  if (scene.enemy && scene.enemy.startsHostile !== false) enemies.push(scene.enemy);
  return enemies.length > 0 && enemies.every((unit) => saved[unit.id] === 0);
}

function isNodeResolved(node) {
  if (node?.battleSceneId) return isBattleSceneResolved(node, node.battleSceneId);
  const entryId = world.dailyEventRolls[node?.id];
  const set = WORLD_EVENT_SETS[node?.eventSetId];
  const entry = set?.entries?.find((item) => item.id === entryId) || (set?.entries?.length === 1 ? set.entries[0] : null);
  if (entry?.kind === "scene") return isBattleSceneResolved(node, entry.battleSceneId);
  return isEventEntryResolved(entry, node);
}

function isEdgeRevealed(edge) {
  // 普通连线仍在两端可见时显示。隐藏连线必须独立满足自己的揭示条件。
  if (edge.revealFlag) return canRevealThrough(edge);
  return isNodeAvailable(NODE_BY_ID.get(edge.from)) && isNodeAvailable(NODE_BY_ID.get(edge.to));
}

function isEdgeActive(edge) {
  return isEdgeRevealed(edge) && evaluateWorldCondition(edge.activeWhen);
}

function edgesForNode(nodeId) {
  return WORLD_EDGES.filter((edge) => edge.from === nodeId || edge.to === nodeId);
}

function areNodesConnected(fromId, toId) {
  return edgesForNode(fromId).some((edge) => isEdgeActive(edge) && (edge.from === toId || edge.to === toId));
}

// 连线控制揭示，不限制已揭示节点之间的移动。
function findReachablePath(fromId, toId) {
  if (!NODE_BY_ID.has(fromId) || !isNodeAvailable(NODE_BY_ID.get(toId))) return null;
  return fromId === toId ? [fromId] : [fromId, toId];
}

function renderWorld() {
  if (MAP_CONFIG_ERRORS.length) {
    elsWorld.edges.innerHTML = "";
    elsWorld.nodes.innerHTML = `<text class="map-config-error-text" x="${camera.width / 2}" y="${camera.height / 2}" text-anchor="middle">地图配置无效</text>`;
    elsWorld.player.classList.add("hidden");
    elsWorld.prompt.classList.add("hidden");
    elsWorld.mapHint.classList.add("map-config-error");
    elsWorld.mapHint.textContent = MAP_CONFIG_ERRORS.join(" · ");
    console.error("地图配置无效：", MAP_CONFIG_ERRORS);
    return;
  }
  syncMaxHp();
  renderPointCrawl();
  elsWorld.day.textContent = world.day;
  elsWorld.daysLeft.textContent = world.day < 5 ? `余 ${5 - world.day} 次安全长休` : "再睡一次就不再是人";
  elsWorld.hp.textContent = `${world.hp} / ${world.maxHp}`;
  elsWorld.hpFill.style.width = `${Math.max(0, world.hp / world.maxHp * 100)}%`;
  elsWorld.stamina.textContent = `${world.stamina} / ${world.maxStamina}`;
  elsWorld.staminaFill.style.width = `${Math.max(0, world.stamina / world.maxStamina * 100)}%`;
  elsWorld.flagCount.textContent = Object.keys(worldFlagsSnapshot()).length;
  currentTarget = getCurrentNode();
  elsWorld.prompt.classList.toggle("hidden", !currentTarget || isOverlayOpen());
  if (currentTarget) elsWorld.prompt.querySelector("span").textContent = `${currentTarget.battleSceneId ? "进入" : "调查"}${currentTarget.label}`;
  elsWorld.mapHint.textContent = `${currentTarget?.fog ? "迷雾中：仅显示当前位置及已揭示的直接父、子节点 · " : ""}拖动空白处查看地图 · 点击节点移动 · E 调查 · L 长休`;
  if (!elsWorld.characterPanel.classList.contains("hidden")) renderCharacterPanel();
}

function renderPointCrawl() {
  elsWorld.edges.innerHTML = "";
  elsWorld.nodes.innerHTML = "";
  const visibleNodeIds = new Set(WORLD_NODES.filter(isNodeVisibleOnMap).map((node) => node.id));

  for (const edge of WORLD_EDGES) {
    if (!visibleNodeIds.has(edge.from) || !visibleNodeIds.has(edge.to) || !isEdgeRevealed(edge)) continue;
    const from = NODE_BY_ID.get(edge.from);
    const to = NODE_BY_ID.get(edge.to);
    if (!from || !to) continue;
    const line = document.createElementNS(SVG_NS, "line");
    line.classList.add("world-edge");
    if (!evaluateWorldCondition(edge.activeWhen)) line.classList.add("locked");
    const fromPoint = mapPoint(from);
    const toPoint = mapPoint(to);
    line.setAttribute("x1", fromPoint.x);
    line.setAttribute("y1", fromPoint.y);
    line.setAttribute("x2", toPoint.x);
    line.setAttribute("y2", toPoint.y);
    elsWorld.edges.appendChild(line);
  }

  for (const node of WORLD_NODES) {
    if (!visibleNodeIds.has(node.id)) continue;
    const group = document.createElementNS(SVG_NS, "g");
    const isCurrent = node.id === world.currentNodeId;
    const isExplored = world.exploredNodes.has(node.id);
    const reachable = isCurrent || Boolean(findReachablePath(world.currentNodeId, node.id));
    const resolved = isNodeResolved(node);
    group.classList.add("world-node");
    if (isCurrent) group.classList.add("current");
    if (isExplored) group.classList.add("explored");
    else group.classList.add("unexplored");
    if (reachable) group.classList.add("reachable");
    if (resolved) group.classList.add("resolved");
    if (!reachable) group.classList.add("distant");
    const point = mapPoint(node);
    group.setAttribute("transform", `translate(${point.x} ${point.y})`);
    group.dataset.nodeId = node.id;
    group.innerHTML = `
      <circle class="node-aura" r="30"></circle>
      <circle class="node-ring" r="22"></circle>
      <text class="node-icon" dy="8">${node.icon || "?"}</text>
      <text class="node-label" y="45">${node.label}</text>`;
    group.addEventListener("click", () => handleNodeClick(node.id));
    elsWorld.nodes.appendChild(group);
  }

  const current = getCurrentNode();
  if (current) {
    const point = mapPoint(current);
    elsWorld.player.classList.remove("hidden");
    elsWorld.player.setAttribute("transform", `translate(${point.x} ${point.y - 34})`);
  } else {
    elsWorld.player.classList.add("hidden");
  }
}

function handleNodeClick(nodeId) {
  if (!isWorldActive() || isOverlayOpen() || interactionLocked || world.hp <= 0 || getFlag("becameDung")) return;
  if (suppressMapClick) return;
  if (nodeId === world.currentNodeId) {
    const node = getCurrentNode();
    if (isCrossroadsSite(node) || (!node.battleSceneId && node.eventSetId === "eddieMeeting")) {
      interactWithCurrentNode();
    }
    return;
  }
  const route = findReachablePath(world.currentNodeId, nodeId);
  if (!route) return;
  const staminaCost = world.exploredNodes.has(nodeId) ? 0 : 1;
  if (!canSpendStamina(staminaCost)) return showWorldModal({ title: "体力不足", bodyText: `这条路线需要 ${staminaCost} 点体力。可以在已探索的安全点间移动，或长休。` });
  moveAlongWorldPath(route);
}

function moveAcrossWorldEdge(toId) {
  if (world.hp <= 0 || world.currentNodeId === toId || !isNodeAvailable(NODE_BY_ID.get(toId))) return false;
  const node = NODE_BY_ID.get(toId);
  const firstVisit = !world.exploredNodes.has(toId);
  if (firstVisit && !canSpendStamina()) return false;
  // 可从任意位置直达。优先按当前父节点判定灵感，远程直达时普通入口优先。
  const entrances = firstVisit ? WORLD_EDGES.filter((edge) => edge.to === toId && canRevealThrough(edge)) : [];
  const entrance = entrances.find((edge) => edge.from === world.currentNodeId)
    || entrances.find((edge) => !edge.revealFlag) || entrances[0];
  if (firstVisit) world.stamina--;
  world.currentNodeId = toId;
  if (getFlag("lucyPlan") === "follow") world.npcs.lucy.locationNodeId = toId;
  if (firstVisit) world.exploredNodes.add(toId);
  renderWorld(); focusCameraOnNode(node);
  if (firstVisit) {
    const continueArrival = () => {
      const eventOptions = { arrivalPaid: true };
      if (!showNodeDescription(node, eventOptions)) return triggerNodeEvent(node, eventOptions);
    };
    if (entrance?.revealFlag) showNodeInspiration(continueArrival);
    else continueArrival();
    return false;
  }
  if (!node.battleSceneId && isCrossroadsSite(node) && crossroadsMonsterPresent()) {
    triggerNodeEvent(node);
    return false;
  }
  return true;
}

function moveAlongWorldPath(route) {
  // 每步重新检查真实状态；不能把寻路成功当作已经移动。
  for (const id of route.slice(1)) if (!moveAcrossWorldEdge(id)) break;
}

const npcPageView = {
  body: elsWorld.modalBody, options: elsWorld.modalOptions,
  next: $w("#npcContinue"), portrait: $w("#worldModal .scene-portrait"),
};

function closeWorldModal() {
  elsWorld.modal.classList.add("hidden");
  elsWorld.mapScreen.inert = false;
  interactionLocked = false;
  renderWorld();
  if (activeWorldScene) queueMicrotask(refreshWorldSceneAfterOverlay);
}

function showWorldModal({ kicker = "交互", title, body = "", bodyText = null, options = [], allowClose = true, showLeaveOption = true, leaveLabel, npc = false, resume = false }) {
  resetWorldShop();
  interactionLocked = true;
  worldModalDismissible = allowClose;
  elsWorld.modalKicker.textContent = kicker;
  elsWorld.modalTitle.textContent = title;
  if (!npc) {
    NpcPages.reset(npcPageView);
    if (bodyText === null) elsWorld.modalBody.innerHTML = body;
    else elsWorld.modalBody.textContent = bodyText;
  }
  elsWorld.modalOptions.innerHTML = "";
  const resolvedOptions = allowClose && showLeaveOption ? [...options, activeWorldScene
    ? { label: leaveLabel || "关闭", hint: "回到现场", close: true }
    : { label: "离开", hint: "返回地图", close: true }] : options;
  let optionSelected = false;
  resolvedOptions.forEach((option) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "world-option";
    const enabled = option.enabled === undefined ? true : Boolean(option.enabled);
    button.disabled = !enabled;
    const label = document.createElement("span"), hint = document.createElement("small");
    label.textContent = option.label; hint.textContent = option.hint || ""; button.append(label, hint);
    button.addEventListener("click", async (event) => {
      if (!enabled || optionSelected || (npc && event.detail > 1)) return;
      optionSelected = true;
      if (option.close !== false) closeWorldModal();
      if (option.action) await option.action();
    });
    elsWorld.modalOptions.appendChild(button);
  });
  elsWorld.modal.classList.toggle("scene-dialogue", npc || Boolean(activeWorldScene));
  elsWorld.modal.classList.remove("hidden");
  if (activeWorldScene) elsWorld.game.inert = true;
  if (npc) NpcPages.present({ ...npcPageView, text: bodyText, resume });
  if ((activeWorldScene || npc) && !elsWorld.modalOptions.hidden) {
    elsWorld.modalOptions.querySelector("button:enabled")?.focus();
  }
}

function showNodeDescription(node, eventOptions) {
  if (typeof node.description !== "string" || !node.description.trim()) return false;
  showWorldModal({
    kicker: "",
    title: node.label,
    bodyText: node.description,
    allowClose: false,
    options: [{ label: "继续", action: () => triggerNodeEvent(node, eventOptions) }],
  });
  elsWorld.mapScreen.inert = true;
  elsWorld.modalOptions.querySelector("button").focus();
  return true;
}

function showNodeInspiration(continueArrival) {
  showInspiration({
    title: "灵感",
    bodyText: "你到达了一个隐藏节点，受到了启发：选择一张卡牌加入牌组",
  }, continueArrival);
}

function showInspiration(panel, onResolved, rewardsLeft = 1) {
  const catalog = window.BattleBridge.getCardCatalog();
  const pool = Object.values(catalog).filter((card) => card.type !== "status").map((card) => card.id);
  const choices = drawCardRewardChoices(pool);
  const rewardWorld = world;
  let resolved = false;
  function resolve(cardId) {
    if (resolved || world !== rewardWorld) return;
    resolved = true;
    if (cardId) addCard(cardId);
    if (rewardsLeft > 1) return showInspiration(panel, onResolved, rewardsLeft - 1);
    closeWorldModal();
    return onResolved?.();
  }

  showWorldModal({
    ...panel,
    kicker: "",
    allowClose: false,
    options: [{ label: "跳过奖励", close: false, action: () => resolve() }],
  });
  const cards = document.createElement("div");
  cards.className = "card-reward-choices";
  for (const cardId of choices) {
    cards.append(createCardRewardEntry(catalog[cardId], { onClaim: () => resolve(cardId) }));
  }
  elsWorld.modalBody.append(cards);
  elsWorld.mapScreen.inert = true;
  cards.querySelector("button")?.focus();
}

function openCharacterPanel() {
  if (!isWorldActive() || isWorldShopOpen() || world.hp <= 0) return;
  interactionLocked = true;
  renderCharacterPanel();
  elsWorld.characterPanel.classList.remove("hidden");
}

function closeCharacterPanel() {
  elsWorld.characterPanel.classList.add("hidden");
  interactionLocked = false;
  renderWorld();
}

function equipmentLabel(slotId) {
  const itemId = world.equipment[slotId];
  return itemId ? ITEM_LIBRARY[itemId]?.name || itemId : "空";
}

function inventoryActionMarkup(itemId, item) {
  if (item.fatigueRelief) {
    const available = world.deck.some(card => card.fatigue > 0);
    return `<button type="button" data-item-use="${itemId}" ${available ? "" : "disabled"}>${available ? "选择卡牌" : "暂无透支"}</button>`;
  }
  if (item.usable) return `<button type="button" data-item-use="${itemId}" ${world.hp >= world.maxHp || world.hp <= 0 ? "disabled" : ""}>食用 · 恢复 ${item.heal} HP</button>`;
  if (item.slot === "hand") {
    return `<div class="inventory-actions">
      <button type="button" data-equip-item="${itemId}" data-equip-slot="leftHand" ${world.sacrificed.leftHand ? "disabled" : ""}>装左手</button>
      <button type="button" data-equip-item="${itemId}" data-equip-slot="rightHand" ${world.sacrificed.rightHand ? "disabled" : ""}>装右手</button>
    </div>`;
  }
  if (item.slot === "accessory") {
    const buttons = Object.entries(ACCESSORY_SLOTS).map(([slotId, label]) =>
      `<button type="button" data-equip-item="${itemId}" data-equip-slot="${slotId}" ${world.sacrificed[slotId] ? "disabled" : ""}>装备到${label}</button>`);
    return `<div class="inventory-actions">${buttons.join("")}</div>`;
  }
  if (item.slot === "bothHands") {
    const disabled = world.sacrificed.leftHand || world.sacrificed.rightHand;
    return `<button type="button" data-equip-item="${itemId}" data-equip-slot="bothHands" ${disabled ? "disabled" : ""}>装备双手</button>`;
  }
  if (item.slot) {
    const disabled = world.sacrificed[item.slot];
    const slotName = BODY_SLOTS.find(([slotId]) => slotId === item.slot)?.[1] || item.slot;
    return `<button type="button" data-equip-item="${itemId}" data-equip-slot="${item.slot}" ${disabled ? "disabled" : ""}>装备到${slotName}</button>`;
  }
  return "";
}

function renderCharacterPanel() {
  const fullBody = Object.keys(world.sacrificed).length === 0;
  elsWorld.humanSynergy.textContent = fullBody
    ? "Human Synergy 生效：完整身体令最大生命 +6、攻击 +1、格挡 +2；正常人仍愿意相信你。"
    : "Human Synergy 已失效。失去的身体槽位不能再装备物品，但献祭规则已经生效。";

  if (world.maxMana) elsWorld.humanSynergy.textContent += ` 蓝量上限 ${world.maxMana}。`;

  elsWorld.bodySlots.innerHTML = BODY_SLOTS.map(([slotId, label, kind]) => {
    const sacrificed = Boolean(world.sacrificed[slotId]);
    const special = slotId === "leftHand" && world.innateCardId
      ? `内化：${window.BattleBridge.getCardCatalog()[world.innateCardId]?.name}`
      : sacrificed ? "已永久献祭" : equipmentLabel(slotId);
    const canUnequip = !sacrificed && Boolean(world.equipment[slotId]);
    return `<div class="body-slot ${kind === "饰品位" ? "organ" : ""} ${sacrificed ? "sacrificed" : ""}">
      <span>${kind}</span><strong>${label}</strong><small>${special}</small>
      ${canUnequip ? `<button type="button" class="slot-action" data-unequip-slot="${slotId}">卸下</button>` : ""}
    </div>`;
  }).join("");
  elsWorld.bodySlots.querySelectorAll("[data-unequip-slot]").forEach((button) => {
    button.addEventListener("click", () => {
      unequipSlot(button.dataset.unequipSlot);
      renderCharacterPanel();
    });
  });

  const inventoryEntries = Object.entries(world.inventory);
  elsWorld.inventoryList.innerHTML = inventoryEntries.length ? inventoryEntries.map(([itemId, amount]) => {
    const item = ITEM_LIBRARY[itemId] || { name: itemId, description: "未知物品" };
    const value = getItemTradeValue(itemId);
    return `<div class="inventory-item">
      <strong>${item.name}${amount > 1 ? ` ×${amount}` : ""}</strong>
      ${inventoryActionMarkup(itemId, item)}
      <p>${item.description}${value ? ` 每件等值日常物品 ×${value}。` : ""}</p>
    </div>`;
  }).join("") : '<div class="inventory-item"><p>背包是空的。</p></div>';

  elsWorld.inventoryList.querySelectorAll("[data-item-use]").forEach((button) => {
    button.addEventListener("click", () => {
      useItem(button.dataset.itemUse);
      renderCharacterPanel();
    });
  });
  elsWorld.inventoryList.querySelectorAll("[data-equip-item]").forEach((button) => {
    button.addEventListener("click", () => {
      equipItem(button.dataset.equipItem, button.dataset.equipSlot);
      renderCharacterPanel();
    });
  });

  const catalog = window.BattleBridge.getCardCatalog();
  const counts = {};
  world.deck.forEach(({ cardId }) => { counts[cardId] = (counts[cardId] || 0) + 1; });
  const cards = Object.entries(counts).map(([cardId, count]) => `${catalog[cardId]?.name || cardId}×${count}`).join(" · ");
  const innate = catalog[world.innateCardId]?.name;
  const fatigue = world.deck.map((card, index) => card.fatigue ? `${catalog[card.cardId].name}（副本 ${index + 1}）：${card.fatigue} 层` : "").filter(Boolean).join(" · ") || "无";
  const knowledge = Object.keys(world.knowledge).filter((id) => world.knowledge[id]).map((id) => id === "dungLore" ? "辨识腐殖者与掠食虫群对气味与动静的反应。对两者伤害 +15%。" : id).join("<br>") || "无";
  elsWorld.deckSummary.innerHTML = `<strong>牌组：</strong>${cards}<br><strong>透支：</strong>${fatigue}<br><strong>固有技能：</strong>${innate ? `${innate}（立即生效，冷却 5 刻）` : "无"}<br><strong>知识：</strong>${knowledge}`;
}

function useItem(itemId) {
  const item = ITEM_LIBRARY[itemId];
  if (item?.fatigueRelief) {
    if (!hasItem(itemId) || !world.deck.some(card => card.fatigue > 0)) return false;
    const catalog = window.BattleBridge.getCardCatalog();
    closeCharacterPanel();
    showWorldModal({
      kicker: item.name, title: "选择要恢复的卡牌", body: item.description,
      showLeaveOption: false,
      options: [
        ...world.deck.flatMap((card, index) => card.fatigue > 0 ? [{
          label: `${catalog[card.cardId].name} · 副本 ${index + 1}`,
          hint: `透支 ${card.fatigue} → ${Math.max(0, card.fatigue - item.fatigueRelief)} 层`,
          action: () => {
            if (world.deck.includes(card) && card.fatigue > 0 && removeItem(itemId)) {
              card.fatigue = Math.max(0, card.fatigue - item.fatigueRelief);
            }
            openCharacterPanel();
          },
        }] : []),
        { label: "取消", hint: "返回背包", action: openCharacterPanel },
      ],
    });
    return true;
  }
  if (itemId !== "freshFlesh" || world.hp <= 0 || world.hp >= world.maxHp || !removeItem(itemId)) return false;
  world.hp = Math.min(world.maxHp, world.hp + ITEM_LIBRARY[itemId].heal);
  renderWorld();
  return true;
}

function equipItem(itemId, targetSlot) {
  const item = ITEM_LIBRARY[itemId];
  if (!item?.slot || !hasItem(itemId)) return;
  if (item.slot === "bothHands") {
    if (world.sacrificed.leftHand || world.sacrificed.rightHand) return;
    world.equipment.leftHand = itemId;
    world.equipment.rightHand = itemId;
  } else if (item.slot === "hand") {
    if (!["leftHand", "rightHand"].includes(targetSlot) || world.sacrificed[targetSlot]) return;
    clearEquipmentSlot(targetSlot);
    const otherSlot = targetSlot === "leftHand" ? "rightHand" : "leftHand";
    if (world.equipment[otherSlot] === itemId && (world.inventory[itemId] || 0) < 2) {
      world.equipment[otherSlot] = null;
    }
    world.equipment[targetSlot] = itemId;
  } else if (item.slot === "accessory") {
    if (!Object.hasOwn(ACCESSORY_SLOTS, targetSlot) || world.sacrificed[targetSlot] || world.equipment[targetSlot] === itemId) return;
    const equippedSlots = Object.keys(ACCESSORY_SLOTS).filter((slotId) => world.equipment[slotId] === itemId);
    if (equippedSlots.length >= world.inventory[itemId]) clearEquipmentSlot(equippedSlots[0]);
    world.equipment[targetSlot] = itemId;
  } else {
    if (targetSlot !== item.slot || world.sacrificed[targetSlot]) return;
    world.equipment[targetSlot] = itemId;
  }
  renderWorld();
}

function clearEquipmentSlot(slotId) {
  const itemId = world.equipment[slotId];
  if (ITEM_LIBRARY[itemId]?.slot === "bothHands") {
    world.equipment.leftHand = null;
    world.equipment.rightHand = null;
  } else {
    world.equipment[slotId] = null;
  }
}

function unequipSlot(slotId) {
  clearEquipmentSlot(slotId);
  renderWorld();
}

function sacrificeBodyPart(partId) {
  if (world.sacrificed[partId]) return;
  world.sacrificed[partId] = true;
  clearEquipmentSlot(partId);
  syncMaxHp();
  setFlag(`sacrificed${partId[0].toUpperCase()}${partId.slice(1)}`, true);
}

function chooseInnateCard(returnToMenu) {
  const catalog = window.BattleBridge.getCardCatalog();
  const choices = world.deck.filter(({ cardId }) => ["attack", "defense"].includes(catalog[cardId]?.type));
  showWorldModal({
    kicker: "献祭左手 · 不可逆",
    title: "选择要写进身体的卡",
    body: "该卡会从牌组永久移除，成为立即生效、冷却 5 刻的固有技能。左手装备槽永久消失。",
    options: choices.map((instance, index) => ({
      label: `${catalog[instance.cardId].name} · 副本 ${index + 1} · 透支 ${instance.fatigue}`,
      hint: canSpendStamina() ? `${catalog[instance.cardId].text.replace(/<[^>]+>/g, "")} · 体力 -1` : "体力不足",
      enabled: canSpendStamina(),
      action: () => {
        if (!spendStamina()) return returnToMenu();
        const index = world.deck.findIndex((card) => card.instanceId === instance.instanceId);
        if (index >= 0) world.deck.splice(index, 1);
        world.innateCardId = instance.cardId;
        sacrificeBodyPart("leftHand");
        returnToMenu();
      },
    })),
  });
}

function getDailyStock() {
  return ["longSword", "shield", "dagger", "heavyArmor", "greatSword"][world.day - 1] || "greatSword";
}

function getNpcDialogueContext() {
  const stockId = getDailyStock();
  return {
    day: world.day,
    dailyStockId: stockId,
    dailyStockName: ITEM_LIBRARY[stockId]?.name || stockId,
    sacrificedCount: Object.keys(world.sacrificed).length,
    getFlag,
    setFlag,
    removeFlag,
    hasItem,
    addItem,
    removeItem,
    isCard,
    hasCard,
    getCardSchoolPercent: (school) => CardSchools.percentInDeck(world.deck, school, window.BattleBridge.getCardCatalog()),
    addCard,
    removeCard,
    hasSacrificed: (partId) => Boolean(world.sacrificed[partId]),
  };
}

async function runNpcAction(npcId, actionId, returnToDialogue) {
  if (actionId === "open_sacrifice") {
    if (!canSpendStamina()) return false;
    showSacrificeMenu(npcId, returnToDialogue);
    return true;
  }
  if (actionId === "shop_eddie") return npcId === "eddie" && openWorldShop("eddie");
  if (actionId === "fight_eddie") {
    await runBattle("eddie", "eddie");
  } else if (actionId === "fight_bell") {
    await runBattle("bell", "bell");
  } else {
    console.error(`NPC ${npcId} 请求了未登记动作：${actionId}`);
    return false;
  }
  return true;
}

function optionCostsStamina(option) {
  return option.action === "fight_eddie" || option.action === "fight_bell";
}

function showNpcDialogue(npcId, requestedNodeId = null, enter = true, scriptId = npcId) {
  const script = window.NpcDialogueData.get(scriptId);
  if (!script || getFlag(`${npcId}Killed`) || world.hp <= 0) return;
  if (Object.hasOwn(world.npcs, npcId) && getNpcLocationForToday(npcId) !== world.currentNodeId) return;
  const context = getNpcDialogueContext();
  const runtime = window.NPCDialogueRuntime;
  const nodeId = requestedNodeId || runtime.resolveStart(script, context);
  const node = runtime.resolveNode(script, nodeId, context);
  if (!node) return;
  if (enter && !runtime.applyEffects(node.effects, context)) {
    showWorldModal({ title: "无法继续", bodyText: "所需卡牌或物品不足，未执行对话效果。" });
    return;
  }
  const optionNode = runtime.resolveNode(script, nodeId, getNpcDialogueContext());
  const useConfiguredOptionsOnly = npcId === "eddie" || scriptId === "event_lucySurvived";
  const returnToDialogue = () => showNpcDialogue(npcId, nodeId, false, scriptId);

  const configuredOptions = (optionNode.options || []).map((option) => {
    const staminaCost = optionCostsStamina(option);
    const opensSacrifice = option.action === "open_sacrifice";
    const needsStamina = staminaCost || opensSacrifice;
    let hint = option.hint;
    if (staminaCost) hint = staminaHint(hint || "消耗体力", 1);
    if (opensSacrifice) hint = canSpendStamina() ? hint || "献祭会永久失去身体部位，消耗 1 点体力" : "体力不足";
    return {
      label: option.label,
      hint,
      enabled: option.enabled && (!needsStamina || canSpendStamina()) && (!option.shopId || canAccessWorldShop(option.shopId)),
      action: async () => {
        const freshContext = getNpcDialogueContext();
        if (!runtime.evaluateCondition(option.visibleWhen, freshContext) || !runtime.evaluateCondition(option.enabledWhen, freshContext) ||
            (needsStamina && !canSpendStamina()) ||
            (option.shopId && !canAccessWorldShop(option.shopId)) || !runtime.canApplyEffects(option.effects, freshContext)) return returnToDialogue();
        const completed = option.action ? await runNpcAction(npcId, option.action, returnToDialogue) : true;
        if (completed === false || !runtime.applyEffects(option.effects, freshContext)) return returnToDialogue();
        if (option.stance) setFlag(`${npcId}Stance`, option.stance);
        if (option.shopId) { openWorldShop(option.shopId); return; }
        if (option.next) showNpcDialogue(npcId, option.next, true, scriptId);
      },
    };
  });

  showWorldModal({
    kicker: node.kicker,
    title: node.title || script.name,
    bodyText: node.body,
    npc: script.kind !== "world",
    resume: !enter,
    options: configuredOptions,
    allowClose: scriptId !== "event_lucySurvived" && (!useConfiguredOptionsOnly || optionNode.allowClose),
    showLeaveOption: !useConfiguredOptionsOnly,
    leaveLabel: npcId === "lucy" ? "离开" : undefined,
  });
}

function showEddie() { showNpcDialogue("eddie"); }
function showChris() { showNpcDialogue("chris"); }
function showBell() { showNpcDialogue("bell"); }

function showNpcAway(node) {
  const npcName = window.NpcDialogueData.get(node.npcId)?.name || node.label;
  const assignedNode = NODE_BY_ID.get(getNpcLocationForToday(node.npcId));
  showWorldDialogue("world_status", "npcAway", { location: node, npcName, assignedNode });
}

function weightedRandomEntry(entries) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = Math.random() * total;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll <= 0) return entry;
  }
  return entries[entries.length - 1] || null;
}

function resolveNodeEventEntry(node) {
  const eventSet = WORLD_EVENT_SETS[node.eventSetId];
  const lockedId = world.dailyEventRolls[node.id];
  if (lockedId) return eventSet?.entries?.find((entry) => entry.id === lockedId) || null;
  const candidates = (eventSet?.entries || []).filter((entry) => {
    if (!evaluateWorldCondition(entry.when)) return false;
    if (entry.kind !== "npc") return true;
    if (!window.NpcDialogueData.get(entry.npcId)) return false;
    const assignedNodeId = getNpcLocationForToday(entry.npcId);
    if (Object.hasOwn(world.npcs, entry.npcId)) return assignedNodeId === node.id;
    return !assignedNodeId || assignedNodeId === node.id;
  });
  const entry = candidates.length === 1 ? candidates[0] : weightedRandomEntry(candidates);
  world.dailyEventRolls[node.id] = entry?.id || "__empty";
  if (entry?.kind === "npc") assignNpcLocationForToday(entry.npcId, node.id);
  return entry || null;
}

function showNoEvent(node) { showWorldDialogue("world_status", "root", { location: node }); }

function triggerNodeEvent(node, { arrivalPaid = false } = {}) {
  if (isCrossroadsSite(node) && (!node.battleSceneId || battleScenes.get(node.battleSceneId)?.enemy?.combatantId === "dungling")) {
    return showCrossroadsSite(node, arrivalPaid);
  }
  if (node.battleSceneId) return enterWorldScene(node, node.battleSceneId, arrivalPaid);
  if (getFlag("lucyStayed") && getNpcLocationForToday("lucy") === node.id &&
      world.eventStates.lucyCrossroads?.nodeId === node.id) return showNpcDialogue("lucy");
  const entry = resolveNodeEventEntry(node);
  if (!entry) return showNoEvent(node);
  if (entry.kind === "scene") return enterWorldScene(node, entry.battleSceneId, arrivalPaid);
  if (isEventEntryResolved(entry, node)) {
    showWorldDialogue("world_status", "resolved", { location: node });
    return;
  }
  if (entry.kind === "npc") {
    if (!assignNpcLocationForToday(entry.npcId, node.id)) return showWorldDialogue("world_status", "away", { location: node });
    return showNpcDialogue(entry.npcId);
  }
  if (entry.kind === "battle") {
    return runBattle(entry.enemyId, entry.battleSourceId || `${node.id}_${entry.id}`, {
      prepaid: arrivalPaid, cardRewardPool: entry.cardRewardPool,
    });
  }
  if (entry.kind === "dialogue") return showWorldDialogue(entry.dialogueId, null, { location: node, arrivalPaid });
  return showNoEvent(node);
}

function leaveLucy() {
  const lucy = world.npcs.lucy;
  if (lucy.hp > 0) {
    Object.assign(lucy.flags, { fled: true, rescue: "fled", travelled: true });
    lucy.locationNodeId = "stoneBush";
  }
  lucy.flags.stayed = false;
}

function sacrificeOption(partId, action) {
  return () => {
    if (!spendStamina()) return;
    action();
  };
}

function showSacrificeMenu(npcId, returnToDialogue = () => showNpcDialogue(npcId)) {
  const npcName = window.NpcDialogueData.get(npcId)?.name || "眼前的人";
  const refreshMenu = () => showSacrificeMenu(npcId, returnToDialogue);
  const available = (part) => !world.sacrificed[part] && canSpendStamina();
  showWorldModal({
    kicker: `${npcName} · 血肉交易`,
    title: "献祭自己的身体",
    body: `${npcName}愿意接收仍然新鲜的血肉。这里不需要祭坛。\n<em>完整身体本身也是一种 Build；所有选择均永久生效。献祭会消耗 1 点体力。</em>`,
    options: [
      { label: "献祭左手", hint: canSpendStamina() ? "失去槽位；选择一张牌内化 · 体力 -1" : "体力不足", enabled: available("leftHand"), action: () => chooseInnateCard(refreshMenu) },
      {
        label: "献祭心",
        hint: canSpendStamina() ? "解锁秘仪卡；你不会获得蓝条 · 体力 -1" : "体力不足",
        enabled: available("heart"),
        action: sacrificeOption("heart", () => {
          sacrificeBodyPart("heart");
          if (!world.deck.some((card) => card.cardId === "bleed")) addCard("bleed");
          if (!world.deck.some((card) => card.cardId === "delay")) addCard("delay");
          refreshMenu();
        }),
      },
      {
        label: "献祭眼",
        hint: canSpendStamina() ? "每 8 时刻随机出现 2–3 个双倍伤害破绽 · 体力 -1" : "体力不足",
        enabled: available("eye"),
        action: sacrificeOption("eye", () => { sacrificeBodyPart("eye"); refreshMenu(); }),
      },
      {
        label: "献祭头",
        hint: canSpendStamina() ? "永久失去头部装备与正常人路线 · 体力 -1" : "体力不足",
        enabled: available("head"),
        action: sacrificeOption("head", () => { sacrificeBodyPart("head"); refreshMenu(); }),
      },
      {
        label: "献祭脑",
        hint: canSpendStamina() ? "与无头掠夺者共享一种理解 · 体力 -1" : "体力不足",
        enabled: available("brain"),
        action: sacrificeOption("brain", () => { sacrificeBodyPart("brain"); refreshMenu(); }),
      },
      { label: "返回对话", hint: npcName, action: returnToDialogue },
    ],
  });
}

function restItemSummary() {
  const { livingFluidClot, marrowCore } = world.inventory;
  const gains = [];
  if (livingFluidClot) gains.push(`${ITEM_LIBRARY.livingFluidClot.name} ×${livingFluidClot}，生命上限 +${livingFluidClot}`);
  if (marrowCore) gains.push(`髓核 ×${marrowCore}，蓝量上限 +${marrowCore}`);
  return gains.join("。");
}

function showLongRestPrompt() {
  if (world.hp <= 0 || getFlag("becameDung")) return;
  if (isWorldShopOpen() || !isWorldActive()) return;
  const gains = world.day < 5 ? restItemSummary() : "";
  showWorldModal({
    kicker: "固有操作 · 长休",
    title: "就地长休",
    body: `当前 ${world.hp}/${world.maxHp} HP，体力 ${world.stamina}/${world.maxStamina}，第 ${world.day} 天。\n长休会完全恢复生命、体力并清空卡牌透支，然后经过一天。移动和对话不会推进天数。${gains ? `\n将自动消耗${gains}。` : ""}`,
    options: [{
      label: world.day < 5 ? "长休到次日" : "闭眼，让第五天结束",
      hint: world.day < 5 ? "HP / 体力完全恢复 · 天数 +1" : "你将化为粪怪",
      action: longRest,
    }],
  });
}

function longRest() {
  if (world.hp <= 0 || getFlag("becameDung")) return;
  world.deck.forEach((card) => { card.fatigue = 0; });
  if (world.day >= 5) {
    setFlag("becameDung", true);
    showWorldDialogue("ending_dung");
    return;
  }
  const gains = restItemSummary();
  const { livingFluidClot = 0, marrowCore = 0 } = world.inventory;
  if (livingFluidClot && removeItem("livingFluidClot", livingFluidClot)) world.maxHpBonus += livingFluidClot;
  if (marrowCore && removeItem("marrowCore", marrowCore)) world.maxMana += marrowCore;
  syncMaxHp();
  world.day++;
  world.hp = world.maxHp;
  world.stamina = world.maxStamina;
  world.dailyEventRolls = {};
  world.dailyNpcLocations = {};
  restoreSelfHealingSceneObjects();
  advanceV06Day();
  setFlag(`restedDay${world.day}`, true);
  showWorldModal({
    kicker: "时间推进",
    title: `第 ${world.day} 天`,
    body: `伤口完全闭合，体力恢复到 ${world.maxStamina} 点，卡牌透支清空。艾迪换了货，幸存者离极限更近了一天。世界中的死人和已经搜过的地方仍保持原样。${gains ? `\n已消耗${gains}。` : ""}`,
  });
}

function interactWithCurrentNode() {
  if (!isWorldActive() || activeWorldScene || world.hp <= 0 || getFlag("becameDung")) return;
  const node = getCurrentNode();
  if (!node || interactionLocked || !isNodeAvailable(node)) return;
  if (node.id === WORLD_MAP.startNodeId && !world.startDescriptionSeen && showNodeDescription(node)) {
    world.startDescriptionSeen = true;
    return;
  }
  return triggerNodeEvent(node);
}

function validateBattleCardRewardPool(configuredPool, sourceId) {
  if (configuredPool === undefined) return null;
  const pool = Array.isArray(configuredPool) ? new Set(configuredPool) : null;
  if (pool && pool.size >= 3 && pool.size === configuredPool.length &&
      [...pool].every((cardId) => typeof cardId === "string" && isCard(cardId))) return pool;
  console.warn(`战斗 ${sourceId} 的 cardRewardPool 无效，应配置至少 3 个不同的已启用卡牌 ID。`);
  return null;
}

async function runBattle(enemyId, sourceId, options = {}) {
  const prepaid = Boolean(options.prepaid);
  if (!prepaid && !canSpendStamina()) {
    showWorldModal({ kicker: "体力不足", title: "无法进入战斗", body: "战斗需要 1 点体力。你仍可以在已经点亮的节点之间移动，或长休恢复体力。" });
    return false;
  }
  if (!prepaid) spendStamina();
  interactionLocked = true;
  const battleWorld = world;
  let cardRewardPool = null;
  let battle;
  try {
    if (!activeWorldScene) cardRewardPool = validateBattleCardRewardPool(options.cardRewardPool, sourceId);
    battle = await window.BattleBridge.startBattle(enemyId, {
      engageScene: Boolean(activeWorldScene), sceneActorId: activeWorldScene?.actorId,
      locationLabel: getCurrentNode().label,
      playerHp: world.hp, playerMaxHp: world.maxHp,
      encounter: options.encounter, companion: lucyCompanion(), items: world.inventory,
      readConditionContext: getNpcDialogueContext,
      cardInstances: world.deck.map((card) => ({ ...card })),
      openingDelay: options.openingDelay || 0,
      openingDamage: options.openingDamage || 0,
      damageMultiplier: world.knowledge.dungLore && ["dungling", "dung_swarm"].includes(enemyId) ? 1.15 : 1,
      ...(cardRewardPool && {
        cardRewardPool: [...cardRewardPool],
        claimCardReward(cardId) {
          if (world !== battleWorld || !cardRewardPool?.has(cardId) || !addCard(cardId)) return false;
          cardRewardPool = null;
          return true;
        },
      }),
    });
  } catch (error) {
    console.error(`无法开始战斗：${enemyId}`, error);
    if (world !== battleWorld) return false;
    if (!prepaid) world.stamina = Math.min(world.maxStamina, world.stamina + 1);
    interactionLocked = false;
    if (!activeWorldScene) elsWorld.mapScreen.classList.remove("hidden");
    renderWorld();
    showWorldModal({
      kicker: "配置错误 · 战斗未开始",
      title: error.message.startsWith("3D 战斗舞台") ? "战斗舞台无法启动" : "战斗数据无法加载",
      body: error.message.startsWith("3D 战斗舞台")
        ? "3D 战斗舞台无法初始化。请使用支持 WebGL 的浏览器，并检查浏览器图形加速设置。"
        : window.location.protocol === "file:"
        ? "独立 JSON 不能从本地文件页面读取。请通过本地静态服务器打开 <code>index.html</code>。"
        : "角色配置缺失或格式不正确。世界状态没有发生变化，请检查控制台中的具体错误。",
    });
    return false;
  } finally {
    cardRewardPool = null;
  }
  if (world !== battleWorld) return battle;
  if (battle.sceneHandled) {
    if (battle.result === "Win") applyBattleVictory(sourceId);
    options.onResult?.(battle);
    return battle;
  }
  if (battle.companion) commitLucyBattle(battle.companion);
  world.hp = battle.playerHp;
  for (const [itemId, count] of Object.entries(battle.itemsUsed || {})) removeItem(itemId, count);
  if (battle.removedCardIds?.length) {
    const removed = new Set(battle.removedCardIds);
    world.deck = world.deck.filter((card) => !removed.has(card.instanceId));
  }
  world.deck.forEach((card) => {
    const fatigue = battle.cardFatigue?.[card.instanceId];
    if (Number.isInteger(fatigue) && fatigue >= 0) card.fatigue = fatigue;
  });
  for (const cardId of battle.addedCardIds || []) addCard(cardId);
  elsWorld.mapScreen.classList.remove("hidden");
  interactionLocked = false;

  if (battle.result === "Win") applyBattleVictory(sourceId);

  options.onResult?.(battle);
  renderWorld();
  if (battle.result === "Lose") {
    world.hp = 0;
    showWorldDialogue("ending_battle");
  } else if (battle.result === "Escape" && !options.encounter) {
    showWorldModal({ kicker: "战斗结果 · Escape", title: "敌人还在", body: "你保住了命，但损失的 HP 和战斗消耗的体力不会恢复，地图对象也没有消失。" });
  }
  return battle;
}

function applyBattleVictory(sourceId) {
  world.battlesWon++;
  applyDefeatRewards(sourceId);
}

function applyDefeatRewards(sourceId) {
  if (sourceId === "eddie") {
    if (getFlag("eddieKilled")) return;
    setFlag("eddieKilled", true);
    addItem(getDailyStock());
    addItem("freshFlesh", 2);
  } else if (sourceId === "bell") {
    if (getFlag("bellKilled")) return;
    setFlag("bellKilled", true);
    addItem("freshFlesh");
  } else {
    setFlag(`${sourceId}Killed`, true);
  }
}

function refreshWorldSceneAfterOverlay() {
  if (!activeWorldScene) return;
  const overlayOpen = isOverlayOpen();
  elsWorld.game.inert = overlayOpen;
  if (overlayOpen) return;
  window.BattleBridge.refreshScenePlayer();
  const unit = document.querySelector(`[data-battle-actor="${CSS.escape(activeWorldScene.actorId || "")}"] .unit-status`);
  if (unit) unit.focus({ preventScroll: true });
}

function sceneNpcPresent(unit, nodeId) {
  if (unit.npcModelId) {
    const npc = world.npcs[unit.npcModelId];
    return npc?.hp > 0 && npc.locationNodeId === nodeId;
  }
  if (unit.interaction.kind !== "npc") return true;
  const npcId = unit.interaction.dialogueId;
  const location = getNpcLocationForToday(npcId);
  if (Object.hasOwn(world.npcs, npcId)) return location === nodeId;
  return !getFlag(`${npcId}Killed`) && (!location || location === nodeId);
}

function restoreSelfHealingSceneObjects() {
  for (const nodeScenes of Object.values(world.battleScenes)) {
    for (const [sceneId, saved] of Object.entries(nodeScenes)) {
      for (const unit of battleScenes.get(sceneId)?.units ?? []) {
        const object = battleSceneObjects.get(unit.combatantId);
        const progress = saved[unit.id];
        if (object?.selfHealing && progress?.hp > 0) progress.hp = object.maxHp;
      }
    }
  }
}

function grantSceneObjectLoot(loot) {
  if (!loot) return "";
  const { itemId, amount } = loot;
  const name = ITEM_LIBRARY[itemId]?.name || itemId;
  addItem(itemId, amount);
  return `获得道具：${name} ×${amount}`;
}

function showSceneObjectDialogue(session, unit, nodeId = null, resultText = "", present = showWorldModal) {
  const config = battleSceneObjects.get(unit.combatantId);
  session.actorId = unit.id;
  showWorldDialogue(config.dialogueId, nodeId, {
    location: session.node, resultText,
    sceneObject: { id: unit.id, session, config, progress: session.saved[unit.id] },
  }, true, present);
}

function floatingDebrisOffshoot(unit, hp) {
  return {
    id: `${unit.id}:offshoot`, combatantId: "blackwater_offshoot", position: unit.position,
    hp, startsHostile: true, spawnedBy: unit.id, reaction: "retaliate", interaction: { kind: "none" },
  };
}

function dailySceneObjectSpawn(unit, object, progress) {
  const spawn = object.dailySpawn;
  if (!spawn || world.day < spawn.fromDay) return null;
  if (progress.hp > 0 && progress.spawned?.day !== world.day) progress.spawned = { day: world.day };
  if (progress.spawned?.day !== world.day || progress.spawned.hp === 0) return null;
  return {
    id: `${unit.id}:dailySpawn`, combatantId: spawn.combatantId, name: spawn.name,
    position: { x: unit.position.x, z: Math.min(-2, unit.position.z + 1.6) },
    hp: progress.spawned.hp, startsHostile: true, spawnedBy: unit.id,
    reaction: "retaliate", interaction: { kind: "none" },
  };
}

function checkpointWorldScene(session, result) {
  world.hp = result.playerHp;
  world.deck = result.deck;
  for (const [id, count] of Object.entries(result.itemsUsed)) removeItem(id, count);
  if (result.won) world.battlesWon++;
  const notices = [];
  for (const actor of result.units) {
    const unit = session.units.get(actor.id);
    if (unit?.spawnedBy) {
      session.saved[unit.spawnedBy].spawned.hp = actor.hp;
      continue;
    }
    const object = battleSceneObjects.get(unit?.combatantId);
    if (object) {
      const progress = session.saved[actor.id];
      const destroyed = progress.hp > 0 && actor.hp === 0;
      progress.hp = actor.hp;
      if (destroyed && object.id === "lucyFungus") {
        if (getFlag("lucyMature")) addCard("despair");
        markLucyKilled("fungusDestroyed", session.node.id);
      }
      const collectNotice = (panel) => notices.push({
        panel, actorId: actor.id, inspiration: destroyed && object.inspirationOnDestroy,
      });
      if (destroyed) {
        const nodeId = result.ignitedObjectId === actor.id ? "ignited" : "destroyed";
        showSceneObjectDialogue(session, unit, nodeId, grantSceneObjectLoot(object.destroyLoot), collectNotice);
      } else if (result.carvedObjectId === actor.id && actor.hp > 0) {
        showSceneObjectDialogue(session, unit, "carved", grantSceneObjectLoot(object.carveLoot), collectNotice);
      } else if (result.observedObjectId === actor.id && actor.hp > 0) {
        let found = true;
        if (object.observationChancePercent !== undefined) {
          const misses = progress.observationMisses ?? 0;
          const chance = Math.min(100, object.observationChancePercent + misses * (object.observationBonusPerMiss ?? 0));
          found = Math.random() < chance / 100;
          progress.observationMisses = found ? 0 : misses + 1;
        }
        showSceneObjectDialogue(session, unit, found ? "observed" : "observationMissed", "", collectNotice);
      }
      continue;
    }
    if (unit?.npcModelId) {
      if (unit.npcModelId === "lucy") {
        commitLucyBattle(actor);
        if (unit.fearFlight && actor.departed && actor.hp > 0) {
          world.npcs.lucy.locationNodeId = null;
          world.npcs.lucy.flags.plan = "fugitive";
        }
      } else commitNpcBattle(world.npcs[unit.npcModelId], actor);
      continue;
    }
    const firstDefeat = actor.hp === 0 && session.saved[actor.id] !== 0;
    session.saved[actor.id] = actor.hp;
    if (firstDefeat && !actor.namedBattle && unit?.interaction?.kind === "npc") {
      const npcId = unit.interaction.dialogueId;
      applyDefeatRewards(npcId);
    }
  }
  if (result.encounter && isCrossroadsSite(session.node)) {
    const progress = world.eventStates.lucyCrossroads;
    settleCrossroads(progress, result.encounter, true, result.exiting);
    if (result.won && progress.resolved) {
      if (getFlag("lucyStayed") && getFlag("lucyLocation") === session.node.id) {
        session.actorId = "lucy";
        showNpcDialogue("lucy");
      } else showWorldDialogue("site_node", "root", { location: session.node });
    }
  }
  if (notices.length) {
    const primary = notices.find((notice) => notice.actorId === result.ignitedObjectId) || notices[0];
    const panels = [primary, ...notices.filter((notice) => notice !== primary)].map(({ panel }) => panel);
    session.actorId = primary.actorId;
    const modal = {
      ...primary.panel,
      bodyText: panels.map((panel) => panel.bodyText).join("\n\n"),
      allowClose: panels.every((panel) => panel.allowClose),
      options: panels.flatMap((panel) => panel.options),
    };
    const inspirations = notices.filter((notice) => notice.inspiration).length;
    if (inspirations) showInspiration(modal, undefined, inspirations);
    else showWorldModal(modal);
  }
  renderWorld();
}

async function enterWorldScene(node, sceneId, arrivalPaid, encounter) {
  if (activeWorldScene) return;
  const scene = battleScenes.get(sceneId);
  if (!scene) return;
  const saved = (world.battleScenes[node.id] ||= {})[scene.id] ||= {};
  if (scene.enemy?.combatantId === "dungling" && isCrossroadsSite(node) && !crossroadsMonsterPresent()) saved[scene.enemy.id] = 0;
  const present = (unit) => saved[unit.id] !== 0 && (!unit.interaction || sceneNpcPresent(unit, node.id));
  const enemy = scene.enemy && present(scene.enemy) ? { ...scene.enemy, hp: saved[scene.enemy.id] } : null;
  const spent = !arrivalPaid && ((enemy && enemy.startsHostile !== false) || scene.units.some((unit) => unit.startsHostile && present(unit)));
  if (spent && !canSpendStamina()) {
    return showWorldModal({ title: "无法进入战斗", bodyText: "战斗需要 1 点体力。可以长休恢复体力。" });
  }
  if (spent) spendStamina();
  const units = [];
  const lucy = world.npcs.lucy;
  const companion = lucyCompanion();
  for (const unit of scene.units) {
    if (unit.npcModelId === "lucy" && companion) continue;
    const object = battleSceneObjects.get(unit.combatantId);
    if (object) {
      if (object.id === "lucyFungus" && !lucy.flags.fungus) continue;
      if (object.id === "lucyRemains" && !lucy.flags.remains) continue;
      if (object.id === "lucyFootprints" && isCrossroadsSite(node)) {
        if (lucy.flags.fungus) continue;
        const lucyHere = !companion && getNpcLocationForToday("lucy") === node.id;
        if (lucyHere && !encounter) continue;
        if (getFlag("lucyKilled") && !getFlag("lucyTravelled")) continue;
        saved[unit.id] ||= { hp: object.maxHp };
        units.push({ ...unit, hp: object.maxHp, revealOnFlee: lucyHere ? "lucy" : null });
        continue;
      }
      const progress = saved[unit.id] ||= { hp: object.maxHp };
      const retainsRemains = !object.unstable && Boolean(window.WorldDialogueData.get(object.dialogueId)?.nodes.depleted);
      if (progress.hp > 0 || retainsRemains) {
        const instance = { ...unit, hp: progress.hp, retainsRemains };
        if (object.id === "lucyFungus") instance.mature = Boolean(lucy.flags.mature);
        units.push(instance);
      }
      const spawned = object.id === "floatingDebris" && progress.spawned && progress.spawned.hp !== 0
        ? floatingDebrisOffshoot(unit, progress.spawned.hp)
        : dailySceneObjectSpawn(unit, object, progress);
      if (spawned) units.push(spawned);
    } else if (sceneNpcPresent(unit, node.id) && (unit.npcModelId || saved[unit.id] !== 0)) {
      const npc = unit.npcModelId && world.npcs[unit.npcModelId];
      units.push(npc ? { ...window.BattleSceneData.resolveUnit(unit, world.npcs), ...npcBattleState(npc) } : { ...unit, hp: saved[unit.id] });
    }
  }
  if (companion) {
    const position = scene.units.find((unit) => unit.npcModelId === "lucy")?.position;
    units.push({ ...companion, position: position || { x: -2.6, z: -2.4 } });
  }
  const atStones = sceneId === "stoneBush" && !companion && units.find((unit) => unit.npcModelId === "lucy");
  if (atStones && lucy.flags.fearsPlayer) {
    atStones.fearFlight = true;
    atStones.fleeSkill = lucy.skills.find((skill) => skill.action === "flee");
  }
  const session = { node, saved, units: new Map(units.map((unit) => [unit.id, unit])), actorId: null };
  if (enemy?.interaction) session.units.set(enemy.id, enemy);
  activeWorldScene = session;
  interactionLocked = true;
  let result;
  try {
    result = await window.BattleBridge.startBattle(enemy?.combatantId || null, {
      locationLabel: node.label, playerHp: world.hp, playerMaxHp: world.maxHp,
      items: world.inventory, cardInstances: world.deck, encounter,
      readConditionContext: getNpcDialogueContext,
      scene: {
        enemy, units,
        onReady() {
          if (atStones && !atStones.fearFlight && lucy.flags.helped && !lucy.flags.reunited) {
            session.actorId = lucy.id;
            showNpcDialogue(lucy.id, null, true, "lucySex");
          }
        },
        readPlayer: () => ({ hp: world.hp, maxHp: world.maxHp, items: world.inventory, deck: world.deck }),
        readNpc: (id) => npcBattleState(world.npcs[id]),
        readNpcStance: (unit) => unit?.interaction?.kind === "npc" ? getFlag(`${unit.interaction.dialogueId}Stance`) : undefined,
        damageMultiplier: (id) => world.knowledge.dungLore && ["dungling", "dung_swarm"].includes(id) ? 1.15 : 1,
        isOverlayOpen, onCheckpoint: (checkpoint) => checkpointWorldScene(session, checkpoint),
        onInteract: (unit) => {
          if (activeWorldScene !== session || isOverlayOpen()) return;
          const object = battleSceneObjects.get(unit.combatantId);
          if (object) {
            if (!evaluateWorldCondition(object.visibleWhen) || !evaluateWorldCondition(object.interactWhen)) return;
            if (saved[unit.id].hp > 0) showSceneObjectDialogue(session, unit);
            else if (unit.retainsRemains) showSceneObjectDialogue(session, unit, "depleted");
            return;
          }
          if (!sceneNpcPresent(unit, node.id)) return;
          session.actorId = unit.id;
          const { kind, dialogueId } = unit.interaction;
          if (kind === "npc" && assignNpcLocationForToday(dialogueId, node.id)) showNpcDialogue(dialogueId);
          if (kind === "world") showWorldDialogue(dialogueId, null, { location: node });
        },
      },
    });
  } catch (error) {
    if (spent) world.stamina = Math.min(world.maxStamina, world.stamina + 1);
    console.error("无法进入战斗场景", error);
    showWorldModal({ title: "无法进入场景", bodyText: error.message });
  } finally {
    activeWorldScene = null;
    elsWorld.game.inert = false;
    interactionLocked = isOverlayOpen();
    elsWorld.mapScreen.classList.remove("hidden");
    renderWorld();
  }
  if (result?.result === "Lose") showWorldDialogue("ending_battle");
  else if (result) elsWorld.mapSvg.focus();
}

function getCombatModifiersForBattle() {
  const modifiers = getEquipmentCombatModifiers(world.equipment);
  if (Object.keys(world.sacrificed).length === 0) {
    modifiers.attackBonus = (modifiers.attackBonus || 0) + 1;
    modifiers.blockBonus = (modifiers.blockBonus || 0) + 2;
    modifiers.humanSynergy = true;
  }
  modifiers.ritualUnlocked = Boolean(world.sacrificed.heart);
  modifiers.insight = Boolean(world.sacrificed.eye);
  modifiers.innateCardId = world.innateCardId;
  return modifiers;
}

async function startNewRun() {
  try { await WORLD_DATA_READY; }
  catch (error) {
    worldDataError = error;
    showWorldDataError();
    return false;
  }
  world = createInitialWorld();
  resetWorldShop();
  currentTarget = null;
  interactionLocked = false;
  worldModalDismissible = true;
  elsWorld.modal.classList.add("hidden");
  elsWorld.mapScreen.inert = false;
  elsWorld.characterPanel.classList.add("hidden");
  elsWorld.deckDialog.close();
  $w("#introOverlay").classList.remove("visible");
  elsWorld.game.classList.add("hidden");
  elsWorld.mapScreen.classList.remove("hidden");
  renderWorld();
  focusCameraOnNode(getCurrentNode(), true);
  return true;
}

function showWorldDataError() {
  elsWorld.game.classList.add("hidden");
  elsWorld.mapScreen.classList.remove("hidden");
  $w("#introOverlay").classList.remove("visible");
  showWorldModal({ kicker: "配置错误 · 无法开始", title: "剧情或战斗数据加载失败", bodyText: worldDataError?.message || "无法加载游戏数据，请检查控制台。", allowClose: false });
}

window.WorldGame = Object.freeze({
  startNewRun,
  isActive: isWorldActive,
  getFlag,
  setFlag,
  hasItem,
  addItem,
  getBattleDeck: () => world.deck.map((card) => card.cardId),
  getCombatModifiers: getCombatModifiersForBattle,
  getNpcState: (id) => Object.hasOwn(world.npcs, id) ? npcStateSnapshot(world.npcs[id]) : null,
  getState: () => ({
    battlesWon: world.battlesWon,
    day: world.day,
    deck: world.deck.map((card) => ({ ...card })),
    knowledge: { ...world.knowledge },
    eventStates: structuredClone(world.eventStates),
    hp: world.hp,
    maxHp: world.maxHp,
    maxMana: world.maxMana,
    flags: worldFlagsSnapshot(),
    npcs: Object.fromEntries(Object.values(world.npcs).map((npc) => [npc.id, npcStateSnapshot(npc)])),
    inventory: { ...world.inventory },
    sacrificed: { ...world.sacrificed },
    currentNodeId: world.currentNodeId,
    stamina: world.stamina,
    maxStamina: world.maxStamina,
    exploredNodes: [...world.exploredNodes],
    equipment: { ...world.equipment },
    dailyEventRolls: { ...world.dailyEventRolls },
    dailyNpcLocations: { ...world.dailyNpcLocations },
  }),
});

elsWorld.characterButton.addEventListener("click", openCharacterPanel);
elsWorld.viewWorldDeck.addEventListener("click", () => {
  if (!isWorldActive() || isOverlayOpen() || interactionLocked || world.hp <= 0) return;
  window.BattleBridge.showRunDeck(world.deck);
});
elsWorld.longRestButton.addEventListener("click", showLongRestPrompt);
elsWorld.closeCharacterButton.addEventListener("click", closeCharacterPanel);
elsWorld.characterPanel.addEventListener("click", (event) => {
  if (event.target === elsWorld.characterPanel) closeCharacterPanel();
});
elsWorld.focusPlayerButton.addEventListener("click", () => focusCameraOnNode(getCurrentNode(), true));
$w("#mapOverviewButton").addEventListener("click", () => {
  if (isOverlayOpen()) return;
  if (cameraAnimationFrame) cancelAnimationFrame(cameraAnimationFrame);
  cameraAnimationFrame = null;
  camera.width = mapExtent.width;
  camera.height = mapExtent.height;
  camera.x = 0;
  camera.y = 0;
  applyCamera();
});

elsWorld.mapSvg.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || event.target.closest?.(".world-node") || isOverlayOpen()) return;
  if (cameraAnimationFrame) cancelAnimationFrame(cameraAnimationFrame);
  cameraAnimationFrame = null;
  elsWorld.mapSvg.setPointerCapture(event.pointerId);
  mapDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, cameraX: camera.x, cameraY: camera.y, moved: false };
  elsWorld.mapSvg.classList.add("is-panning");
});

elsWorld.mapSvg.addEventListener("pointermove", (event) => {
  if (!mapDrag || mapDrag.pointerId !== event.pointerId) return;
  const rect = elsWorld.mapSvg.getBoundingClientRect();
  const dx = (event.clientX - mapDrag.startX) * camera.width / Math.max(1, rect.width);
  const dy = (event.clientY - mapDrag.startY) * camera.height / Math.max(1, rect.height);
  if (Math.abs(dx) + Math.abs(dy) > 4) mapDrag.moved = true;
  camera.x = mapDrag.cameraX - dx;
  camera.y = mapDrag.cameraY - dy;
  applyCamera();
});

function finishMapDrag(event) {
  if (!mapDrag || mapDrag.pointerId !== event.pointerId) return;
  suppressMapClick = mapDrag.moved;
  mapDrag = null;
  elsWorld.mapSvg.classList.remove("is-panning");
  if (suppressMapClick) setTimeout(() => { suppressMapClick = false; }, 0);
}

elsWorld.mapSvg.addEventListener("pointerup", finishMapDrag);
elsWorld.mapSvg.addEventListener("pointercancel", finishMapDrag);

document.addEventListener("keydown", (event) => {
  if (elsWorld.deckDialog.open || (!isWorldActive() && !activeWorldScene)) return;
  if (event.key === "Escape") {
    if (isWorldShopOpen()) closeWorldShop();
    else if (!elsWorld.characterPanel.classList.contains("hidden")) closeCharacterPanel();
    else if (!worldDataError && worldModalDismissible && !elsWorld.modal.classList.contains("hidden")) closeWorldModal();
    return;
  }
  if (!isWorldActive() || isOverlayOpen()) return;
  if (event.key === "i" || event.key === "I") {
    event.preventDefault();
    openCharacterPanel();
    return;
  }
  if ((event.key === "l" || event.key === "L") && !event.repeat) {
    event.preventDefault();
    showLongRestPrompt();
    return;
  }
  if ((event.key === "e" || event.key === "E") && !event.repeat) {
    event.preventDefault();
    interactWithCurrentNode();
  }
});

renderWorld();
focusCameraOnNode(getCurrentNode(), true);
$w("#startButton").disabled = true;
WORLD_DATA_READY.then(() => {
  $w("#startButton").disabled = false;
}).catch((error) => {
  worldDataError = error;
  showWorldDataError();
});
