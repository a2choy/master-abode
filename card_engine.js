const helpers = require('./helper');

const ATTACK_LOG_TEMPLATES = {
  attack: 'Player {playerId} used {attackName}: {accuracy}{damageRoll}. Player {targetId} took {damage} attack damage; Vitality {before} → {after}{outcome}.{selfDamage}',
  accuracy: 'd20 rolled {roll}{rollBonus}{speedFormula} − Speed {defenderSpeed} = {result} ({outcome})',
  damageRoll: '; {roll}',
  selfDamage: ' Player {playerId} also took {damage} self damage; Vitality {before} → {after}.'
};

const format_dice_roll = ({ expression, rolls, total }) => {
  if (!expression || rolls.length === 0) return null;
  const formattedRolls = rolls.map(({ raw, bonus, value }) => (
    bonus
      ? `${raw} ${bonus > 0 ? '+' : '-'} ${Math.abs(bonus)} bonus = ${value}`
      : String(raw)
  ));
  const result = rolls.length === 1
    ? formattedRolls[0]
    : `[${formattedRolls.join(', ')}] = ${total}`;
  return `${expression} rolled ${result}`;
};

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
  const [roll] = services.roll_dice_for_player_with_details(
    attacker,
    services.accuracyDieSides
  );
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
    rollText: ATTACK_LOG_TEMPLATES.accuracy
      .replace('{roll}', roll.raw)
      .replace('{rollBonus}', rollBonus)
      .replace('{speedFormula}', speedFormula)
      .replace('{defenderSpeed}', defenderSpeed)
      .replace('{result}', result)
      .replace('{outcome}', outcome)
  };
};

const format_attack_log = ({
  playerId,
  attackName,
  accuracy,
  damageRoll = null,
  targetId,
  damage,
  before,
  after,
  selfDamageResult = null
}) => {
  const selfDamage = selfDamageResult?.damageTaken
    ? ATTACK_LOG_TEMPLATES.selfDamage
      .replace('{playerId}', playerId)
      .replace('{damage}', selfDamageResult.damageTaken)
      .replace('{before}', selfDamageResult.vitalityBefore)
      .replace('{after}', selfDamageResult.vitalityAfter)
    : '';
  return ATTACK_LOG_TEMPLATES.attack
    .replace('{playerId}', playerId)
    .replace('{attackName}', attackName)
    .replace('{accuracy}', accuracy)
    .replace('{damageRoll}', damageRoll ? ATTACK_LOG_TEMPLATES.damageRoll.replace('{roll}', damageRoll) : '')
    .replace('{targetId}', targetId)
    .replace('{damage}', damage)
    .replace('{before}', before)
    .replace('{after}', after)
    .replace('{outcome}', damage > 0 && after === 0 ? ' (knocked out)' : '')
    .replace('{selfDamage}', selfDamage);
};

const get_power_modifier = (modifier, attacker, services) => {
  if (!modifier) return { amount: 0, rolls: [] };
  let amount = modifier.flat || 0;
  const rolls = [];
  if (modifier.dice) {
    const diceResult = services.roll_dice_expression(modifier.dice, attacker);
    amount += diceResult.total;
    const rollText = format_dice_roll(diceResult);
    if (rollText) rolls.push(rollText);
  }
  if (modifier.addStat) amount += services.get_stat(attacker, modifier.addStat);
  if (modifier.perPresence) {
    amount += services.get_element_presence(attacker, modifier.perPresence.element)
      * modifier.perPresence.amount;
  }
  return { amount, rolls };
};

const resolve_resource_effect = (card, player, services, selectedResource = null) => {
  const params = card.params || {};
  const hasCondition = params.conditionElement;
  if (hasCondition && services.get_element_presence(player, hasCondition) <= 0) {
    return null;
  }

  const resourceChoices = params.choices || [];
  if (resourceChoices.length > 0 && !resourceChoices.includes(selectedResource)) {
    return { choices: resourceChoices };
  }

  const resource = selectedResource || params.type || params.resource || 'mana';
  let amount = params.amount ?? 1;
  if (params.dice) amount = services.roll_dice_expression(params.dice, player).total;
  else if (params.scalingElement) {
    amount = services.get_element_presence(player, params.scalingElement)
      * (params.amountPer ?? 1);
  }

  return { resource, amount };
};

const resolve_stat_effect = (card, player, services) => {
  const params = card.params || {};
  const stats = params.stats || [params.stat || 'power'];
  const amount = params.scalingElement
    ? services.get_element_presence(player, params.scalingElement) * (params.amountPer ?? 1)
    : params.amount ?? 0;
  const duration = params.duration || 'turn_calculation';

  return {
    amount,
    choices: params.choices || [],
    changes: stats.map(stat => ({
      stat,
      amount,
      duration
    }))
  };
};

const resolve_terraform_and_align_effect = (card, services) => ({
  elements: card.params?.elements || services.elements,
  targets: services.get_abode_targets()
});

const resolve_shuffle_and_search_effect = (card, services) => ({
  targets: services.get_shuffle_search_targets(card.params?.targetElement)
});

const resolve_healing_effect = (card, player, services) => {
  const params = card.params || {};
  if (params.conditionElement
      && services.get_element_presence(player, params.conditionElement) <= 0) {
    return null;
  }
  if (params.dice) return services.roll_dice_expression(params.dice, player).total;
  return params.flat || 0;
};

const count_unique_elements = (elements, get_element_presence) => (
  [...new Set(elements)].filter(element => get_element_presence(element) > 0).length
);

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
  apply_permanent_stat_changes(
    permanentChanges, attacker, defender, state, services, 'beforeDamage'
  );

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
    const diceResult = services.roll_dice_expression(damageDice, attacker);
    damage = diceResult.total;
    const rollText = format_dice_roll(diceResult);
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
  apply_permanent_stat_changes(
    permanentChanges, attacker, defender, state, services, 'afterDamage'
  );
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

module.exports = {
  get_attack_accuracy_details,
  resolve_resource_effect,
  resolve_stat_effect,
  resolve_terraform_and_align_effect,
  resolve_shuffle_and_search_effect,
  resolve_healing_effect,
  count_unique_elements,
  resolve_attack
};
