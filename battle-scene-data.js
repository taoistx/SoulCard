"use strict";

(() => {
  const url = new URL("battle-scenes/scenes.json", document.currentScript.src);
  const idPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
  const validId = (value) => typeof value === "string" && idPattern.test(value);
  const bounds = { minX: -4, maxX: 4, minZ: -9, maxZ: -2 };
  const groupBounds = { minX: -1, maxX: 1, minZ: -5.25, maxZ: -4.25 };

  function positionBounds(group) { return group ? groupBounds : bounds; }

  function validate(bundle, { combatants, npc, world } = {}) {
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
      const unitIds = new Set(["player"]);
      const checkUnit = (unit, enemy) => {
        const label = `${name} / ${unit?.id || "未命名单位"}`;
        if (!validId(unit?.id) || unitIds.has(unit.id) || unit.id.startsWith("groundItem")) errors.push(`${label} 的单位 ID 无效或重复`);
        unitIds.add(unit?.id);
        const config = (combatants && Object.hasOwn(combatants, unit?.combatantId)) ? combatants[unit.combatantId] : null;
        if (!validId(unit?.combatantId) || (combatants && !config)) errors.push(`${label} 引用了未知角色`);
        const { minX, maxX, minZ, maxZ } = positionBounds(enemy && config?.group);
        const { x, z } = unit?.position || {};
        if (!Number.isFinite(x) || !Number.isFinite(z) || x < minX || x > maxX || z < minZ || z > maxZ) errors.push(`${label} 的坐标超出场地范围`);
        if (enemy) {
          if (config && !config.combatEnabled) errors.push(`${label} 未启用战斗`);
          return;
        }
        if (config?.group) errors.push(`${label} 的群体角色只能作为初始遭遇`);
        if (!["ignore", "neutral", "retaliate"].includes(unit?.reaction)) errors.push(`${label} 缺少受击反应`);
        if (unit?.maxHp !== undefined && (!Number.isSafeInteger(unit.maxHp) || unit.maxHp < 1)) errors.push(`${label} 的 HP 必须是正整数`);
        if (unit?.reaction === "neutral" && config && !config.stats && !Number.isSafeInteger(unit.maxHp)) errors.push(`${label} 缺少有效 HP`);
        if (unit?.reaction === "retaliate" && config && (!config.combatEnabled || !config.skills.length)) errors.push(`${label} 缺少战斗技能`);
        const interaction = unit?.interaction;
        if (interaction?.kind === "none") return;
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

  window.BattleSceneData = Object.freeze({ load, validate, positionBounds });
})();
