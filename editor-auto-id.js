"use strict";

(() => {
  const translations = new Map([
    ["起点", "Start"],
    ["新节点", "New Node"],
    ["测试节点", "Test Node"],
    ["土石坡", "Rocky Slope"],
    ["坠落处", "Fall Site"],
    ["岸台营地", "Shore Camp"],
    ["腐叶路口", "Leaf Litter Crossroads"],
    ["粪怪群 · 群战测试", "Dungling Swarm Combat Test"],
    ["新事件集", "New Event Set"],
    ["新战斗场景", "New Battle Scene"],
    ["战斗场景", "Battle Scene"],
    ["世界对话", "World Dialogue"],
    ["NPC 对话", "NPC Dialogue"],
    ["战斗", "Battle"],
    ["新对话", "New Dialogue"],
    ["新角色", "New Character"],
    ["新选项", "New Choice"],
  ]);
  const reservedIds = [...Object.getOwnPropertyNames(Object.prototype), "prototype"];

  async function translate(name, button) {
    if (translations.has(name)) return translations.get(name);
    if (!/\p{Script=Han}/u.test(name)) return name;

    const api = window.Translator;
    const languages = { sourceLanguage: "zh", targetLanguage: "en" };
    const availability = await api?.availability(languages);
    if (!availability || availability === "unavailable") throw new Error("中英翻译不可用，请使用支持本地翻译的 Edge 或 Chrome");
    if (availability !== "available") button.textContent = "下载中…";
    const translator = await api.create(languages).catch(() => {
      throw new Error("浏览器翻译模型加载失败，请重试");
    });
    button.textContent = "翻译中…";
    try {
      return await translator.translate(name);
    } finally {
      translator.destroy();
    }
  }

  function idBase(english) {
    const words = english.normalize("NFKD").replace(/\p{M}/gu, "")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/([a-z\d])([A-Z])/g, "$1 $2")
      .toLowerCase().match(/[a-z\d]+/g);
    if (!words || /(?!\p{Script=Latin})\p{L}/u.test(english)) throw new Error("无法根据此名称生成英文 ID");
    return words.map((word, index) => index ? word[0].toUpperCase() + word.slice(1) : word).join("");
  }

  function field(idLabel, { getName, getUsedIds, applyId, feedback, format = (id) => id, blockReason = () => "" }) {
    const wrapper = document.createElement("div");
    wrapper.className = "auto-id-field";
    const input = idLabel.querySelector("input");
    const currentId = input.value;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "自动命名";
    button.title = "按显示名称生成英文 ID";
    button.addEventListener("click", async () => {
      const blocked = blockReason();
      if (blocked) return feedback(blocked, true);
      const name = getName().trim();
      if (!name) return feedback("请先填写名称或选择来源", true);
      const inputValue = input.value;
      const stillEditing = () => button.isConnected && input.value === inputValue && getName().trim() === name;
      button.disabled = true;
      button.textContent = "翻译中…";
      try {
        const base = format(idBase(await translate(name, button)));
        if (!stillEditing()) return;
        const reason = blockReason();
        if (reason) return feedback(reason, true);
        const root = /^[a-z]/i.test(base) ? base : `id${base}`;
        const used = new Set([...getUsedIds(), ...reservedIds]);
        let nextId = root;
        let suffix = 2;
        while (nextId !== currentId && used.has(nextId)) nextId = `${root}${suffix++}`;
        if (nextId === currentId) {
          input.value = currentId;
          feedback(`当前 ID 已是 ${currentId}`);
        } else applyId(nextId);
      } catch (error) {
        if (stillEditing()) feedback(error.message || "自动命名失败，请重试", true);
      } finally {
        button.disabled = false;
        button.textContent = "自动命名";
      }
    });
    wrapper.append(idLabel, button);
    return wrapper;
  }

  window.EditorAutoId = Object.freeze({ field });
})();
