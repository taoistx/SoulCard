import { createBattleStage } from "../battle-stage.js";

const $ = (selector) => document.querySelector(selector);
const api = "/__node_editor/battle_scenes";
const preview = $("#preview");
const sceneFilter = $("#sceneFilter");
const sceneSelect = $("#scenes");
const reactions = [["ignore", "不可攻击"], ["neutral", "受伤后保持中立"], ["retaliate", "受伤后转为敌对"]];
const interactions = [["none", "无"], ["npc", "NPC 对话"], ["world", "世界对话"]];
let bundle, registry, revision, saved, sceneId, unitId, stage, drag;
let revisionAvailable = false;
let saving = false;

function feedback(message, error = false) {
  $("#feedback").textContent = message;
  $("#feedback").classList.toggle("error", error);
}

function make(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, action, selected) {
  const node = make("button", text);
  node.type = "button";
  node.onclick = action;
  if (selected !== undefined) node.setAttribute("aria-pressed", String(selected));
  return node;
}

function scene() { return bundle.scenes.find((entry) => entry.id === sceneId); }
function units() { return scene()?.units ?? []; }
function unit() { return units().find((entry) => entry.id === unitId); }
function resolveUnit(entry) { return BattleSceneData.resolveUnit(entry, registry.models); }
function objectChoices() { return Object.values(registry.combatants).filter((config) => config.kind === "object"); }
function nameOf(entry) {
  return registry.models[entry.npcModelId]?.name || registry.combatants[entry.combatantId]?.displayName || entry.combatantId;
}

// 编辑时所有角色共用同一列表，只有预览和写回需要拆出战斗模块的 enemy。
function editScene(source) {
  if (!source.enemy) return source;
  const { enemy } = source;
  const first = { reaction: "retaliate", interaction: { kind: "none" }, ...enemy };
  if (enemy.startsHostile !== false) first.startsHostile = true;
  else delete first.startsHostile;
  return { ...source, enemy: undefined, units: [first, ...source.units] };
}

function isGroup(entry) { return Boolean(registry.combatants[entry.combatantId]?.group); }

function exportScene(draft) {
  const group = draft.units.find(isGroup);
  const primary = group || draft.units[0];
  if (!group && (!primary?.startsHostile || primary.npcModelId || primary.interaction?.kind !== "none")) return draft;
  const { startsHostile, reaction, interaction, ...enemy } = primary;
  if (!startsHostile) Object.assign(enemy, { startsHostile: false, reaction });
  if (interaction.kind !== "none") enemy.interaction = interaction;
  return { ...draft, enemy, units: draft.units.filter((entry) => entry !== primary) };
}

function labelForId(id, name) {
  return name && name !== id ? `${name} · ${id}` : id;
}

function dirty() {
  const modified = JSON.stringify(bundle) !== saved;
  $("#save").disabled = !revisionAvailable || saving || !modified;
  if (revisionAvailable) feedback(saving ? "正在保存" : modified ? "有未保存的修改" : "已保存");
}

function unique(prefix, entries) {
  let index = 1;
  while (entries.some((entry) => entry.id === `${prefix}${index}`)) index++;
  return `${prefix}${index}`;
}

function selectUnit(id) {
  unitId = id;
  renderControls();
  preview.querySelectorAll(".stage-label").forEach((label) => label.classList.toggle("selected", label.dataset.battleActor === id));
}

function bindInput(parent, label, value, onChange, options = {}) {
  const wrap = make("label", label);
  const input = make(options.choices ? "select" : "input");
  if (options.choices) {
    for (const [id, title] of options.choices) {
      const option = make("option", title);
      option.value = id;
      input.append(option);
    }
  } else Object.assign(input, { type: "text", ...options });
  input.value = value;
  input.addEventListener("change", () => onChange(input.value, input));
  wrap.append(input);
  parent.append(wrap);
  return input;
}

function addAutoId(parent, label, value, options) {
  const input = bindInput(parent, label, value, () => {}, { readOnly: true });
  parent.append(window.EditorAutoId.field(input.parentElement, { ...options, feedback }));
}

