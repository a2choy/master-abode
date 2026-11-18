const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { create_card_deck, draw_from_heart, shuffle_array, validate_tech_discard, discard_tech } = require('../decks');
const { roll_dice_for_player, parse_dice_expression } = require('../dice-helper');
const { log_action } = require('../log-and-replay');
const {
  decrease_vitality, consume_bonus_details, heal_vitality,
  increase_power, decrease_power, increase_resolve, decrease_resolve,
  increase_speed, decrease_speed, increase_maximum_vitality, decrease_maximum_vitality,
  gain_mana, spend_mana, gain_faith, spend_faith
} = require('../player-statistics');

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

function get_field_alignments(game) {
  const alignments = [];
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    const monster = player.selected_monster;
    if (monster !== null) {
      const monster_alignments = monster.alignment === 'ALL'
        ? GAME_RULES.ALIGNMENTS
        : [monster.alignment];
      const count = game.current_phase === GAME_PHASES.BATTLE && monster.id === 'M011' ? 3 : 1;
      for (let index = 0; index < count; index += 1) {
        alignments.push(...monster_alignments);
      }
    }

    for (const treasure of player.treasures) {
      if (treasure.effect_type === 'TREASURE_ALIGNMENT_CHOICE') {
        if (!GAME_RULES.ALIGNMENTS.includes(treasure.chosen_alignment)) {
          throw new Error('Crystal Terrarium requires a chosen alignment.');
        }
        alignments.push(treasure.chosen_alignment);
      }
    }
  }

  for (const abode of game.center_abode_slots) {
    if (abode === null) continue;
    if (abode.geomancy_on_top === null) {
      alignments.push(abode.base_alignment);
    } else if (abode.geomancy_on_top.params.alignment !== undefined) {
      alignments.push(abode.geomancy_on_top.params.alignment);
    }
  }
  return alignments;
}

function count_alignment(game, alignments) {
  const requested_alignments = new Set(alignments);
  return get_field_alignments(game).filter(alignment => requested_alignments.has(alignment)).length;
}

function count_unique_alignment(game) {
  return new Set(get_field_alignments(game)).size;
}

function get_attack_accuracy_modifiers(attacker, defender, card) {
  if (!attacker.selected_monster || !defender.selected_monster) {
    throw new Error('Both players must have a selected Monster.');
  }
  if (card.sub_type !== 'ATTACK' || card.effect_type !== 'ATTACK') {
    throw new TypeError('Accuracy checks require an Attack card.');
  }
  const accuracy = card.params.attack.accuracy;
  return {
    attacker_speed: attacker.stats.current.speed * accuracy.attacker_speed_multiplier,
    defender_speed: defender.stats.current.speed
  };
}

function roll_attack_dice(player, expression, dice_rolls, purpose) {
  if (typeof expression !== 'string') throw new Error('Attack dice require a dice expression.');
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
    values[stat] += player.bonuses.stats[stat].reduce((total, bonus) => total + bonus.amount, 0);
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
      values[modifier.stat] += roll_attack_dice(player, modifier.dice, dice_rolls, modifier.stat);
    }
    else if (modifier.type === 'ALIGNMENT') {
      values[modifier.stat] += count_alignment(game, modifier.alignments) * modifier.amount;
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
    mana: [gain_mana, spend_mana],
    faith: [gain_faith, spend_faith],
    maximum_vitality: [increase_maximum_vitality, decrease_maximum_vitality]
  };
  for (const effect of effects) {
    const player = game.players[effect.target === 'attacker' ? attacker_id : defender_id];
    const stat = effect.type === 'STAT_CHANGE' ? effect.stat : 'vitality';
    const before = player.stats.current[stat];
    if (effect.type === 'STAT_CHANGE') {
      const change = effect.amount >= 0 ? stat_functions[effect.stat][0] : stat_functions[effect.stat][1];
      if (change(player, Math.abs(effect.amount)) === false) {
        throw new Error(`Not enough ${effect.stat} for the attack effect.`);
      }
    } else if (effect.type === 'HEAL_DAMAGE') {
      const amount = damage * effect.fraction;
      heal_vitality(player, GAME_RULES.ATTACK_HEAL_ROUND_UP ? Math.ceil(amount) : Math.floor(amount));
    } else if (effect.type === 'VITALITY_LOSS') {
      decrease_vitality(player, effect.amount);
    }
    const after = player.stats.current[stat];
    effect_changes.push({
      type: effect.type, player_id: player.player_id, timing, stat, before, after,
      amount: after - before,
      ...(effect.type === 'STAT_CHANGE' ? { requested_amount: effect.amount } : {})
    });
  }
}

