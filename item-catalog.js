"use strict";

const ITEM_LIBRARY = {
  freshFlesh: { name: "新鲜血肉", description: "食用恢复10 HP，不改变五日期限；也可交易、供食或直接用作诱饵，每次消耗一份。", usable: true, stackable: true },
  rottenFlesh: { name: "腐败血肉", description: "已经腐败或菌化的尸体部分，不能安全食用。不能交易给艾迪，也不能作为新鲜血肉诱饵。", stackable: true },
  oldKey: { name: "老旧钥匙", description: "粪锈遮住了齿纹，也许能打开山道的锁。", keyItem: true },
  mistWrapMaterial: { name: "韧膜", description: "用于包扎、试制防护或保护作业位，每次消耗一份。", stackable: true },
  eddieMistWrap: { name: "粗糙鸟嘴防护", description: "整套防护，装备在头槽后抵消普通孢雾侵蚀；不抵消擦伤、扬尘与战损。", slot: "head", modifiers: {} },
  oldMistWrap: { name: "旧鸟嘴防护", description: "玄一螂的整套罩具，实际装备在头槽后才抵消普通孢雾侵蚀。", slot: "head", modifiers: {} },
  maintenanceHook: { name: "检修钩", description: "从下方磨亮的钩，证明你已经实际放架并摸到下行路。", keyItem: true },
  ritualScrap: { name: "秘仪残页", description: "记载卡牌「割裂时序」。心脏仍在时无法使用。", keyItem: true },
  rustySword: { name: "锈剑", description: "单手武器：暴力卡伤害 +1，可选择左手或右手。", slot: "hand", modifiers: { attackBonus: 1 } },
  longSword: { name: "长剑", description: "单手武器：暴力卡伤害 +3。", slot: "hand", modifiers: { attackBonus: 3 } },
  dagger: { name: "剔骨匕首", description: "单手武器：1 时刻攻击额外施加 1 层伤口。", slot: "hand", modifiers: { woundOnFastAttack: true } },
  flammable: { name: "易燃物", description: "打出「取火」时消耗 1 份。", stackable: true },
  sporePowder: { name: "孢粉", description: "打出「干扰」时消耗 1 份。", stackable: true },
  greatSword: { name: "排污双手剑", description: "占据双手；攻击耗时 +1，拼刀伤害翻倍。", slot: "bothHands", modifiers: { attackCost: 1, doubleClashDamage: true } },
  shield: { name: "井盖盾", description: "单手装备：执念卡格挡 +4。", slot: "hand", modifiers: { blockBonus: 4 } },
  heavyArmor: { name: "铸铁浴缸甲", description: "身体：补牌保留格挡，但补牌 CD +1。", slot: "body", modifiers: { retainBlockOnRefill: true, refillCooldown: 1 } },
  gi: { name: "污白道服", description: "身体：保留当前手牌，只补足手牌差值。", slot: "body", modifiers: { preserveHandOnRefill: true } },
  ladyHat: { name: "克里斯的礼帽", description: "头部：一件仍坚持体面的维多利亚礼帽。", slot: "head", modifiers: {} },
};

if (typeof module !== "undefined" && module.exports) module.exports = ITEM_LIBRARY;