function setPosition(entry, point) {
  const { minX, maxX, minZ, maxZ } = BattleSceneData.positionBounds(registry.combatants[resolveUnit(entry).combatantId]?.group);
  entry.position = {
    x: Math.round(Math.max(minX, Math.min(maxX, point.x)) * 100) / 100,
    z: Math.round(Math.max(minZ, Math.min(maxZ, point.z)) * 100) / 100,
  };
  stage?.moveActor(entry.id, entry.position);
  for (const axis of ["x", "z"]) $("#position-" + axis).value = entry.position[axis];
  dirty();
}

function selectScene(id, clearFilter = false) {
  if (clearFilter) sceneFilter.value = "";
  sceneId = id;
  unitId = null;
  render();
}

function renderSceneList() {
  const query = sceneFilter.value.trim().toLowerCase();
  const matches = bundle.scenes.filter(({ name }) => name.toLowerCase().includes(query));
  $("#sceneCount").textContent = query ? `${matches.length} / ${bundle.scenes.length}` : bundle.scenes.length;
  sceneFilter.disabled = !bundle.scenes.length;
  sceneSelect.disabled = !matches.length;
  const options = matches.map(({ id, name }) => new Option(name || id, id));
  // Filtering must never silently switch the scene being edited.
  const currentVisible = matches.some(({ id }) => id === sceneId);
  if (!currentVisible) {
    const prompt = new Option(matches.length ? "请选择场景" : query ? "无匹配场景" : "暂无场景", "");
    prompt.disabled = prompt.hidden = true;
    options.unshift(prompt);
  }
  sceneSelect.replaceChildren(...options);
  sceneSelect.value = currentVisible ? sceneId : "";
  sceneSelect.title = sceneSelect.selectedOptions[0].text;
}

