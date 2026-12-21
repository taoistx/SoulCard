"use strict";

function cardPlayRestriction(card) {
  if (card.playWhen != null && !window.NPCDialogueRuntime.evaluateCondition(card.playWhen, battleConditionContext())) return "未满足出牌条件";
  if (card.material && !(activeBattle?.items[card.material] > 0)) return `需要 1 份${ITEM_LIBRARY[card.material].name}`;
  if (card.painCost > state.player.pain) return `需要 ${card.painCost} 点疼痛`;
  return "";
}

function combatEffectsFor(actor) {
  if (!state.combatEffects.has(actor)) state.combatEffects.set(actor, []);
  return state.combatEffects.get(actor);
}

function recordCombatEffect(actor, replay) {
  combatEffectsFor(actor).push(replay);
}

const STACK_LABELS = { wounds: "伤口", ignition: "点燃", worms: "蠕虫寄生", observation: "被观察" };
const BATTLE_STATUSES = {
  corrosion: { label: "腐蚀", target: "enemy" },
  softening: { label: "软化", target: "enemy" },
  numbness: { label: "神经麻木", target: "self", painRate: 0.5 },
  painSensitivity: { label: "痛觉敏感", target: "self", painRate: 1.5 },
  fragile: { label: "脆弱", target: "either" },
  panic: { label: "恐慌", target: "enemy" },
  poison: { label: "中毒", target: "self" },
  disintegration: { label: "质解", target: "enemy" },
  dullness: { label: "迟钝", target: "enemy" },
};

function activePainConversion(actor, node = state.node) {
  return actor?.painConversion?.until > node ? actor.painConversion : null;
}

function hasBattleStatus(actor, id, node = state.node) {
  const conversion = actor?.painConversion;
  return actor?.statuses?.[id] > node || (conversion?.until > node && conversion.id === id);
}

function applyBattleStatus(actor, id, duration) {
  const status = BATTLE_STATUSES[id];
  if (!status || !Number.isInteger(duration) || duration <= 0 || !BattleField.present(actor)) return;
  const self = actor === state.player;
  const enemy = actor.combatant && stanceOf(actor) === "hostile" && !actor.pacified && !actor.sceneUntargetable;
  if (!(self && status.target !== "enemy") && !(enemy && status.target !== "self")) return;
  let until = state.node + duration;
  if (status.painRate != null) {
    const previous = activePainConversion(actor);
    if (previous?.id === id) until = Math.max(previous.until, until);
    actor.painConversion = { id, until };
  } else {
    const statuses = actor.statuses ||= {};
    until = Math.max(statuses[id] || 0, until);
    statuses[id] = until;
  }
  addLog(`${actor.name}获得${status.label}，剩余 ${until - state.node} 刻。`, "good");
}

function changeCombatStacks(actor, status, amount, record = true) {
  if (!amount || !BattleField.present(actor)) return;
  const previous = actor[status] || 0;
  const bonus = status === "wounds" && amount > 0 && hasBattleStatus(actor, "fragile") ? 1 : 0;
  const current = Math.max(0, previous + amount + bonus);
  if (current === previous) return;
  actor[status] = current;
  if (record) recordCombatEffect(actor, () => changeCombatStacks(actor, status, current - previous - bonus));
  if (amount > 0) addLog(`${actor.name}获得 ${current - previous} 层${STACK_LABELS[status]}。`, "good");
}

function gainTolerance(actor, amount, survives = false) {
  if (!amount) return;
  const gained = amount + (actor === state.player ? getCombatModifiers().toleranceBonus || 0 : 0);
  actor.tolerance = (actor.tolerance || 0) + gained;
  if (survives) actor.survivePainRelease = true;
  recordCombatEffect(actor, () => gainTolerance(actor, amount, survives));
  addLog(`${actor.name}获得 ${gained} 点耐受。`, "good");
}

function clearTolerance(actor) {
  const affected = actor.tolerance || actor.pain || actor.survivePainRelease;
  const cleared = actor.pain;
  actor.tolerance = 0;
  BattleField.clearPain(actor);
  absorbClearedPain(actor, cleared);
  if (affected) recordCombatEffect(actor, () => clearTolerance(actor));
}