function calculate_attack_stat(game, player, selected_stat, modifiers, dice_rolls) {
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
    consume_bonus_details(player, stat, player.bonuses.stats);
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
  const { on_hit, on_crit } = card.params.attack;
  const [roll] = roll_dice_for_player(attacker, GAME_RULES.DICE_ACCURACY_CHECK);
  const total = roll.value + modifiers.attacker_speed - modifiers.defender_speed;
  const { hit_threshold, crit_threshold } = card.params.attack.accuracy;
  const outcome = total >= crit_threshold ? 'CRIT' : total >= hit_threshold ? 'HIT' : 'MISS';
  const dice_rolls = [];
  const effect_changes = [];
  if (outcome === 'MISS') return { roll, modifiers, total, outcome, damage: 0, dice_rolls, effect_changes };
  const critical = outcome === 'CRIT';
  const effects = critical ? [on_hit, on_crit] : [on_hit];
  const damage_config = critical && on_crit.damage !== null ? on_crit.damage : on_hit.damage;
  apply_attack_effects(game, attacker_id, defender.player_id,
    effects.flatMap(effect => effect.before_damage), 0, effect_changes, 'before_damage');
  let base_damage;
  if (damage_config.type === 'DICE') {
    base_damage = roll_attack_dice(attacker, damage_config.dice, dice_rolls, 'damage');
  } else {
    const temporary_modifiers = effects.flatMap(effect => effect.modifiers);
    const attack_value = calculate_attack_stat(game, attacker, damage_config.attack_stat,
      temporary_modifiers.filter(modifier => modifier.target === 'attacker'), dice_rolls);
    const defense_value = calculate_attack_stat(game, defender, damage_config.defense_stat,
      temporary_modifiers.filter(modifier => modifier.target === 'defender'), dice_rolls);
    base_damage = Math.max(0, attack_value - defense_value);
  }
  if (critical && Object.hasOwn(on_crit, 'damage_multiplier')) {
    base_damage *= on_crit.damage_multiplier;
  }
  const damage = resolve_damage(game, 'ATTACK', attacker_id, defender.player_id, {
    amount: base_damage,
    defender_id: defender.player_id,
    after_damage: effects.flatMap(effect => effect.after_damage),
    effect_changes,
    defer_battle_end
  }, eligible_responses);
  return { roll, modifiers, total, outcome, damage, dice_rolls, effect_changes };
}

function deal_attack_damage(game, attacker, defender, amount) {
  const { bonus_amount } = consume_bonus_details(attacker, 'attack_damage');
  let damage = Math.max(0, amount + bonus_amount);
  if (GAME_RULES.BATTLE_FIRST_TURN_DAMAGE_IMMUNITY && game.current_battle_turn_number === 1) {
    damage = 0;
  }
  decrease_vitality(defender, damage);
  return damage;
}

