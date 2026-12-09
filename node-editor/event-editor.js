"use strict";

const $ = (selector) => document.querySelector(selector);
const h = (tag, className, text) => { const element = document.createElement(tag); if (className) element.className = className; if (text !== undefined) element.textContent = text; return element; };
const clone = (value) => JSON.parse(JSON.stringify(value));
const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;
let DIALOGUES = {};
const KIND_NAMES = { scene: "战斗场景", dialogue: "世界对话", npc: "NPC 对话", battle: "战斗" };
const els = {
  app: $("#eventEditorApp"), setList: $("#eventSetList"), entryList: $("#eventEntryList"), setTitle: $("#setTitle"), inspector: $("#inspector"), inspectorKind: $("#inspectorKind"),
  selectionStatus: $("#selectionStatus"), feedback: $("#feedback"), dirty: $("#dirtyState"), create: $("#newSetButton"), duplicate: $("#duplicateSetButton"), remove: $("#deleteSetButton"),
  undo: $("#undoButton"), redo: $("#redoButton"), validate: $("#validateButton"), save: $("#saveButton"), addScene: $("#addSceneButton"), addDialogue: $("#addDialogueButton"), addNpc: $("#addNpcButton"), addBattle: $("#addBattleButton"),
};

let bundle = null;
let currentSetId = null;
let selectedEntryIndex = null;
let npcIds = [];
let enemyIds = [];
let combatants = {};
let battleScenes = [];
let battleSceneLoadError = null;
let history = [];
let historyIndex = -1;
let cleanSnapshot = "";
let feedbackTimer = null;

function snapshot() { return JSON.stringify(bundle); }
function currentSet() { return bundle.eventSets[currentSetId]; }
function currentEntry() { return Number.isInteger(selectedEntryIndex) ? currentSet()?.entries?.[selectedEntryIndex] || null : null; }
function mapReferences(setId) { return (window.WORLD_MAP_BUNDLE?.map?.nodes || []).filter((node) => node.eventSetId === setId).map((node) => node.id); }
function showFeedback(message, isError = false) { clearTimeout(feedbackTimer); els.feedback.textContent = message; els.feedback.classList.toggle("error", isError); feedbackTimer = setTimeout(() => { els.feedback.textContent = ""; els.feedback.classList.remove("error"); }, 4200); }
function persistDraft() {
  const current = snapshot();
  if (current === cleanSnapshot) sessionStorage.removeItem("event-set-editor-draft");
  else sessionStorage.setItem("event-set-editor-draft", current);
}
function updateHistoryUi() { els.undo.disabled = historyIndex <= 0; els.redo.disabled = historyIndex < 0 || historyIndex >= history.length - 1; const clean = snapshot() === cleanSnapshot; els.dirty.textContent = clean ? "已保存" : "未保存"; els.dirty.classList.toggle("saved", clean); }
function resetHistory(savedBundle) { history = [snapshot()]; historyIndex = 0; cleanSnapshot = JSON.stringify(savedBundle); persistDraft(); updateHistoryUi(); }
function recordHistory() { const next = snapshot(); if (next === history[historyIndex]) return; history = history.slice(0, historyIndex + 1); history.push(next); if (history.length > 100) history.shift(); else historyIndex++; persistDraft(); updateHistoryUi(); }
function mutate(change, render = true) { change(); recordHistory(); if (render) renderAll(); }
function restoreHistory(index) { if (index < 0 || index >= history.length) return; historyIndex = index; bundle = JSON.parse(history[index]); if (!bundle.eventSets[currentSetId]) currentSetId = Object.keys(bundle.eventSets)[0]; if (!currentEntry()) selectedEntryIndex = null; persistDraft(); renderAll(); updateHistoryUi(); }