function clearAccumulatedPain(actor) {
  if (!(actor.pain > 0)) return false;
  const cleared = actor.pain;
  actor.pain = 0;
  absorbClearedPain(actor, cleared);
  recordCombatEffect(actor, () => clearAccumulatedPain(actor));
  return true;
}

function absorbClearedPain(actor, amount) {
  if (actor !== state.player || !(amount > 0)) return;
  for (const enemy of BattleField.hostiles(state.actors)) {
    if (!(enemy.painFeedUntil > state.node)) continue;
    const limit = enemy.doomLimit ?? enemy.combatant.stats.doomLimit;
    const previous = enemy.doom ?? 0;
    const total = previous + amount;
    enemy.doom = Math.min(total, limit);
    if (enemy.doom > previous) addLog(`${enemy.name}吸收疼痛，获得 ${enemy.doom - previous} 层耗亡。`, "damage");
    if (total > limit) enterEnemyBreak(enemy, "耗亡溢出");
  }
}

function spendPain(actor, amount) {
  const spent = Math.min(actor.pain || 0, amount);
  if (!spent) return 0;
  actor.pain -= spent;
  recordCombatEffect(actor, () => spendPain(actor, spent));
  return spent;
}

function healActor(actor, amount, source) {
  if (!BattleField.present(actor)) return;
  const healed = Math.min(amount, actor.maxHp - actor.hp);
  actor.hp += healed;
  if (healed) {
    recordBattleNpcHp(actor, "battle_heal");
    recordCombatEffect(actor, () => healActor(actor, amount, source));
  }
  if (healed && actor.supportBuildsTrust && actor.stance === "neutral") actor.stance = "friendly";
  playStatusVfx("heal", actor);
  addLog(`${source}使${actor.name}恢复 ${healed} 点生命。`, "good");
}

function setTimedCardEffect(actor, card, target) {
  actor[card.effect] = { until: state.node + card.duration };
  if (card.effect === "fleshCurse") actor.fleshCurse.target = target;
  recordCombatEffect(actor, () => setTimedCardEffect(actor, card, target));
}

function setNextCardEffect(actor, effect) {
  actor[effect] = true;
  recordCombatEffect(actor, () => setNextCardEffect(actor, effect));
}

function dealEffectDamage(target, amount, source, options = {}) {
  if (!(amount > 0) || !BattleField.present(target)) return;
  if (target === state.player) damagePlayer(amount, source, { preserveBreakProgress: true });
  else if (target.combatant) damageEnemy(amount, true, { knowledgeApplied: true, sourceName: source, ...options }, target);
  else damageParticipant(target, amount, source, { fromPlayer: Boolean(options.fromPlayer || options.fromCard || options.fromAttack), element: options.element });
}

function shiftIntent(actor, amount) {
  if (!actor.intents.length || !amount) return;
  for (const entry of actor.intents) entry.countdown += amount;
  recordCombatEffect(actor, () => shiftIntent(actor, amount));
}

function feintIntent(target) {
  const entry = getLeadEnemyEntry(target);
  if (!entry || isActorBroken(target)) return;
  shiftIntent(target, -Math.min(1, Math.max(0, entry.countdown)));
  weakenIntent(target);
}

function weakenIntent(target) {
  const entry = getLeadEnemyEntry(target);
  if (!entry || isActorBroken(target)) return;
  entry.damageMultiplier = (entry.damageMultiplier ?? 1) * 0.75;
  recordCombatEffect(target, () => weakenIntent(target));
  addLog(`佯攻扰乱了${target.name}的「${intentOf(target, entry).name}」，伤害变为原本的 ${formatPercent(entry.damageMultiplier)}。`, "good");
}

function disruptIntent(target) {
  const accumulated = getLeadEnemyEntry(target)?.interruptDamage || 0;
  if (!accumulated || isActorBroken(target)) return;
  recordCombatEffect(target, () => disruptIntent(target));
  addInterruptProgress(target, accumulated * 0.5, { allowDue: true });
}

