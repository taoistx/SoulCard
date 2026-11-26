"use strict";

// 沿沉积山抵达教堂。沿用既有具名接入接口；故事不依赖路径锁。
const V06_NODE_IDS = new Set(["start", "slice_mudbank", "node", "slice_emperor_yard", "node3", "slice_fungus_edge", "slice_climbcourt", "slice_pipe_seam", "slice_drybench", "slice_church_approach", "slice_church_nave"]);
const V06_EVENT_IDS = new Set(["sliceMudbank", "sliceFungus", "sliceClimbcourt", "slicePipe"]);
const V06_SITE_EVENTS = { slice_mudbank: "sliceMudbank", slice_fungus_edge: "sliceFungus", slice_climbcourt: "sliceClimbcourt", slice_pipe_seam: "slicePipe" };
const V06_UPPER_NODES = new Set(["slice_drybench", "slice_church_approach", "slice_church_nave"]);
let v06EndingActive = false;

function v06InitialFlags() {
  return { thomasLocation: "node", thomasPlan: "none", thomasRescue: "unresolved", thomasWound: "none", thomasPrepared: false,
    genichiroLocation: "node3", genichiroWound: "none", genichiroSawPlayer: false, hollanLocation: "slice_drybench",
    mudbankHarvest: "none", courtPassToken: false, sliceDaySettled: 1, npcBattlePrepaidNode: null };
}
function v06HasProtection() {
  return !world.sacrificed.head && ["eddieMistWrap", "oldMistWrap"].includes(world.equipment.head);
}
function v06CourtSafe() { return getFlag("courtSwarmCleared") || getFlag("courtPassToken"); }
function v06UsesSiteEntry(node) {
  const entries = WORLD_EVENT_SETS[node?.eventSetId]?.entries;
  return V06_NODE_IDS.has(node?.id) && entries?.length === 1 && entries[0].kind === "dialogue" && entries[0].dialogueId === `site_${node.id}`;
}
function v06EntryDamage(fromId, toId) {
  if (!v06UsesSiteEntry(NODE_BY_ID.get(toId))) return 0;
  const mist = toId === "slice_fungus_edge" ? 3 : toId === "slice_climbcourt" ? 4 : 0;
  // 已揭示节点自由到达。穿行只改变成本，不以连线、事件或邻接条件拒绝移动。
  const crossing = toId === "slice_drybench" && !V06_UPPER_NODES.has(fromId) && !getFlag("pipeOpened") && !v06CourtSafe()
    ? (getFlag("narrowFootholdsKnown") ? 4 : 6) : 0;
  return (v06HasProtection() ? 0 : mist) + crossing;
}
function v06RouteCost(route) {
  const toId = route.at(-1);
  return { hp: route.length > 1 ? v06EntryDamage(route[0], toId) : 0,
    stamina: route.length > 1 && !world.exploredNodes.has(toId) ? 1 : 0 };
}
function v06OnMove(fromId, toId, damage) {
  world.flags.npcBattlePrepaidNode = null;
  world.hp = Math.max(0, world.hp - damage);
  if (["slice_fungus_edge", "slice_climbcourt"].includes(toId)) {
    if (v06HasProtection()) { if (world.equipment.head === "eddieMistWrap") world.flags.wrapTested = true; }
    else if (damage) world.flags.mistFirstExposure = true;
  }
  if (fromId === "slice_climbcourt" || toId === "slice_drybench") world.flags.courtPassToken = false;
  if (toId === "slice_drybench") world.flags.passedMidSlope = true;
}
function v06ShowDeath(source) {
  world.hp = 0; activeActionEvent = null; window.ActionEventPanel.close(); renderWorld();
  if (source === "terrain") return showWorldDialogue("ending_death", "terrain");
  showWorldDialogue("ending_death", "root", { deathReason: typeof source === "string" ? source : actionResultText(source) });
}

function v06Option(label, action, hint = "", enabled = true) { return { label, action, hint, enabled }; }
function v06AtSite(npcId, nodeId) { return !getFlag(`${npcId}Killed`) && getFlag(`${npcId}Location`) === nodeId; }
function v06TakeUpperMaterial() {
  if (world.currentNodeId !== "slice_drybench" || getFlag("upperMaterialTaken")) return false;
  world.flags.upperMaterialTaken = true; addItem("mistWrapMaterial"); showV06Site(getCurrentNode()); return true;
}
function showV06Ending() {
  v06EndingActive = true;
  if (!getFlag("sliceComplete")) { world.flags.sliceComplete = true; world.flags.churchReached = true; world.flags.churchArrivalDay = world.day; }
  showWorldDialogue("ending_church");
}

