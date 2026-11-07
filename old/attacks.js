// Attack accuracy, modifiers, damage, and attack-resolution rules.
const { format_attack_roll, format_attack_accuracy, format_attack_log } = require('./logs');

const get_attack_config = card => {
  const config = card.params?.attack;
  if (config) return config;
  return {
    accuracy: {
      hitThreshold: card.hitThreshold,
      critThreshold: card.critThreshold,
      attackerSpeedMultiplier: 1
    },
    defenseStat: 'resolve'
  };
};

const get_attack_accuracy_details = (attacker, defender, card, services) => {
  const config = get_attack_config(card);
  const accuracy = config.accuracy || {};
  const multiplier = accuracy.attackerSpeedMultiplier || 1;
  const [roll] = services.roll_dice_for_player(attacker, services.accuracyDieSides);
  const attackerSpeed = services.get_stat(attacker, 'speed');
  const defenderSpeed = services.get_stat(defender, 'speed');
  const result = roll.value + (attackerSpeed * multiplier) - defenderSpeed;
  const outcome = result >= accuracy.critThreshold
    ? 'CRIT'
    : result >= accuracy.hitThreshold
      ? 'HIT'
      : 'MISS';
  const rollBonus = roll.bonus
    ? ` ${roll.bonus > 0 ? '+' : '-'} ${Math.abs(roll.bonus)} bonus = ${roll.value}`
    : '';
  const speedFormula = multiplier === 1
    ? ` + Speed ${attackerSpeed}`
    : ` + (Speed ${attackerSpeed} × ${multiplier})`;

  return {
    outcome,
    result,
    rollText: format_attack_accuracy({
      roll: roll.raw,
      rollBonus,
      speedFormula,
      defenderSpeed,
      result,
      outcome
    })
  };
};

const get_power_modifier = (modifier, attacker, services) => {
  if (!modifier) return { amount: 0, rolls: [] };
  let amount = modifier.flat || 0;
  const rolls = [];
  if (modifier.dice) {
    const parsedDice = services.parse_dice_expression(modifier.dice);
    const diceRolls = services.roll_dice_for_player(attacker, parsedDice.sides, parsedDice.count);
    const total = diceRolls.reduce((sum, roll) => sum + roll.value, 0);
    amount += total;
    const rollText = format_attack_roll({
      expression: parsedDice.expression,
      rolls: diceRolls,
      total
    });
    if (rollText) rolls.push(rollText);
  }
  if (modifier.addStat) amount += services.get_stat(attacker, modifier.addStat);
  if (modifier.perAlignment) {
    amount += services.count_alignment(attacker, modifier.perAlignment.alignment)
      * modifier.perAlignment.amount;
  }
  return { amount, rolls };
};

const apply_permanent_stat_changes = (changes, attacker, defender, state, services, timing) => {
  (changes || [])
    .filter(change => change.timing === timing)
    .forEach(change => {
      const target = change.target === 'defender' ? defender : attacker;
      services.modify_permanent_stat(state, target, change.stat, change.amount);
    });
};

const resolve_attack = (state, attacker, defender, card, services) => {
  const config = get_attack_config(card);
  attacker.tempStats = attacker.tempStats || {};
  defender.tempStats = defender.tempStats || {};
  const attackAccuracy = get_attack_accuracy_details(attacker, defender, card, services);
  const accuracy = config.accuracy || {};
  const opponentId = defender.id;
  if (attackAccuracy.outcome === 'MISS') {
    attacker.tempStats = {};
    defender.tempStats = {};
    state.combatLog.push({
      text: format_attack_log({
        playerId: attacker.id,
        attackName: card.name,
        accuracy: attackAccuracy.rollText,
        targetId: opponentId,
        damage: 0,
        before: defender.stats.vitality,
        after: defender.stats.vitality
      }),
      pId: attacker.id
    });
    return 0;
  }

  const isCritical = attackAccuracy.outcome === 'CRIT';
  const onHit = config.onHit || {};
  const onCrit = isCritical ? config.onCrit || {} : {};
  const permanentChanges = onCrit.permanentStatChanges || [];
  apply_permanent_stat_changes(permanentChanges, attacker, defender, state, services, 'beforeDamage');

  const attackPowerModifier = get_power_modifier(onHit.powerModifier, attacker, services);
  const criticalPowerModifier = get_power_modifier(onCrit.powerModifier, attacker, services);
  const damageRolls = [...attackPowerModifier.rolls, ...criticalPowerModifier.rolls];
  const defenseStat = config.defenseStat || 'resolve';
  let damage = services.get_stat(attacker, 'power')
    + attackPowerModifier.amount
    + criticalPowerModifier.amount
    - services.get_stat(defender, defenseStat);

  const damageDice = isCritical ? onCrit.damageDice : onHit.damageDice;
  if (damageDice) {
    const parsedDice = services.parse_dice_expression(damageDice);
    const rolls = services.roll_dice_for_player(attacker, parsedDice.sides, parsedDice.count);
    damage = rolls.reduce((total, roll) => total + roll.value, 0);
    const rollText = format_attack_roll({
      expression: parsedDice.expression,
      rolls,
      total: damage
    });
    if (rollText) damageRolls.push(rollText);
  } else if (isCritical && onCrit.damageMultiplier) {
    damage *= onCrit.damageMultiplier;
  }

  damage = Math.max(0, damage);
  const damageResult = services.resolve_damage(state, opponentId, damage, 'ATTACK', {
    sourceId: attacker.id,
    suppressLog: true
  });
  if (onCrit.healFractionOfDamage) {
    const healing = Math.floor(damageResult.damageTaken * onCrit.healFractionOfDamage);
    if (healing > 0) services.heal_vitality(attacker, healing, state);
  }

  const selfDamageResult = onCrit.selfDamage
    ? services.resolve_damage(state, attacker.id, onCrit.selfDamage, 'ABILITY', {
      sourceId: defender.id,
      suppressLog: true
    })
    : null;
  apply_permanent_stat_changes(permanentChanges, attacker, defender, state, services, 'afterDamage');
  services.clear_calculation_stats(attacker, defender);

  state.combatLog.push({
    text: format_attack_log({
      playerId: attacker.id,
      attackName: card.name,
      accuracy: attackAccuracy.rollText,
      damageRoll: damageRolls.join('; ') || null,
      targetId: damageResult.targetId,
      damage: damageResult.damageTaken,
      before: damageResult.vitalityBefore,
      after: damageResult.vitalityAfter,
      selfDamageResult
    }),
    pId: attacker.id
  });
  return damageResult.finalAmount;
};

module.exports = { get_attack_accuracy_details, resolve_attack };
