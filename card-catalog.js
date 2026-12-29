"use strict";

const { ids: CARD_SCHOOL, labels: CARD_SCHOOL_LABELS } =
  typeof module !== "undefined" && module.exports ? require("./card-schools.js") : CardSchools;

const CARD_KEYWORD = Object.freeze({ LIFE: "life" });

const CARD_LIBRARY = {
  shieldGuard: { id: "shieldGuard", name: "格挡", type: "defense", school: CARD_SCHOOL.WILL, cost: 1, icon: "◇", text: "抵消结算当刻一次来袭的最多 6 点伤害。溢出的格挡不会造成反击。消耗。", guard: 6, exhaust: true, label: "格挡" },
  quick: { id: "quick", name: "短促刺击", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 1, icon: "╱", text: "造成 <strong>6</strong> 点伤害。", damage: 6, label: "迅捷" },
  thrust: { id: "thrust", name: "穿甲突刺", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 2, icon: "ϟ", text: "造成 <strong>12</strong> 点伤害。", damage: 12, label: "标准" },
  heavy: { id: "heavy", name: "葬仪重斩", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 4, icon: "†", text: "造成 <strong>28</strong> 点伤害。", damage: 28, label: "迟缓" },
//   guard: { id: "guard", name: "灰钢架势", type: "defense", school: CARD_SCHOOL.WILL, cost: 1, icon: "◇", text: "获得 <strong>12</strong> 点格挡值，抵消受到的伤害。选择补充手牌时，格挡值全部清零。", block: 12, label: "架势" },
  endure: { id: "endure", name: "忍受", type: "defense", school: CARD_SCHOOL.WILL, cost: 0, icon: "◇", text: "获得 8 点耐受。补牌时清除疼痛，保留耐受。移除", tolerance: 8, exhaust: true,label: "架势" },
  persist: { id: "persist", name: "坚持", type: "defense", school: CARD_SCHOOL.WILL, cost: 1, icon: "◇", text: "获得 10 点耐受。补牌时清除疼痛，保留耐受。", tolerance: 10, label: "架势" },
  willpower: { id: "willpower", name: "凭意志力拼", type: "defense", school: CARD_SCHOOL.WILL, cost: 2, icon: "◇", text: "消耗。获得 30 点耐受。疼痛结算时，自身生命最低降至 1。", tolerance: 30, survivePainRelease: true, exhaust: true, label: "架势" },
//   evade: { id: "evade", name: "鸦步", type: "defense", typeLabel: "身法 · 即时", cost: 1, icon: "⌁", text: "弃 <strong>1</strong> 张手牌，闪避下一次攻击。无牌可弃则失败。", evade: true, discardCost: 1, immediate: true, label: "即时" },
//   parry: { id: "parry", name: "听钟辨刃", type: "technique", school: CARD_SCHOOL.TECHNIQUE, typeLabel: "伎俩 · 即时", cost: 2, icon: "⌖", text: "弃 <strong>1</strong> 张手牌，招架下一次攻击并反击 <strong>13</strong> 点。无牌可弃则失败。", parry: true, discardCost: 1, immediate: true, label: "反制" },
  delay: { id: "delay", name: "割裂时序", type: "ritual", school: CARD_SCHOOL.ARCANE, typeLabel: "秘仪", cost: 0, icon: "◴", text: "结算时令目标意图延后 <strong>2</strong> 节点。", delay: 2, label: "操时" },
  bleed: { id: "bleed", name: "刻血", type: "ritual", school: CARD_SCHOOL.ARCANE, typeLabel: "秘仪", cost: 2, icon: "♢", text: "造成 2 点伤害，施加 4 层伤口。", damage: 2, wounds: 4, label: "持续" },
  focus: { id: "focus", name: "观察", type: "technique", school: CARD_SCHOOL.TECHNIQUE, typeLabel: "伎俩 · 即时", keywords: [CARD_KEYWORD.LIFE], cost: 1, icon: "⊙", text: "指定一个目标，施加 <strong>1 层被观察</strong>。你每用一张暴力牌攻击该目标，消耗 1 层并使该牌对其伤害提高 <strong>50%</strong>。", outOfCombatText: "放入交互卡槽，观察目标、发现线索。具体结果取决于场景。", target: "opponent", requiresTargetSelection: true, observationStacks: 1, immediate: true, label: "蓄势" },
//   mend: { id: "mend", name: "饮下残露", type: "restoration", typeLabel: "恢复", cost: 3, icon: "♜", text: "结算时恢复 <strong>13</strong> 点生命。", heal: 13, label: "迟缓" },
  adjust: { id: "adjust", name: "调整", type: "technique", school: CARD_SCHOOL.TECHNIQUE, typeLabel: "伎俩 · 即时", cost: 1, icon: "↺", text: "抽 <strong>2</strong> 张牌，补牌 CD <strong>-2</strong>。", draw: 2, refillCooldownReduction: 2, label: "调息" },
  adjustStance: { id: "adjustStance", name: "快速换架", type: "technique", school: CARD_SCHOOL.TECHNIQUE, typeLabel: "伎俩 · 即时", cost: 0, icon: "↻", text: "弃 <strong>1</strong> 张手牌，抽 <strong>2</strong> 张牌。", discardCost: 1, draw: 2, immediate: true, label: "调息" },
  feint: { id: "feint", name: "佯攻", type: "technique", school: CARD_SCHOOL.TECHNIQUE, cost: 1, icon: "◌", text: "目标当前技能提前 1 时刻，伤害乘以 0.75，可重复叠加。", target: "opponent", requiresIntent: true, effect: "feint", beforeEnemyActions: true, label: "诱敌" },
  recoverStance: { id: "recoverStance", name: "收势", type: "technique", school: CARD_SCHOOL.TECHNIQUE, typeLabel: "伎俩 · 即时", cost: 1, icon: "⌒", text: "如果上一张打出的牌是暴力牌，抽 <strong>1</strong> 张牌。", drawIfPreviousAttack: 1, immediate: true, label: "回锋" },
  preRead: { id: "preRead", name: "预读", type: "technique", school: CARD_SCHOOL.TECHNIQUE, typeLabel: "伎俩 · 即时", cost: 1, icon: "☉", text: "查看牌堆顶 <strong>3</strong> 张，选择 <strong>1</strong> 张加入手牌，其余放回。", scry: 3, immediate: true, label: "观测" },
  chase: { id: "chase", name: "追击", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 1, icon: "⌁", text: "造成 <strong>10</strong> 点伤害。若拼刀胜出，该卡自动抽回手牌。", damage: 10, returnOnClashWin: true, label: "追击" },
  sweep: { id: "sweep", name: "横扫", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 1, icon: "≋", text: "最近的 <strong>3</strong> 只掠食虫各受 <strong>3</strong> 点伤害；不溢出。", spreadDamage: 3, spreadTargets: 3, label: "群攻" },
  
  cut: { id: "cut", name: "切割", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 1, icon: "╱", text: "造成 2 点伤害，施加 2 层伤口。", damage: 2, wounds: 2, label: "迅捷" },
  ambush: { id: "ambush", name: "偷袭", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 2, icon: "╱", text: "造成 12 点伤害。目标失衡或非敌对时，额外造成 10 点伤害。", damage: 12, ambushBonus: 10, label: "偷袭" },
  execute: { id: "execute", name: "处决", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 2, icon: "†", text: "造成 10 点伤害。目标失衡时伤害变为 5 倍。击杀后回手。", damage: 10, brokenMultiplier: 5, returnOnKill: true, label: "处决" },
  iaiSlash: { id: "iaiSlash", name: "居合斩", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 1, icon: "╱", text: "造成 30 点伤害，收势 3 时刻。", damage: 30, recovery: 3, label: "迅捷" },
  swordmasterSlash: { id: "swordmasterSlash", name: "螳流·不净斩", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 1, icon: "†", text: "造成 50 点伤害，收势 4 时刻。", damage: 50, recovery: 4, label: "迅捷" },
  counterCut: { id: "counterCut", name: "见切", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 1, icon: "⌁", text: "造成 18 点伤害，收势 2 时刻。拼刀成功则取消收势。", damage: 18, recovery: 2, cancelRecoveryOnClashWin: true, label: "反击" },
  clashTempo: { id: "clashTempo", name: "一拍攻防", type: "attack", school: CARD_SCHOOL.VIOLENCE, cost: 2, icon: "ϟ", text: "造成 12 点伤害。发生拼刀后，下一次行动前此牌耗时变为 0。", damage: 12, freeAfterClash: true, label: "拼刀" },

  lingeringMind: { id: "lingeringMind", name: "残心", type: "defense", school: CARD_SCHOOL.WILL, cost: 0, icon: "◇", text: "下一次收势期间，每时刻获得 5 点耐受。", effect: "lingeringMind", label: "蓄势" },
  wayOfSword: { id: "wayOfSword", name: "剑之道", type: "defense", school: CARD_SCHOOL.WILL, cost: 0, icon: "◇", text: "下一张暴力卡每有 1 时刻收势，伤害 +5。", effect: "wayOfSword", label: "蓄势" },
  hatred: { id: "hatred", name: "恨意", type: "defense", school: CARD_SCHOOL.WILL, cost: 1, icon: "◇", text: "下一张暴力卡施加的负面状态层数翻倍。", effect: "hatred", label: "蓄势" },
  rage: { id: "rage", name: "愤怒", type: "defense", school: CARD_SCHOOL.WILL, cost: 0, icon: "◇", text: "下一张暴力卡耗时 +1，伤害翻倍。", effect: "rage", label: "蓄势" },
  revenge: { id: "revenge", name: "报复", type: "defense", school: CARD_SCHOOL.WILL, cost: 0, icon: "◇", text: "接下来 5 时刻，攻击额外造成等同于自身当前疼痛的伤害。", effect: "revenge", duration: 5, label: "蓄势" },
  unyielding: { id: "unyielding", name: "不屈", type: "defense", school: CARD_SCHOOL.WILL, cost: 1, icon: "◇", text: "获得等同于自身当前疼痛的耐受。", effect: "unyielding", label: "架势" },
  meditate: { id: "meditate", name: "冥想", type: "defense", school: CARD_SCHOOL.WILL, cost: 0, icon: "◇", text: "消耗 3 点疼痛，抽 3 张牌。", painCost: 3, draw: 3, label: "调息" },
  bruteSurvival: { id: "bruteSurvival", name: "蛮力求生", type: "defense", school: CARD_SCHOOL.WILL, cost: 0, icon: "◇", text: "下一张暴力卡耗时变为 1。每减少 1 时刻耗时，就增加 1 时刻收势。", effect: "bruteSurvival", label: "蓄势" },
  adrenaline: { id: "adrenaline", name: "激发肾上腺", type: "defense", school: CARD_SCHOOL.WILL, cost: 0, icon: "◇", text: "接下来 5 时刻，所有卡牌耗时 -1（最低 0）。每打出一张牌，自身受到 5 点伤害。", effect: "adrenaline", duration: 5, label: "激发" },

  trudge: { id: "trudge", name: "拖行", type: "technique", school: CARD_SCHOOL.TECHNIQUE, cost: 1, icon: "»", text: "获得 <strong>1</strong> 层蓄力。打出暴力卡时消耗全部蓄力，每层使该牌伤害 <strong>+7</strong>。", effect: "charge", label: "蓄力" },
  makeFire: { id: "makeFire", name: "取火", type: "technique", school: CARD_SCHOOL.TECHNIQUE, cost: 2, icon: "✦", text: "对敌人造成 10 点火伤，附加 1 层点燃。", damage: 10, damageElement: "fire", ignition: 1, target: "opponent", label: "点火" },
  regulateBreath: { id: "regulateBreath", name: "调整呼吸", type: "technique", school: CARD_SCHOOL.TECHNIQUE, cost: 1, icon: "↺", text: "抽 1 张牌，并清除所有耐受和疼痛。", effect: "regulateBreath", draw: 1, label: "调息" },
  disrupt: { id: "disrupt", name: "干扰", type: "technique", school: CARD_SCHOOL.TECHNIQUE, cost: 1, icon: "✣", text: "削减目标当前行动剩余韧性的 50%，削减量四舍五入。韧性不超过 1 点时无效。", target: "opponent", requiresIntent: true, effect: "disrupt", beforeEnemyActions: true, label: "干扰" },
  seizeMoment: { id: "seizeMoment", name: "捕捉时机", type: "technique", school: CARD_SCHOOL.TECHNIQUE, cost: 0, icon: "◴", text: "目标当前行动剩余时刻大于 3 时，抽 2 张牌。", target: "opponent", requiresIntent: true, minIntentTime: 4, draw: 2, label: "迅捷" },
  painReflex: { id: "painReflex", name: "疼痛反射", type: "technique", school: CARD_SCHOOL.TECHNIQUE, cost: 0, icon: "ϟ", text: "自身受到 6 点伤害，抽 3 张牌。", effect: "painReflex", draw: 3, label: "反射" },

//   timeSlice: { id: "timeSlice", name: "时序切割", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 0, icon: "◴", text: "目标行动延缓 2 时刻。", target: "opponent", requiresIntent: true, delay: 2, label: "操时" },
  transferPain: { id: "transferPain", name: "痛苦转移", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 2, icon: "♢", text: "将自身全部疼痛转移给目标。", target: "opponent", effect: "transferPain", label: "转移" },
  reversePain: { id: "reversePain", name: "逆转疼痛", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 2, icon: "♢", text: "将自身全部疼痛转化为等量耐受，清空疼痛。", effect: "reversePain", label: "转化" },
  painCycle: { id: "painCycle", name: "苦痛轮回", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 0, repeatCost: 2, icon: "↻", text: "首次释放（0 时刻）记录目标本时刻所受效果。再次释放（2 时刻）复现这些效果。", target: "selfOrOpponent", effect: "painCycle", label: "轮回" },
  fleshCurse: { id: "fleshCurse", name: "血肉诅咒", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 2, icon: "♢", text: "接下来 6 时刻，自身每受到一次伤害，就对目标施加 1 层蠕虫寄生。", target: "opponent", effect: "fleshCurse", duration: 6, label: "诅咒" },
  wormInfestation: { id: "wormInfestation", name: "蠕虫寄生", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 3, icon: "✣", text: "造成目标伤口层数 3 倍的伤害，再将全部伤口转化为等量蠕虫寄生。", target: "opponent", effect: "wormInfestation", label: "寄生" },
  wormBurst: { id: "wormBurst", name: "蠕虫爆发", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 2, icon: "✣", text: "清除目标所有蠕虫寄生，每层造成 5 点伤害，并使目标失衡。", target: "opponent", effect: "wormBurst", label: "爆发" },
  absorbWorm: { id: "absorbWorm", name: "吸收蠕虫", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 2, icon: "✣", text: "消耗目标 1 层蠕虫寄生，使其受到 2 点伤害，自身恢复 5 点生命。", target: "opponent", requiresWorms: 1, effect: "absorbWorm", label: "吸收" },
  glimpse: { id: "glimpse", name: "窥视", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 1, icon: "☉", text: "查看牌库顶部 5 张牌，选 2 张加入手牌，其余按原顺序放回顶部。", scry: 5, scryChoices: 2, label: "观测" },
  echo: { id: "echo", name: "回响", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 0, icon: "↺", text: "将上一张使用的其他卡牌从弃牌堆取回手牌。", effect: "echo", label: "回响" },
  overdrawFuture: { id: "overdrawFuture", name: "透支未来", type: "ritual", school: CARD_SCHOOL.ARCANE, cost: 0, icon: "◴", text: "接下来 4 时刻，每时刻自身受到 4 点伤害，并抽 1 张牌。", effect: "overdrawFuture", duration: 4, label: "透支" },

  despair: { id: "despair", name: "绝望", type: "status", typeLabel: "状态", cost: 0, icon: "◌", text: "暂无效果。", label: "绝望" },
  humusSpore: { id: "humusSpore", name: "腐殖孢子", type: "status", typeLabel: "寄生", cost: 1, icon: "✣", text: "打出无效果，并从牌组移除此副本。", label: "消散", removeOnPlay: true },

};

if (typeof module !== "undefined" && module.exports) module.exports = CARD_LIBRARY;
