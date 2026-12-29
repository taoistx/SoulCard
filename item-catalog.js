"use strict";

const ACCESSORY_SLOTS = { brain: "脑", eye: "眼", heart: "心" };

const ITEM_LIBRARY = {
  dailyGoods: { name: "日常物品", description: "绳子、小瓶子、布袋等。来自你熟悉的世界的日常物资，可用于交换。", tradeValue: 1, stackable: true },
  freshFlesh: { name: "新鲜血肉", description: "食用恢复 5 点生命，也可投放到地面引诱腐殖者，或与艾迪交易。", tradeValue: 5, heal: 5, battle: { icon: "🥩", target: "flesh" }, usable: true, stackable: true },
  alkaliSalt: { name: "碱盐", description: "使目标软化 10 刻。伤害无视目标的平衡点，直接削减其当前行动的韧性。", stackable: true, battle: { icon: "🧂", target: "enemy", statusId: "softening" } },
  rotBalm: { name: "腐蜜膏", description: "散发油脂香气的黑色膏体。获得 1 层钝感。耐受耗尽时消耗 1 层钝感，使本次疼痛伤害减半（四舍五入）。", stackable: true, battle: { icon: "🍯", target: "self" } },
  venomClaw: { name: "毒鳌", description: "使目标腐蚀 10 刻。期间每次拼刀，目标平衡点-1。目标陷入失衡时，失去 10% 当前生命。", stackable: true, battle: { icon: "🦂", target: "enemy", statusId: "corrosion" } },
  divineMolt: { name: "神蜕", description: "目标下一次失衡延长 3 刻，生效后消失。", stackable: true, battle: { icon: "🪶", target: "enemy" } },
  clarityDew: { name: "回神露", description: "选择一张有透支的卡牌，清除最多 2 层透支。仅对选中的副本生效。", stackable: true, fatigueRelief: 2, battle: { icon: "💧", target: "card" } },
  livingFluidClot: { name: "生液凝体", description: "从岩石孔洞里捉出的黑色液体，凝成一团后便不再蠕动。长休至次日时自动消耗全部，每份使生命上限提高 1 点。本局内跨天累积，重开后清零。", stackable: true },
  marrowCore: { name: "髓核", description: "蕴含着神秘气息。长休至次日时自动消耗全部，每份使蓝量上限提高 1 点。增益在当前存档内跨天累积，新存档从零开始。", stackable: true },
  lingeringFortune: { name: "余幸", description: "用于升级卡牌的材料。卡牌升级尚未开放。", stackable: true },
  marrowFluid: { name: "髓液", description: "恢复蓝量。蓝量系统尚未开放，暂不可使用。", stackable: true },
  worm: { name: "蠕虫", description: "使目标获得 1 层蠕虫寄生，从下一刻开始结算。", stackable: true, battle: { icon: "🪱", target: "enemy" } },
  erosionDust: { name: "风蚀粉", description: "使附着物表面变得脆弱。目标脆弱 10 刻，期间每次获得伤口时额外获得 1 层。", stackable: true, battle: { icon: "🌪️", target: "enemy", statusId: "fragile" } },
  rottenFlesh: { name: "腐败血肉", description: "已经腐败或菌化的尸体部分，不能安全食用。不能交易给艾迪，也不能作为新鲜血肉诱饵。", tradeValue: 0, stackable: true },
  
  
  eddieMistWrap: { name: "粗糙鸟嘴防护", description: "整套防护，装备在头槽后抵消普通孢雾侵蚀；不抵消擦伤、扬尘与战损。", tradeValue: 3, slot: "head", modifiers: {} },
  oldMistWrap: { name: "旧鸟嘴防护", description: "玄一螂的整套罩具，实际装备在头槽后才抵消普通孢雾侵蚀。", slot: "head", modifiers: {} },
  
  
  rustySword: { name: "锈剑", description: "单手武器：暴力卡伤害 +1，可选择左手或右手。", slot: "hand", modifiers: { attackBonus: 1 } },
  longSword: { name: "长剑", description: "单手武器。暴力卡伤害 +2。", slot: "hand", modifiers: { attackBonus: 2 } },
  knobMace: { name: "瘤头锤", description: "单手武器。削减韧性时忽略目标的平衡点。", slot: "hand", modifiers: { ignoreInterruptPoise: true } },
  dagger: { name: "剔骨匕首", description: "单手武器。实际耗时 1 刻的暴力卡伤害 +2。", slot: "hand", modifiers: { fastDamage: 2 } },
  fishHook: { name: "鱼钩", description: "单手武器。实际耗时 1 刻的暴力卡造成伤害时附带 1 层伤口。", slot: "hand", modifiers: { fastWounds: 1 } },
  rapier: { name: "刺剑", description: "单手武器。拼刀造成全额攻击伤害，胜出时无法削减目标的平衡点。", slot: "hand", modifiers: { fullClashDamage: true } },
  twoHandedSword: { name: "双手剑", description: "双手武器。暴力卡伤害 +3，拼刀胜出造成的差额伤害翻倍。", slot: "bothHands", modifiers: { attackBonus: 3, doubleClashRemainder: true } },
  warHammer: { name: "战锤", description: "双手武器。笨重 1（卡牌耗时 +1）。暴力卡伤害 +5，所有拼刀视为成功。", slot: "bothHands", modifiers: { cumbersome: 1, attackBonus: 5, alwaysWinClash: true } },
  executionerAxe: { name: "处刑者之斧", description: "双手武器。暴力卡伤害 +2，对失衡目标的暴力卡伤害翻倍。", slot: "bothHands", modifiers: { attackBonus: 2, doubleBrokenDamage: true } },
  katana: { name: "武士刀", description: "双手武器。暴力卡伤害 +2，带收势的暴力卡伤害再提高 25%。", slot: "bothHands", modifiers: { attackBonus: 2, recoveryDamageBonus: 0.25 } },
  flammable: { name: "硝粉", description: "白色菌株绒毛磨成的易燃粉末。对自己使用后，暴力卡额外造成 2 点火焰伤害，持续 10 刻。", battle: { icon: "🔥", target: "self", status: "硝粉附火" }, stackable: true },
  sporePowder: { name: "孢粉", description: "自身获得神经麻木，持续 10 刻。耐受吸收的伤害只有 50% 转化为疼痛。神经麻木与痛觉敏感互相替换，与「缓冲」的疼痛转化率相乘。重复使用刷新时长。", battle: { icon: "🍄", target: "self", statusId: "numbness" }, stackable: true },
  whiteFuzzFungus: { name: "白绒菌", description: "从白色条株采下的菌皮，表面覆着细碎的白绒。", stackable: true },
  greatSword: { name: "排污双手剑", description: "占据双手；攻击耗时 +1，拼刀伤害翻倍。", slot: "bothHands", modifiers: { attackCost: 1, doubleClashDamage: true } },
  shield: { name: "井盖盾", description: "单手盾。补卡 CD +1。进入战斗和补卡后生成 1 张「格挡」。", slot: "hand", modifiers: { refillCooldown: 1, shieldGuards: 1 } },
  heavyArmor: { name: "铸铁浴缸甲", description: "身体：补牌保留格挡，但补牌 CD +1。", slot: "body", modifiers: { retainBlockOnRefill: true, refillCooldown: 1 } },
  gi: { name: "污白道服", description: "补卡时保留手牌，只补到 5 张。", slot: "body", modifiers: { preserveHandOnRefill: true } },
  clothArmor: { name: "布甲", description: "每次获得耐受时，额外获得 2 点。", slot: "body", modifiers: { toleranceBonus: 2 } },
  leatherArmor: { name: "皮夹", description: "每次获得耐受时，额外获得 4 点。", slot: "body", modifiers: { toleranceBonus: 4 } },
  ironArmor: { name: "铁甲", description: "迟缓（补卡 CD +2）。获得耐受时额外获得 8 点。「缓冲」使耐受吸收的伤害只有 75% 转化为疼痛。与「神经麻木」叠加时为 37.5%。", slot: "body", modifiers: { sluggish: 2, toleranceBonus: 8, painRates: { buffering: 0.75 } } },
  asceticRobe: { name: "苦修者之衣", description: "补牌时保留疼痛。「缓冲」使耐受吸收的伤害只有 50% 转化为疼痛。与「神经麻木」叠加时为 25%。", slot: "body", modifiers: { retainPainOnRefill: true, painRates: { buffering: 0.5 } } },
  simpleHelmet: { name: "简易头盔", description: "补卡后获得 3 层护甲。", slot: "head", modifiers: { refillArmor: 3 } },
  protectiveSuit: { name: "防护服", description: "进入战斗时获得 2 层防护。每层可抵消一次敌方施加的负面状态。", slot: "body", modifiers: { openingProtection: 2 } },
  mantisRobe: { name: "螳流剑道服", description: "收势期间免疫敌方施加的所有负面状态。", slot: "body", modifiers: { recoveryImmunity: true } },
  beakMask: { name: "鸟嘴防护", description: "补卡后获得 1 层防护，可抵消一次敌方施加的负面状态。", slot: "head", modifiers: { refillProtection: 1 } },
  thornCrown: { name: "荆棘头冠", description: "补卡时受到 5 点伤害，额外抽 3 张牌。", slot: "head", modifiers: { refillDamage: 5, refillDraw: 3 } },
  executionerBone: { name: "行刑人之骨", description: "敌人失衡持续时间 +1 刻。", slot: "accessory", modifiers: { breakDuration: 1 } },
  lantern: { name: "提灯", description: "获得技能「投火」。消耗 1 份硝粉，立即造成 5 点火焰伤害并施加 1 层点燃。可引爆白色条株。冷却 8 刻。", slot: "accessory", skillId: "throwFire" },
  luckyFeather: { name: "幸运羽毛", description: "补卡时额外抽 1 张牌。", slot: "accessory", modifiers: { refillDraw: 1 } },
  storagePouch: { name: "收纳袋", description: "初始手牌 +2 张。", slot: "accessory", modifiers: { openingDraw: 2 } },
  belt: { name: "腰带", description: "手牌上限 +10 张。", slot: "accessory", modifiers: { handCapacity: 10 } },
  wrappedStatue: { name: "缠布雕像", description: "战斗开始时获得 10 点耐受。", slot: "accessory", modifiers: { openingTolerance: 10 } },
  swordmasterGuard: { name: "剑圣刀镡", description: "暴力卡收势 -1 刻，最低为 0。", slot: "accessory", modifiers: { recoveryReduction: 1 } },
  assassinNotes: { name: "刺客笔记", description: "敌人失衡时，补卡 CD 可衰减至 0。", slot: "accessory", modifiers: { zeroRefillOnBreak: true } },
  agileBoots: { name: "敏捷之靴", description: "补卡 CD -1。", slot: "feet", modifiers: { refillCooldown: -1 } },
  assassinBoots: { name: "刺客之靴", description: "开战时，补牌 CD 降至当前最小值。", slot: "feet", modifiers: { openAtMinimumRefill: true } },
  healingBoots: { name: "精力之靴", description: "开战时，牌组中每张卡牌的透支减少 1 层，最低为 0。", slot: "feet", modifiers: { openingFatigueRelief: 1 } },
  executionBoots: { name: "处刑之靴", description: "补卡 CD 可衰减至 0。", slot: "feet", modifiers: { zeroRefill: true } },
  balanceBoots: { name: "平衡之靴", description: "免疫压制。", slot: "feet", modifiers: { suppressionImmunity: true } },
  stableBoots: { name: "稳定之靴", description: "抵消装备的笨重与迟缓。", slot: "feet", modifiers: { steady: true } },
  ladyHat: { name: "克里斯的礼帽", description: "头部：一件仍坚持体面的维多利亚礼帽。", slot: "head", modifiers: {} },
};

function getItemTradeValue(itemId) {
  const item = ITEM_LIBRARY[itemId];
  if (!item || item.keyItem) return 0;
  return item.tradeValue ?? (item.slot ? 5 : item.stackable ? 1 : 0);
}

function getEquipmentCombatModifiers(equipment = {}) {
  const modifiers = {};
  const skillIds = new Set();
  for (const [slot, itemId] of Object.entries(equipment)) {
    const item = ITEM_LIBRARY[itemId];
    if (slot === "rightHand" && item?.slot === "bothHands") continue;
    if (item?.skillId) skillIds.add(item.skillId);
    for (const [key, value] of Object.entries(item?.modifiers || {})) {
      if (key === "painRates") Object.assign(modifiers.painRates ||= {}, value);
      else if (typeof value === "number") modifiers[key] = (modifiers[key] || 0) + value;
      else if (value) modifiers[key] = true;
    }
  }
  if (skillIds.size) modifiers.skillIds = [...skillIds];
  return modifiers;
}

if (typeof module !== "undefined" && module.exports) module.exports = ITEM_LIBRARY;