function uniqueId(base, used) { let root = String(base || "event").replace(/[^A-Za-z0-9_-]/g, "") || "event"; if (!/^[A-Za-z]/.test(root)) root = `event${root}`; let id = root, n = 2; while (used.includes(id)) id = `${root}${n++}`; return id; }
function makeInput(label, value, onChange, options = {}) { const wrapper = h("label", options.wide ? "wide" : "", label); const input = document.createElement(options.multiline ? "textarea" : "input"); if (options.multiline) input.rows = options.rows || 4; else input.type = options.type || "text"; input.value = value ?? ""; input.addEventListener("change", () => onChange(options.type === "number" ? Number(input.value) : input.value)); wrapper.appendChild(input); return wrapper; }
function makeSelect(label, value, choices, onChange, options = {}) { const wrapper = h("label", options.wide ? "wide" : "", label); const select = document.createElement("select"); choices.forEach(([id, name]) => { const option = h("option", "", name); option.value = id; option.selected = id === value; select.appendChild(option); }); select.addEventListener("change", () => onChange(select.value)); wrapper.appendChild(select); return wrapper; }
function conditionEditor(value, onChange) { const card = h("div", "card"); card.appendChild(h("p", "subtle", "可选。留空表示该元素始终进入权重池。")); const area = document.createElement("textarea"); area.rows = 7; area.value = value ? JSON.stringify(value, null, 2) : ""; area.placeholder = '{ "mode": "all", "clauses": [] }'; area.addEventListener("change", () => { if (!area.value.trim()) return onChange(null); try { onChange(JSON.parse(area.value)); } catch { showFeedback("条件 JSON 格式无效", true); area.value = value ? JSON.stringify(value, null, 2) : ""; } }); card.appendChild(area); return card; }

function setRenameBlock() {
  const references = mapReferences(currentSetId);
  return references.length ? `事件集正被节点引用，不能改 ID：${references.join("、")}` : "";
}

function renameSet(nextId) {
  if (nextId === currentSetId) return;
  if (!ID_PATTERN.test(nextId) || bundle.eventSets[nextId]) return showFeedback("事件集 ID 无效或重复", true);
  const blocked = setRenameBlock();
  if (blocked) return showFeedback(blocked, true);
  mutate(() => { const entries = Object.entries(bundle.eventSets).map(([id, set]) => [id === currentSetId ? nextId : id, set]); bundle.eventSets = Object.fromEntries(entries); currentSetId = nextId; });
}

function renderSetList() {
  els.setList.replaceChildren();
  Object.entries(bundle.eventSets).forEach(([id, set]) => {
    const button = h("button", id === currentSetId ? "active" : ""); button.type = "button";
    const name = h("span", "event-set-name", set.name);
    name.title = set.name;
    button.append(name, h("small", "", `${set.entries.length} 项`));
    button.addEventListener("click", () => { currentSetId = id; selectedEntryIndex = null; renderAll(); }); els.setList.appendChild(button);
  });
}

function renderEntries() {
  els.entryList.replaceChildren();
  const set = currentSet();
  els.setTitle.textContent = set?.name || "—";
  const eligibleTotal = (set?.entries || []).reduce((sum, entry) => sum + Math.max(0, Number(entry.weight) || 0), 0);
  (set?.entries || []).forEach((entry, index) => {
    const percent = eligibleTotal > 0 ? entry.weight / eligibleTotal * 100 : 0;
    const card = h("button", `event-entry-card${selectedEntryIndex === index ? " active" : ""}`); card.type = "button";
    const heading = h("span", "event-entry-heading");
    const kind = KIND_NAMES[entry.kind] || entry.kind;
    heading.append(h("strong", "", entry.id), h("small", "", entry.kind === "scene" && entry.battleSceneId ? `${kind} · ${entry.battleSceneId}` : kind));
    const chance = h("span", "event-entry-chance", `${percent.toFixed(percent === 100 ? 0 : 1)}%`);
    const bar = h("i", "event-weight-bar"); bar.style.width = `${percent}%`;
    card.append(heading, chance, bar); card.addEventListener("click", () => { selectedEntryIndex = index; renderAll(); }); els.entryList.appendChild(card);
  });
  if (!set?.entries?.length) els.entryList.appendChild(h("p", "graph-empty", "添加一个事件元素开始配置。"));
}

function renderSetInspector() {
  const set = currentSet(); if (!set) return;
  const title = h("h3", "", set.name);
  els.inspectorKind.textContent = "事件集"; els.inspector.appendChild(title);
  const fields = h("div", "field-grid");
  const name = makeInput("显示名称", set.name, (value) => {
    mutate(() => { set.name = value; }, false);
    title.textContent = value;
    renderSetList();
    renderEntries();
  });
  name.classList.add("auto-id-name");
  fields.append(window.EditorAutoId.field(makeInput("稳定 ID", currentSetId, renameSet), {
    getName: () => name.querySelector("input").value,
    getUsedIds: () => Object.keys(bundle.eventSets),
    applyId: renameSet, feedback: showFeedback, blockReason: setRenameBlock,
  }), name);
  els.inspector.appendChild(fields);
  const references = mapReferences(currentSetId);
  els.inspector.appendChild(h("p", "subtle", references.length ? `地图引用：${references.join("、")}` : "当前没有地图节点引用，可安全改名或删除。"));
}