function showV06Completion() { showWorldDialogue("ending_church", "complete"); }

function crossroadsMonsterPresent() {
  const scene = world.eventStates.thomasCrossroads?.scene;
  if (scene) return scene.opponent.hp !== 0;
  return !getFlag("crossroadsMonsterKilled") && ["unresolved", "self_fled"].includes(getFlag("thomasRescue"));
}

const CROSSROADS_FLEE_WINDUP = 6;

const CROSSROADS_BATTLE_STORY = {
  actorId: "thomas",
  barks: {
    threatened: ["救救我……", "它还在看着我……"],
    suppressed: ["救救我……", "我感觉呼吸困难……", "我动不了……"],
    injured: ["我的腿……还能走。", "得快点离开……"],
    recovering: ["我……我能站起来。", "我得离开这里……"],
    hostile: ["别靠近我！", "我自己能走……"],
  },
  beats: {
    pounced: "在你片刻的迟疑间，那东西猛地扑倒了少女。一声尖叫之后，只剩下挣扎与求救的声音",
    aggro: "你的攻击让怪物感受到了压力。它扭过头，那张布满空洞的脸第一次朝向了你。\n\n少女跌坐在地上，慌乱地向后挪动。",
    lucyHostile: "她茫然地看着自己的伤口，无法理解地看着你。\n\n“为什么……？”",
    lucyKilled: "鲜血浸入到污黑泥泞里，少女动了动嘴唇，没能发出声音。\n\n手从湿泥上滑落，再也没有动静。",
    lure: "粪怪的动作突然停了下来。它循着气味扑向那块血肉，全然不顾身旁的陌生人。\n\n少女愣了片刻，随即挣扎着爬起来。",
    interrupted: "你帮少女挡住了怪人的第一次扑击，少女攥住了你的衣角。\n\n“求求你……救救我。”",
    lucyFled: "少女终于挣扎着站了起来，踉跄着向后退去。\n\n她惊魂未定地望了你一眼，嘴唇微微颤动，似乎想说些什么，却又被恐惧咽了回去。\n\n随后，她转身跌跌撞撞地逃入菌丛，很快便不见了踪影。",
  },
};

function crossroadsEncounter(progress) {
  const scene = progress.scene;
  const saved = scene?.opponent;
  const survivor = structuredClone(scene?.participants.find((unit) => unit.id === "thomas")) || {
    id: "thomas", name: "露西（托马斯）", hp: getFlag("thomasWound") === "minor" ? 8 : 16, maxHp: 16,
    stance: "neutral", supportBuildsTrust: true, intents: [{ action: "flee", name: "逃离断堤", countdown: CROSSROADS_FLEE_WINDUP }],
  };
  if (getFlag("thomasKilled")) survivor.hp = 0;
  const absent = survivor.departed || survivor.hp <= 0 || getFlag("thomasRescue") !== "unresolved";
  const hostile = absent || saved?.pacified || saved?.stance === "hostile";
  const opponent = { stance: hostile ? "hostile" : "neutral", targetId: hostile ? "player" : "thomas",
    acceptsFlesh: true, hostileWhenHit: true, hostileOnTargetLoss: true };
  if (saved && Number.isFinite(saved.hp)) opponent.hp = saved.hp;
  if (saved?.intents?.length && !saved.pacified) opponent.intents = saved.intents;
  if (saved?.tolerance && !saved.pacified) {
    opponent.tolerance = saved.tolerance;
    opponent.bufferedDamage = saved.bufferedDamage;
  }
  if (saved?.suppression && !saved.pacified && (!absent || saved.suppression.targetId !== survivor.id)) {
    opponent.suppression = saved.suppression;
    opponent.targetId = saved.suppression.targetId;
  } else if (saved?.suppression) {
    delete opponent.intents;
  }
  return {
    node: scene?.node || 0, opponent, story: CROSSROADS_BATTLE_STORY, storySeen: scene?.storySeen,
    openingIntent: scene ? undefined : { skillId: "dungling_iron_stomp", windup: 2 },
    participants: [{ ...survivor, departed: Boolean(absent), block: 0, bleedTicks: 0,
      hostileOnPlayerDamage: true, canEatFlesh: true, fleeWindup: CROSSROADS_FLEE_WINDUP }],
  };
}