function check_battle_end(game) {
  if (game.pending_interaction) return { status: 'pending' };
  const defeated = ['p1', 'p2'].filter(player_id => game.players[player_id].stats.current.vitality <= 0);
  if (defeated.length === 0) return { status: 'ongoing' };

  for (const player_id of defeated) {
    if (game.players[player_id].inventory_items.some(item => (
      item.effect_type === 'PASSIVE_TRIGGER' && item.params.trigger === 'zero_vitality'
    ))) {
      throw new Error('Vitality survival effects are not implemented yet.');
    }
  }

  const winner_id = defeated.length === 1 ? (defeated[0] === 'p1' ? 'p2' : 'p1') : null;
  const match_complete = winner_id !== null
    && game.match_wins_by_player_id[winner_id] + 1 >= GAME_RULES.MATCH_ROUNDS_TO_WIN;
  if (match_complete) {
    const transition = transition_to_phase(game, GAME_PHASES.MATCH_COMPLETE);
    if (!transition.success) throw new Error(transition.message);
    game.match_wins_by_player_id[winner_id] += 1;
    game.match_winner_player_id = winner_id;
    return { status: 'match_complete', winner_id };
  }

  const cards_by_owner = { p1: [], p2: [] };
  const seen_cards = new Set();
  function collect_card(card) {
    if (card === null) return;
    if (!['p1', 'p2'].includes(card.owner_id)) {
      throw new Error('A Battle card must have a valid owner.');
    }
    if (typeof card.instance_id !== 'string') {
      throw new Error('A Battle card must have an instance ID.');
    }
    if (seen_cards.has(card.instance_id)) return;
    seen_cards.add(card.instance_id);
    cards_by_owner[card.owner_id].push(card);
  }
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    for (const cards of [
      player.monster_heart_cards, player.sideboard_cards, player.draft_pool_cards,
      player.hand_cards, player.reliquary_cards, player.field_card_slots, player.treasures
    ]) cards.forEach(collect_card);
  }
  for (const abode of game.center_abode_slots) {
    if (abode === null) continue;
    if (abode.geomancy_on_top !== null) collect_card(abode.geomancy_on_top);
    abode.covered_geomancies.forEach(collect_card);
  }
  const transition = transition_to_phase(game, GAME_PHASES.DECK_BUILDING);
  if (!transition.success) throw new Error(transition.message);
  if (winner_id !== null) game.match_wins_by_player_id[winner_id] += 1;
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    player.stats.current = { ...player.stats.battle_base };
    cards_by_owner[player_id].forEach(card => { card.is_face_down = false; });
    player.draft_pool_cards = cards_by_owner[player_id];
    player.monster_heart_cards = [];
    player.sideboard_cards = [];
    player.hand_cards = [];
    player.reliquary_cards = [];
    player.field_card_slots = Array(GAME_RULES.FIELD_ZONE_COUNT).fill(null);
    player.treasures = [];
    player.is_ready = false;
  }
  game.abode_deck = shuffle_array([
    ...game.abode_deck,
    ...game.abode_discard_pile,
    ...game.center_abode_slots.filter(abode => abode !== null).map(abode => abode.base_alignment)
  ]);
  game.abode_discard_pile = [];
  game.center_abode_slots = Array(GAME_RULES.CENTER_ABODE_COUNT).fill(null);
  game.active_player_id = null;
  game.deck_building_mode = 'INTER_BATTLE';
  game.bonus_draft_player_id = defeated.length === 1 ? defeated[0] : null;
  game.battle_order_chooser_player_id = defeated.length === 1 ? defeated[0] : null;
  game.battle_order_reason = defeated.length === 1 ? 'BATTLE_LOSER' : null;
  game.bonus_draft_completed = false;
  game.battle_order_choice_completed = false;
  return { status: winner_id === null ? 'draw' : 'battle_complete', winner_id };
}

function request_choice(game, player_id, options, continuation) {
  if (game.pending_interaction) throw new Error('An interaction is already pending.');
  if (!['p1', 'p2'].includes(player_id)) throw new Error('Invalid choice player.');
  if (!Array.isArray(options) || options.length === 0
      || options.some(option => typeof option.id !== 'string' || typeof option.label !== 'string')
      || new Set(options.map(option => option.id)).size !== options.length) {
    throw new Error('Choice options must have unique IDs and labels.');
  }
  if (!['COMPLETE', 'APPLY_DAMAGE'].includes(continuation.type)) {
    throw new Error(`Unsupported choice continuation: ${continuation.type}`);
  }
  game.pending_interaction = {
    type: 'BATTLE_CHOICE',
    player_id,
    options: JSON.parse(JSON.stringify(options)),
    continuation: JSON.parse(JSON.stringify(continuation))
  };
  return { pending: true };
}

function open_response_window(game, player_id, eligible_responses, continuation) {
  if (eligible_responses.length === 0) return { pending: false };
  return request_choice(game, player_id, [
    ...eligible_responses,
    { id: 'PASS', label: 'Pass', effect: 'PASS' }
  ], continuation);
}