function makeEntry(kind, id, weight = 1, when) {
  const entry = { id, kind, weight };
  if (when) entry.when = when;
  if (kind === "scene") entry.battleSceneId = "";
  if (kind === "dialogue") entry.dialogueId = Object.keys(DIALOGUES)[0];
  if (kind === "npc") entry.npcId = npcIds[0] || "";
  if (kind === "battle") entry.enemyId = enemyIds[0] || "dungling";
  return entry;
}

function entryName(entry) {
  switch (entry.kind) {
    case "scene": return battleScenes.find(({ id }) => id === entry.battleSceneId)?.name || KIND_NAMES.scene;
    case "dialogue": return DIALOGUES[entry.dialogueId] || KIND_NAMES.dialogue;
    case "npc": return (npcIds.includes(entry.npcId) && window.NpcDialogueData.get(entry.npcId).name) || KIND_NAMES.npc;
    case "battle": return combatants[entry.enemyId]?.displayName || entry.enemyId || KIND_NAMES.battle;
    default: return "";
  }
}

function cardRewardPoolEditor(entry) {
  const card = h("div", "card wide");
  card.append(h("strong", "", "胜利奖励卡池（可选）"));
  card.append(h("p", "subtle", "留空时沿用原结算。配置至少 3 张不同的牌，胜利后随机展示其中 3 张，可选一张或跳过。"));
  const pool = Array.isArray(entry.cardRewardPool) ? entry.cardRewardPool : [];

  function updatePool(next) {
    mutate(() => {
      if (next.length) entry.cardRewardPool = next;
      else delete entry.cardRewardPool;
    });
  }

  if (Object.hasOwn(entry, "cardRewardPool")) {
    const actions = h("div", "row-actions");
    pool.forEach((id, index) => {
      const name = typeof id === "string" && Object.hasOwn(CARD_LIBRARY, id) ? CARD_LIBRARY[id].name : String(id);
      const remove = h("button", "", `${name} ×`);
      remove.type = "button";
      remove.setAttribute("aria-label", `移除奖励牌 ${name}`);
      remove.addEventListener("click", () => updatePool(pool.filter((_, position) => position !== index)));
      actions.appendChild(remove);
    });
    const clear = h("button", "", "清空卡池");
    clear.type = "button";
    clear.addEventListener("click", () => updatePool([]));
    actions.appendChild(clear);
    card.appendChild(actions);
  }

  const choices = Object.entries(CARD_LIBRARY).filter(([id]) => !pool.includes(id))
    .map(([id, template]) => [id, `${template.name} · ${id}`]);
  const picker = makeSelect("添加奖励牌", "", [["", "请选择卡牌"], ...choices], (id) => {
    if (id) updatePool([...pool, id]);
  });
  card.appendChild(picker);
  return card;
}

