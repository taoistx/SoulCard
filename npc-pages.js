// NPC 正文中保留原始标记，游戏和编辑器预览在显示时使用同一套规则。
(function (global) {
  "use strict";
  const marker = /^%%(?:[ \t]+(.*))?$/u;

  function parse(text, warn = () => {}) {
    if (!text.includes("%%")) return [{ text, portrait: "" }];
    const pages = [];
    let lines = [], portrait = "", start = 0;
    function finish() {
      const body = lines.join("\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/gu, "");
      if (body.trim()) pages.push({ text: body, portrait });
      else if (start) warn("第" + start + "行的分页标记后没有正文，已跳过空页");
      lines = [];
    }
    for (const [i, line] of text.split(/\r?\n/u).entries()) {
      const match = marker.exec(line);
      if (!match) {
        lines.push(line.replace(/^\\%%(?=[ \t]|$)/u, "%%"));
        continue;
      }
      finish();
      start = i + 1;
      const name = match[1]?.trim();
      if (name === "-") portrait = "";
      else if (name && (/[\\/:*?"<>|\x00-\x1f]/u.test(name) || /^\.+$/u.test(name) || /\.(png|webp)$/iu.test(name))) {
        warn("第" + start + "行应填写不含路径和扩展名的立绘文件名");
        portrait = "";
      } else if (name) portrait = name;
    }
    if (!start) return [{ text: lines.join("\n"), portrait: "" }];
    finish();
    return pages.length ? pages : [{ text: "", portrait }];
  }

  function showPortrait(container, name, preview) {
    if (container.dataset.portrait === name) return;
    container.dataset.portrait = name;
    container.replaceChildren();
    container.hidden = !name;
    if (!name) return;

    const image = new Image();
    image.alt = "";
    image.hidden = true;
    const url = "/assets/portraits/" + encodeURIComponent(name);
    // 每次换图使用新的元素，已移除的图片即使稍后加载完成也不会覆盖当前页。
    container.append(image);
    const caption = document.createElement("span");
    if (preview) {
      caption.textContent = name;
      container.append(caption);
    }
    image.onload = () => {
      image.hidden = false;
      if (preview && image.src.endsWith(".png")) {
        fetch(url + ".webp", { method: "HEAD" }).then((response) => {
          if (response.ok) caption.textContent = name + "（同名，使用 PNG）";
        }).catch(() => { /* 网络异常不影响已载入的预览。 */ });
      }
    };
    image.onerror = () => {
      if (image.parentNode !== container) return;
      if (image.src.endsWith(".png")) {
        image.src = url + ".webp";
        return;
      }
      image.remove();
      if (preview) caption.textContent = "缺少立绘：" + name;
    };
    image.src = url + ".png";
  }

  function present({ text, body, next, options, portrait, preview = false, resume = false }) {
    const pages = parse(text);
    let index = resume ? pages.length - 1 : 0;
    function render() {
      const page = pages[index], more = index < pages.length - 1;
      body.textContent = page.text;
      showPortrait(portrait, page.portrait, preview);
      body.parentElement.scrollTop = 0;
      body.classList.toggle("can-advance", more);
      next.hidden = !more;
      options.hidden = more;
      body.onclick = next.onclick = more ? advance : null;
      if (more) next.focus({ preventScroll: true });
      else if (index) options.querySelector("button:enabled")?.focus({ preventScroll: true });
    }
    function advance(event) {
      if (event.detail > 1 || index >= pages.length - 1) return;
      index++;
      render();
    }
    render();
  }

  function reset({ body, next, options, portrait }) {
    body.onclick = next.onclick = null;
    body.classList.remove("can-advance");
    next.hidden = true;
    options.hidden = false;
    showPortrait(portrait, "", false);
  }

  const api = { parse, present, reset };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.NpcPages = api;
})(globalThis);
