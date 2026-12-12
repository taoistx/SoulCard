"use strict";

// Only this adapter connects authored world dialogue to existing World operations.
function worldDialogueContext(context = {}) {
  const location = context.location || getCurrentNode();
  const localFlags = {
    dialogueDamage: context.damage || 0,
    dialogueNpcLocationKnown: Boolean(context.assignedNode),
    sceneObjectCanHarvest: canHarvestSceneObject(context.sceneObject),
  };
  return {
    ...getNpcDialogueContext(), nodeId: location?.id || "", nodeLabel: location?.label || "",
    damage: context.damage || 0, resultText: context.resultText || "",
    npcName: context.npcName || "", npcWhereabouts: context.assignedNode?.label || "",
    getFlag: (key) => Object.hasOwn(localFlags, key) ? localFlags[key] : getFlag(key),
  };
}

function worldDialogueActionEnabled(action, context = {}) {
  if (!action) return true;
  if (!Object.hasOwn(window.WorldDialogueCatalog.actions, action)) return false;
  if (action === "shop_eddie") return canAccessWorldShop("eddie");
  if (action === "harvest_scene_object") return canHarvestSceneObject(context.sceneObject);
  if (action === "sink_floating_satchel") {
    const source = context.sceneObject;
    return source?.session === activeWorldScene && source?.config.id === "floatingSatchel" && source.progress.hp > 0;
  }
  if (action === "cross_lee_fissure" || action === "leave_lee_fissure") {
    const source = context.sceneObject;
    return source?.session === activeWorldScene && source?.config.id === "leeFissure" && source.progress.hp > 0;
  }
  if (action.startsWith("talk_")) {
    const id = action.slice(5);
    return Boolean(window.NpcDialogueData.get(id)) && !getFlag(`${id}Killed`);
  }
  return true;
}

function leaveSceneFromDialogue(defeatText) {
  if (!window.BattleBridge.leaveSceneThroughInteraction({ defeatText })) return false;
  closeWorldModal();
  return true;
}

async function runWorldDialogueAction(action, context = {}) {
  if (!worldDialogueActionEnabled(action, context)) return false;
  if (action.startsWith("talk_")) {
    const id = action.slice(5);
    showNpcDialogue(id); return true;
  }
  switch (action) {
    case "shop_eddie": return openWorldShop("eddie");
    case "restart": startNewRun(); break;
    case "harvest_scene_object":
      context.resultText = harvestSceneObject(context.sceneObject);
      break;
    case "sink_floating_satchel": {
      const source = context.sceneObject;
      if (!window.BattleBridge.removeSceneObject(source.id)) return false;
      source.progress.hp = 0;
      break;
    }
    case "cross_lee_fissure": {
      const damage = 1 + Math.floor(Math.random() * 8);
      const dismissible = worldModalDismissible;
      worldModalDismissible = false;
      elsWorld.modal.style.visibility = "hidden";
      let result;
      try {
        result = await window.BattleBridge.resolveScenePlayerDamage(damage, "裂隙碎石");
      } finally {
        elsWorld.modal.style.visibility = "";
        worldModalDismissible = dismissible;
      }
      if (!result) return false;
      const { hp, hpLost, blocked, toleranceSpent, painGained } = result;
      world.hp = hp;
      const details = [];
      if (blocked) details.push(`格挡吸收了 ${blocked} 点伤害。`);
      if (painGained) details.push(`消耗 ${toleranceSpent} 点耐受，累积 ${painGained} 点疼痛。`);
      else if (toleranceSpent) details.push("耐受耗尽，结算累积疼痛。");
      details.push(`实际扣除 ${hpLost} HP。`);
      const resultText = details.join("");
      if (hp === 0) return leaveSceneFromDialogue(`穿过狭缝时，伤害掷出 ${damage} 点。${resultText}`);
      showWorldDialogue(context.sceneObject.config.dialogueId, "crossed", { ...context, damage, resultText });
      break;
    }
    case "leave_lee_fissure": return leaveSceneFromDialogue();
    case "crossroads_battle": {
      const progress = world.eventStates.lucyCrossroads;
      if (!progress || !isCrossroadsSite(getCurrentNode()) || !crossroadsMonsterPresent()) return false;
      await enterCrossroadsBattle(progress, progress.prepaid);
      break;
    }
    default: return false;
  }
  return true;
}

function showWorldDialogue(dialogueId, nodeId = null, context = {}, enter = true, present = showWorldModal) {
  const runtime = window.NPCDialogueRuntime, script = window.WorldDialogueData.get(dialogueId);
  if (!script) throw new Error(`未知世界对话：${dialogueId}`);
  const resolvedId = nodeId || runtime.resolveStart(script, worldDialogueContext(context));
  let resolved = runtime.resolveNode(script, resolvedId, worldDialogueContext(context));
  if (!resolved) throw new Error(`世界对话 ${dialogueId} 缺少节点 ${resolvedId}`);
  if (enter && !runtime.applyEffects(resolved.effects, worldDialogueContext(context))) {
    showWorldModal({ title: "无法继续", bodyText: "所需卡牌或物品不足，未执行对话效果。" }); return;
  }
  if (enter && resolved.onEnter) {
    runWorldDialogueAction(resolved.onEnter, context).then((completed) => {
      if (completed === false) showWorldModal({ title: "无法继续", bodyText: "当前状态无法执行入口动作。" });
    }).catch((error) => { console.error(error); showWorldModal({ title: "无法继续", bodyText: error.message }); });
    return;
  }
  resolved = runtime.resolveNode(script, resolvedId, worldDialogueContext(context));
  present({
    kicker: resolved.kicker, title: resolved.title, bodyText: resolved.body, allowClose: resolved.allowClose,
    leaveLabel: context.sceneObject ? "离开" : undefined,
    options: resolved.options.map((option) => ({
      label: option.label, hint: option.hint,
      enabled: option.enabled && worldDialogueActionEnabled(option.action, context) && (!option.shopId || canAccessWorldShop(option.shopId)), close: false,
      action: async () => {
        const fresh = worldDialogueContext(context);
        if (!runtime.evaluateCondition(option.visibleWhen, fresh) || !runtime.evaluateCondition(option.enabledWhen, fresh) || !worldDialogueActionEnabled(option.action, context) ||
            (option.shopId && !canAccessWorldShop(option.shopId)) || !runtime.canApplyEffects(option.effects, fresh)) {
          return showWorldDialogue(dialogueId, resolvedId, context, false);
        }
        if (option.action && await runWorldDialogueAction(option.action, context) === false) return showWorldDialogue(dialogueId, resolvedId, context, false);
        if (!runtime.applyEffects(option.effects || [], worldDialogueContext(context))) return showWorldDialogue(dialogueId, resolvedId, context, false);
        if (option.shopId) { openWorldShop(option.shopId); return; }
        if (option.next) showWorldDialogue(dialogueId, option.next, context);
        else if (!option.action) closeWorldModal();
      },
    })),
  });
}