function renderEntryInspector() {
  const entry = currentEntry(); if (!entry) return renderSetInspector();
  els.inspectorKind.textContent = "事件元素"; els.inspector.appendChild(h("h3", "", entry.id));
  const fields = h("div", "field-grid");
  const renameEntry = (value) => mutate(() => {
    if (!ID_PATTERN.test(value) || currentSet().entries.some((item) => item !== entry && item.id === value)) return showFeedback("元素 ID 无效或重复", true);
    entry.id = value;
  });
  fields.append(window.EditorAutoId.field(makeInput("元素 ID", entry.id, renameEntry), {
    getName: () => entryName(entry), getUsedIds: () => currentSet().entries.map(({ id }) => id),
    applyId: renameEntry, feedback: showFeedback,
  }), makeInput("权重", entry.weight, (value) => mutate(() => { entry.weight = Math.max(1, value || 1); }), { type: "number" }));
  fields.appendChild(makeSelect("类型", entry.kind, Object.entries(KIND_NAMES), (value) => mutate(() => {
    currentSet().entries[selectedEntryIndex] = makeEntry(value, entry.id, entry.weight, entry.when);
  }), { wide: true }));
  if (entry.kind === "scene") {
    const sceneChoices = [["", "请选择已保存的场景"], ...battleScenes.map(({ id, name }) => [id, `${name} · ${id}`])];
    if (entry.battleSceneId && !battleScenes.some(({ id }) => id === entry.battleSceneId)) sceneChoices.push([entry.battleSceneId, `未找到 · ${entry.battleSceneId}`]);
    fields.appendChild(makeSelect("场景 ID", entry.battleSceneId, sceneChoices, (value) => mutate(() => { entry.battleSceneId = value; }), { wide: true }));
    if (battleSceneLoadError) fields.appendChild(h("p", "error wide", battleSceneLoadError));
  }
  if (entry.kind === "dialogue") {
    const link = h("a", "", "在对话编辑器中打开");
    const file = window.WorldDialogueData.getManifest().dialogues[entry.dialogueId];
    let folder = "world-dialogues";
    if (file?.startsWith("../npc-dialogues/")) folder = "npc-dialogues";
    if (file?.startsWith("runtime/")) folder = "world-dialogues/runtime";
    link.href = `../npc-editor/index.html?kind=world&id=${encodeURIComponent(entry.dialogueId)}&projectFolder=${encodeURIComponent(folder)}`;
    fields.appendChild(link);
    fields.appendChild(makeSelect("世界对话", entry.dialogueId, Object.entries(DIALOGUES).map(([id, name]) => [id, `${name} · ${id}`]), (value) => mutate(() => { entry.dialogueId = value; }), { wide: true }));
  }
  if (entry.kind === "npc") {
    const npcChoices = npcIds.map((id) => [id, `${window.NpcDialogueData.get(id).name} · ${id}`]);
    if (!entry.npcId) npcChoices.unshift(["", "请选择 NPC 对话"]);
    else if (!npcIds.includes(entry.npcId)) npcChoices.unshift([entry.npcId, `未找到 · ${entry.npcId}`]);
    fields.appendChild(makeSelect("NPC 对话", entry.npcId || "", npcChoices, (value) => mutate(() => { entry.npcId = value; }), { wide: true }));
  }
  if (entry.kind === "battle") {
    fields.appendChild(makeSelect("敌人", entry.enemyId, enemyIds.map((id) => [id, id]), (value) => mutate(() => { entry.enemyId = value; })));
    fields.appendChild(makeInput("战斗来源 ID（可选）", entry.battleSourceId || "", (value) => mutate(() => { if (value) entry.battleSourceId = value; else delete entry.battleSourceId; })));
    fields.appendChild(cardRewardPoolEditor(entry));
  }
  els.inspector.appendChild(fields);
  els.inspector.appendChild(h("h4", "", "进入权重池的条件 when"));
  els.inspector.appendChild(conditionEditor(entry.when, (value) => mutate(() => { if (value) entry.when = value; else delete entry.when; })));
  const actions = h("div", "row-actions");
  const back = h("button", "", "返回事件集"); back.type = "button"; back.addEventListener("click", () => { selectedEntryIndex = null; renderAll(); });
  const remove = h("button", "danger", "删除元素"); remove.type = "button"; remove.addEventListener("click", () => mutate(() => { currentSet().entries.splice(selectedEntryIndex, 1); selectedEntryIndex = null; }));
  actions.append(back, remove); els.inspector.appendChild(actions);
}

function renderAll() {
  renderSetList(); renderEntries(); els.inspector.replaceChildren(); if (selectedEntryIndex === null) renderSetInspector(); else renderEntryInspector();
  els.selectionStatus.textContent = currentEntry() ? `${currentSetId} / ${currentEntry().id}` : currentSetId || "事件集";
  els.remove.disabled = !currentSetId; els.duplicate.disabled = !currentSetId; updateHistoryUi();
}

