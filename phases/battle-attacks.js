const GAME_RULES = require('../constants');
const { GAME_PHASES } = require('../game-state');
const { count_alignment } = require('./battle-alignments');
const { roll_dice_for_player, parse_dice_expression } = require('../dice-helper');
const {
  consume_bonus_details, battle_heal, increase_power, decrease_power,
  increase_resolve, decrease_resolve, increase_speed, decrease_speed,
  gain_mana, spend_mana, gain_faith, spend_faith,
  increase_maximum_vitality, decrease_maximum_vitality, decrease_vitality
} = require('../player-statistics');

function create_attack_handlers(dependencies) {
  const { resolve_damage, request_ichor } = dependencies;

  function get_attack_accuracy_modifiers(attacker, defender, card) {
    if (!attacker.selected_monster || !defender.selected_monster) {
      throw new Error('Both players must have a selected Monster.');
    }
    if (card.sub_type !== 'ATTACK' || card.effect_type !== 'ATTACK') {
      throw new TypeError('Accuracy checks require an Attack card.');
    }
    const accuracy = card.params.attack.accuracy;
    const attack_speed = player => player.stats.current.speed + player.bonuses.stats.speed
      .filter(bonus => bonus.scope === 'ATTACK')
      .reduce((total, bonus) => total + bonus.amount, 0);
    return {
      attacker_speed: attack_speed(attacker) * accuracy.attacker_speed_multiplier,
      defender_speed: attack_speed(defender)
    };
  }

  function roll_effect_dice(player, expression, dice_rolls, purpose) {
    if (typeof expression !== 'string') throw new Error('Card dice require a dice expression.');
    const parsed = parse_dice_expression(expression);
    if (parsed.fixedValue !== null) return parsed.fixedValue;
    const rolls = roll_dice_for_player(player, parsed.sides, parsed.count);
    const total = rolls.reduce((sum, roll) => sum + roll.value, 0);
    dice_rolls.push({ player_id: player.player_id, purpose, expression: parsed.expression, rolls, total });
    return total;
  }

  function calculate_temporary_state(game, player, selected_stat, modifiers, dice_rolls = []) {
    if (!Object.hasOwn(player.stats.current, selected_stat)) {
      throw new Error(`Unknown player stat: ${selected_stat}`);
    }
    const values = { ...player.stats.current };
    for (const stat of Object.keys(values)) {
      values[stat] += player.bonuses.stats[stat]
        .filter(bonus => bonus.materialized !== true)
        .reduce((total, bonus) => total + bonus.amount, 0);
    }
    for (const modifier of modifiers) {
      if (!Object.hasOwn(values, modifier.stat)) throw new Error(`Unknown player stat: ${modifier.stat}`);
      if (modifier.type === 'MULTIPLY') continue;
      if (modifier.type === 'FLAT') values[modifier.stat] += modifier.amount;
      else if (modifier.type === 'STAT') {
        if (!Object.hasOwn(values, modifier.source_stat)) throw new Error(`Unknown player stat: ${modifier.source_stat}`);
        values[modifier.stat] += values[modifier.source_stat];
      }
      else if (modifier.type === 'DICE') {
        values[modifier.stat] += roll_effect_dice(player, modifier.dice, dice_rolls, modifier.stat);
      }
      else if (modifier.type === 'ALIGNMENT') {
        values[modifier.stat] += count_alignment(game, modifier.alignments, true) * modifier.amount;
      } else throw new Error(`Unsupported temporary modifier: ${modifier.type}`);
    }
    for (const modifier of modifiers) {
      if (modifier.type !== 'MULTIPLY') continue;
      if (typeof modifier.factor !== 'number') throw new Error('Temporary multiplier requires a factor.');
      values[modifier.stat] *= modifier.factor;
    }
    return values[selected_stat];
  }

  function validate_attack_effects(player, effects, is_hit) {
    if (!effects || !Array.isArray(effects.modifiers)
        || !Array.isArray(effects.before_damage) || !Array.isArray(effects.after_damage)) {
      throw new Error('Attack card effects are not implemented or have invalid configuration.');
    }
    if (Object.keys(effects).some(key => !['damage', 'damage_multiplier', 'modifiers', 'before_damage', 'after_damage'].includes(key))
        || !Object.hasOwn(effects, 'damage')) {
      throw new Error('Unsupported attack card effect configuration.');
    }
    if (Object.hasOwn(effects, 'damage_multiplier')
        && (is_hit || typeof effects.damage_multiplier !== 'number')) {
      throw new Error('Attack damage multiplier must be a Crit effect with a numeric value.');
    }
    if (is_hit && effects.damage === null) throw new Error('Attack hit damage is required.');
    if (effects.damage !== null) {
      if (effects.damage.type === 'STAT') {
        if (!Object.hasOwn(player.stats.current, effects.damage.attack_stat)
            || !Object.hasOwn(player.stats.current, effects.damage.defense_stat)) {
          throw new Error('Attack damage requires valid stats.');
        }
      } else if (effects.damage.type === 'DICE') {
        if (typeof effects.damage.dice !== 'string') throw new Error('Attack damage requires a dice expression.');
        parse_dice_expression(effects.damage.dice);
      } else throw new Error(`Unsupported attack damage: ${effects.damage.type}`);
    }
    for (const modifier of effects.modifiers) {
      if (!['attacker', 'defender'].includes(modifier.target)
          || !Object.hasOwn(player.stats.current, modifier.stat)
          || !['FLAT', 'STAT', 'DICE', 'ALIGNMENT', 'MULTIPLY'].includes(modifier.type)) {
        throw new Error('Invalid temporary stat modifier.');
      }
      if (modifier.type === 'STAT' && !Object.hasOwn(player.stats.current, modifier.source_stat)) {
        throw new Error('Unknown source stat for temporary modifier.');
      }
      if (modifier.type === 'DICE') {
        if (typeof modifier.dice !== 'string') throw new Error('Temporary modifier requires a dice expression.');
        parse_dice_expression(modifier.dice);
      }
      if (['FLAT', 'ALIGNMENT'].includes(modifier.type) && typeof modifier.amount !== 'number') {
        throw new Error('Temporary modifier requires an amount.');
      }
      if (modifier.type === 'MULTIPLY' && typeof modifier.factor !== 'number') {
        throw new Error('Temporary multiplier requires a factor.');
      }
      if (modifier.type === 'ALIGNMENT'
          && (!Array.isArray(modifier.alignments)
            || modifier.alignments.some(alignment => !GAME_RULES.ALIGNMENTS.includes(alignment)))) {
        throw new Error('Temporary modifier requires valid Alignments.');
      }
    }
    for (const effect of [...effects.before_damage, ...effects.after_damage]) {
      if (!['attacker', 'defender'].includes(effect.target)
          || !['STAT_CHANGE', 'HEAL_DAMAGE', 'VITALITY_LOSS'].includes(effect.type)) {
        throw new Error('Unsupported attack effect.');
      }
      if (effect.type === 'STAT_CHANGE'
          && !['power', 'resolve', 'speed', 'mana', 'faith', 'maximum_vitality'].includes(effect.stat)) {
        throw new Error('Unsupported attack stat change.');
      }
      if (effect.type === 'STAT_CHANGE' && typeof effect.amount !== 'number') {
        throw new Error('Attack stat change requires an amount.');
      }
      if (effect.type === 'HEAL_DAMAGE' && typeof effect.fraction !== 'number') {
        throw new Error('Damage-based healing requires a fraction.');
      }
      if (effect.type === 'VITALITY_LOSS' && (typeof effect.amount !== 'number' || effect.amount < 0)) {
        throw new Error('Vitality loss requires a non-negative amount.');
      }
      if (effect.type === 'HEAL_DAMAGE' && effects.before_damage.includes(effect)) {
        throw new Error('Damage-based healing must occur after damage.');
      }
    }
  }

  function apply_attack_effects(game, attacker_id, defender_id, effects, damage, effect_changes, timing) {
    const stat_functions = {
      power: [increase_power, decrease_power],
      resolve: [increase_resolve, decrease_resolve],
      speed: [increase_speed, decrease_speed],
      mana: [gain_mana, (player, value) => spend_mana(player, value, game)],
      faith: [gain_faith, spend_faith],
      maximum_vitality: [increase_maximum_vitality, decrease_maximum_vitality]
    };
    for (const effect of effects) {
      const player = game.players[effect.target === 'attacker' ? attacker_id : defender_id];
      const stat = effect.type === 'STAT_CHANGE' ? effect.stat : 'vitality';
      const before = player.stats.current[stat];
      let bonus_sources = [];
      if (effect.type === 'STAT_CHANGE') {
        const change = effect.amount >= 0 ? stat_functions[effect.stat][0] : stat_functions[effect.stat][1];
        if (change(player, Math.abs(effect.amount), game) === false) {
          throw new Error(`Not enough ${effect.stat} for the attack effect.`);
        }
      } else if (effect.type === 'HEAL_DAMAGE') {
        const amount = damage * effect.fraction;
        bonus_sources = battle_heal(
          player,
          game.rules.round_up ? Math.ceil(amount) : Math.floor(amount),
          game
        ).bonus_sources;
      } else if (effect.type === 'VITALITY_LOSS') {
        decrease_vitality(player, effect.amount, game);
      }
      const after = player.stats.current[stat];
      effect_changes.push({
        type: effect.type, player_id: player.player_id, timing, stat, before, after,
        amount: after - before,
        ...(bonus_sources.length > 0 ? { bonus_sources } : {}),
        ...(effect.type === 'STAT_CHANGE' ? { requested_amount: effect.amount } : {})
      });
    }
  }

  function calculate_attack_stat(game, player, selected_stat, modifiers, dice_rolls, stat_bonus_sources) {
    const required_stats = new Set([selected_stat]);
    let previous_count;
    do {
      previous_count = required_stats.size;
      for (const modifier of modifiers) {
        if (required_stats.has(modifier.stat) && modifier.type === 'STAT') {
          required_stats.add(modifier.source_stat);
        }
      }
    } while (required_stats.size !== previous_count);
    const value = calculate_temporary_state(
      game, player, selected_stat,
      modifiers.filter(modifier => required_stats.has(modifier.stat)), dice_rolls
    );
    for (const stat of required_stats) {
      const { bonus_sources } = consume_bonus_details(player, stat, player.bonuses.stats);
      stat_bonus_sources.push(...bonus_sources.map(bonus => ({ ...bonus, player_id: player.player_id, stat })));
    }
    return value;
  }

  function validate_attack(game, attacker_id, card) {
    if (game.current_phase !== GAME_PHASES.BATTLE) {
      throw new Error('Attack accuracy checks require the Battle phase.');
    }
    if (attacker_id !== 'p1' && attacker_id !== 'p2') {
      throw new Error('Invalid attacking player.');
    }
    const attacker = game.players[attacker_id];
    const defender = game.players[attacker_id === 'p1' ? 'p2' : 'p1'];
    get_attack_accuracy_modifiers(attacker, defender, card);
    const { on_hit, on_crit } = card.params.attack;
    validate_attack_effects(attacker, on_hit, true);
    validate_attack_effects(attacker, on_crit, false);
    if (attacker.bonuses.roll.some(bonus => (
      !Number.isFinite(bonus.amount)
      || (bonus.remaining_uses !== null
        && (!Number.isInteger(bonus.remaining_uses) || bonus.remaining_uses < 1))
    ))) {
      throw new TypeError('Roll bonuses must have a finite amount and positive remaining uses or no limit.');
    }
  }

  function attack(game, attacker_id, card, eligible_responses = [], defer_battle_end = false) {
    validate_attack(game, attacker_id, card);
    const attacker = game.players[attacker_id];
    const defender = game.players[attacker_id === 'p1' ? 'p2' : 'p1'];
    const modifiers = get_attack_accuracy_modifiers(attacker, defender, card);
    const accuracy_bonus_sources = [attacker, defender].flatMap(player => player.bonuses.stats.speed
      .filter(bonus => bonus.scope === 'ATTACK' && bonus.amount !== 0)
      .map(bonus => ({ id: bonus.id, amount: bonus.amount, player_id: player.player_id })));
    const { on_hit, on_crit } = card.params.attack;
    const [roll] = roll_dice_for_player(attacker, GAME_RULES.DICE_ACCURACY_CHECK);
    const total = roll.value + modifiers.attacker_speed - modifiers.defender_speed;
    const { hit_threshold, crit_threshold } = card.params.attack.accuracy;
    const outcome = total >= crit_threshold ? 'CRIT' : total >= hit_threshold ? 'HIT' : 'MISS';
    const dice_rolls = [];
    const effect_changes = [];
    const stat_bonus_sources = [];
    const damage_bonuses = [];
    if (outcome === 'MISS') return { roll, modifiers, total, outcome, damage: 0, dice_rolls, effect_changes,
      accuracy_bonus_sources, stat_bonus_sources, damage_bonuses };
    const critical = outcome === 'CRIT';
    const effects = critical ? [on_hit, on_crit] : [on_hit];
    const damage_config = critical && on_crit.damage !== null ? on_crit.damage : on_hit.damage;
    return continue_attack(game, {
      attacker_id, defender_id: defender.player_id, effects, damage_config, critical, on_crit,
      card_instance_id: card.instance_id,
      source_card: card,
      roll, modifiers, total, outcome, dice_rolls, effect_changes, accuracy_bonus_sources,
      stat_bonus_sources, damage_bonuses, eligible_responses, defer_battle_end, next_before_effect: 0
    });
  }

  function continue_attack(game, state) {
    const { attacker_id, defender_id, effects, damage_config, critical, on_crit,
      roll, modifiers, total, outcome, dice_rolls, effect_changes, accuracy_bonus_sources,
      stat_bonus_sources, damage_bonuses, eligible_responses, defer_battle_end,
      card_instance_id, source_card } = state;
    const attacker = game.players[attacker_id];
    const defender = game.players[defender_id];
    const target_vitality_before = defender.stats.current.vitality;
    const before_effects = effects.flatMap(effect => effect.before_damage);
    while (state.next_before_effect < before_effects.length) {
      const effect = before_effects[state.next_before_effect];
      state.next_before_effect += 1;
      const player_id = effect.target === 'attacker' ? attacker_id : defender_id;
      const vitality_before = game.players[player_id].stats.current.vitality;
      apply_attack_effects(game, attacker_id, defender_id, [effect], 0, effect_changes, 'before_damage');
      if (vitality_before > 0 && request_ichor(game, player_id, { type: 'ATTACK_BEFORE', state })) {
        return { roll, modifiers, total, outcome, damage: { pending: true }, dice_rolls, effect_changes,
          accuracy_bonus_sources, stat_bonus_sources, damage_bonuses };
      }
    }
    let base_damage;
    if (damage_config.type === 'DICE') {
      base_damage = roll_effect_dice(attacker, damage_config.dice, dice_rolls, 'damage');
    } else {
      const temporary_modifiers = effects.flatMap(effect => effect.modifiers);
      const attack_value = calculate_attack_stat(game, attacker, damage_config.attack_stat,
        temporary_modifiers.filter(modifier => modifier.target === 'attacker'), dice_rolls, stat_bonus_sources);
      const defense_value = calculate_attack_stat(game, defender, damage_config.defense_stat,
        temporary_modifiers.filter(modifier => modifier.target === 'defender'), dice_rolls, stat_bonus_sources);
      base_damage = Math.max(0, attack_value - defense_value);
    }
    if (critical && Object.hasOwn(on_crit, 'damage_multiplier')) {
      base_damage *= on_crit.damage_multiplier;
    }
    const damage = resolve_damage(game, 'ATTACK', attacker_id, defender.player_id, {
      amount: base_damage,
      defender_id: defender.player_id,
      source_player_id: attacker_id,
      source_zone_index: attacker.field_card_slots.findIndex(slot => (
        slot?.instance_id === card_instance_id
      )),
      after_damage: effects.flatMap(effect => effect.after_damage),
      effect_changes, damage_bonuses,
      defer_battle_end
    }, source_card, eligible_responses);
    const damage_target_vitality = {
      target_id: defender.player_id,
      before: target_vitality_before,
      after: defender.stats.current.vitality
    };
    return { roll, modifiers, total, outcome, damage, damage_target_vitality, dice_rolls, effect_changes,
      accuracy_bonus_sources, stat_bonus_sources, damage_bonuses };
  }

  return {
    get_attack_accuracy_modifiers,
    roll_effect_dice,
    calculate_temporary_state,
    validate_attack_effects,
    apply_attack_effects,
    calculate_attack_stat,
    validate_attack,
    attack,
    continue_attack
  };
}

module.exports = { create_attack_handlers };
