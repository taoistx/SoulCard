"use strict";

(() => {
  const url = new URL("npc-data/models.json", document.currentScript.src);
  const idPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
  let definitions = {};

  async function load() {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`NPC 模型加载失败（HTTP ${response.status}）`);
    const [bundle, combatants, dialogues] = await Promise.all([response.json(), window.BattleData.ready, window.NpcDialogueData.ready]);
    if (bundle?.schemaVersion !== 1 || !bundle.models || typeof bundle.models !== "object" || Array.isArray(bundle.models)) {
      throw new Error("NPC 模型清单格式无效");
    }
    for (const [id, model] of Object.entries(bundle.models)) {
      const combatant = combatants[model?.combatantId];
      if (!idPattern.test(id) || typeof model?.name !== "string" || !model.name.trim() ||
        !combatant || combatant.kind === "object" || combatant.group || !Object.hasOwn(dialogues, model.dialogueId) ||
        !Number.isSafeInteger(model.maxHp) || model.maxHp < 1 ||
        !(model.initialNodeId === null || typeof model.initialNodeId === "string") ||
        !model.initialFlags || typeof model.initialFlags !== "object" || Array.isArray(model.initialFlags) ||
        !Array.isArray(model.skillIds) || model.skillIds.some((skillId) => !combatant.skills.some((skill) => skill.id === skillId))) {
        throw new Error(`NPC 模型配置无效：${id}`);
      }
      const skills = model.skills === undefined ? [] : model.skills;
      if (!Array.isArray(skills) || skills.some((skill) => skill?.action !== "flee" ||
        typeof skill.id !== "string" || !idPattern.test(skill.id) || typeof skill.name !== "string" || !skill.name.trim() ||
        !Number.isSafeInteger(skill.windup) || skill.windup < 1) ||
        new Set(skills.map((skill) => skill.action)).size !== skills.length) {
        throw new Error(`NPC 技能配置无效：${id}`);
      }
    }
    definitions = window.NPCDialogueRuntime.deepFreeze(bundle.models);
    return definitions;
  }

  function createStates() {
    return Object.fromEntries(Object.entries(definitions).map(([id, model]) => [id, {
      id, name: model.name, combatantId: model.combatantId, dialogueId: model.dialogueId,
      hp: model.maxHp, maxHp: model.maxHp, locationNodeId: model.initialNodeId,
      flags: structuredClone(model.initialFlags), skillIds: [...model.skillIds], abilities: { ...model.abilities },
      skills: structuredClone(model.skills || []),
      cardInstances: [], hpHistory: [],
    }]));
  }

  const ready = load();
  ready.catch((error) => console.error(error));
  window.NpcModels = Object.freeze({ ready, createStates });
})();