function resolve_battle_choice(game, player_id, choice_id) {
  const interaction = game.pending_interaction;
  if (interaction.player_id !== player_id) {
    return failure('INVALID_PLAYER', 'Only the chosen player can resolve this interaction.');
  }
  const option = interaction.options.find(candidate => candidate.id === choice_id);
  if (!option) return failure('INVALID_CHOICE', 'Select an available choice.');
  const continuation = interaction.continuation;
  if (continuation.type === 'COMPLETE') {
    game.pending_interaction = null;
    return { success: true, state_changed: true, choice: option.id };
  }
  if (!['PASS', 'PREVENT', 'REDIRECT'].includes(option.effect)) {
    return failure('RESPONSE_NOT_IMPLEMENTED', 'This response effect is not implemented yet.');
  }
  if (option.effect === 'REDIRECT' && !['p1', 'p2'].includes(option.target_player_id)) {
    return failure('INVALID_PLAYER', 'The response has an invalid damage target.');
  }
  game.pending_interaction = null;
  if (option.effect === 'PREVENT') {
    if (continuation.kind === 'ATTACK') {
      apply_attack_effects(game, continuation.source_id, continuation.details.defender_id,
        continuation.details.after_damage, 0, continuation.details.effect_changes, 'after_damage');
    }
    if (continuation.played_attack) {
      const { player_id: attacker_id, zone_index, attack_result } = continuation.played_attack;
      finish_attack_play(game, attacker_id, zone_index, {
        ...attack_result, damage: 0, effect_changes: continuation.details.effect_changes
      });
    }
    check_battle_end(game);
    return { success: true, state_changed: true, damage: 0 };
  }
  const target_id = option.effect === 'REDIRECT'
    ? option.target_player_id
    : continuation.target_id;
  const damage = apply_resolved_damage(
    game, continuation.kind, continuation.source_id, target_id, continuation.details
  );
  if (continuation.played_attack) {
    const { player_id: attacker_id, zone_index, attack_result } = continuation.played_attack;
    finish_attack_play(game, attacker_id, zone_index, {
      ...attack_result, damage, effect_changes: continuation.details.effect_changes
    });
    check_battle_end(game);
  }
  return { success: true, state_changed: true, damage };
}

function resolve_damage(game, kind, source_id, target_id, details, eligible_responses = []) {
  if (game.current_phase !== GAME_PHASES.BATTLE) {
    throw new Error('Damage resolution requires the Battle phase.');
  }
  if (!['p1', 'p2'].includes(source_id) || !['p1', 'p2'].includes(target_id)) {
    throw new Error('Damage requires valid source and target players.');
  }
  if (!['VITALITY_LOSS', 'ATTACK', 'SPELL'].includes(kind)) {
    throw new Error(`Unknown damage kind: ${kind}`);
  }
  if (kind !== 'VITALITY_LOSS') {
    const response = open_response_window(game, target_id, eligible_responses, {
      type: 'APPLY_DAMAGE', kind, source_id, target_id, details
    });
    if (response.pending) return response;
  }
  return apply_resolved_damage(game, kind, source_id, target_id, details);
}

function apply_resolved_damage(game, kind, source_id, target_id, details) {
  const source = game.players[source_id];
  const target = game.players[target_id];
  let damage;
  if (kind === 'VITALITY_LOSS') {
    damage = details.amount;
    decrease_vitality(target, damage);
  } else if (kind === 'ATTACK') {
    damage = deal_attack_damage(game, source, target, details.amount);
    apply_attack_effects(game, source_id, details.defender_id,
      details.after_damage, damage, details.effect_changes, 'after_damage');
  } else if (kind === 'SPELL') {
    damage = deal_spell_damage(game, source, target, details.amount);
  } else {
    throw new Error(`Unknown damage kind: ${kind}`);
  }
  if (!details.defer_battle_end) check_battle_end(game);
  return damage;
}

function deal_spell_damage(game, caster, target, amount) {
  const { bonus_amount } = consume_bonus_details(caster, 'spell_damage');
  let damage = Math.max(0, amount + bonus_amount);
  if (GAME_RULES.BATTLE_FIRST_TURN_DAMAGE_IMMUNITY && game.current_battle_turn_number === 1) {
    damage = 0;
  }
  decrease_vitality(target, damage);
  return damage;
}

function get_battle_card_options(game, player_id) {
  const player = game.players[player_id];
  const can_act = game.current_phase === GAME_PHASES.BATTLE
    && game.active_player_id === player_id
    && !game.pending_interaction;
  const field_slots = can_act
    ? player.field_card_slots.flatMap((card, index) => card === null ? [index] : [])
    : [];
  return player.hand_cards.map(card => ({
    canPlay: can_act && card.sub_type === 'ATTACK',
    fieldSlots: field_slots,
    abodeSlots: can_act && card.sub_type === 'GEOMANCY'
      ? game.center_abode_slots.flatMap((slot, index) => slot === null ? [] : [index])
      : []
  }));
}

function get_activatable_field_slots(game, player_id) {
  if (game.current_phase !== GAME_PHASES.BATTLE
      || game.active_player_id !== player_id || game.pending_interaction) return [];
  return game.players[player_id].field_card_slots.flatMap((card, index) => (
    card && card.is_face_down && card.sub_type === 'ATTACK'
      && Number.isInteger(card.set_on_turn_number)
      && card.set_on_turn_number < game.current_battle_turn_number ? [index] : []
  ));
}

