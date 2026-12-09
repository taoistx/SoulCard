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
  if (action.startsWith("talk_")) {
    const id = action.slice(5);
    return Boolean(window.NpcDialogueData.get(id)) && !getFlag(`${id}Killed`);
  }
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

function showWorldDialogue(dialogueId, nodeId = null, context = {}, enter = true) {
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
  showWorldModal({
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