function renderControls() {
  const current = scene(), selected = unit();
  const entries = units();
  $("#units").replaceChildren(...entries.map((entry) => {
    const kind = registry.combatants[entry.combatantId]?.kind;
    const label = kind === "object" ? "物件" : entry.startsHostile ? "敌对" : "中立";
    const duplicate = kind !== "object" && entries.some((other) => other !== entry && nameOf(other) === nameOf(entry));
    return button(`${nameOf(entry)} · ${label}${duplicate ? " · " + entry.id : ""}`, () => selectUnit(entry.id), entry === selected);
  }));
  $("#addScene").disabled = false;
  $("#addUnit").disabled = !current;
  $("#addObject").disabled = !current || !objectChoices().length;
  const inspector = $("#inspector");
  inspector.replaceChildren();
  if (!current) return;
  const properties = make("div");
  properties.className = "properties";
  inspector.append(make("h2", "场景属性"), properties);
  const attachedToMap = window.WORLD_MAP_BUNDLE?.map.nodes.some((node) => node.battleSceneId === current.id);
  const attachedToEvents = Object.values(window.WORLD_EVENT_SET_BUNDLE?.eventSets || {}).some((set) =>
    set.entries.some((entry) => entry.kind === "scene" && entry.battleSceneId === current.id));
  const references = [attachedToMap && "地图节点", attachedToEvents && "事件集"].filter(Boolean).join("和");
  addAutoId(properties, "场景 ID", current.id, {
    getName: () => sceneName.value, getUsedIds: () => bundle.scenes.map(({ id }) => id),
    blockReason: () => references ? `${references}仍在引用此场景，无法修改 ID` : "",
    applyId: (id) => { sceneId = current.id = id; renderSceneList(); renderControls(); dirty(); },
  });
  const sceneName = bindInput(properties, "名称", current.name, (value) => {
    current.name = value.trim();
    sceneFilter.value = "";
    renderSceneList();
    dirty();
  });
  const removeScene = button("删除场景", () => {
    bundle.scenes = bundle.scenes.filter((entry) => entry !== current);
    selectScene(bundle.scenes[0]?.id, true);
  });
  removeScene.disabled = Boolean(references);
  properties.append(removeScene);
  if (references) properties.append(make("small", `${references}仍在引用此场景。`));
  if (!selected) return;
  const resolved = resolveUnit(selected);
  const config = registry.combatants[resolved.combatantId];
  const object = config?.kind === "object" ? config : null;
  const model = registry.models[selected.npcModelId];
  const canFight = config?.combatEnabled && (!model || model.skillIds.length > 0);
  const fields = make("div");
  fields.className = "properties";
  inspector.append(make("h2", object ? "物件属性" : "单位属性"), fields);
  addAutoId(fields, "单位 ID", selected.id, {
    getName: () => nameOf(selected) || "", getUsedIds: () => ["player", ...units().map(({ id }) => id)],
    format: (id) => id.startsWith("groundItem") ? `unit_${id}` : id,
    applyId: (id) => { unitId = selected.id = id; render(); },
  });
  if (!object && !config?.group && !selected.startsHostile) {
    const available = Object.entries(registry.models).filter(([id]) =>
      !current.units.some((entry) => entry !== selected && entry.npcModelId === id));
    bindInput(fields, "NPC 数据模型", selected.npcModelId || "", (id) => {
      if (id) {
        selected.npcModelId = id;
        delete selected.combatantId;
        delete selected.maxHp;
        delete selected.interaction;
        if (selected.reaction === "retaliate" && !registry.models[id].skillIds.length) selected.reaction = "neutral";
      } else {
        delete selected.npcModelId;
        selected.combatantId = resolved.combatantId;
        selected.maxHp = resolved.maxHp;
        selected.interaction = resolved.interaction;
      }
      render();
    }, { choices: [["", "不引用"], ...available.map(([id, config]) => [id, labelForId(id, config.name)])] });
  }
  if (object) {
    bindInput(fields, "物件类型", selected.combatantId, (id) => {
      selected.combatantId = id;
      render();
    }, { choices: objectChoices().map((config) => [config.id, config.displayName]) });
    fields.append(make("small", `${object.maxHp} HP · 中立`));
    const traits = [object.hard && "强韧", object.invulnerable && "无敌", object.explosionWeakness && "爆炸弱点", object.unstable && "不稳定"].filter(Boolean);
    if (traits.length) fields.append(make("small", traits.join(" · ")));
    if (object.selfHealing) fields.append(make("small", "自愈 · 长休后恢复至满生命值"));
    if (object.fireBurstDamage) fields.append(make("small", `受到火伤时对全场造成 ${object.fireBurstDamage} 点爆炸伤害`));
    if (object.carveOnViolenceHit) fields.append(make("small", "受到暴力卡的非致命伤害时触发采集"));
    if (object.inspirationOnDestroy) fields.append(make("small", "击破时获得灵感，可从三张卡牌中选一张"));
    const spawn = object.dailySpawn;
    if (spawn) fields.append(make("small", `第 ${spawn.fromDay} 天起每日生成 1 个${spawn.name}`));
  } else if (model) {
    fields.append(make("small", `初始 HP ${model.maxHp}/${model.maxHp}。游戏中使用 NPC 的当前 HP、技能和临时卡牌，出场节点由世界状态决定。`));
    for (const skill of model.skills || []) fields.append(make("small", `${skill.name} · ${skill.windup} 刻`));
  } else {
    const hasOtherGroup = entries.some((entry) => entry !== selected && isGroup(entry));
    const choices = Object.values(registry.combatants).filter((entry) =>
      entry.kind !== "object" && !(hasOtherGroup && entry.group));
    bindInput(fields, "角色", selected.combatantId, (id) => {
      const next = registry.combatants[id];
      selected.combatantId = id;
      if (!next.combatEnabled) {
        delete selected.startsHostile;
        if (selected.reaction === "retaliate") selected.reaction = "ignore";
      }
      if (next.group && !config.group) {
        selected.position = { x: 0, z: -4.25 };
        delete selected.maxHp;
      }
      render();
    }, { choices: choices.map((config) => [config.id, config.displayName]) });
  }
  if (!object) {
    const stance = bindInput(fields, "初始立场", selected.startsHostile ? "hostile" : "neutral", (value) => {
      if (value === "hostile") {
        selected.startsHostile = true;
        selected.reaction = "retaliate";
      } else delete selected.startsHostile;
      renderControls();
      dirty();
    }, { choices: [["neutral", "中立"], ["hostile", "敌对"]] });
    stance.disabled = !canFight || Boolean(model);
    if (model) fields.append(make("small", "NPC 的立场由剧情控制。"));
    else if (!canFight) fields.append(make("small", "该角色没有战斗技能，只能设为中立。"));
    if (config.group) fields.append(make("small", `每个场景可放一组，生命值由 ${config.group.unitCount} 个成员决定。`));
  }
  const coordinates = make("div");
  coordinates.className = "unit-coords";
  fields.append(coordinates);
  const bounds = BattleSceneData.positionBounds(registry.combatants[resolved.combatantId]?.group);
  for (const axis of ["x", "z"]) {
    const input = bindInput(coordinates, axis.toUpperCase(), selected.position[axis], (value, control) => {
      if (value === "" || !Number.isFinite(Number(value))) { control.value = selected.position[axis]; return; }
      setPosition(selected, { ...selected.position, [axis]: Number(value) });
    }, { type: "number", step: ".01", min: bounds[axis === "x" ? "minX" : "minZ"], max: bounds[axis === "x" ? "maxX" : "maxZ"] });
    input.id = "position-" + axis;
  }
  if (!selected.startsHostile && !object) {
    bindInput(fields, "受击反应", selected.reaction, (reaction) => { selected.reaction = reaction; renderControls(); dirty(); }, {
      choices: canFight ? reactions : reactions.filter(([id]) => id !== "retaliate"),
    });
  }
  if (!object && !model && !config.group) {
    const hp = bindInput(fields, "最大 HP", selected.maxHp ?? "", (value) => {
      if (value === "") delete selected.maxHp;
      else selected.maxHp = Number(value);
      dirty();
    }, { type: "number", step: "1", min: "1" });
    hp.placeholder = String(config?.stats?.maxHp ?? "填写 HP");
  }
  if (!object) {
    bindInput(fields, "点击交互", resolved.interaction.kind, (kind) => {
      if (kind === "npc" && model) delete selected.interaction;
      else selected.interaction = kind === "none" ? { kind } : { kind, dialogueId: Object.keys(registry[kind])[0] || "" };
      renderControls(); dirty();
    }, { choices: interactions });
    const { kind, dialogueId } = resolved.interaction;
    if (kind !== "none") bindInput(fields, "对话树", dialogueId, (id) => { selected.interaction = { kind, dialogueId: id }; dirty(); }, {
      choices: Object.entries(registry[kind]).map(([id, config]) => [id, labelForId(id, config.name || config.title)]),
    });
  }
  fields.append(button("移除单位", () => {
    current.units = current.units.filter((entry) => entry !== selected);
    unitId = null;
    render();
  }));
}