function set_card(game, player, card_index, zone_index) {
  const [card] = player.hand_cards.splice(card_index, 1);
  card.is_face_down = true;
  card.set_on_turn_number = game.current_battle_turn_number;
  player.field_card_slots[zone_index] = card;
  return { success: true, state_changed: true };
}

function play_attack(game, player_id, card, source) {
  const player = game.players[player_id];
  const discard_source = source.from_hand
    ? { zone: 'HAND', player_id, index: source.card_index }
    : { zone: 'FIELD', player_id, index: source.zone_index };
  const validation = validate_tech_discard(game, discard_source);
  if (!validation.success) return validation;
  validate_attack(game, player_id, card);
  if (source.from_hand) {
    player.hand_cards.splice(source.card_index, 1);
    player.field_card_slots[source.zone_index] = card;
  }
  card.is_face_down = false;
  return {
    success: true,
    state_changed: true,
    attack_result: attack(game, player_id, card, [], true)
  };
}

function play_spell() {
  return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'Playing Spell cards is not implemented yet.');
}

function play_instant() {
  return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'Playing Instant cards is not implemented yet.');
}

function play_counter() {
  return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'Playing Counter cards is not implemented yet.');
}

function play_treasure() {
  return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'Playing Treasure cards is not implemented yet.');
}

function play_geomancy(game, player_id, card, source) {
  const player = game.players[player_id];
  const abode_index = source.abode_index;
  if (!source.from_hand || source.destination !== 'ABODE') {
    return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'Playing Geomancy from the Field is not implemented yet.');
  }
  if (!Number.isInteger(abode_index) || abode_index < 0
      || abode_index >= GAME_RULES.CENTER_ABODE_COUNT
      || game.center_abode_slots[abode_index] === null) {
    return failure('INVALID_ABODE_SLOT', 'Select a valid Abode.');
  }
  if (card.cost !== null) {
    return failure('GEOMANCY_COST_NOT_IMPLEMENTED', 'Geomancy card costs are not implemented yet.');
  }
  const abode = game.center_abode_slots[abode_index];
  if (abode.geomancy_on_top !== null) {
    abode.covered_geomancies.push(abode.geomancy_on_top);
  }
  player.hand_cards.splice(source.card_index, 1);
  card.is_face_down = false;
  card.controller_id = player_id;
  abode.geomancy_on_top = card;
  log_action(game, player, 'PLAY_CARD', {}, { card_id: card.id, area: 'ABODE' });
  return { success: true, state_changed: true };
}

function finish_attack_play(game, player_id, zone_index, attack_result) {
  const player = game.players[player_id];
  const card = player.field_card_slots[zone_index];
  const discarded = discard_tech(game, { zone: 'FIELD', player_id, index: zone_index });
  if (!discarded.success) throw new Error(discarded.message);
  log_action(game, player, 'PLAY_ATTACK', {}, { card_id: card.id, ...attack_result });
}

function play_card(game, player_id, card, source) {
  let result;
  switch (card.sub_type) {
    case 'ATTACK':
      if (source.destination !== 'FIELD') return failure('INVALID_CARD', 'Attack cards are played in the Field.');
      result = play_attack(game, player_id, card, source);
      break;
    case 'SPELL':
      result = play_spell(game, player_id, card, source);
      break;
    case 'INSTANT':
      result = play_instant(game, player_id, card, source);
      break;
    case 'COUNTER':
      result = play_counter(game, player_id, card, source);
      break;
    case 'TREASURE':
      result = play_treasure(game, player_id, card, source);
      break;
    case 'GEOMANCY':
      result = play_geomancy(game, player_id, card, source);
      break;
    default:
      return failure('INVALID_CARD_TYPE', 'That Tech card has an unsupported subtype.');
  }
  if (!result.success) return result;
  if (card.sub_type === 'ATTACK') {
    if (result.attack_result.damage && result.attack_result.damage.pending) {
      game.pending_interaction.continuation.played_attack = {
        player_id, zone_index: source.zone_index, attack_result: result.attack_result
      };
      return result;
    }
    finish_attack_play(game, player_id, source.zone_index, result.attack_result);
  }
  check_battle_end(game);
  return result;
}

