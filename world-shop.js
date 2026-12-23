"use strict";

// 商店拥有商品、限兑和结算；对话只负责打开面板，不执行交易。
const WORLD_SHOPS = {
  eddie: {
    name: "艾迪的货摊", nodeId: "eddie", npcId: "eddie",
    offers: [
      { id: "daily_equipment", category: "当日装备", dailyStock: true, flag: "eddieTradeDone" },
      { id: "mist_wrap", category: "防护制作", itemId: "eddieMistWrap", flag: "eddieWrapMade" },
      { id: "work_cover", category: "营地服务", name: "作业位罩膜", description: "给艾迪的打捞位加装罩膜。立即生效，不放入背包。", value: 3, flag: "eddieWorkProtected" },
    ],
  },
};
let activeWorldShop = null;
let shopSelection = { give: {}, take: {} };

function isWorldShopOpen() { return activeWorldShop !== null; }

function canAccessWorldShop(shopId) {
  const shop = Object.hasOwn(WORLD_SHOPS, shopId) ? WORLD_SHOPS[shopId] : null;
  return Boolean(shop && (isWorldActive() || activeWorldScene) && world.hp > 0
    && !getFlag("becameDung") && !getFlag(`${shop.npcId}Killed`) && world.currentNodeId === shop.nodeId);
}

function shopItem(itemId, amount) {
  const { name, description } = ITEM_LIBRARY[itemId];
  return { id: itemId, itemId, name, description, value: getItemTradeValue(itemId), amount };
}

function shopInventory() {
  const give = [], take = [];
  for (const [id, count] of Object.entries(world.inventory)) {
    if (!getItemTradeValue(id)) continue;
    const equipped = Object.values(world.equipment).filter(item => item === id).length;
    const reserved = ITEM_LIBRARY[id].slot === "bothHands" ? Math.min(1, equipped) : equipped;
    if (count > reserved) give.push(shopItem(id, count - reserved));
  }
  for (const offer of WORLD_SHOPS[activeWorldShop].offers) {
    const itemId = offer.dailyStock ? getDailyStock() : offer.itemId;
    const amount = getFlag(offer.flag) ? 0 : 1;
    take.push({ ...(itemId ? shopItem(itemId, amount) : { amount }), ...offer });
  }
  for (const [id, count] of Object.entries(world.eddieStock)) {
    if (count > 0) take.push(shopItem(id, count));
  }
  return { give, take };
}

// 只按当前可交易的副本和商店库存核价，双方全部核对完再交割。
function quoteShopTrade(inventory, selection) {
  const quote = { give: [], take: [], giveValue: 0, takeValue: 0, reason: "" };
  for (const side of ["give", "take"]) {
    for (const [id, count] of Object.entries(selection[side])) {
      const entry = inventory[side].find(row => row.id === id);
      if (!entry || !Number.isSafeInteger(count) || count < 1 || count > entry.amount) {
        quote.reason = "库存不足或已变化，请重新选择。";
        continue;
      }
      quote[side].push({ ...entry, count });
      quote[side + "Value"] += count * entry.value;
    }
  }
  quote.difference = quote.giveValue - quote.takeValue;
  if (!quote.reason) {
    if (!quote.take.length) quote.reason = "请选择想换得的物品或服务";
    else if (quote.take.some(entry => selection.give[entry.itemId])) quote.reason = "同一物品不能同时交出和换得";
    else if (quote.difference < 0) quote.reason = `还差 ${-quote.difference} 份日常物品`;
  }
  return quote;
}

function exchangeShopTrade() {
  if (!canAccessWorldShop(activeWorldShop)) return "当前无法交易。";
  const quote = quoteShopTrade(shopInventory(), shopSelection);
  if (quote.reason) return quote.reason;
  for (const { itemId, count } of quote.give) {
    removeItem(itemId, count);
    world.eddieStock[itemId] = (world.eddieStock[itemId] || 0) + count;
  }
  for (const { flag, itemId, count } of quote.take) {
    if (flag) setFlag(flag, true);
    else world.eddieStock[itemId] -= count;
    if (itemId) addItem(itemId, count);
  }
  if (quote.take.some(entry => ["eddieWrapMade", "eddieWorkProtected"].includes(entry.flag))) {
    const wrap = getFlag("eddieWrapMade"), work = getFlag("eddieWorkProtected");
    setFlag("materialUse", wrap && work ? "both" : wrap ? "wrap" : "work");
  }
  shopSelection = { give: {}, take: {} };
  const summary = rows => rows.map(row => row.name + " ×" + row.count).join("、");
  return `已交出 ${summary(quote.give)}。换得 ${summary(quote.take)}。` +
    (quote.difference ? `多付 ${quote.difference} 份日常物品的价值，未找零。` : "");
}

function resetWorldShop() {
  activeWorldShop = null;
  shopSelection = { give: {}, take: {} };
  document.querySelector("#shopPanel").classList.add("hidden");
}