async function renderPreview() {
  const host = make("div");
  host.className = "stage";
  stage?.dispose();
  stage = null;
  preview.replaceChildren(host);
  if (!scene()) return;
  const current = exportScene(scene());
  const enemy = current.enemy && registry.combatants[current.enemy.combatantId];
  const group = enemy?.group;
  const formation = group && window.GroupCombat.createEnemyGroup(
    group.unitCount, group.unitHp, group.damagePerUnit, group.encircleDamagePerUnit
  );
  try {
    const next = await createBattleStage(host, enemy, formation, current.units.map((entry) => ({ ...resolveUnit(entry), hp: 1 })), {
      authored: true, actorId: current.enemy?.id, position: current.enemy?.position,
    });
    if (host.parentNode !== preview) { next.dispose(); return; }
    stage = next;
    const labels = units().map((entry) => {
      const label = make("span", nameOf(entry));
      label.className = "stage-label";
      label.dataset.battleActor = entry.id;
      label.classList.toggle("selected", entry.id === unitId);
      host.append(label);
      return label;
    });
    stage.setLabels(labels);
  } catch (error) {
    if (host.parentNode === preview) feedback(`3D 预览无法启动：${error.message}`, true);
  }
}

function render() { renderSceneList(); renderControls(); dirty(); void renderPreview(); }