function settleCrossroads(progress, scene) {
  const previous = getFlag("thomasRescue");
  progress.scene = scene;
  progress.prepaid = false;
  progress.resolved = scene.opponent.hp === 0;
  world.flags.crossroadsMonsterKilled = progress.resolved;
  const lucy = scene.participants.find((unit) => unit.id === "thomas");
  if (!lucy || previous !== "unresolved") return;
  world.flags.thomasWound = lucy.hp > 0 && lucy.hp < lucy.maxHp ? "minor" : "none";
  if (lucy.hp <= 0) {
    Object.assign(world.flags, { thomasKilled: true, thomasRescue: "dead", thomasLocation: null, thomasStayed: false });
  } else if (lucy.departed) {
    Object.assign(world.flags, { thomasFled: true, thomasRescue: "fled", thomasLocation: null, thomasStayed: false });
  } else if (progress.resolved) {
    Object.assign(world.flags, { thomasRescue: "rescued", thomasStayed: true });
  }
}

async function enterCrossroadsBattle(progress, prepaid, openingAction = null) {
  if (progress.entering || progress.scene?.opponent.hp === 0) return;
  progress.entering = true;
  window.ActionEventPanel.close();
  activeActionEvent = null;
  elsWorld.modal.classList.add("hidden");
  try {
    const encounter = crossroadsEncounter(progress);
    const openingStrike = ["attack_dung", "kill_thomas_and_attack_dung"].includes(openingAction);
    if (openingStrike) {
      encounter.opponent.stance = "hostile";
      if (encounter.opponent.suppression) encounter.opponent.suppression.pendingPlayerAggro = true;
      else encounter.opponent.targetId = "player";
    }
    if (openingAction === "protect_thomas") {
      Object.assign(encounter.participants[0], { stance: "friendly", block: 12 });
    }
    const result = await runBattle("dungling", "crossroadsMonster", {
      prepaid, encounter,
      onResult: (battle) => settleCrossroads(progress, battle.scene),
    });
    if (!result || result.result === "Lose") return result;
    if (result.result === "Escape") {
      const survivor = result.scene.participants.find((actor) => actor.id === "thomas");
      const news = survivor.hp <= 0 ? "露西倒在断堤上。" : survivor.departed ? "露西已脱险。" : "露西仍在断堤边。";
      showWorldModal({ title: "离开腐叶路口", bodyText: news + "粪怪仍在原地，再次进入会遇到它。" });
    } else if (getFlag("thomasStayed") && getFlag("thomasLocation") === "node") showNpcDialogue("thomas");
    else showV06Site(getCurrentNode());
    return result;
  } finally {
    delete progress.entering;
  }
}

function showV06Site(node, arrivalPaid = false) {
  const id = node.id;
  if (id === "node") {
    if (!crossroadsMonsterPresent()) return showWorldDialogue("site_node", "root", { location: node });
    const progress = world.eventStates.thomasCrossroads ||= { nodeId: id, resolved: false };
    progress.prepaid = Boolean(progress.prepaid || arrivalPaid);
    if (!progress.scene && getFlag("thomasRescue") === "unresolved" && !getFlag("thomasKilled")) {
      return showWorldDialogue("site_node", "battle_intro", { location: node });
    }
    return enterCrossroadsBattle(progress, progress.prepaid);
  }
  if (arrivalPaid && id === "node3") world.flags.npcBattlePrepaidNode = id;
  showWorldDialogue(`site_${id}`, null, { location: node, arrivalPaid });
}

function v06CanApplyEffects(effects) {
  const costs = new Map();
  for (const e of effects) if (e.type === "removeItem") costs.set(e.itemId, (costs.get(e.itemId) || 0) + (e.amount || 1));
  return [...costs].every(([id, amount]) => hasItem(id, amount));
}

function v06ActionEnabled(action) {
  if (action === "mud_cut") return getFlag("mudbankHarvest") === "none";
  if (action === "salvage_take") return !getFlag("wrapMaterialTaken");
  if (action === "fungus_search") return !getFlag("pipeFound");
  if (["pipe_open", "pipe_cut"].includes(action)) return !getFlag("pipeOpened");
  if (["court_battle", "court_hold", "court_bait"].includes(action)) return !getFlag("courtSwarmCleared") && !getFlag("courtPassToken");
  return true;
}

