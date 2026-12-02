"use strict";

const CARD_LIBRARY = {
  quick: { id: "quick", name: "短促刺击", type: "attack", label: "暴力", cost: 1, icon: "╱", text: "造成 <strong>6</strong> 点伤害。", damage: 6, speed: "迅捷" },
  thrust: { id: "thrust", name: "穿甲突刺", type: "attack", label: "暴力", cost: 2, icon: "ϟ", text: "造成 <strong>12</strong> 点伤害。", damage: 12, speed: "标准" },
  heavy: { id: "heavy", name: "葬仪重斩", type: "attack", label: "暴力", cost: 4, icon: "†", text: "造成 <strong>36</strong> 点伤害。", damage: 36, speed: "迟缓" },
  guard: { id: "guard", name: "灰钢架势", type: "defense", label: "执念", cost: 1, icon: "◇", text: "获得 <strong>12</strong> 点格挡值，抵消受到的伤害。选择补充手牌时，格挡值全部清零。", block: 12, speed: "架势" },
//   evade: { id: "evade", name: "鸦步", type: "defense", label: "身法 · 即时", cost: 1, icon: "⌁", text: "弃 <strong>1</strong> 张手牌，闪避下一次攻击。无牌可弃则失败。", evade: true, discardCost: 1, immediate: true, speed: "即时" },
//   parry: { id: "parry", name: "听钟辨刃", type: "technique", label: "伎俩 · 即时", cost: 2, icon: "⌖", text: "弃 <strong>1</strong> 张手牌，招架下一次攻击并反击 <strong>13</strong> 点。无牌可弃则失败。", parry: true, discardCost: 1, immediate: true, speed: "反制" },
  delay: { id: "delay", name: "割裂时序", type: "ritual", label: "秘仪", cost: 1, icon: "◴", text: "结算时令目标意图延后 <strong>2</strong> 节点。", delay: 2, speed: "操时" },
  bleed: { id: "bleed", name: "刻血", type: "ritual", label: "秘仪", cost: 3, icon: "♢", text: "造成 <strong>2</strong> 点伤害；随后 4 个节点各造成 6 点。", damage: 2, bleed: 4, speed: "持续" },
  focus: { id: "focus", name: "观察", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "⊙", text: "下一张暴力牌伤害提高 <strong>50%</strong>。", outOfCombatText: "放入交互卡槽，观察目标、发现线索。具体结果取决于场景。", focus: .5, immediate: true, speed: "蓄势" },
  mend: { id: "mend", name: "饮下残露", type: "restoration", label: "恢复", cost: 3, icon: "♜", text: "结算时恢复 <strong>13</strong> 点生命。", heal: 13, speed: "迟缓" },
  adjust: { id: "adjust", name: "调整", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "↺", text: "抽 <strong>2</strong> 张牌。", draw: 2, speed: "调息" },
  adjustStance: { id: "adjustStance", name: "快速换架", type: "technique", label: "伎俩 · 即时", cost: 0, icon: "↻", text: "弃 <strong>1</strong> 张手牌，抽 <strong>2</strong> 张牌。", discardCost: 1, draw: 2, immediate: true, speed: "调息" },
  feint: { id: "feint", name: "佯攻", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "◌", text: "指定一张暴力牌，其消耗刻度 <strong>-2</strong>，打出后恢复。", feint: 2, immediate: true, speed: "诱敌" },
  recoverStance: { id: "recoverStance", name: "收势", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "⌒", text: "如果上一张打出的牌是暴力牌，抽 <strong>1</strong> 张牌。", drawIfPreviousAttack: 1, immediate: true, speed: "回锋" },
  preRead: { id: "preRead", name: "预读", type: "technique", label: "伎俩 · 即时", cost: 1, icon: "☉", text: "查看牌堆顶 <strong>3</strong> 张，选择 <strong>1</strong> 张加入手牌，其余放回。", scry: 3, immediate: true, speed: "观测" },
  chase: { id: "chase", name: "追击", type: "attack", label: "暴力", cost: 1, icon: "⌁", text: "造成 <strong>10</strong> 点伤害。若拼刀胜出，该卡自动抽回手牌。", damage: 10, returnOnClashWin: true, speed: "追击" },
  sweep: { id: "sweep", name: "横扫", type: "attack", label: "暴力", cost: 1, icon: "≋", text: "最近的 <strong>3</strong> 只粪怪各受 <strong>3</strong> 点伤害；不溢出。", spreadDamage: 3, spreadTargets: 3, speed: "群攻" },
  humusSpore: { id: "humusSpore", name: "腐殖孢子", type: "status", label: "寄生", cost: 1, icon: "✣", text: "打出无效果，并从牌组移除此副本。", speed: "消散", removeOnPlay: true },
};

if (typeof module !== "undefined" && module.exports) module.exports = CARD_LIBRARY;