function addSet() { const id = uniqueId("eventSet", Object.keys(bundle.eventSets)); mutate(() => { bundle.eventSets[id] = { name: "新事件集", entries: [{ id: "dialogue", kind: "dialogue", dialogueId: "start", weight: 1 }] }; currentSetId = id; selectedEntryIndex = null; }); }
function duplicateSet() { if (!currentSet()) return; const id = uniqueId(`${currentSetId}Copy`, Object.keys(bundle.eventSets)); mutate(() => { bundle.eventSets[id] = clone(currentSet()); bundle.eventSets[id].name += " 副本"; currentSetId = id; selectedEntryIndex = null; }); }
function deleteSet() { const references = mapReferences(currentSetId); if (references.length) return showFeedback(`无法删除；节点仍在引用：${references.join("、")}`, true); if (Object.keys(bundle.eventSets).length === 1) return showFeedback("至少保留一个事件集", true); mutate(() => { delete bundle.eventSets[currentSetId]; currentSetId = Object.keys(bundle.eventSets)[0]; selectedEntryIndex = null; }); }
function addEntry(kind) {
  const entries = currentSet().entries;
  const id = uniqueId(kind, entries.map((entry) => entry.id));
  mutate(() => { entries.push(makeEntry(kind, id)); selectedEntryIndex = entries.length - 1; });
}

function validationResult() {
  const errors = [], warnings = [];
  Object.entries(bundle.eventSets).forEach(([setId, set]) => {
    if (!ID_PATTERN.test(setId)) errors.push(`事件集 ID 无效：${setId}`);
    if (!set.name?.trim()) errors.push(`事件集 ${setId} 缺少显示名`);
    if (!set.entries?.length) errors.push(`事件集 ${setId} 没有元素`);
    const ids = new Set();
    (set.entries || []).forEach((entry, index) => {
      const path = `${setId}.entries[${index}]`;
      if (!ID_PATTERN.test(entry.id || "")) errors.push(`${path}.id 无效`);
      if (ids.has(entry.id)) errors.push(`${path}.id 重复`); ids.add(entry.id);
      if (!Object.hasOwn(KIND_NAMES, entry.kind)) errors.push(`${path}.kind 无效`);
      if (!Number.isFinite(entry.weight) || entry.weight <= 0) errors.push(`${path}.weight 必须大于 0`);
      if (entry.kind === "npc" && !npcIds.includes(entry.npcId)) errors.push(`${path} · ${entry.npcId ? `未知 NPC 对话 ${entry.npcId}` : "请选择 NPC 对话"}`);
      if (entry.kind === "dialogue" && !Object.hasOwn(DIALOGUES, entry.dialogueId)) errors.push(`${path} 引用了未知世界对话：${entry.dialogueId}`);
      if (entry.kind === "battle" && !enemyIds.includes(entry.enemyId)) errors.push(`${path} 引用了未知敌人：${entry.enemyId}`);
      if (Object.hasOwn(entry, "cardRewardPool")) {
        const pool = entry.cardRewardPool;
        if (entry.kind !== "battle") errors.push(`${path}.cardRewardPool 仅适用于战斗条目`);
        else if (!Array.isArray(pool) || pool.length < 3 || new Set(pool).size !== pool.length ||
          pool.some((id) => typeof id !== "string" || !Object.hasOwn(CARD_LIBRARY, id))) {
          errors.push(`${path} 的胜利奖励卡池必须包含至少 3 张不同的有效卡牌`);
        }
      }
      if (entry.kind === "scene" && !battleScenes.some(({ id }) => id === entry.battleSceneId)) errors.push(`${path} · ${battleSceneLoadError || (entry.battleSceneId ? `未知战斗场景 ${entry.battleSceneId}` : "请选择战斗场景")}`);
      if (entry.when && (!["all", "any"].includes(entry.when.mode) || !Array.isArray(entry.when.clauses))) errors.push(`${path}.when 格式无效`);
    });
    if (!mapReferences(setId).length) warnings.push(`事件集 ${setId} 尚未被地图引用`);
  });
  (window.WORLD_MAP_BUNDLE?.map?.nodes || []).forEach((node) => { if (!bundle.eventSets[node.eventSetId]) errors.push(`地图节点 ${node.id} 引用了不存在的事件集 ${node.eventSetId}`); });
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}
function showValidation() { const result = validationResult(); const card = h("section", "card"); card.appendChild(h("h4", "", `检查：${result.errors.length} 错误，${result.warnings.length} 警告`)); const list = h("ul", "validation-list"); result.errors.forEach((message) => list.appendChild(h("li", "error", `错误：${message}`))); result.warnings.forEach((message) => list.appendChild(h("li", "warning", `警告：${message}`))); if (!result.errors.length && !result.warnings.length) list.appendChild(h("li", "", "配置完整，可以保存。")); card.appendChild(list); els.inspector.prepend(card); showFeedback(result.errors.length ? "存在阻止保存的错误" : result.warnings.length ? "结构通过，但有警告" : "检查通过", Boolean(result.errors.length)); return result; }