function openV06Event(eventId, node, prepaid = false) {
  const source = window.ActionEventData.get(eventId);
  if (!source || world.hp <= 0) return;
  const progress = world.eventStates[eventId] ||= { nodeId: node.id, stage: source.start, resolved: false };
  progress.prepaid = Boolean(progress.prepaid || prepaid);
  const event = structuredClone(source);
  for (const stage of Object.values(event.stages)) stage.recipes = stage.recipes.filter((r) => v06ActionEnabled(r.action));
  if (eventId === "sliceMudbank" && progress.stage === "opening") {
    if (getFlag("mudbankHarvest") !== "none") event.stages.opening.body = event.stages.opening.body.replace("一具新近死去的坠落者卡在石边，甲缝还没有白丝", "石边的遗体留下取肉的切痕，已没有可再取的完整肉块");
    if (getFlag("wrapMaterialTaken")) event.stages.opening.body = event.stages.opening.body.replace("露出一片半透明的旧衬膜", "只剩剥去衬膜后的空腔");
  }
  if (eventId === "sliceClimbcourt" && getFlag("courtPassToken")) event.stages.opening.body = "你已经挪到狭道上端，下侧怪物仍在翻找残骸。眼前就是检修台，可以趁这次机会继续走。";
  activeActionEvent = { eventId, nodeId: node.id, submitting: false };
  interactionLocked = true;
  elsWorld.modal.classList.add("hidden");
  window.ActionEventPanel.open({ event, stage: progress.stage, owned: eventResources(), lethalHpCost: true,
    match: (placements) => {
      const match = window.ActionEventRuntime.match(event, progress.stage, placements, eventResources(), evaluateWorldCondition);
      if (!match.valid) return match;
      const cost = (match.recipe.staminaCost || 0) + (v06ActionEnemy(eventId, match.recipe.action) && !progress.prepaid ? 1 : 0);
      return canSpendStamina(cost)
        ? { ...match, recipe: { ...match.recipe, staminaCost: cost } }
        : { valid: false, reason: `额外体力不足（需要${cost}点）；没有消耗任何资源。` };
    },
    submit: (placements) => submitV06Action(eventId, placements),
    intervene: eventId === "thomasCrossroads" ? () => enterCrossroadsBattle(progress, progress.prepaid) : null,
    leave: () => closeV06Event(),
  });
}

function closeV06Event() {
  if (activeActionEvent?.submitting) return false;
  if (activeActionEvent) world.eventStates[activeActionEvent.eventId].prepaid = false;
  activeActionEvent = null;
  interactionLocked = false;
  window.ActionEventPanel.close(); renderWorld();
  return true;
}

async function submitV06Action(eventId, placements) {
  if (!activeActionEvent || activeActionEvent.eventId !== eventId || activeActionEvent.submitting) return;
  const event = window.ActionEventData.get(eventId), progress = world.eventStates[eventId];
  const match = window.ActionEventRuntime.match(event, progress.stage, placements, eventResources(), evaluateWorldCondition);
  if (!match.valid) throw new Error(match.reason || "资源或组合已失效");
  if (!v06ActionEnabled(match.recipe.action)) throw new Error("场地已经改变，不能重复执行旧操作。");
  return commitV06Action(eventId, match.recipe, match.chosen);
}

function v06ActionEnemy(eventId, action) {
  if (action === "court_battle") return "dung_swarm";
  if (eventId === "thomasCrossroads" && ["kill_thomas", "kill_thomas_and_attack_dung", "attack_dung", "observe_infected", "protect_thomas"].includes(action)) return "dungling";
  return null;
}

