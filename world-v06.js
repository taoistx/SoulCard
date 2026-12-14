"use strict";

function isCrossroadsSite(node) {
  if (node?.battleSceneId) return node.battleSceneId === "lucyCrossroads";
  const entries = WORLD_EVENT_SETS[node?.eventSetId]?.entries;
  return entries?.length === 1 && entries[0].kind === "dialogue" && entries[0].dialogueId === "site_node";
}

function crossroadsMonsterPresent() {
  const scene = world.eventStates.lucyCrossroads?.scene;
  if (scene) return scene.opponent.hp !== 0;
  return !getFlag("crossroadsMonsterKilled") && ["unresolved", "self_fled"].includes(getFlag("lucyRescue"));
}

const CROSSROADS_BATTLE_STORY = {
  actorId: "lucy",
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
  const lucy = world.npcs.lucy;
  const flee = lucy.skills.find((skill) => skill.action === "flee");
  const survivor = {
    id: lucy.id, stance: "neutral", intents: flee ? [{ ...flee, countdown: flee.windup }] : [],
    ...structuredClone(scene?.participants.find((unit) => unit.id === lucy.id)),
    ...npcBattleState(lucy),
  };
  const absent = survivor.departed || survivor.hp <= 0 || lucy.locationNodeId !== progress.nodeId || lucy.flags.rescue !== "unresolved";
  const hostile = absent || saved?.pacified || saved?.stance === "hostile";
  const opponent = { stance: hostile ? "hostile" : "neutral", targetId: hostile ? "player" : "lucy",
    acceptsFlesh: true, hostileWhenHit: true, hostileOnTargetLoss: true };
  if (saved && Number.isFinite(saved.hp)) opponent.hp = saved.hp;
  if (saved?.intents?.length && !saved.pacified) opponent.intents = saved.intents;
  if (saved?.tolerance && !saved.pacified) {
    opponent.tolerance = saved.tolerance;
    opponent.pain = saved.pain;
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
    participants: absent ? [] : [{ ...survivor, block: 0, bleedTicks: 0, hostileOnPlayerDamage: true }],
  };
}

function settleCrossroads(progress, scene, npcCommitted = false) {
  const lucy = world.npcs.lucy;
  const actor = scene.participants.find((unit) => unit.id === lucy.id);
  progress.scene = { ...scene, participants: scene.participants.map(({ id, stance, departed, intents, interruptedFlee }) =>
    ({ id, stance, departed, intents, interruptedFlee })) };
  progress.prepaid = false;
  progress.resolved = scene.opponent.hp === 0;
  world.flags.crossroadsMonsterKilled = progress.resolved;
  if (!actor || lucy.flags.rescue !== "unresolved") return;
  if (!npcCommitted) commitLucyBattle(actor);
  if (lucy.hp <= 0) return;
  if (actor.departed) {
    leaveLucy();
  } else if (progress.resolved && actor.stance !== "hostile") {
    Object.assign(lucy.flags, { rescue: "rescued", stayed: true });
  }
}

async function enterCrossroadsBattle(progress, prepaid) {
  if (progress.entering || progress.scene?.opponent.hp === 0) return;
  progress.entering = true;
  elsWorld.modal.classList.add("hidden");
  try {
    const encounter = crossroadsEncounter(progress);
    const node = getCurrentNode();
    if (node.battleSceneId) return await enterWorldScene(node, node.battleSceneId, prepaid, encounter);
    const result = await runBattle("dungling", "crossroadsMonster", {
      prepaid, encounter,
      onResult: (battle) => settleCrossroads(progress, battle.scene),
    });
    if (!result || result.result === "Lose") return result;
    if (result.result === "Escape") {
      const survivor = result.scene.participants.find((actor) => actor.id === "lucy");
      const news = getFlag("lucyKilled") ? "露西倒在断堤上。" : !survivor || survivor.departed ? "露西已脱险。" : "露西仍在断堤边。";
      showWorldModal({ title: "离开腐叶路口", bodyText: news + "粪怪仍在原地，再次进入会遇到它。" });
    } else if (getFlag("lucyStayed") && getFlag("lucyLocation") === progress.nodeId) showNpcDialogue("lucy");
    else showCrossroadsSite(getCurrentNode());
    return result;
  } finally {
    delete progress.entering;
  }
}