function place_card(game, player_id, payload, destination) {
  const player = game.players[player_id];
  const { cardIndex: card_index } = payload;
  if (!Number.isInteger(card_index) || card_index < 0 || card_index >= player.hand_cards.length) {
    return failure('INVALID_CARD', 'Select a valid card from your hand.');
  }
  const card = player.hand_cards[card_index];
  if (!card_database.techs.some(tech => tech.id === card.id)) {
    return failure('INVALID_CARD', 'Only Tech cards can be placed in the field.');
  }
  if (destination === 'ABODE') {
    if (card.sub_type !== 'GEOMANCY') {
      return failure('INVALID_CARD', 'Only Geomancy cards can be played on an Abode.');
    }
    return play_card(game, player_id, card, {
      from_hand: true, card_index, destination, abode_index: payload.abodeSlot
    });
  }
  const { zoneIndex: zone_index, faceUp: face_up } = payload;
  if (!Number.isInteger(zone_index) || zone_index < 0
      || zone_index >= GAME_RULES.FIELD_ZONE_COUNT
      || player.field_card_slots[zone_index] !== null) {
    return failure('INVALID_FIELD_SLOT', 'Select an empty field slot.');
  }
  if (typeof face_up !== 'boolean') {
    return failure('INVALID_PLACEMENT', 'Choose whether to play or set the card.');
  }
  return face_up ? play_card(game, player_id, card, {
    from_hand: true, card_index, zone_index, destination
  }) : set_card(game, player, card_index, zone_index);
}

function activate_field_card(game, player_id, zone_index) {
  const player = game.players[player_id];
  if (!Number.isInteger(zone_index) || zone_index < 0
      || zone_index >= GAME_RULES.FIELD_ZONE_COUNT || !player.field_card_slots[zone_index]) {
    return failure('INVALID_FIELD_SLOT', 'Select a Field card to activate.');
  }
  const card = player.field_card_slots[zone_index];
  if (!card.is_face_down || !Number.isInteger(card.set_on_turn_number)
      || card.set_on_turn_number >= game.current_battle_turn_number) {
    return failure('CARD_NOT_READY', 'A set card can be activated starting on your next turn.');
  }
  return play_card(game, player_id, card, { from_hand: false, zone_index, destination: 'FIELD' });
}

function fill_abode(game) {
  const empty_slots = game.center_abode_slots.filter(slot => slot === null).length;
  if (game.abode_deck.length + game.abode_discard_pile.length < empty_slots) {
    throw new Error('Not enough Abodes to fill the center field.');
  }

  for (let index = 0; index < game.center_abode_slots.length; index += 1) {
    if (game.center_abode_slots[index] !== null) continue;

    if (game.abode_deck.length === 0) {
      game.abode_deck = shuffle_array(game.abode_discard_pile);
      game.abode_discard_pile = [];
    }

    game.center_abode_slots[index] = {
      base_alignment: game.abode_deck.shift(),
      geomancy_on_top: null,
      covered_geomancies: []
    };
  }
}

function abode_discard(game, abode_index) {
  if (!Number.isInteger(abode_index) || abode_index < 0 || abode_index >= game.center_abode_slots.length) {
    return failure('INVALID_ABODE_SLOT', 'Select a valid Abode.');
  }
  const abode = game.center_abode_slots[abode_index];
  if (!abode) {
    return failure('INVALID_ABODE_SLOT', 'Select an occupied Abode.');
  }
  if (abode.geomancy_on_top !== null || abode.covered_geomancies.length !== 0) {
    return failure('ABODE_COVERED', 'An Abode covered by a Geomancy cannot be discarded.');
  }
  const empty_slots = game.center_abode_slots.filter(slot => slot === null).length + 1;
  if (game.abode_deck.length + game.abode_discard_pile.length + 1 < empty_slots) {
    return failure('INSUFFICIENT_ABODES', 'Not enough Abodes to fill the center field.');
  }
  game.abode_deck = shuffle_array([...game.abode_deck, abode.base_alignment]);
  game.center_abode_slots[abode_index] = null;
  fill_abode(game);
  return { success: true, state_changed: true };
}

function terraform_abode(game, abode_index, alignment) {
  if (!Number.isInteger(abode_index) || abode_index < 0 || abode_index >= game.center_abode_slots.length) {
    return failure('INVALID_ABODE_SLOT', 'Select a valid Abode.');
  }
  const abode = game.center_abode_slots[abode_index];
  if (!abode) return failure('INVALID_ABODE_SLOT', 'Select an occupied Abode.');
  if (abode.geomancy_on_top !== null || abode.covered_geomancies.length !== 0) {
    return failure('ABODE_COVERED', 'A covered Abode cannot be terraformed.');
  }
  if (!GAME_RULES.ALIGNMENTS.includes(alignment)) {
    return failure('INVALID_ALIGNMENT', 'Select a valid Alignment.');
  }
  const replacement_index = game.abode_deck.indexOf(alignment);
  if (replacement_index === -1) {
    return failure('ALIGNMENT_UNAVAILABLE', 'The selected Alignment is not in the Abode deck.');
  }
  game.abode_deck.splice(replacement_index, 1);
  game.abode_deck = shuffle_array([...game.abode_deck, abode.base_alignment]);
  abode.base_alignment = alignment;
  return { success: true, state_changed: true };
}