async function commitV06Action(eventId, recipe, chosen) {
  const progress = world.eventStates[eventId];
  if (!activeActionEvent || activeActionEvent.eventId !== eventId || activeActionEvent.submitting || !progress || world.hp <= 0) return false;
  const battleEnemy = v06ActionEnemy(eventId, recipe.action);
  const staminaCost = recipe.staminaCost || 0;
  if (!canSpendStamina(staminaCost + (battleEnemy && !progress.prepaid ? 1 : 0))) throw new Error("体力不足，本次行动未执行。");
  const removals = new Map();
  chosen.filter((r) => r.kind === "item").forEach((r) => removals.set(r.id, (removals.get(r.id) || 0) + 1));
  for (const effect of recipe.effects || []) if (effect.type === "removeItem") removals.set(effect.itemId, (removals.get(effect.itemId) || 0) + (effect.amount || 1));
  if ([...removals].some(([id, count]) => !hasItem(id, count))) throw new Error("物品不足，本次行动未执行。");
  const snapshot = structuredClone(world);
  activeActionEvent.submitting = true;
  try {
    for (const r of chosen) {
      if (r.kind === "card") {
        const card = world.deck.find((c) => c.instanceId === r.instanceId);
        if (!card) throw new Error("卡牌副本已失效");
        card.fatigue++;
      } else if (r.kind === "item" && !removeItem(r.id)) throw new Error("物品不足");
    }
    if (!applyDialogueEffects(recipe.effects || [])) throw new Error("后果所需资源不足");
    world.stamina -= staminaCost;
    world.hp = Math.max(0, world.hp - (recipe.hpCost || 0));
    if (recipe.next) progress.stage = recipe.next;
    progress.outcome = recipe.action;
    rememberActionResult(progress, recipe);
    applyV06Action(recipe.action, progress);
    if (world.hp <= 0) { v06ShowDeath(recipe); return true; }
    window.ActionEventPanel.close();
    if (battleEnemy) {
      if (eventId === "thomasCrossroads") {
        const result = await enterCrossroadsBattle(progress, progress.prepaid, recipe.action);
        if (!result) throw new Error("战斗未能开始，本次行动已撤销。");
        return true;
      }
      const result = await runBattle(battleEnemy, `${eventId}_monster`, { prepaid: progress.prepaid });
      if (!result) throw new Error("战斗未能开始，本次行动已撤销。");
      if (result.result === "Win" && eventId === "sliceClimbcourt") world.flags.courtSwarmCleared = true;
      if (result.result === "Escape") progress.prepaid = false;
      activeActionEvent = null; interactionLocked = false; renderWorld();
      if (result.result === "Lose") return true;
      if (result.result === "Escape") return true;
    }
  } catch (error) {
    world = snapshot;
    activeActionEvent = { eventId, nodeId: progress.nodeId, submitting: false };
    showWorldModal({ title: "行动未完成", bodyText: error.message, allowClose: false,
      options: [{ label: "返回行动选择", action: () => openV06Event(eventId, NODE_BY_ID.get(progress.nodeId), snapshot.eventStates[eventId].prepaid) }] });
    return false;
  }
  activeActionEvent = null; interactionLocked = false; renderWorld();
  showActionResult(recipe, { kicker: "行动结果", title: window.ActionEventData.get(eventId).name,
    allowClose: true, options: [v06Option("继续", () => {
      if (eventId === "thomasCrossroads" && getFlag("thomasRescue") === "rescued" && !getFlag("thomasKilled")) return showNpcDialogue("thomas");
      showV06Site(getCurrentNode());
    })] });
  return true;
}

function v06ResolveThomas(outcome) {
  world.flags.thomasRescue = getFlag("thomasKilled") ? "dead" : outcome;
  world.eventStates.thomasCrossroads.resolved = !crossroadsMonsterPresent();
  world.flags.thomasStayed = !getFlag("thomasKilled");
}

function applyV06Action(action, progress) {
  const flag = (key, value = true) => { world.flags[key] = value; };
  switch (action) {
    case "mud_cut": {
      if (getFlag("mudbankHarvest") !== "none") throw new Error("石边的肉已经取过。");
      flag("mudbankHarvest", "flesh");
      addItem("freshFlesh"); break;
    }
    case "mud_observe": break;
    case "salvage_take":
      if (getFlag("wrapMaterialTaken")) throw new Error("废壳中的衬膜已取走。");
      flag("wrapMaterialTaken"); addItem("mistWrapMaterial"); break;
    case "fungus_search": flag("pipeFound"); break;
    case "court_observe": flag("narrowFootholdsKnown"); break;
    case "court_hold": case "court_bait": flag("courtPassToken"); break;
    case "pipe_observe": flag("pipeRouteKnown"); break;
    case "pipe_open": case "pipe_cut": flag("pipeOpened"); flag("pipeRouteKnown"); progress.resolved = true; break;
    case "court_battle": break;
    case "observe_dung": flag("thomasInfected"); flag("thomasWound", "minor"); world.knowledge.dungLore = true; flag("knowsDungLore"); break;
    case "kill_thomas": case "kill_thomas_and_attack_dung": case "observe_infected":
      flag("thomasKilled"); flag("thomasLocation", null); flag("thomasRescue", "dead"); break;
    case "attack_dung": case "protect_thomas": break;
    case "lure_dung": case "trap_dung":
      // The authored distraction rescues Thomas. The same monster is still at this site.
      progress.scene = { node: 1, opponent: { pacified: true }, participants: [] };
      v06ResolveThomas("rescued");
      break;
    default: throw new Error(`未登记切片动作：${action}`);
  }
}