function applySpecialCardEffect(card, target) {
  const player = state.player;
  switch (card.effect) {
    case "lingeringMind":
    case "wayOfSword":
    case "hatred":
    case "rage":
    case "bruteSurvival":
      setNextCardEffect(player, card.effect);
      break;
    case "revenge":
    case "adrenaline":
    case "overdrawFuture":
    case "fleshCurse":
      setTimedCardEffect(player, card, target);
      break;
    case "unyielding":
      gainTolerance(player, player.pain);
      break;
    case "regulateBreath":
      clearTolerance(player);
      break;
    case "feint":
      feintIntent(target);
      break;
    case "disrupt":
      disruptIntent(target);
      break;
    case "painReflex":
      damagePlayer(6, card.name, { preserveBreakProgress: true });
      break;
    case "transferPain":
      dealEffectDamage(target, spendPain(player, Infinity), card.name, { fromCard: true });
      break;
    case "reversePain":
      gainTolerance(player, spendPain(player, Infinity));
      break;
    case "painCycle": {
      const record = state.painCycles.get(card.instance);
      if (record) {
        state.painCycles.delete(card.instance);
        const effects = [...record.effects];
        let applied = 0;
        for (const replay of effects) {
          if (!BattleField.present(target)) break;
          replay();
          applied++;
        }
        addLog(`苦痛轮回复现了 ${applied} 项效果。`, "good");
      } else if (card.instance) {
        state.painCycles.set(card.instance, { targetId: target.id, effects: combatEffectsFor(target) });
        addLog(`苦痛轮回开始记录${target.name}在这一时刻所受的效果。`, "good");
      }
      break;
    }
    case "wormInfestation": {
      const wounds = target.wounds || 0;
      dealEffectDamage(target, wounds * 3, card.name, { fromCard: true });
      changeCombatStacks(target, "wounds", -wounds);
      changeCombatStacks(target, "worms", wounds);
      break;
    }
    case "wormBurst": {
      const worms = target.worms || 0;
      changeCombatStacks(target, "worms", -worms);
      dealEffectDamage(target, worms * 5, card.name, { fromCard: true });
      if (BattleField.present(target)) enterEnemyBreak(target, card.name);
      break;
    }
    case "absorbWorm":
      dealEffectDamage(target, 2, card.name, { fromCard: true });
      healActor(player, 5, card.name);
      break;
    case "echo":
      if (state.lastOtherCard && state.discard.includes(state.lastOtherCard)) {
        returnPlayedCardToHand(getBattleCard(state.lastOtherCard), "由回响取回");
      } else addLog("上一张使用的其他卡牌已经不在弃牌堆。");
      break;
  }
}

function tickCardEffects(joined, brokenActors, infestedActors) {
  const player = state.player;
  if (player.overdrawFuture?.until >= state.node) {
    damagePlayer(4, "透支未来", { preserveBreakProgress: true });
    if (player.hp > 0) drawCardEffect(1, "你透支未来");
  }
  for (const actor of state.actors.slice(1)) {
    if (!BattleField.present(actor) || joined.includes(actor)) continue;
    if (infestedActors.has(actor) && actor.worms > 0) {
      changeCombatStacks(actor, "worms", -1);
      if (!brokenActors.has(actor)) reducePoise(actor, "蠕虫寄生");
    }
    if (actor.ignition > 0) {
      playStatusVfx("ignition", actor);
      dealEffectDamage(actor, 2, "点燃", { element: "fire", skipInterrupt: true });
      addInterruptProgress(actor, 2, { allowDue: true });
    }
  }
}

function reducePoise(actor, source) {
  if (isActorBroken(actor)) return;
  actor.poise = Math.max(0, (actor.poise ?? getEnemyMaxPoise(actor)) - 1);
  recordCombatEffect(actor, () => reducePoise(actor, source));
  addLog(`${source}撼动${actor.name}：韧性降至 ${actor.poise}/${getEnemyMaxPoise(actor)}。`, "good");
  if (!actor.poise) enterEnemyBreak(actor, source, false);
}