function shuffle_geomancy_into_heart(game, abode_index) {
  if (!Number.isInteger(abode_index) || abode_index < 0 || abode_index >= game.center_abode_slots.length) {
    return failure('INVALID_ABODE_SLOT', 'Select a valid Abode.');
  }
  const abode = game.center_abode_slots[abode_index];
  if (!abode || !abode.geomancy_on_top) {
    return failure('INVALID_CARD', 'Select an exposed Geomancy.');
  }
  const card = abode.geomancy_on_top;
  if (!['p1', 'p2'].includes(card.owner_id)) {
    return failure('INVALID_CARD_OWNER', 'The card must have a valid owner.');
  }
  abode.geomancy_on_top = abode.covered_geomancies.length > 0
    ? abode.covered_geomancies.pop()
    : null;
  card.is_face_down = true;
  const owner = game.players[card.owner_id];
  owner.monster_heart_cards = shuffle_array([...owner.monster_heart_cards, card]);
  return { success: true, state_changed: true };
}

function get_discard_targets(game) {
  const targets = [];
  for (const player_id of ['p1', 'p2']) {
    game.players[player_id].field_card_slots.forEach((card, index) => {
      if (card !== null) targets.push({ zone: 'FIELD', player_id, index });
    });
  }
  game.center_abode_slots.forEach((abode, index) => {
    if (abode && abode.geomancy_on_top !== null) targets.push({ zone: 'GEOMANCY', index });
  });
  return targets;
}

function count_active_treasures(game) {
  return game.players.p1.treasures.length + game.players.p2.treasures.length;
}

function get_unsupported_start_of_turn_action(player) {
  return player.treasures.find(card => card.effect_type === 'TURN_START_RESOURCE_CHOICE')
    || player.field_card_slots.find(card => (
    card && !card.is_face_down && card.effect_type === 'TURN_START_RESOURCE_CHOICE'
  ));
}

function get_unsupported_end_of_turn_action(game, player_id) {
  return game.center_abode_slots.find(slot => (
    slot && slot.geomancy_on_top
    && slot.geomancy_on_top.controller_id !== player_id
    && slot.geomancy_on_top.params.end_turn_damage_scaling
  ));
}

function activate_treasure(game, player, treasure) {
  throw new Error(`Start-of-turn Treasure effect ${treasure.effect_type} is not implemented yet.`);
}

function resolve_start_of_turn_actions(game, player) {
  const treasure = get_unsupported_start_of_turn_action(player);
  if (treasure) {
    activate_treasure(game, player, treasure);
  }
}

function resolve_end_of_turn_actions(game, player_id) {
  if (get_unsupported_end_of_turn_action(game, player_id)) {
    throw new Error('End-of-turn Geomancy effects are not implemented yet.');
  }
}

function get_battle_turn_draw_count(player) {
  const modifier = player.draw_modifiers.find(entry => (
    entry.target === 'TURN_START_DRAW'
    && entry.operation === 'SET_BASELINE'
    && entry.remaining_uses !== 0
  ));
  const draw_card = player.field_card_slots.find(card => (
    card && !card.is_face_down && card.effect_type === 'TURN_START_DRAW_BASELINE'
  ));
  return modifier
    ? modifier.value
    : draw_card ? draw_card.params.target_draw_count : GAME_RULES.BATTLE_STARTING_DRAW_COUNT;
}

function draw_at_battle_turn_start(game, player_id) {
  const player = game.players[player_id];
  const draw_count = get_battle_turn_draw_count(player);
  if (!Number.isInteger(draw_count) || draw_count < 0) {
    throw new RangeError('Battle turn start draw count must be a non-negative integer.');
  }
  resolve_start_of_turn_actions(game, player);
  const vitality_before = player.stats.current.vitality;
  const drawn_cards = draw_from_heart(game, player_id, draw_count);
  if (game.current_phase === GAME_PHASES.BATTLE && player.stats.current.vitality < vitality_before) {
    check_battle_end(game);
  }
  return drawn_cards;
}

