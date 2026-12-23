"use strict";

(() => {
  const url = new URL("battle-scenes/scenes.json", document.currentScript.src);
  const idPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
  const validId = (value) => typeof value === "string" && idPattern.test(value);
  const bounds = { minX: -4, maxX: 4, minZ: -9, maxZ: -2 };
  const groupBounds = { minX: -1, maxX: 1, minZ: -5.25, maxZ: -4.25 };

  function positionBounds(group) { return group ? groupBounds : bounds; }

  function resolveUnit(unit, models) {
    const model = models && Object.hasOwn(models, unit?.npcModelId) ? models[unit.npcModelId] : null;
    if (!model) return unit;
    return { ...unit, combatantId: model.combatantId, maxHp: model.maxHp,
      interaction: unit.interaction === undefined ? { kind: "npc", dialogueId: model.dialogueId } : unit.interaction };
  }

  function validate(bundle, { combatants, npc, world, models } = {}) {
    if (bundle?.schemaVersion !== 1 || !Array.isArray(bundle.scenes)) return ["战斗场景清单格式无效"];
    const errors = [], ids = new Set();
    for (const scene of bundle.scenes) {
      const name = scene?.id || "未命名场景";
      if (!validId(scene?.id) || ids.has(scene.id)) errors.push(`${name} 的场景 ID 无效或重复`);
      ids.add(scene?.id);
      if (typeof scene?.name !== "string" || !scene.name.trim() || !Array.isArray(scene.units)) {
        errors.push(`${name} 缺少名称或单位列表`);
        continue;
      }
      const unitIds = new Set(["player"]), modelIds = new Set();
      const checkUnit = (entry, enemy) => {
        if (entry?.npcModelId !== undefined) {
          const label = `${name} / ${entry.id || "未命名单位"}`;
          if (enemy || !validId(entry.npcModelId) || (models && !Object.hasOwn(models, entry.npcModelId))) {
            errors.push(`${label} 引用了无效 NPC 数据模型`);
          }
          if (modelIds.has(entry.npcModelId)) errors.push(`${label} 重复引用 NPC 数据模型`);
          if (entry.combatantId !== undefined || entry.maxHp !== undefined) errors.push(`${label} 的角色和最大 HP 由 NPC 数据模型提供`);
          modelIds.add(entry.npcModelId);
        }
        const unit = resolveUnit(entry, models);
        const unresolvedModel = !models && validId(entry?.npcModelId);
        const label = `${name} / ${unit?.id || "未命名单位"}`;
        if (!validId(unit?.id) || unitIds.has(unit.id) || unit.id.startsWith("groundItem")) errors.push(`${label} 的单位 ID 无效或重复`);
        unitIds.add(unit?.id);
        const config = (combatants && Object.hasOwn(combatants, unit?.combatantId)) ? combatants[unit.combatantId] : null;
        if (unit?.startsHostile !== undefined && typeof unit.startsHostile !== "boolean") {
          errors.push(`${label} 的 startsHostile 必须是布尔值`);
        }
        if (unit?.startsHostile && (enemy || unit.npcModelId || config?.kind === "object" || unit.reaction !== "retaliate")) {
          errors.push(`${label} 的初始敌人须为可反击的独立战斗角色`);
        }
        if (!unresolvedModel && (!validId(unit?.combatantId) || (combatants && !config))) errors.push(`${label} 引用了未知角色`);
        const { minX, maxX, minZ, maxZ } = positionBounds(enemy && config?.group);
        const { x, z } = unit?.position || {};
        if (!Number.isFinite(x) || !Number.isFinite(z) || x < minX || x > maxX || z < minZ || z > maxZ) errors.push(`${label} 的坐标超出场地范围`);
        if (config?.kind === "object") {
          if (enemy || unit.npcModelId !== undefined || unit.reaction !== undefined ||
              unit.maxHp !== undefined || unit.interaction !== undefined) errors.push(`${label} 的物件只配置 ID、类型与坐标`);
          const nodes = world?.[config.dialogueId]?.nodes;
          if (world && (!nodes?.destroyed || (config.observe && !nodes.observed) ||
              (config.observationChancePercent !== undefined && !nodes.observationMissed) ||
              (config.fireBurstDamage && !nodes.ignited) || (config.carveOnViolenceHit && !nodes.carved))) {
            errors.push(`${label} 缺少物件对话节点`);
          }
          return;
        }
        if (unit?.maxHp !== undefined && (!Number.isSafeInteger(unit.maxHp) || unit.maxHp < 1 || config?.group)) {
          errors.push(`${label} 仅单体角色可配置正整数 HP`);
        }
        if (enemy) {
          if (config && !config.combatEnabled) errors.push(`${label} 未启用战斗`);
          if (unit?.startsHostile === false && ((combatants && !config?.group) || !["ignore", "neutral", "retaliate"].includes(unit.reaction))) {
            errors.push(`${label} 的中立群体须配置受击反应`);
          }
          if (unit?.interaction === undefined) return;
        } else {
          if (config?.group) errors.push(`${label} 的群体角色只能放在群体槽位`);
          if (!["ignore", "neutral", "retaliate"].includes(unit?.reaction)) errors.push(`${label} 缺少受击反应`);
        }
        if (unit?.reaction === "neutral" && config && !config.stats && !Number.isSafeInteger(unit.maxHp)) errors.push(`${label} 缺少有效 HP`);
        const skillIds = models?.[unit?.npcModelId]?.skillIds;
        if (unit?.reaction === "retaliate" && config && (!config.combatEnabled || !config.skills.length || skillIds?.length === 0)) errors.push(`${label} 缺少战斗技能`);
        const interaction = unit?.interaction;
        if (interaction?.kind === "none" || (unresolvedModel && interaction === undefined)) return;
        const registry = interaction?.kind === "npc" ? npc : world;
        if (!["npc", "world"].includes(interaction?.kind) || !validId(interaction.dialogueId) || (registry && !Object.hasOwn(registry, interaction.dialogueId))) {
          errors.push(`${label} 引用了无效对话`);
        }
      };
      if (scene.enemy !== undefined) checkUnit(scene.enemy, true);
      scene.units.forEach((unit) => checkUnit(unit, false));
    }
    return errors;
  }

  async function load() {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`战斗场景加载失败（HTTP ${response.status}）`);
    const bundle = await response.json();
    if (bundle?.schemaVersion !== 1 || !Array.isArray(bundle.scenes)) throw new Error("战斗场景清单格式无效");
    return bundle;
  }

  window.BattleSceneData = Object.freeze({ load, validate, positionBounds, resolveUnit });
})();