async function save() {
  if (els.save.disabled) return;
  selectedEntryIndex = null; renderAll(); const result = showValidation(); if (result.errors.length) return;
  const savedSnapshot = snapshot();
  const source = `"use strict";\n\n// 由事件集编辑器导出。事件集可被任意数量的地图节点复用。\nwindow.WORLD_EVENT_SET_BUNDLE = ${JSON.stringify(bundle, null, 2)};\n`;
  els.save.disabled = true;
  try {
    const response = await fetch("/__node_editor/save_world_events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source }) });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `HTTP ${response.status}`);
    cleanSnapshot = savedSnapshot;
    persistDraft(); updateHistoryUi();
    showFeedback(snapshot() === cleanSnapshot ? "已保存 world-events.js" : "保存完成，之后的改动仍未保存");
  }
  catch (error) { showFeedback(`保存失败：${error.message}`, true); }
  finally { els.save.disabled = false; }
}

async function refreshBattleScenes() {
  try {
    battleScenes = (await window.BattleSceneData.load()).scenes;
    battleSceneLoadError = null;
  } catch (error) {
    battleSceneLoadError = error.message;
  }
  if (bundle && currentEntry()?.kind === "scene") renderAll();
}

async function initialize() {
  try {
    const [loadedCombatants] = await Promise.all([
      window.BattleData.ready.catch(() => null), window.WorldDialogueData.ready, window.NpcDialogueData.ready, refreshBattleScenes(),
    ]);
    DIALOGUES = Object.fromEntries(Object.values(window.WorldDialogueData.getAll()).map((dialogue) => [dialogue.id, dialogue.name]));
    const npc = window.NpcDialogueData.getManifest();
    npcIds = Object.keys(npc.dialogues || {});
    if (loadedCombatants) {
      combatants = loadedCombatants;
      enemyIds = Object.keys(combatants).filter((id) => combatants[id].kind !== "object");
    } else {
      const battle = await fetch("../battle-data/manifest.json", { cache: "no-store" }).then((r) => r.json());
      enemyIds = Object.keys(battle.combatants || {});
    }
    const savedBundle = window.WORLD_EVENT_SET_BUNDLE;
    const draft = sessionStorage.getItem("event-set-editor-draft"); let source = savedBundle;
    if (draft) { try { const parsed = JSON.parse(draft); if (parsed?.schemaVersion === 1) source = parsed; } catch {} }
    bundle = clone(source); currentSetId = Object.keys(bundle.eventSets)[0]; resetHistory(savedBundle); renderAll(); els.app.classList.remove("is-loading");
  } catch (error) { els.dirty.textContent = "载入失败"; showFeedback(error.message, true); console.error(error); }
}

els.create.addEventListener("click", addSet); els.duplicate.addEventListener("click", duplicateSet); els.remove.addEventListener("click", deleteSet);
els.addScene.addEventListener("click", () => addEntry("scene")); els.addDialogue.addEventListener("click", () => addEntry("dialogue")); els.addBattle.addEventListener("click", () => addEntry("battle"));
els.addNpc.addEventListener("click", () => addEntry("npc"));
els.undo.addEventListener("click", () => restoreHistory(historyIndex - 1)); els.redo.addEventListener("click", () => restoreHistory(historyIndex + 1)); els.validate.addEventListener("click", () => { renderAll(); showValidation(); }); els.save.addEventListener("click", save);
document.addEventListener("keydown", (event) => { if (event.ctrlKey && event.key.toLowerCase() === "z") { event.preventDefault(); restoreHistory(historyIndex - 1); } if (event.ctrlKey && event.key.toLowerCase() === "y") { event.preventDefault(); restoreHistory(historyIndex + 1); } });
window.addEventListener("beforeunload", (event) => { if (snapshot() !== cleanSnapshot) { event.preventDefault(); event.returnValue = ""; } });
window.addEventListener("focus", refreshBattleScenes);
initialize();