function showCrossroadsSite(node, arrivalPaid = false) {
  if (!crossroadsMonsterPresent()) {
    if (node.battleSceneId) return enterWorldScene(node, node.battleSceneId, arrivalPaid);
    return showWorldDialogue("site_node", "root", { location: node });
  }
  const progress = world.eventStates.lucyCrossroads ||= { nodeId: node.id, resolved: false };
  progress.prepaid = Boolean(progress.prepaid || arrivalPaid);
  if (!progress.scene && getFlag("lucyRescue") === "unresolved" && !getFlag("lucyKilled")) {
    return showWorldDialogue("site_node", "battle_intro", { location: node });
  }
  return enterCrossroadsBattle(progress, progress.prepaid);
}

function markLucyKilled(source) {
  const lucy = world.npcs.lucy;
  setNpcHp(lucy, 0, source);
  Object.assign(lucy.flags, { rescue: "dead", stayed: false });
}

function treatLucy(source) {
  const lucy = world.npcs.lucy;
  Object.assign(lucy.flags, { wound: "treated", treated: true });
  setNpcHp(lucy, lucy.maxHp, source);
}

function commitLucyBattle(actor) {
  const lucy = world.npcs.lucy;
  const previousHp = lucy.hp;
  commitNpcBattle(lucy, actor);
  if (lucy.cardInstances.some((card) => card.cardId === "humusSpore")) lucy.flags.infected = true;
  if (lucy.hp === 0) markLucyKilled("battle");
  else if (lucy.hp !== previousHp) {
    if (lucy.hp === lucy.maxHp && ["minor", "serious"].includes(lucy.flags.wound)) lucy.flags.wound = "none";
    if (lucy.hp < lucy.maxHp && ["none", "treated"].includes(lucy.flags.wound)) lucy.flags.wound = "minor";
  }
}

function advanceV06Day() {
  const lucy = world.npcs.lucy, story = lucy.flags;
  if (lucy.hp > 0) {
    const previous = lucy.locationNodeId;
    if (story.rescue === "unresolved") {
      Object.assign(story, { rescue: "self_fled", wound: "minor", resentful: true });
      setNpcHp(lucy, Math.min(lucy.hp, lucy.maxHp / 2), "self_fled");
      lucy.locationNodeId = "eddie";
      if (world.eventStates.lucyCrossroads) world.eventStates.lucyCrossroads.resolved = !crossroadsMonsterPresent();
    } else if (story.rescue === "fled" && !previous) lucy.locationNodeId = "eddie";
    else if (story.plan === "camp") {
      const campAvailable = !getFlag("eddieKilled");
      if (!campAvailable) story.plan = "none";
      lucy.locationNodeId = campAvailable ? "eddie" : null;
    } else if (story.plan === "climb" || world.day >= 3) {
      lucy.locationNodeId = null;
    }
    if (previous !== lucy.locationNodeId) story.travelled = true;
    if (["minor", "serious"].includes(story.wound) && world.day >= 3) story.wound = "serious";
    if (["minor", "serious"].includes(story.wound) && story.aidGiven && !story.aidUsed) {
      treatLucy("aid_at_rest");
      story.aidUsed = true;
    }
  }
}

function v06NpcOptionEnabled(npcId, action) {
  if (!action?.startsWith("v06_")) return true;
  if (!action.startsWith(`v06_${npcId}_`) || getFlag(`${npcId}Killed`)) return false;
  if (action === "v06_lucy_camp") return !getFlag("eddieKilled");
  if (action === "v06_lucy_protection") return hasItem("eddieMistWrap") || hasItem("oldMistWrap");
  if (action === "v06_lucy_bandage") return hasItem("mistWrapMaterial") && ["minor", "serious"].includes(getFlag(`${npcId}Wound`));
  if (action === "v06_lucy_supply") return hasItem("mistWrapMaterial") && !getFlag(`${npcId}AidGiven`);
  return true;
}

async function runV06NpcAction(npcId, action) {
  if (!v06NpcOptionEnabled(npcId, action)) return false;
  const lucy = world.npcs.lucy;
  switch (action) {
    case "v06_lucy_camp": lucy.flags.plan = "camp"; break;
    case "v06_lucy_climb": lucy.flags.plan = "climb"; break;
    case "v06_lucy_protection": {
      const id = hasItem("eddieMistWrap") ? "eddieMistWrap" : "oldMistWrap";
      if (world.equipment.head === id) unequipSlot("head");
      removeItem(id); Object.assign(lucy.flags, { prepared: true, protectionGiven: true }); break;
    }
    case "v06_lucy_supply":
      removeItem("mistWrapMaterial"); Object.assign(lucy.flags, { aidGiven: true, prepared: true });
      break;
    case "v06_lucy_bandage":
      removeItem("mistWrapMaterial"); treatLucy("bandage"); lucy.flags.prepared = true;
      break;
    default: return false;
  }
  renderWorld();
  return true;
}