function end_turn(game, player_id) {
  const next_player_id = player_id === 'p1' ? 'p2' : 'p1';
  if (get_unsupported_end_of_turn_action(game, player_id)) {
    return failure('END_TURN_EFFECT_NOT_IMPLEMENTED', 'End-of-turn Geomancy effects are not implemented yet.');
  }
  if (get_unsupported_start_of_turn_action(game.players[next_player_id])) {
    return failure('START_TURN_EFFECT_NOT_IMPLEMENTED', 'Start-of-turn resource choices are not implemented yet.');
  }
  const draw_count = get_battle_turn_draw_count(game.players[next_player_id]);
  if (!Number.isInteger(draw_count) || draw_count < 0) {
    return failure('INVALID_BATTLE_DRAW_COUNT', 'Battle turn start draw count must be a non-negative integer.');
  }

  const player = game.players[player_id];
  for (let index = 0; index < player.hand_cards.length; index += 1) {
    const validation = validate_tech_discard(game, { zone: 'HAND', player_id, index });
    if (!validation.success) return validation;
  }
  while (player.hand_cards.length > 0) {
    discard_tech(game, { zone: 'HAND', player_id, index: 0 });
  }
  resolve_end_of_turn_actions(game, player_id);
  game.active_player_id = next_player_id;
  game.current_battle_turn_number += 1;
  draw_at_battle_turn_start(game, next_player_id);
  return { success: true, state_changed: true };
}

function battle_phase(game) {
  game.current_battle_turn_number = 1;
  game.active_player_id = 'p1';
  game.battle_number += 1;
  game.pending_interaction = null;
  game.pending_interaction_stack = [];
  if (game.battle_number === 1) {
    game.abode_deck = shuffle_array(create_card_deck(
      card_database.abodes,
      GAME_RULES.ABODE_CARD_COPY_LIMIT
    ));
  }
  fill_abode(game);
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    player.monster_heart_cards = shuffle_array(player.monster_heart_cards);
  }
  draw_at_battle_turn_start(game, game.active_player_id);
}

function handle_battle_action(game, player_id, action, payload = {}) {
  if (!game.players[player_id]) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }
  if (game.current_phase !== GAME_PHASES.BATTLE) {
    return failure('INVALID_PHASE', 'Battle phase is not active.');
  }
  if (game.pending_interaction) {
    if (game.pending_interaction.type === 'BATTLE_CHOICE' && action === 'RESOLVE_INTERACTION') {
      return resolve_battle_choice(game, player_id, payload.choice);
    }
    return failure('PENDING_INTERACTION', 'Resolve the pending interaction first.');
  }
  if (game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can act during their turn.');
  }
  if (action === 'PLACE_CARD') {
    return place_card(game, player_id, payload, 'FIELD');
  }
  if (action === 'PLAY_GEOMANCY') {
    return place_card(game, player_id, payload, 'ABODE');
  }
  if (action === 'ACTIVATE_FIELD_CARD') {
    return activate_field_card(game, player_id, payload.zoneIndex);
  }
  if (action === 'DISCARD_HAND_CARD' || action === 'DISCARD_FIELD_CARD' || action === 'DISCARD_GEOMANCY') {
    const source = action === 'DISCARD_HAND_CARD'
      ? { zone: 'HAND', player_id, index: payload.cardIndex }
      : action === 'DISCARD_FIELD_CARD'
        ? { zone: 'FIELD', player_id, index: payload.zoneIndex }
        : { zone: 'GEOMANCY', index: payload.abodeSlot };
    const validation = validate_tech_discard(game, source);
    if (!validation.success) return validation;
    if (validation.card.owner_id !== player_id) {
      return failure('INVALID_CARD_OWNER', 'You can only discard your own cards.');
    }
    return discard_tech(game, source);
  }
  if (action === 'END_TURN') {
    return end_turn(game, player_id);
  }
  return failure('BATTLE_NOT_IMPLEMENTED', 'Battle action has not been implemented yet.');
}

module.exports = {
  battle_phase, handle_battle_action, fill_abode, abode_discard, terraform_abode,
  shuffle_geomancy_into_heart, get_discard_targets, count_active_treasures,
  draw_at_battle_turn_start, get_battle_card_options, get_activatable_field_slots,
  attack, get_attack_accuracy_modifiers,
  calculate_temporary_state, deal_attack_damage, deal_spell_damage, resolve_damage,
  request_choice, open_response_window, check_battle_end, count_alignment, count_unique_alignment
};
