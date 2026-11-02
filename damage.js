// Damage calculation, prevention, reductions, and damage-triggered effects.
const GAME_RULES = require('./constants');

const createDamage = ({
  getAttackDamageBonus,
  loseVitality,
  spendMana,
  rollDiceForPlayer,
  queueMonsterStatChoice,
  queuePendingInteraction,
  formatSpellRoll,
  formatSpellDamageLog
}) => {
  const get_damage_to_mana_treasure = target => (target.fieldZones || []).find(card => (
    card && !card.isFaceDown && card.effectType === 'DAMAGE_TO_MANA'
  ));

  const get_damage_prevention_treasure = (target, turnNumber) => (target.fieldZones || []).find(card => (
    card && !card.isFaceDown && card.effectType === 'D20_DAMAGE_PREVENTION'
      && card.lastUsedTurn !== turnNumber
  ));

  const apply_mana_damage_absorption = (target, amount, state) => {
    const treasure = get_damage_to_mana_treasure(target);
    if (!treasure || amount <= 0) return { amount, manaSpent: 0 };
    const manaSpent = Math.min(target.stats.mana, amount);
    if (manaSpent > 0) spendMana(target, manaSpent, state);
    const remaining = amount - manaSpent;
    if (target.stats.mana === 0) {
      const slot = target.fieldZones.indexOf(treasure);
      if (slot !== -1) {
        target.fieldZones[slot] = null;
        target.reliquary.push(treasure);
      }
    }
    return { amount: remaining, manaSpent };
  };

  const apply_damage_prevention_and_reflection = (state, targetId, type, sourceId, amount) => {
    let finalTargetId = targetId;
    let finalAmount = amount;
    if (state.phase === 'BATTLE'
        && GAME_RULES.BATTLE_FIRST_TURN_DAMAGE_IMMUNITY
        && state.turnNumber === 1) {
      finalAmount = 0;
    }
    if (state.preventNextDamage) {
      finalAmount = 0;
      state.preventNextDamage = false;
    } else if (state.reflectNextSpellDamage && type === 'SPELL') {
      finalTargetId = sourceId || (targetId === 'p1' ? 'p2' : 'p1');
      state.reflectNextSpellDamage = false;
    }
    return { targetId: finalTargetId, amount: finalAmount };
  };

  const apply_next_spell_damage_modifier = (state, type, amount) => {
    if (type !== 'SPELL' || !state.nextSpellDamageModifier) return amount;
    const modifier = state.nextSpellDamageModifier;
    state.nextSpellDamageModifier = null;
    return Math.max(0, amount + modifier.amount);
  };

  const apply_damage_reduction = (target, type, amount) => {
    let reducedAmount = amount;
    if (target.monster?.name === 'Armor' && reducedAmount >= 2) reducedAmount -= 1;
    if (type === 'ATTACK'
        && target.monster?.name === 'Celestial Maiden'
        && reducedAmount > 0) reducedAmount = 1;
    return reducedAmount;
  };

  const resolve_damage_taken_triggers = (state, target, type, damageTaken) => {
    if (damageTaken > 0 && type === 'SPELL' && target.monster?.name === 'Salamander') {
      queueMonsterStatChoice(state, target.id, 'Salamander gained +1 to a chosen stat after taking Spell damage.');
    }
    if (damageTaken <= 0 || !target?.fieldZones) return;
    const adrenalineSlot = target.fieldZones.findIndex(card => (
      card?.isFaceDown && card.handlerName === 'handle_adrenaline'
    ));
    if (adrenalineSlot === -1) return;
    queuePendingInteraction(state, 'REACTION', target.id, {
      event: 'DAMAGE',
      counters: [{
        index: adrenalineSlot,
        name: target.fieldZones[adrenalineSlot].name,
        handlerName: target.fieldZones[adrenalineSlot].handlerName
      }],
      fieldInterrupts: [],
      passOnly: false,
      sourcePlayerId: null,
      card: null,
      damageTaken
    });
  };

  const resolve_damage = (state, targetId, amount, type = 'ATTACK', options = {}) => {
    const initialTarget = state.players[targetId];
    const preventionTreasure = !options.skipTreasureReactions
      ? get_damage_prevention_treasure(initialTarget, state.turnNumber)
      : null;
    if (preventionTreasure && amount > 0) {
      preventionTreasure.lastUsedTurn = state.turnNumber;
      queuePendingInteraction(state, 'HYPER_SPEED_CHOICE', targetId, {
        targetId,
        amount,
        damageType: type,
        options: { ...options, skipTreasureReactions: true },
        treasure: preventionTreasure
      });
      return {
        targetId,
        finalAmount: amount,
        damageTaken: 0,
        vitalityBefore: initialTarget.stats.vitality,
        vitalityAfter: initialTarget.stats.vitality,
        pending: true
      };
    }
    let finalAmount = Math.max(0, amount);
    if (type === 'ATTACK' && options.sourceId) {
      const attacker = state.players[options.sourceId];
      finalAmount += getAttackDamageBonus(attacker || {});
    }
    finalAmount = apply_next_spell_damage_modifier(state, type, finalAmount);

    const damage = apply_damage_prevention_and_reflection(
      state, targetId, type, options.sourceId, finalAmount
    );
    const target = state.players[damage.targetId];
    finalAmount = apply_damage_reduction(target, type, damage.amount);
    const manaAbsorption = apply_mana_damage_absorption(target, finalAmount, state);
    finalAmount = manaAbsorption.amount;
    const vitalityBefore = target.stats.vitality;
    const damageTaken = loseVitality(target, finalAmount, state);
    const result = {
      targetId: damage.targetId,
      finalAmount,
      damageTaken,
      vitalityBefore,
      vitalityAfter: target.stats.vitality
      ,
      manaSpent: manaAbsorption.manaSpent
    };
    if (!options.suppressLog) {
      const text = type === 'SPELL'
        ? formatSpellDamageLog({
          targetId: result.targetId,
          damage: result.damageTaken,
          before: result.vitalityBefore,
          after: result.vitalityAfter
        })
        : `Player ${result.targetId} took ${result.finalAmount} ${type} damage.`;
      state.combatLog.push({ text, pId: result.targetId });
    }
    resolve_damage_taken_triggers(state, target, type, damageTaken);
    return result;
  };

  const deal_damage = (state, targetId, amount, type = 'ATTACK', options = {}) => (
    resolve_damage(state, targetId, amount, type, options).finalAmount
  );

  const deal_spell_damage = (state, player, card, targetId, amount, options = {}) => {
    const result = resolve_damage(state, targetId, amount, 'SPELL', {
      sourceId: player.id,
      suppressLog: true
    });
    state.combatLog.push({
      text: formatSpellDamageLog({
        playerId: player.id,
        spellName: card.name,
        targetId: result.targetId,
        damage: result.damageTaken,
        before: result.vitalityBefore,
        after: result.vitalityAfter,
        roll: options.roll || null,
        details: options.details || ''
      }),
      pId: player.id
    });
    return result.finalAmount;
  };

  return { resolve_damage, deal_damage, deal_spell_damage };
};

module.exports = createDamage;