function nextRolePosition() {
  const entries = units();
  for (const z of [-4.25, -6.25, -2.25, -8.25]) {
    for (const x of [1, -1, 3, -3]) {
      if (entries.every(({ position }) => Math.hypot(x - position.x, z - position.z) >= 1.5)) return { x, z };
    }
  }
  return { x: 0, z: -4.25 };
}

function addRole() {
  const config = Object.values(registry.combatants).find((entry) => !entry.group && entry.combatEnabled);
  const entry = { id: unique("unit", units()), combatantId: config.id, position: nextRolePosition(),
    reaction: "ignore", interaction: { kind: "none" } };
  scene().units.push(entry);
  unitId = entry.id;
  render();
}

sceneFilter.oninput = renderSceneList;
sceneSelect.onchange = () => selectScene(sceneSelect.value);
$("#addScene").onclick = () => {
  const entry = { id: unique("scene", bundle.scenes), name: "新战斗场景", units: [] };
  bundle.scenes.push(entry);
  selectScene(entry.id, true);
};
$("#addUnit").onclick = addRole;
$("#addObject").onclick = () => {
  const config = objectChoices()[0];
  const entry = { id: unique("object", units()), combatantId: config.id, position: { x: 0, z: -4.25 } };
  scene().units.push(entry);
  unitId = entry.id;
  render();
};
$("#save").onclick = async () => {
  const data = { ...bundle, scenes: bundle.scenes.map(exportScene) };
  const errors = BattleSceneData.validate(data, registry);
  if (errors.length) { feedback(errors.join("；"), true); return; }
  const payload = JSON.stringify({ bundle: data, revision });
  const snapshot = JSON.stringify(bundle);
  saving = true;
  dirty();
  try {
    const response = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    revision = result.revision;
    saved = snapshot;
    saving = false;
    dirty();
  } catch (error) {
    saving = false;
    dirty();
    feedback(`保存失败：${error.message}`, true);
  }
};

preview.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || drag) return;
  const id = stage?.pickActor(event.clientX, event.clientY);
  const point = stage?.groundPoint(event.clientX, event.clientY);
  if (!id || !point) return;
  selectUnit(id);
  const entry = unit();
  if (!entry) return;
  drag = { id: event.pointerId, entry, x: entry.position.x - point.x, z: entry.position.z - point.z };
  preview.setPointerCapture(event.pointerId);
  preview.classList.add("dragging");
});
preview.addEventListener("pointermove", (event) => {
  if (drag?.id !== event.pointerId) return;
  const point = stage?.groundPoint(event.clientX, event.clientY);
  if (point) setPosition(drag.entry, { x: point.x + drag.x, z: point.z + drag.z });
});
preview.addEventListener("lostpointercapture", () => { drag = null; preview.classList.remove("dragging"); });
window.addEventListener("beforeunload", (event) => {
  if (bundle && JSON.stringify(bundle) !== saved) { event.preventDefault(); event.returnValue = ""; }
});

try {
  const [combatants, npc, world, models] = await Promise.all([BattleData.ready, NpcDialogueData.ready, WorldDialogueData.ready, NpcModels.ready]);
  registry = { combatants, npc, world, models };
  const response = await fetch(api, { cache: "no-store" });
  if (response.ok) {
    ({ bundle, revision } = await response.json());
    revisionAvailable = true;
  } else {
    bundle = await BattleSceneData.load();
    feedback("预览模式 · 用启动战斗场景编辑器.cmd 打开可保存", true);
  }
  bundle.scenes = bundle.scenes.map(editScene);
  sceneId = bundle.scenes[0]?.id;
  saved = JSON.stringify(bundle);
  render();
} catch (error) { feedback(`载入失败：${error.message}`, true); }
