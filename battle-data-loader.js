"use strict";

(() => {
  const SCHEMA_VERSION = 1;
  const SKILL_EFFECTS = new Set([
    "suppress", "parasite", "venomStrike", "feedOnPain", "doubleClaw", "regurgitate",
    "bloat", "spitSpore", "shock", "agitate",
  ]);
  const MANIFEST_URL = new URL("battle-data/manifest.json", document.currentScript.src);
  let registry = null;
  let loadError = null;

  function fail(message) {
    throw new Error(`战斗数据配置错误：${message}`);
  }

  function isObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function requireNonEmptyString(value, field) {
    if (typeof value !== "string" || !value.trim()) fail(`${field} 必须是非空字符串`);
  }

  function requireInteger(value, field, minimum) {
    if (!Number.isInteger(value) || value < minimum) fail(`${field} 必须是大于等于 ${minimum} 的整数`);
  }

  async function fetchJson(url) {
    let response;
    try {
      response = await fetch(url, { cache: "no-store" });
    } catch (error) {
      if (window.location.protocol === "file:") {
        throw new Error("战斗数据无法从 file:// 页面加载，请通过本地静态服务器打开 index.html。", { cause: error });
      }
      throw new Error(`无法读取战斗数据 ${url.pathname}。`, { cause: error });
    }
    if (!response.ok) throw new Error(`无法读取战斗数据 ${url.pathname}（HTTP ${response.status}）。`);
    try {
      return await response.json();
    } catch (error) {
      throw new Error(`战斗数据 ${url.pathname} 不是有效 JSON。`, { cause: error });
    }
  }

  function validateSkill(skill, combatantId, index, knownSkillIds) {
    const field = `${combatantId}.skills[${index}]`;
    if (!isObject(skill)) fail(`${field} 必须是对象`);
    requireNonEmptyString(skill.id, `${field}.id`);
    if (!skill.id.startsWith(`${combatantId}_`)) fail(`${field}.id 必须以 ${combatantId}_ 开头`);
    if (knownSkillIds.has(skill.id)) fail(`技能 id 重复：${skill.id}`);
    knownSkillIds.add(skill.id);
    requireNonEmptyString(skill.name, `${field}.name`);
    requireNonEmptyString(skill.description, `${field}.description`);
    if (skill.effect !== undefined && !SKILL_EFFECTS.has(skill.effect)) fail(`${field}.effect 无效`);
    if (skill.effect === "suppress") {
      if (skill.damage !== undefined) fail(`${field}.damage 在压制技能中必须省略`);
    } else requireInteger(skill.damage, `${field}.damage`, 0);
    if (skill.interruptThreshold === undefined) skill.interruptThreshold = skill.damage ?? 0;
    requireInteger(skill.interruptThreshold, `${field}.interruptThreshold`, 0);
    if (skill.effect === "parasite" && skill.interruptThreshold !== 0) fail(`${field}.interruptThreshold 在寄生技能中必须为 0`);
    if (skill.effect === "regurgitate") requireInteger(skill.minDoom, `${field}.minDoom`, 1);
    requireInteger(skill.windup, `${field}.windup`, 1);
  }

  function validateCombatant(config, expectedId, knownSkillIds) {
    if (!isObject(config)) fail(`${expectedId} 必须是对象`);
    if (config.schemaVersion !== SCHEMA_VERSION) fail(`${expectedId}.schemaVersion 必须为 ${SCHEMA_VERSION}`);
    if (config.id !== expectedId) fail(`manifest 中的 ${expectedId} 与文件 id ${config.id || "(空)"} 不一致`);
    if (typeof config.combatEnabled !== "boolean") fail(`${expectedId}.combatEnabled 必须是布尔值`);
    requireNonEmptyString(config.displayName, `${expectedId}.displayName`);
    requireNonEmptyString(config.role, `${expectedId}.role`);
    if (typeof config.intro !== "string") fail(`${expectedId}.intro 必须是字符串`);
    if (!Array.isArray(config.skills)) fail(`${expectedId}.skills 必须是数组`);

    if (!config.combatEnabled) {
      if (config.stats !== null) fail(`${expectedId} 禁用战斗时 stats 必须为 null`);
      if (config.skills.length) fail(`${expectedId} 禁用战斗时 skills 必须为空数组`);
      return;
    }

    if (!isObject(config.stats)) fail(`${expectedId}.stats 必须是对象`);
    requireInteger(config.stats.maxHp, `${expectedId}.stats.maxHp`, 1);
    requireInteger(config.stats.poise, `${expectedId}.stats.poise`, 1);
    if (config.stats.doomLimit !== undefined) requireInteger(config.stats.doomLimit, `${expectedId}.stats.doomLimit`, 1);
    if (config.group !== undefined) {
      if (!isObject(config.group)) fail(`${expectedId}.group 必须是对象`);
      requireInteger(config.group.unitCount, `${expectedId}.group.unitCount`, 1);
      requireInteger(config.group.unitHp, `${expectedId}.group.unitHp`, 1);
      requireInteger(config.group.damagePerUnit, `${expectedId}.group.damagePerUnit`, 1);
      requireInteger(config.group.encircleDamagePerUnit, `${expectedId}.group.encircleDamagePerUnit`, 1);
      if (![6, 8, 10].includes(config.group.unitCount)) fail(`${expectedId}.group.unitCount 当前支持 6、8、10`);
      if (config.stats.maxHp !== config.group.unitCount * config.group.unitHp) {
        fail(`${expectedId}.stats.maxHp 必须等于群体生命总和`);
      }
    }
    if (!config.skills.length) fail(`${expectedId}.skills 至少需要一个技能`);
    config.skills.forEach((skill, index) => validateSkill(skill, expectedId, index, knownSkillIds));
    if (config.skills.some((skill) => skill.effect === "feedOnPain" || skill.effect === "regurgitate") &&
        (!config.stats.doomLimit || config.group)) fail(`${expectedId} 的耗亡技能需要单体角色配置耗亡上限`);
    const suppresses = config.skills.some((skill) => skill.effect === "suppress");
    const parasites = config.skills.filter((skill) => skill.effect === "parasite");
    if (parasites.length !== Number(suppresses) || (suppresses && config.group)) {
      fail(`${expectedId}.skills 的压制技能需要在单体战斗中搭配一个寄生技能`);
    }
  }

  function deepFreeze(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
    Object.values(value).forEach(deepFreeze);
    return Object.freeze(value);
  }

  function validateSceneObject(config, id, combatants) {
    if (config?.schemaVersion !== SCHEMA_VERSION || config.id !== id || config.kind !== "object") {
      fail(`${id} 的场景物件格式无效`);
    }
    requireNonEmptyString(config.displayName, `${id}.displayName`);
    requireNonEmptyString(config.dialogueId, `${id}.dialogueId`);
    requireInteger(config.maxHp, `${id}.maxHp`, 1);
    const errors = [];
    for (const field of ["visibleWhen", "interactWhen"]) {
      window.NPCDialogueRuntime.validateCondition(config[field], `${id}.${field}`, errors);
    }
    if (errors.length) fail(errors.join("\n"));
    for (const field of ["hard", "fireWeakness", "invulnerable", "explosionWeakness", "observe", "unstable", "carveOnViolenceHit", "inspirationOnDestroy"]) {
      if (config[field] !== undefined && typeof config[field] !== "boolean") fail(`${id}.${field} 必须是布尔值`);
    }
    for (const field of ["observationChancePercent", "observationBonusPerMiss"]) {
      if (config[field] === undefined) continue;
      requireInteger(config[field], `${id}.${field}`, 0);
      if (!config.observe || config.observationChancePercent === undefined || config[field] > 100) {
        fail(`${id}.${field} 需要启用观察并配置基础概率，数值范围为 0 到 100`);
      }
    }
    if (config.fireBurstDamage !== undefined) requireInteger(config.fireBurstDamage, `${id}.fireBurstDamage`, 1);
    const harvest = config.dailyHarvest;
    if (harvest !== undefined) {
      if (!isObject(harvest)) fail(`${id}.dailyHarvest 必须是对象`);
      requireNonEmptyString(harvest.itemId, `${id}.dailyHarvest.itemId`);
      requireInteger(harvest.amount, `${id}.dailyHarvest.amount`, 1);
      requireInteger(harvest.destructionMax, `${id}.dailyHarvest.destructionMax`, 0);
    }
    const spawn = config.dailySpawn;
    if (spawn !== undefined) {
      if (!isObject(spawn)) fail(`${id}.dailySpawn 必须是对象`);
      requireInteger(spawn.fromDay, `${id}.dailySpawn.fromDay`, 1);
      requireNonEmptyString(spawn.name, `${id}.dailySpawn.name`);
      const enemy = combatants[spawn.combatantId];
      if (!enemy?.combatEnabled || enemy.group) fail(`${id}.dailySpawn.combatantId 必须引用单体敌人`);
    }
  }

  async function loadRegistry() {
    if (window.location.protocol === "file:") {
      throw new Error("战斗数据无法从 file:// 页面加载，请通过本地静态服务器打开 index.html。");
    }

    const manifest = await fetchJson(MANIFEST_URL);
    if (!isObject(manifest) || manifest.schemaVersion !== SCHEMA_VERSION) {
      fail(`manifest.schemaVersion 必须为 ${SCHEMA_VERSION}`);
    }
    if (!isObject(manifest.combatants) || !Object.keys(manifest.combatants).length) {
      fail("manifest.combatants 必须是非空对象");
    }

    const entries = Object.entries(manifest.combatants);
    entries.forEach(([id, path]) => {
      requireNonEmptyString(id, "manifest combatant id");
      requireNonEmptyString(path, `manifest.combatants.${id}`);
    });

    const configs = await Promise.all(entries.map(async ([id, path]) => {
      const url = new URL(path, MANIFEST_URL);
      return [id, await fetchJson(url)];
    }));
    const knownSkillIds = new Set();
    const loaded = {};
    configs.forEach(([id, config]) => {
      validateCombatant(config, id, knownSkillIds);
      loaded[id] = deepFreeze(config);
    });
    if (manifest.objects !== undefined && !isObject(manifest.objects)) fail("manifest.objects 必须是对象");
    const objects = await Promise.all(Object.entries(manifest.objects || {}).map(async ([id, path]) => {
      requireNonEmptyString(path, `manifest.objects.${id}`);
      const config = await fetchJson(new URL(path, MANIFEST_URL));
      validateSceneObject(config, id, loaded);
      return [id, config];
    }));
    for (const [id, config] of objects) {
      if (Object.hasOwn(loaded, id)) fail(`场景物件 id 重复：${id}`);
      loaded[id] = deepFreeze(config);
    }
    return Object.freeze(loaded);
  }

  const ready = loadRegistry().then((loaded) => {
    registry = loaded;
    return loaded;
  }).catch((error) => {
    loadError = error;
    console.error(error);
    throw error;
  });

  async function getCombatant(id) {
    await ready;
    if (loadError) throw loadError;
    const config = registry?.[id];
    if (!config) throw new Error(`未知战斗角色 id：${id}`);
    return config;
  }

  window.BattleData = Object.freeze({ ready, getCombatant });
})();