function closeWorldShop() {
  resetWorldShop();
  interactionLocked = false;
  renderWorld();
  if (activeWorldScene) refreshWorldSceneAfterOverlay();
  else elsWorld.characterButton.focus();
}

function openWorldShop(shopId) {
  if (!canAccessWorldShop(shopId)) return false;
  elsWorld.modal.classList.add("hidden");
  elsWorld.characterPanel.classList.add("hidden");
  activeWorldShop = shopId;
  shopSelection = { give: {}, take: {} };
  interactionLocked = true;
  document.querySelector("#shopFeedback").textContent = "";
  document.querySelector("#shopPanel").classList.remove("hidden");
  if (activeWorldScene) elsWorld.game.inert = true;
  renderWorldShop();
  document.querySelector("#closeShopButton").focus();
  return true;
}

function renderWorldShop() {
  const shop = WORLD_SHOPS[activeWorldShop];
  if (!shop) return;
  const panel = document.querySelector("#shopPanel");
  panel.querySelector("#shopTitle").textContent = shop.name;
  panel.querySelector("#shopDay").textContent = `岸台营地 · 第 ${world.day} 天`;
  const inventory = shopInventory();
  const controls = [];
  function updateTotals() {
    const quote = quoteShopTrade(inventory, shopSelection);
    panel.querySelector("#shopGiveValue").textContent = `总值 ${quote.giveValue}`;
    panel.querySelector("#shopTakeValue").textContent = `总值 ${quote.takeValue}`;
    const difference = panel.querySelector("#shopDifference");
    difference.textContent = quote.reason || (quote.difference
      ? `多付部分等值 ${quote.difference} 份日常物品，不找零` : "双方等值");
    difference.classList.toggle("overpay", !quote.reason && quote.difference > 0);
    const buy = panel.querySelector("#shopExchangeButton");
    buy.disabled = Boolean(quote.reason);
    buy.textContent = !quote.reason && quote.difference ? "确认多付并交易" : "确认交易";
    panel.querySelector("#shopClearButton").disabled = !Object.keys(shopSelection.give).length && !Object.keys(shopSelection.take).length;
    for (const { side, entry, row, minus, plus, quantity } of controls) {
      const count = shopSelection[side][entry.id] || 0;
      row.classList.toggle("selected", count > 0);
      quantity.textContent = count;
      minus.disabled = !count;
      const opposite = side === "give" ? quote.take : quote.give;
      plus.disabled = count >= entry.amount || opposite.some(other => other.itemId === entry.itemId);
    }
  }
  for (const side of ["give", "take"]) {
    const list = panel.querySelector(side === "give" ? "#shopInventory" : "#shopOffers");
    list.replaceChildren();
    if (!inventory[side].length) list.textContent = "背包里没有可交换的物品。";
    for (const entry of inventory[side]) {
      const row = document.createElement("div");
      row.className = "shop-row";
      row.dataset.shopItem = entry.id;
      row.innerHTML = `<div><strong></strong><small></small></div>
        <div class="shop-quantity"><button type="button" data-step="-1">−</button><span></span><button type="button" data-step="1">＋</button></div>
        <p></p>`;
      row.querySelector("strong").textContent = entry.name;
      const stock = entry.flag ? (entry.amount ? entry.category + " · 限兑 1 次" : "本局已兑换") : `可选 ${entry.amount} 件`;
      row.querySelector("small").textContent = `单价 ${entry.value} · ${stock}`;
      row.querySelector("p").textContent = entry.description;
      const [minus, plus] = row.querySelectorAll("button");
      for (const button of [minus, plus]) {
        button.setAttribute("aria-label", `${button === minus ? "减少" : "增加"}${side === "give" ? "交出" : "换得"}${entry.name}`);
        button.addEventListener("click", () => {
          const items = shopSelection[side];
          const next = (items[entry.id] || 0) + Number(button.dataset.step);
          if (next) items[entry.id] = next;
          else delete items[entry.id];
          panel.querySelector("#shopFeedback").textContent = "";
          updateTotals();
          if (button.disabled) (button === minus ? plus : minus).focus({ preventScroll: true });
        });
      }
      controls.push({ side, entry, row, minus, plus, quantity: row.querySelector("span") });
      list.append(row);
    }
  }
  updateTotals();
}

document.querySelector("#shopClearButton").addEventListener("click", () => {
  shopSelection = { give: {}, take: {} };
  document.querySelector("#shopFeedback").textContent = "";
  renderWorldShop();
  document.querySelector("#closeShopButton").focus();
});
document.querySelector("#shopExchangeButton").addEventListener("click", () => {
  const message = exchangeShopTrade();
  renderWorldShop();
  document.querySelector("#shopFeedback").textContent = message;
  document.querySelector("#closeShopButton").focus();
});
document.querySelector("#closeShopButton").addEventListener("click", closeWorldShop);
document.querySelector("#shopPanel").addEventListener("keydown", (event) => {
  if (event.key !== "Tab") return;
  const buttons = [...event.currentTarget.querySelectorAll("button:not(:disabled)")];
  const first = buttons[0], last = buttons.at(-1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});