function advanceV06Day() {
  if (getFlag("sliceDaySettled") >= world.day) return;
  const f = world.flags;
  f.sliceDaySettled = world.day; f.npcBattlePrepaidNode = null; f.courtPassToken = false;
  if (f.thomasKilled) f.thomasLocation = null;
  else {
    const previous = f.thomasLocation;
    if (f.thomasRescue === "unresolved") { f.thomasRescue = "self_fled"; f.thomasWound = "minor"; f.thomasLocation = "eddie"; f.thomasResentful = true; if (world.eventStates.thomasCrossroads) world.eventStates.thomasCrossroads.resolved = !crossroadsMonsterPresent(); }
    else if (f.thomasRescue === "fled" && !f.thomasLocation) f.thomasLocation = "eddie";
    else if (f.thomasPlan === "camp") { if (f.eddieKilled) { f.thomasPlan = "none"; f.thomasLocation = "slice_emperor_yard"; } else f.thomasLocation = "eddie"; }
    else if (f.thomasPlan === "stop") f.thomasLocation = "slice_drybench";
    else if (f.thomasPlan === "climb") f.thomasLocation = previous === "slice_drybench" && f.thomasPrepared ? "slice_church_approach" : previous === "slice_church_approach" ? previous : "slice_drybench";
    else if (world.day >= 3) f.thomasLocation = "slice_emperor_yard";
    if (previous !== f.thomasLocation) f.thomasTravelled = true;
    if (["minor", "serious"].includes(f.thomasWound) && world.day >= 3) f.thomasWound = "serious";
    if (["minor", "serious"].includes(f.thomasWound) && f.thomasAidGiven && !f.thomasAidUsed) { f.thomasWound = "treated"; f.thomasTreated = true; f.thomasAidUsed = true; }
  }
  if (f.genichiroKilled) f.genichiroLocation = null;
  else {
    f.genichiroTravelled = true;
    f.genichiroLocation = world.day === 2 ? "slice_drybench" : world.day === 3 ? "slice_church_approach" : "slice_drybench";
    if (!f.genichiroTreated) {
      // 伤来自到平台之前的狭道；提前清怪/开槽会真正帮助后来登山的人。
      if (world.day === 2 && !f.pipeOpened && !f.courtSwarmCleared) f.genichiroWound = "minor";
      if (world.day >= 4 && f.genichiroWound === "minor") f.genichiroWound = "serious";
      if (["minor", "serious"].includes(f.genichiroWound) && f.genichiroAidGiven) {
        f.genichiroWound = "treated"; f.genichiroTreated = true; f.genichiroAidUsed = true;
      }
    }
  }
  f.eddieWorkShrunk = !f.localWasteMoved && !f.eddieWorkProtected && f.thomasLocation !== "eddie";
  f.emperorGuardsAdded = !f.emperorWasteMoved; f.winnieTrading = world.day >= 3; f.morTipOutdated = world.day >= 2;
  f.hollanLocation = world.day % 2 === 0 ? "hunting" : "slice_drybench";
}

