"use strict";
(function (global) {
  const actions = {
    shop_eddie: "打开艾迪商店", restart: "重新开始",
    crossroads_battle: "进入腐叶路口战斗",
    sink_floating_satchel: "使漂浮的行囊沉没",
    salvage_floating_debris: "捞起漂浮杂物",
    reach_into_rock_holes: "伸手探入岩石孔洞",
    cross_lee_fissure: "尝试穿过背风裂隙",
    leave_lee_fissure: "经背风裂隙离开当前场景",
  };
  for (const [id, name] of Object.entries({ eddie: "艾迪", lucy: "露西", genichiro: "玄一螂", hollan: "霍兰", emperor: "小皇帝", mor: "莫尔", winnie: "温妮" })) actions[`talk_${id}`] = `与${name}交谈`;
  global.WorldDialogueCatalog = Object.freeze({ actions: Object.freeze(actions) });
  if (typeof module !== "undefined" && module.exports) module.exports = global.WorldDialogueCatalog;
})(typeof window !== "undefined" ? window : globalThis);