function v06NpcOptionEnabled(npcId, action) {
  if (!action?.startsWith("v06_")) return true;
  if (!action.startsWith(`v06_${npcId}_`) || getFlag(`${npcId}Killed`)) return false;
  if (action === "v06_thomas_camp") return !getFlag("eddieKilled");
  if (action === "v06_mor_buy") return hasItem("freshFlesh") && !getFlag("morTipBought");
  if (action === "v06_thomas_route") return getFlag("pipeOpened") || getFlag("narrowFootholdsKnown");
  if (action === "v06_thomas_protection") return hasItem("eddieMistWrap") || hasItem("oldMistWrap");
  if (["v06_thomas_bandage", "v06_genichiro_bandage"].includes(action)) return hasItem("mistWrapMaterial") && ["minor", "serious"].includes(getFlag(`${npcId}Wound`));
  if (["v06_thomas_supply", "v06_genichiro_supply"].includes(action)) return hasItem("mistWrapMaterial") && !getFlag(`${npcId}AidGiven`);
  if (action === "v06_genichiro_exposure") return getFlag("mistFirstExposure");
  if (action === "v06_mor_challenge") return getFlag("narrowFootholdsKnown") || getFlag("pipeRouteKnown");
  if (action === "v06_emperor_waste") return !getFlag("emperorWasteMoved") && world.deck.some((c) => window.BattleBridge.getCardCatalog()[c.cardId]?.type === "technique" && c.cardId !== "focus");
  if (action === "v06_hollan_respect") return world.battlesWon > 0;
  if (action === "v06_hollan_material") return getFlag("hollanRespect") && !getFlag("hollanMaterialTaken") && hasItem("freshFlesh");
  return true;
}

function v06NpcBattlePrepaid(action) {
  return ["fight_eddie", "v06_genichiro_fight"].includes(action) && getFlag("npcBattlePrepaidNode") === world.currentNodeId;
}

function v06ChooseWasteCard(key) {
  if (!["localWasteMoved", "emperorWasteMoved"].includes(key) || getFlag(key)) return false;
  showWorldDialogue("world_waste", null, { wasteFlag: key });
  return true;
}

function applyGenichiroDefeat() {
  world.flags.genichiroLocation = null;
  if (getFlag("genichiroProtectionLooted")) return;
  addItem("oldMistWrap");
  addItem("freshFlesh");
  setFlag("genichiroProtectionLooted", true);
}

async function runV06NpcAction(npcId, action) {
  if (!v06NpcOptionEnabled(npcId, action)) return false;
  const f = world.flags;
  switch (action) {
    case "v06_eddie_salvage": f.driftBayTold = true; break;
    case "v06_thomas_camp": f.thomasPlan = "camp"; break;
    case "v06_thomas_climb": f.thomasPlan = "climb"; break;
    case "v06_thomas_stop": f.thomasPlan = "stop"; break;
    case "v06_thomas_route": f.thomasPrepared = true; f.thomasRouteTold = true; break;
    case "v06_thomas_protection": {
      const id = hasItem("eddieMistWrap") ? "eddieMistWrap" : "oldMistWrap";
      if (world.equipment.head === id) unequipSlot("head");
      removeItem(id); f.thomasPrepared = true; f.thomasProtectionGiven = true; break;
    }
    case "v06_thomas_supply": case "v06_genichiro_supply":
      removeItem("mistWrapMaterial"); f[`${npcId}AidGiven`] = true;
      if (npcId === "thomas") f.thomasPrepared = true;
      break;
    case "v06_thomas_bandage": case "v06_genichiro_bandage":
      removeItem("mistWrapMaterial"); f[`${npcId}Wound`] = "treated"; f[`${npcId}Treated`] = true;
      if (npcId === "thomas") f.thomasPrepared = true;
      break;
    case "v06_genichiro_exposure": f.genichiroToldExposure = true; break;
    case "v06_genichiro_fight": {
      const result = await runBattle("genichiro", "genichiro", { prepaid: v06NpcBattlePrepaid(action) });
      if (result) f.npcBattlePrepaidNode = null;
      if (!result || result.result !== "Win") return false;
      applyGenichiroDefeat();
      showV06Site(getCurrentNode()); return true;
    }
    case "v06_winnie_teach": f.winnieSacrificeTaught = true; break;
    case "v06_mor_buy": removeItem("freshFlesh"); f.morTipBought = true; break;
    case "v06_mor_challenge": f.morChallenged = true; break;
    case "v06_emperor_waste": return v06ChooseWasteCard("emperorWasteMoved");
    case "v06_hollan_respect": f.hollanRespect = true; break;
    case "v06_hollan_material": removeItem("freshFlesh"); addItem("mistWrapMaterial"); f.hollanMaterialTaken = true; break;
    default: return false;
  }
  renderWorld();
  return true;
}

