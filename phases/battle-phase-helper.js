const GAME_RULES = require('../constants');
const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { draw_from_heart, search_heart, shuffle_array, validate_tech_discard, discard_tech } = require('../decks');
const { roll_dice_for_player, parse_dice_expression } = require('../dice-helper');
const { log_action } = require('../log-and-replay');
const {
  decrease_vitality, consume_bonus_details, battle_heal,
  increase_power, decrease_power, increase_resolve, decrease_resolve,
  increase_speed, decrease_speed, increase_maximum_vitality, decrease_maximum_vitality,
  gain_mana, spend_mana, gain_faith, spend_faith, pay_card_cost, get_card_cost_bonus_sources,
  get_stat_gap, transmute_alignment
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

function count_reliquary(player) {
  return player.reliquary_cards.length;
}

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
      values[modifier.stat] += roll_effect_dice(player, modifier.dice, dice_rolls, modifier.stat);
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
    let bonus_sources = [];
    if (effect.type === 'STAT_CHANGE') {
      const change = effect.amount >= 0 ? stat_functions[effect.stat][0] : stat_functions[effect.stat][1];
      if (change(player, Math.abs(effect.amount)) === false) {
        throw new Error(`Not enough ${effect.stat} for the attack effect.`);
      }
    } else if (effect.type === 'HEAL_DAMAGE') {
      const amount = damage * effect.fraction;
      bonus_sources = battle_heal(player, GAME_RULES.ROUND_UP ? Math.ceil(amount) : Math.floor(amount)).bonus_sources;
    } else if (effect.type === 'VITALITY_LOSS') {
      decrease_vitality(player, effect.amount);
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
    roll, modifiers, total, outcome, dice_rolls, effect_changes, accuracy_bonus_sources,
    stat_bonus_sources, damage_bonuses, eligible_responses, defer_battle_end, next_before_effect: 0
  });
}

function continue_attack(game, state) {
  const { attacker_id, defender_id, effects, damage_config, critical, on_crit,
    roll, modifiers, total, outcome, dice_rolls, effect_changes, accuracy_bonus_sources,
    stat_bonus_sources, damage_bonuses, eligible_responses, defer_battle_end } = state;
  const attacker = game.players[attacker_id];
  const defender = game.players[defender_id];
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
    after_damage: effects.flatMap(effect => effect.after_damage),
    effect_changes, damage_bonuses,
    defer_battle_end
  }, eligible_responses);
  return { roll, modifiers, total, outcome, damage, dice_rolls, effect_changes,
    accuracy_bonus_sources, stat_bonus_sources, damage_bonuses };
}

function apply_damage_bonuses(game, source, target, key, amount, damage_bonuses) {
  const outgoing = { [key]: source.bonuses[key].filter(bonus => bonus.direction !== 'INCOMING') };
  const { bonus_amount, bonus_sources } = consume_bonus_details(source, key, outgoing);
  damage_bonuses.push(...bonus_sources);
  let damage = Math.max(0, amount + bonus_amount);
  if (GAME_RULES.BATTLE_FIRST_TURN_DAMAGE_IMMUNITY && game.current_battle_turn_number === 1) {
    damage = 0;
  }
  const incoming = { [key]: target.bonuses[key].filter(bonus => (
    bonus.direction === 'INCOMING' && damage >= bonus.minimum_damage
  )) };
  const reduction = consume_bonus_details(target, key, incoming);
  damage_bonuses.push(...reduction.bonus_sources);
  damage = Math.max(0, damage + reduction.bonus_amount);
  for (const player of new Set([source, target])) {
    player.bonuses[key] = player.bonuses[key].filter(bonus => (
      bonus.remaining_uses === null || bonus.remaining_uses > 0
    ));
  }
  decrease_vitality(target, damage);
  return damage;
}

function deal_attack_damage(game, attacker, defender, amount, damage_bonuses = []) {
  return apply_damage_bonuses(game, attacker, defender, 'attack_damage', amount, damage_bonuses);
}

function expire_turn_stat_bonuses(game) {
  for (const player of Object.values(game.players)) {
    for (const stat of Object.keys(player.bonuses.stats)) {
      player.bonuses.stats[stat] = player.bonuses.stats[stat].filter(bonus => (
        !Object.hasOwn(bonus, 'expires_at_turn') || bonus.expires_at_turn > game.current_battle_turn_number
      ));
    }
  }
}

function expire_battle_damage_bonuses(game) {
  for (const player of Object.values(game.players)) {
    for (const key of ['attack_damage', 'spell_damage']) {
      player.bonuses[key] = player.bonuses[key].filter(bonus => bonus.scope !== 'BATTLE');
    }
  }
}

function request_ichor(game, player_id, resume, declined_player_ids = []) {
  const player = game.players[player_id];
  if (game.current_phase !== GAME_PHASES.BATTLE || player.stats.current.vitality > 0
      || declined_player_ids.includes(player_id)
      || !player.inventory_items.some(item => item.effect_type === 'PASSIVE_TRIGGER'
        && item.params.trigger === 'zero_vitality' && item.params.action === 'revive_half')) {
    return false;
  }
  request_choice(game, player_id, [
    { id: 'YES', label: 'Yes' }, { id: 'NO', label: 'No' }
  ], { type: 'ICHOR', resume, declined_player_ids });
  return true;
}

function check_battle_end(game, declined_player_ids = []) {
  if (game.current_phase !== GAME_PHASES.BATTLE) return { status: 'ongoing' };
  if (game.pending_interaction) return { status: 'pending' };
  const defeated = ['p1', 'p2'].filter(player_id => game.players[player_id].stats.current.vitality <= 0);
  if (defeated.length === 0) return { status: 'ongoing' };

  for (const player_id of defeated) {
    if (request_ichor(game, player_id, { type: 'CHECK_BATTLE_END' }, declined_player_ids)) {
      return { status: 'pending' };
    }
  }

  const winner_id = defeated.length === 1 ? (defeated[0] === 'p1' ? 'p2' : 'p1') : null;
  const match_complete = winner_id !== null
    && game.match_wins_by_player_id[winner_id] + 1 >= GAME_RULES.MATCH_ROUNDS_TO_WIN;
  if (match_complete) {
    const transition = transition_to_phase(game, GAME_PHASES.MATCH_COMPLETE);
    if (!transition.success) throw new Error(transition.message);
    expire_turn_stat_bonuses(game);
    expire_battle_damage_bonuses(game);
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
  expire_turn_stat_bonuses(game);
  expire_battle_damage_bonuses(game);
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
    player.draw_modifiers = player.draw_modifiers.filter(modifier => modifier.target !== 'TURN_START_DRAW');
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

function request_choice(game, player_id, options, continuation, selection = { minimum: 1, maximum: 1 }) {
  if (game.pending_interaction) throw new Error('An interaction is already pending.');
  if (!['p1', 'p2'].includes(player_id)) throw new Error('Invalid choice player.');
  if (!Array.isArray(options) || options.length === 0
      || options.some(option => typeof option.id !== 'string' || typeof option.label !== 'string'
        || (Object.hasOwn(option, 'disabled') && typeof option.disabled !== 'boolean'))
      || new Set(options.map(option => option.id)).size !== options.length) {
    throw new Error('Choice options must have unique IDs and labels.');
  }
  if (!['COMPLETE', 'APPLY_DAMAGE', 'CARD_EFFECT', 'PAYMENT_CHOICE', 'ICHOR', 'MONSTER_ABILITY'].includes(continuation.type)) {
    throw new Error(`Unsupported choice continuation: ${continuation.type}`);
  }
  if (!Number.isInteger(selection.minimum) || !Number.isInteger(selection.maximum)
      || selection.minimum < 1 || selection.maximum < selection.minimum
      || selection.minimum > options.filter(option => !option.disabled).length) {
    throw new Error('Invalid choice selection limits.');
  }
  game.pending_interaction = {
    type: 'BATTLE_CHOICE',
    player_id,
    options: JSON.parse(JSON.stringify(options)),
    selection: { minimum: selection.minimum, maximum: Math.min(selection.maximum, options.filter(option => !option.disabled).length) },
    continuation: JSON.parse(JSON.stringify(continuation))
  };
  return { pending: true };
}

function request_number_choice(game, player_id, number, continuation) {
  if (game.pending_interaction) throw new Error('An interaction is already pending.');
  if (!['p1', 'p2'].includes(player_id)) throw new Error('Invalid choice player.');
  if (!Number.isInteger(number.minimum) || !Number.isInteger(number.maximum)
      || number.minimum > number.maximum || typeof number.resource !== 'string') {
    throw new Error('Invalid numeric choice.');
  }
  if (!['CARD_EFFECT', 'PAYMENT_CHOICE'].includes(continuation.type)) {
    throw new Error(`Unsupported numeric choice continuation: ${continuation.type}`);
  }
  game.pending_interaction = {
    type: 'BATTLE_CHOICE', player_id, number: { ...number },
    continuation: JSON.parse(JSON.stringify(continuation))
  };
  return { pending: true };
}

function validate_number_choice(interaction, player_id, choice) {
  if (interaction.player_id !== player_id) {
    return failure('INVALID_PLAYER', 'Only the chosen player can resolve this interaction.');
  }
  if (!Number.isInteger(choice) || choice < interaction.number.minimum || choice > interaction.number.maximum) {
    return failure('INVALID_CHOICE', 'Select a whole number within the allowed range.');
  }
  return { success: true };
}

function open_response_window(game, player_id, eligible_responses, continuation) {
  if (eligible_responses.length === 0) return { pending: false };
  return request_choice(game, player_id, [
    ...eligible_responses,
    { id: 'PASS', label: 'Pass', effect: 'PASS' }
  ], continuation);
}

function begin_monster_ability(game, player_id) {
  const player = game.players[player_id];
  if (!player.selected_monster) return failure('INVALID_MONSTER', 'Select a Monster first.');
  if (player.selected_monster.id === 'M001') {
    request_choice(game, player_id, GAME_RULES.ALIGNMENTS.map(alignment => ({
      id: alignment, label: alignment
    })), { type: 'MONSTER_ABILITY', step: 'SLEYEME_ALIGNMENT' });
    return { success: true, state_changed: true };
  }
  if (player.selected_monster.id === 'M005') {
    if (player.stats.current.faith < 2) return failure('INSUFFICIENT_RESOURCE', 'Deva needs 2 Faith.');
    const abodes = get_uncovered_abodes(game);
    if (abodes.length === 0 || game.abode_deck.length === 0) {
      return failure('NO_TERRAFORM_TARGET', 'There is no available Terraform target.');
    }
    request_choice(game, player_id, abodes.map(index => ({
      id: `ABODE:${index}`, label: `Abode ${index + 1}`, index
    })), { type: 'MONSTER_ABILITY', step: 'DEVA_TARGET' });
    return { success: true, state_changed: true };
  }
  return failure('MONSTER_ABILITY_NOT_IMPLEMENTED', 'This Monster ability cannot be activated.');
}

function resume_monster_ability(game, player_id, option, continuation) {
  const player = game.players[player_id];
  if (continuation.step === 'SLEYEME_ALIGNMENT') {
    transmute_alignment(player, option.id);
    game.pending_interaction = null;
    log_action(game, player, 'MONSTER_ABILITY', {}, { alignment: option.id });
  } else if (continuation.step === 'DEVA_TARGET') {
    game.pending_interaction = null;
    request_choice(game, player_id, GAME_RULES.ALIGNMENTS.map(alignment => ({
      id: alignment, label: alignment, disabled: !game.abode_deck.includes(alignment)
    })), { type: 'MONSTER_ABILITY', step: 'DEVA_ALIGNMENT', abode_index: option.index });
  } else if (continuation.step === 'DEVA_ALIGNMENT') {
    if (player.stats.current.faith < 2) {
      return failure('INSUFFICIENT_RESOURCE', 'Deva needs 2 Faith.');
    }
    const result = terraform_abode(game, continuation.abode_index, option.id);
    if (!result.success) return result;
    if (!spend_faith(player, 2)) throw new Error('Deva could not pay 2 Faith.');
    game.pending_interaction = null;
    log_action(game, player, 'MONSTER_ABILITY', {}, { alignment: option.id, abode_index: continuation.abode_index });
  } else {
    throw new Error(`Unsupported Monster ability step: ${continuation.step}`);
  }
  return { success: true, state_changed: true };
}

function resolve_battle_choice(game, player_id, choice_id) {
  const interaction = game.pending_interaction;
  if (interaction.player_id !== player_id) {
    return failure('INVALID_PLAYER', 'Only the chosen player can resolve this interaction.');
  }
  if (Object.hasOwn(interaction, 'number')) {
    const validation = validate_number_choice(interaction, player_id, choice_id);
    if (!validation.success) return validation;
    return resume_card_effect(game, interaction, [{ amount: choice_id }]);
  }
  const choice_ids = Array.isArray(choice_id) ? choice_id : [choice_id];
  if (choice_ids.length < interaction.selection.minimum || choice_ids.length > interaction.selection.maximum
      || new Set(choice_ids).size !== choice_ids.length) {
    return failure('INVALID_CHOICE', 'Select the required number of distinct choices.');
  }
  const options = choice_ids.map(id => interaction.options.find(candidate => candidate.id === id));
  if (options.some(option => !option || option.disabled)) return failure('INVALID_CHOICE', 'Select an available choice.');
  const option = options[0];
  const continuation = interaction.continuation;
  if (continuation.type === 'ICHOR') {
    return resolve_ichor_choice(game, player_id, option.id, continuation);
  }
  if (continuation.type === 'COMPLETE') {
    game.pending_interaction = null;
    return { success: true, state_changed: true, choice: option.id };
  }
  if (continuation.type === 'CARD_EFFECT') {
    return resume_card_effect(game, interaction, options);
  }
  if (continuation.type === 'MONSTER_ABILITY') {
    return resume_monster_ability(game, player_id, option, continuation);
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
    if (continuation.played_effect) {
      const { player_id: source_id, zone_index, effect_result } = continuation.played_effect;
      finish_card_play(game, source_id, zone_index, 'PLAY_EFFECT', { ...effect_result, damage: 0 });
    }
    if (continuation.card_effect) {
      return resume_card_damage(game, continuation.card_effect, continuation.target_id, 0);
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
  if (damage && damage.pending) {
    for (const key of ['card_effect', 'played_attack', 'played_effect']) {
      if (continuation[key]) game.pending_interaction.continuation[key] = continuation[key];
    }
    return { success: true, state_changed: true };
  }
  if (continuation.card_effect) {
    return resume_card_damage(game, continuation.card_effect, target_id, damage, continuation.details.damage_bonuses);
  }
  if (continuation.played_attack) {
    const { player_id: attacker_id, zone_index, attack_result } = continuation.played_attack;
    finish_attack_play(game, attacker_id, zone_index, {
      ...attack_result, damage, effect_changes: continuation.details.effect_changes,
      damage_bonuses: continuation.details.damage_bonuses
    });
    check_battle_end(game);
  }
  if (continuation.played_effect) {
    const { player_id: source_id, zone_index, effect_result } = continuation.played_effect;
    finish_card_play(game, source_id, zone_index, 'PLAY_EFFECT', {
      ...effect_result, damage, target_id, damage_bonuses: continuation.details.damage_bonuses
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
  if (!Object.hasOwn(details, 'damage_bonuses')) details.damage_bonuses = [];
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
  const vitality_before = target.stats.current.vitality;
  let damage;
  if (kind === 'VITALITY_LOSS') {
    damage = details.amount;
    decrease_vitality(target, damage);
  } else if (kind === 'ATTACK') {
    damage = deal_attack_damage(game, source, target, details.amount, details.damage_bonuses);
  } else if (kind === 'SPELL') {
    damage = deal_spell_damage(game, source, target, details.amount, details.damage_bonuses);
  } else {
    throw new Error(`Unknown damage kind: ${kind}`);
  }
  const resume = { type: 'DAMAGE', kind, source_id, target_id, details, damage, next_effect: 0 };
  if (vitality_before > 0 && request_ichor(game, target_id, resume)) return { pending: true };
  return continue_resolved_damage(game, resume);
}

function continue_resolved_damage(game, resume) {
  const { kind, source_id, details, damage } = resume;
  if (kind === 'ATTACK') {
    while (resume.next_effect < details.after_damage.length) {
      const effect = details.after_damage[resume.next_effect];
      resume.next_effect += 1;
      const player_id = effect.target === 'attacker' ? source_id : details.defender_id;
      const vitality_before = game.players[player_id].stats.current.vitality;
      apply_attack_effects(game, source_id, details.defender_id, [effect], damage, details.effect_changes, 'after_damage');
      if (vitality_before > 0 && request_ichor(game, player_id, resume)) return { pending: true };
    }
  }
  if (!details.defer_battle_end) check_battle_end(game);
  return damage;
}

function resolve_ichor_choice(game, player_id, choice, continuation) {
  const player = game.players[player_id];
  const item_index = player.inventory_items.findIndex(item => (
    item.effect_type === 'PASSIVE_TRIGGER' && item.params.trigger === 'zero_vitality'
      && item.params.action === 'revive_half'
  ));
  if (item_index < 0 || player.stats.current.vitality > 0) {
    return failure('INVALID_ICHOR', 'Ichor is no longer available for this defeat.');
  }
  game.pending_interaction = null;
  if (choice === 'YES') {
    const [item] = player.inventory_items.splice(item_index, 1);
    game.item_discard_pile.push(item);
    const half = player.stats.current.maximum_vitality / 2;
    player.stats.current.vitality = GAME_RULES.ROUND_UP ? Math.ceil(half) : Math.floor(half);
    log_action(game, player, 'ICHOR_CHOICE', {}, { used: true, vitality: player.stats.current.vitality });
  } else {
    log_action(game, player, 'ICHOR_CHOICE', {}, { used: false });
  }
  if (player.stats.current.vitality <= 0) {
    finish_interrupted_ichor_effect(game, continuation);
    check_battle_end(game, [...continuation.declined_player_ids, player_id]);
    return { success: true, state_changed: true };
  }
  if (continuation.resume.type === 'CHECK_BATTLE_END') {
    check_battle_end(game, continuation.declined_player_ids);
    return { success: true, state_changed: true };
  }
  if (continuation.resume.type === 'ATTACK_BEFORE') {
    const attack_result = continue_attack(game, continuation.resume.state);
    if (attack_result.damage && attack_result.damage.pending) {
      if (continuation.played_attack) {
        game.pending_interaction.continuation.played_attack = {
          ...continuation.played_attack, attack_result
        };
      }
      return { success: true, state_changed: true };
    }
    if (continuation.played_attack) {
      finish_attack_play(game, continuation.played_attack.player_id, continuation.played_attack.zone_index, attack_result);
    }
    if (game.current_phase === GAME_PHASES.BATTLE) check_battle_end(game);
    return { success: true, state_changed: true };
  }
  if (continuation.resume.type === 'DAMAGE') {
    const damage = continue_resolved_damage(game, continuation.resume);
    if (damage && damage.pending) {
      for (const key of ['card_effect', 'played_attack', 'played_effect']) {
        if (continuation[key]) game.pending_interaction.continuation[key] = continuation[key];
      }
      return { success: true, state_changed: true };
    }
    const details = continuation.resume.details;
    if (continuation.card_effect) {
      return resume_card_damage(game, continuation.card_effect, continuation.resume.target_id, damage, details.damage_bonuses);
    }
    if (continuation.played_attack) {
      const { player_id: attacker_id, zone_index, attack_result } = continuation.played_attack;
      finish_attack_play(game, attacker_id, zone_index, {
        ...attack_result, damage, effect_changes: details.effect_changes, damage_bonuses: details.damage_bonuses
      });
    } else if (continuation.played_effect) {
      const { player_id: source_id, zone_index, effect_result } = continuation.played_effect;
      finish_card_play(game, source_id, zone_index, 'PLAY_EFFECT', {
        ...effect_result, damage, damage_bonuses: details.damage_bonuses
      });
    }
    if (game.current_phase === GAME_PHASES.BATTLE) check_battle_end(game);
    return { success: true, state_changed: true };
  }
  if (continuation.resume.type === 'DRAW') {
    const resume = continuation.resume;
    const drawn = draw_battle_cards(game, resume.player_id, resume.remaining, resume.draw_modifiers,
      resume.previously_drawn, resume.card_context);
    if (game.pending_interaction) return { success: true, state_changed: true };
    if (resume.card_context) {
      resume.card_context.result.effects.push({ type: 'DRAW', count: resume.previously_drawn + drawn.length });
      return advance_card_effects(game, resume.card_context);
    }
    check_battle_end(game);
    return { success: true, state_changed: true };
  }
  throw new Error(`Unsupported Ichor continuation: ${continuation.resume.type}`);
}

function finish_interrupted_ichor_effect(game, continuation) {
  const resume = continuation.resume;
  let context = continuation.card_effect;
  if (resume.type === 'ATTACK_BEFORE' && continuation.played_attack) {
    const { player_id, zone_index, attack_result } = continuation.played_attack;
    finish_attack_play(game, player_id, zone_index, {
      ...attack_result, damage: 0, effect_changes: resume.state.effect_changes
    });
  } else if (resume.type === 'DAMAGE') {
    const { details, damage, target_id } = resume;
    if (continuation.played_attack) {
      const { player_id, zone_index, attack_result } = continuation.played_attack;
      finish_attack_play(game, player_id, zone_index, {
        ...attack_result, damage, effect_changes: details.effect_changes, damage_bonuses: details.damage_bonuses
      });
    } else if (continuation.played_effect) {
      const { player_id, zone_index, effect_result } = continuation.played_effect;
      finish_card_play(game, player_id, zone_index, 'PLAY_EFFECT', {
        ...effect_result, damage, target_id, damage_bonuses: details.damage_bonuses
      });
    } else if (context) {
      context.result.effects.push({ type: 'DAMAGE', target_id, damage,
        damage_type: context.damage_type, damage_bonuses: details.damage_bonuses });
    }
  } else if (resume.type === 'DRAW') {
    log_action(game, game.players[resume.player_id], 'DRAW', {}, {
      count: resume.previously_drawn,
      ...(resume.draw_modifiers.length > 0 ? { draw_modifiers: resume.draw_modifiers } : {})
    });
    context = resume.card_context;
    if (context) context.result.effects.push({ type: 'DRAW', count: resume.previously_drawn });
  }
  while (context) {
    log_choice_card(game, context);
    context = context.parent_context;
  }
}

function deal_spell_damage(game, caster, target, amount, damage_bonuses = []) {
  return apply_damage_bonuses(game, caster, target, 'spell_damage', amount, damage_bonuses);
}

function has_implemented_effect(card) {
  const params = card.params;
  if (['INSTANT', 'SPELL'].includes(card.sub_type) && card.effect_type === 'CARD_EFFECTS') return true;
  if (card.sub_type === 'INSTANT') {
    if (card.effect_type === 'GAIN_RESOURCE') {
      return !Object.hasOwn(params, 'choices')
        && Object.hasOwn(params, 'dice') !== Object.hasOwn(params, 'scaling_alignment');
    }
    if (card.effect_type === 'MODIFY_STAT') {
      return !Object.hasOwn(params, 'choices') && params.duration === 'permanent'
        && Object.hasOwn(params, 'stat') && Object.hasOwn(params, 'scaling_alignment');
    }
    return card.effect_type === 'HEAL' && Object.hasOwn(params, 'dice');
  }
  if (card.sub_type === 'SPELL' && card.effect_type === 'DEAL_SPELL_DAMAGE') {
    const has_dice = Object.hasOwn(params, 'dice');
    const has_scaling = Object.hasOwn(params, 'scaling');
    return has_dice !== has_scaling && (has_dice
      || ['stat_gap', 'alignment_count', 'unique_alignments', 'reliquary_size'].includes(params.scaling));
  }
  return false;
}

function has_implemented_treasure(card) {
  return card.sub_type === 'TREASURE'
    && (card.effect_type === 'TURN_START_DRAW_BASELINE'
      || (card.effect_type === 'TREASURE' && Array.isArray(card.triggers) && card.triggers.length > 0));
}

function validate_effect_card(game, player, card) {
  if (!has_implemented_effect(card)) {
    return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'This card effect is not implemented yet.');
  }
  if (!game.players.p1.selected_monster || !game.players.p2.selected_monster) {
    return failure('INVALID_MONSTER', 'Both players must have a selected Monster.');
  }
  const params = card.params;
  if (!params || typeof params !== 'object') return failure('INVALID_CARD', 'This card requires effect parameters.');
  if (card.effect_type === 'CARD_EFFECTS') {
    const validation = validate_card_effects(params.effects);
    if (!validation.success) return validation;
  }
  for (const key of ['condition_alignment', 'scaling_alignment', 'alignment', 'target_alignment']) {
    if (Object.hasOwn(params, key) && !GAME_RULES.ALIGNMENTS.includes(params[key])) {
      return failure('INVALID_ALIGNMENT', 'This card has an invalid Alignment.');
    }
  }
  if (Object.hasOwn(params, 'dice')) {
    if (typeof params.dice !== 'string') {
      return failure('INVALID_CARD', 'This card requires a dice expression.');
    }
    parse_dice_expression(params.dice);
  }
  if (Object.hasOwn(params, 'scaling_alignment') && typeof params.amount_per !== 'number') {
    return failure('INVALID_CARD', 'This card requires an amount per Alignment.');
  }
  if (card.effect_type === 'GAIN_RESOURCE' && !Object.hasOwn(params, 'choices')
      && !['mana', 'faith'].includes(params.type)) {
    return failure('INVALID_CARD', 'This card requires a valid resource.');
  }
  if (card.effect_type === 'MODIFY_STAT' && !Object.hasOwn(params, 'choices')
      && !['power', 'resolve', 'speed'].includes(params.stat)) {
    return failure('INVALID_CARD', 'This card requires a valid stat.');
  }
  if (params.scaling === 'stat_gap' && !Object.hasOwn(player.stats.current, params.stat)) {
    return failure('INVALID_CARD', 'This card requires a valid stat for its damage.');
  }
  if (params.scaling === 'alignment_count' && !GAME_RULES.ALIGNMENTS.includes(params.alignment)) {
    return failure('INVALID_ALIGNMENT', 'This card requires a valid damage Alignment.');
  }
  if (card.cost !== null) {
    if (card.cost.type === 'VARIABLE') {
      if (!['mana', 'faith'].includes(card.cost.resource)
          || !Number.isInteger(card.cost.minimum) || card.cost.minimum < 1
          || typeof card.cost.store !== 'string') {
        return failure('INVALID_CARD_COST', 'Variable costs require a resource, minimum, and result key.');
      }
      return { success: true };
    }
    if (card.cost.type === 'RESOURCE_CHOICE') {
      if (!Number.isInteger(card.cost.minimum) || card.cost.minimum < 1
          || typeof card.cost.store !== 'string' || !Array.isArray(card.cost.choices)
          || card.cost.choices.length < card.cost.minimum
          || card.cost.choices.some(choice => !['mana', 'faith', 'vitality'].includes(choice.resource)
            || !Number.isInteger(choice.amount) || choice.amount < 0
            || !Number.isInteger(choice.reserve) || choice.reserve < 0)
          || new Set(card.cost.choices.map(choice => choice.resource)).size !== card.cost.choices.length) {
        return failure('INVALID_CARD_COST', 'Resource choice requires valid distinct costs.');
      }
      return { success: true };
    }
    const entries = Object.entries(card.cost).filter(([key]) => !['discount_scaling', 'discount_per'].includes(key));
    if (entries.length !== 1 || !['mana', 'faith', 'vitality'].includes(entries[0][0])
        || !Number.isInteger(entries[0][1]) || entries[0][1] < 0
        || Object.keys(card.cost).some(key => ![entries[0][0], 'discount_scaling', 'discount_per'].includes(key))
        || (Object.hasOwn(card.cost, 'discount_scaling')
          && (card.cost.discount_scaling !== 'reliquary_size'
            || !Number.isInteger(card.cost.discount_per) || card.cost.discount_per < 0))
        || (!Object.hasOwn(card.cost, 'discount_scaling') && Object.hasOwn(card.cost, 'discount_per'))) {
      return failure('INVALID_CARD_COST', 'This card requires a valid single-resource cost.');
    }
  }
  return { success: true };
}

function resolve_card_effect(game, player_id, card) {
  const player = game.players[player_id];
  const opponent_id = player_id === 'p1' ? 'p2' : 'p1';
  const params = card.params;
  const dice_rolls = [];
  if (Object.hasOwn(params, 'condition_alignment')
      && count_alignment(game, [params.condition_alignment]) === 0) {
    return { type: 'NO_EFFECT', alignment: params.condition_alignment, dice_rolls };
  }

  if (card.effect_type === 'GAIN_RESOURCE' || card.effect_type === 'MODIFY_STAT') {
    const stat = card.effect_type === 'GAIN_RESOURCE' ? params.type : params.stat;
    const amount = Object.hasOwn(params, 'dice')
      ? roll_effect_dice(player, params.dice, dice_rolls, stat)
      : count_alignment(game, [params.scaling_alignment]) * params.amount_per;
    const before = player.stats.current[stat];
    const stat_functions = {
      mana: gain_mana, faith: gain_faith, power: increase_power,
      resolve: increase_resolve, speed: increase_speed
    };
    stat_functions[stat](player, amount);
    const after = player.stats.current[stat];
    return { type: 'STAT_CHANGE', stat, before, after, amount: after - before, dice_rolls };
  }
  if (card.effect_type === 'HEAL') {
    const amount = roll_effect_dice(player, params.dice, dice_rolls, 'healing');
    const before = player.stats.current.vitality;
    const healing = battle_heal(player, amount);
    return { type: 'HEAL', before, after: player.stats.current.vitality, amount: healing.total_healed,
      bonus_sources: healing.bonus_sources, dice_rolls };
  }
  if (card.effect_type === 'DEAL_SPELL_DAMAGE') {
    let amount;
    if (Object.hasOwn(params, 'dice')) {
      amount = roll_effect_dice(player, params.dice, dice_rolls, 'damage');
    } else if (params.scaling === 'stat_gap') {
      amount = get_stat_gap(game, params.stat);
    } else if (params.scaling === 'unique_alignments') {
      amount = count_unique_alignment(game);
    } else if (params.scaling === 'reliquary_size') {
      amount = count_reliquary(player);
    } else {
      amount = count_alignment(game, [params.alignment]);
    }
    const damage_details = { amount, defer_battle_end: true, damage_bonuses: [] };
    const damage = resolve_damage(game, 'SPELL', player_id, opponent_id, damage_details);
    return { type: 'DAMAGE', target_id: opponent_id, damage, dice_rolls,
      damage_bonuses: damage_details.damage_bonuses };
  }
  throw new Error(`Unsupported card effect: ${card.effect_type}`);
}

function get_battle_card_options(game, player_id) {
  const player = game.players[player_id];
  const can_act = game.current_phase === GAME_PHASES.BATTLE
    && game.active_player_id === player_id
    && !game.pending_interaction;
  const field_slots = can_act
    ? player.field_card_slots.flatMap((card, index) => card === null ? [index] : [])
    : [];
  return player.hand_cards.map((card, card_index) => ({
    canPlay: can_act && (card.sub_type === 'ATTACK'
      || (has_implemented_effect(card) && (!is_choice_effect(card)
        || validate_choice_play(game, player_id, card, { from_hand: true, card_index }).success))
      || has_implemented_treasure(card)
      || (card.sub_type === 'GEOMANCY' && card.effect_type === 'CHANGE_MONSTER_ALIGNMENT')),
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
    card && card.is_face_down
      && (card.sub_type === 'ATTACK'
        || (has_implemented_effect(card) && (!is_choice_effect(card)
          || validate_choice_play(game, player_id, card, { from_hand: false, zone_index: index }).success))
        || has_implemented_treasure(card)
        || (card.sub_type === 'GEOMANCY' && card.effect_type === 'CHANGE_MONSTER_ALIGNMENT'))
      && Number.isInteger(card.set_on_turn_number)
      && card.set_on_turn_number < game.current_battle_turn_number ? [index] : []
  ));
}

function finish_card_play(game, player_id, zone_index, action, result) {
  const player = game.players[player_id];
  const card = player.field_card_slots[zone_index];
  const discarded = discard_tech(game, { zone: 'FIELD', player_id, index: zone_index });
  if (!discarded.success) throw new Error(discarded.message);
  log_action(game, player, action, {}, { card_id: card.id, ...result });
}

function finish_attack_play(game, player_id, zone_index, attack_result) {
  finish_card_play(game, player_id, zone_index, 'PLAY_ATTACK', attack_result);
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

function get_effect_discard_targets(game, player_id, source, effect) {
  const targets = get_discard_targets(game).filter(target => (
    !effect.exclude_source || source.from_hand || target.zone !== 'FIELD'
      || target.player_id !== player_id || target.index !== source.zone_index
  ));
  if (!effect.exclude_source && source.from_hand) {
    targets.push({ zone: 'HAND', player_id, index: source.card_index });
  }
  return targets;
}

function validate_available_discard(game, player_id, source, effect) {
  const targets = get_effect_discard_targets(game, player_id, source, effect);
  if (targets.length < effect.count) return failure('NO_DISCARD_TARGET', 'There are not enough cards to discard.');
  const validations = targets.map(target => validate_discard_triggers(game, target, player_id));
  if (validations.filter(validation => validation.success).length >= effect.count) return { success: true };
  return validations.find(validation => !validation.success);
}

function get_uncovered_abodes(game) {
  return game.center_abode_slots.flatMap((abode, index) => (
    abode && abode.geomancy_on_top === null && abode.covered_geomancies.length === 0 ? [index] : []
  ));
}

function get_alignment_targets(game, alignment) {
  return game.center_abode_slots.flatMap((abode, index) => {
    if (!abode) return [];
    if (abode.geomancy_on_top !== null) {
      return abode.geomancy_on_top.params.alignment === alignment ? [{ zone: 'GEOMANCY', index }] : [];
    }
    return abode.base_alignment === alignment ? [{ zone: 'ABODE', index }] : [];
  });
}

function get_matching_alignment_targets(game, alignments) {
  return alignments.flatMap(alignment => get_alignment_targets(game, alignment));
}

function shuffle_alignment(game, alignment, target) {
  const valid_target = get_alignment_targets(game, alignment).some(candidate => (
    candidate.zone === target.zone && candidate.index === target.index
  ));
  if (!valid_target) return failure('INVALID_ALIGNMENT_TARGET', 'Select a matching exposed Alignment.');
  return target.zone === 'ABODE'
    ? abode_discard(game, target.index)
    : discard_tech(game, target);
}

function validate_card_effects(effects) {
  if (!Array.isArray(effects) || effects.length === 0) {
    return failure('INVALID_CARD', 'This card requires effects.');
  }
  for (const effect of effects) {
    if (!effect || typeof effect !== 'object') return failure('INVALID_CARD', 'Invalid card effect.');
    const positive_count = Number.isInteger(effect.count) && effect.count > 0;
    if (effect.type === 'DISCARD') {
      if (!positive_count || effect.target !== 'BOARD' || typeof effect.exclude_source !== 'boolean') {
        return failure('INVALID_CARD', 'Discard requires a count and board target.');
      }
    } else if (effect.type === 'DISCARD_ALL') {
      if (effect.target !== 'BOARD' || typeof effect.exclude_source !== 'boolean'
          || typeof effect.store !== 'string') {
        return failure('INVALID_CARD', 'Discard all requires a board target and result key.');
      }
    } else if (effect.type === 'DRAW') {
      if ((!positive_count && (!effect.count || typeof effect.count.source !== 'string')) || effect.target !== 'SELF') {
        return failure('INVALID_CARD', 'Draw requires a count and player target.');
      }
    } else if (effect.type === 'DRAW_MODIFIER') {
      if (!['SELF', 'OPPONENT'].includes(effect.target)
          || !['SET_BASELINE', 'ADD'].includes(effect.operation)
          || !Number.isInteger(effect.value) || (effect.operation === 'SET_BASELINE' && effect.value < 0)
          || !Number.isInteger(effect.remaining_uses) || effect.remaining_uses < 1) {
        return failure('INVALID_CARD', 'Draw modifier requires a valid target, operation, value, and duration.');
      }
    } else if (effect.type === 'ADD_BONUS') {
      if (!['SELF', 'OPPONENT'].includes(effect.target)
          || !['spell_damage', 'attack_damage', 'roll', 'heal'].includes(effect.bonus)
          || typeof effect.amount !== 'number'
          || !Number.isInteger(effect.remaining_uses) || effect.remaining_uses < 1) {
        return failure('INVALID_CARD', 'Bonus requires a target, amount, and positive use count.');
      }
    } else if (effect.type === 'STAT_BONUS') {
      if (effect.target !== 'SELF' || effect.duration !== 'TURN' || effect.scope !== 'ATTACK'
          || typeof effect.amount !== 'number' || !Array.isArray(effect.stats) || effect.stats.length === 0
          || effect.stats.some(stat => !['power', 'resolve', 'speed', 'mana', 'faith'].includes(stat))
          || new Set(effect.stats).size !== effect.stats.length) {
        return failure('INVALID_CARD', 'Stat bonus requires valid stats and a supported duration and scope.');
      }
    } else if (effect.type === 'ROLL_DAMAGE') {
      if (!Array.isArray(effect.alignments) || effect.alignments.length === 0
          || effect.alignments.some(alignment => !GAME_RULES.ALIGNMENTS.includes(alignment))
          || !Number.isInteger(effect.sides) || effect.sides < 1
          || !Array.isArray(effect.success_values) || effect.success_values.length === 0
          || effect.success_values.some(value => !Number.isInteger(value))
          || !effect.damage || effect.damage.type !== 'DAMAGE') {
        return failure('INVALID_CARD', 'Roll damage requires Alignments, dice, successes, and damage.');
      }
      const validation = validate_card_effects([effect.damage]);
      if (!validation.success) return validation;
    } else if (effect.type === 'DAMAGE') {
      if (effect.target !== 'OPPONENT' || !['SPELL', 'ATTACK', 'VITALITY_LOSS'].includes(effect.damage_type)
          || Object.hasOwn(effect, 'amount') === Object.hasOwn(effect, 'dice')) {
        return failure('INVALID_CARD', 'Damage requires a target, damage type, and amount or dice.');
      }
      if (Object.hasOwn(effect, 'amount')) {
        const amount = effect.amount;
        if (typeof amount === 'number' ? amount < 0
          : !amount || typeof amount.source !== 'string' || typeof amount.divisor !== 'number'
            || amount.divisor <= 0 || amount.rounding !== 'RULE') {
          return failure('INVALID_CARD', 'Damage requires a non-negative amount or configured payment scaling.');
        }
      }
      if (Object.hasOwn(effect, 'dice')) {
        if (typeof effect.dice !== 'string') return failure('INVALID_CARD', 'Damage requires a dice expression.');
        parse_dice_expression(effect.dice);
      }
    } else if (effect.type === 'STAT_CHOICE') {
      if (effect.target !== 'SELF' || effect.duration !== 'permanent' || typeof effect.amount !== 'number'
          || !positive_count || !Array.isArray(effect.choices) || effect.count > effect.choices.length
          || new Set(effect.choices).size !== effect.choices.length
          || effect.choices.some(stat => !['mana', 'faith', 'power', 'resolve', 'speed'].includes(stat))) {
        return failure('INVALID_CARD', 'Stat choice requires valid stats, count, and amount.');
      }
    } else if (effect.type === 'SHUFFLE_ALIGNMENT') {
      if (!positive_count || !GAME_RULES.ALIGNMENTS.includes(effect.alignment)) {
        return failure('INVALID_CARD', 'Alignment shuffle requires an Alignment and count.');
      }
    } else if (effect.type === 'SEARCH_HEART') {
      if (!positive_count || effect.destination !== 'HAND') return failure('INVALID_CARD', 'Heart search requires a count and destination.');
    } else if (effect.type === 'TERRAFORM') {
      if (effect.target !== 'UNCOVERED_ABODE' || effect.alignment !== 'CHOOSE') {
        return failure('INVALID_CARD', 'Terraform requires an uncovered Abode and Alignment choice.');
      }
    } else if (effect.type === 'CHANGE_ALIGNMENT') {
      if (effect.target !== 'SELF' || effect.alignment !== 'CHOOSE') {
        return failure('INVALID_CARD', 'Alignment change requires a Monster and Alignment choice.');
      }
    } else if (effect.type === 'SHUFFLE_ABODE') {
      if (effect.target !== 'UNCOVERED_ABODE') return failure('INVALID_CARD', 'Abode shuffle requires an uncovered Abode.');
    } else if (effect.type === 'CHOOSE') {
      if (!Number.isInteger(effect.minimum) || !Number.isInteger(effect.maximum)
          || effect.minimum < 1 || effect.maximum < effect.minimum
          || !['SELECTION', 'OPTIONS'].includes(effect.resolution_order)
          || !Array.isArray(effect.options) || effect.maximum > effect.options.length
          || !effect.actions || typeof effect.actions !== 'object'
          || effect.options.some(option => !option || typeof option.id !== 'string'
            || typeof option.label !== 'string' || !Array.isArray(option.actions) || option.actions.length === 0
            || option.actions.some(action => !Object.hasOwn(effect.actions, action)))
          || new Set(effect.options.map(option => option.id)).size !== effect.options.length) {
        return failure('INVALID_CARD', 'Choice requires distinct options and valid actions.');
      }
      const validation = validate_card_effects(Object.values(effect.actions));
      if (!validation.success) return validation;
    } else if (effect.type === 'PAY_AMOUNT') {
      if (!['vitality', 'mana', 'faith'].includes(effect.resource)
          || !Number.isInteger(effect.minimum) || effect.minimum < 0
          || !Number.isInteger(effect.reserve) || effect.reserve < 0 || typeof effect.store !== 'string') {
        return failure('INVALID_CARD', 'Payment requires a resource, minimum, reserve, and result key.');
      }
    } else if (effect.type === 'SHUFFLE_MATCHING') {
      if (!Array.isArray(effect.alignments) || effect.alignments.length === 0
          || new Set(effect.alignments).size !== effect.alignments.length
          || effect.alignments.some(alignment => !GAME_RULES.ALIGNMENTS.includes(alignment))
          || typeof effect.store !== 'string' || typeof effect.done_label !== 'string') {
        return failure('INVALID_CARD', 'Matching shuffle requires Alignments, a result key, and a finish label.');
      }
    } else if (effect.type === 'STAT_REDUCTION_CHOICE') {
      if (effect.target !== 'OPPONENT' || !Array.isArray(effect.choices) || effect.choices.length === 0
          || new Set(effect.choices).size !== effect.choices.length
          || effect.choices.some(stat => !['power', 'resolve', 'speed', 'mana', 'faith'].includes(stat))
          || !effect.amount || typeof effect.amount.source !== 'string'
          || typeof effect.amount.offset !== 'number') {
        return failure('INVALID_CARD', 'Stat reduction requires valid stats and a payment source.');
      }
    } else if (effect.type === 'ACTION_CHOICE') {
      if (!Number.isInteger(effect.minimum) || effect.minimum < 1 || typeof effect.done_label !== 'string'
          || !Array.isArray(effect.options) || effect.options.length === 0
          || effect.options.some(option => !option || typeof option.id !== 'string'
            || typeof option.label !== 'string' || !Number.isInteger(option.maximum) || option.maximum < 0
            || typeof option.target_in_choice !== 'boolean' || typeof option.finish_after !== 'boolean'
            || !option.effect || typeof option.effect !== 'object'
            || (option.target_in_choice && option.effect.type !== 'SHUFFLE_ABODE'))
          || new Set(effect.options.map(option => option.id)).size !== effect.options.length
          || effect.options.filter(option => !option.finish_after)
            .reduce((total, option) => total + option.maximum, 0)
            + Number(effect.options.some(option => option.finish_after && option.maximum > 0)) < effect.minimum) {
        return failure('INVALID_CARD', 'Action choice requires valid options and limits.');
      }
      const validation = validate_card_effects(effect.options.map(option => option.effect));
      if (!validation.success) return validation;
    } else {
      return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', `Card effect ${effect.type} is not implemented.`);
    }
  }
  return { success: true };
}

function is_effect_available(game, player_id, source, effect) {
  if (effect.type === 'PAY_AMOUNT') {
    return game.players[player_id].stats.current[effect.resource] - effect.reserve >= effect.minimum;
  }
  if (effect.type === 'DISCARD') {
    return get_effect_discard_targets(game, player_id, source, effect).length >= effect.count;
  }
  if (effect.type === 'SHUFFLE_ALIGNMENT') return get_alignment_targets(game, effect.alignment).length >= effect.count;
  if (effect.type === 'SEARCH_HEART') return game.players[player_id].monster_heart_cards.length >= effect.count;
  if (effect.type === 'TERRAFORM') return get_uncovered_abodes(game).length > 0 && game.abode_deck.length > 0;
  if (effect.type === 'SHUFFLE_ABODE') return get_uncovered_abodes(game).length > 0;
  if (effect.type === 'CHOOSE') {
    return effect.options.filter(option => option.actions.every(action => (
      is_effect_available(game, player_id, source, effect.actions[action])
    ))).length >= effect.minimum;
  }
  if (effect.type === 'ACTION_CHOICE') {
    const available = effect.options.reduce((counts, option) => {
      if (!is_effect_available(game, player_id, source, option.effect)) return counts;
      if (option.effect.type === 'DISCARD'
          && !validate_available_discard(game, player_id, source, option.effect).success) return counts;
      const available = option.target_in_choice ? get_uncovered_abodes(game).length : option.maximum;
      const count = Math.min(option.maximum, available);
      if (option.finish_after && count > 0) counts.final = 1;
      else if (!option.finish_after) counts.repeatable += count;
      return counts;
    }, { repeatable: 0, final: 0 });
    return available.repeatable + available.final >= effect.minimum;
  }
  return true;
}

function validate_choice_play(game, player_id, card, source) {
  const validation = validate_card_effects(card.params.effects);
  if (!validation.success) return validation;
  for (const effect of card.params.effects) {
    if (effect.type === 'DISCARD_ALL') {
      for (const target of get_effect_discard_targets(game, player_id, source, effect)) {
        const discard_validation = validate_discard_triggers(game, target, player_id);
        if (!discard_validation.success) return discard_validation;
      }
    }
    if (!is_effect_available(game, player_id, source, effect)) {
      if (effect.type === 'DISCARD') return failure('NO_DISCARD_TARGET', 'There are not enough cards to discard.');
      if (effect.type === 'ACTION_CHOICE') {
        for (const option of effect.options) {
          if (option.maximum === 0 || option.effect.type !== 'DISCARD') continue;
          const discard_validation = validate_available_discard(game, player_id, source, option.effect);
          if (!discard_validation.success && discard_validation.error_code !== 'NO_DISCARD_TARGET') {
            return discard_validation;
          }
        }
      }
      if (effect.type === 'SHUFFLE_ALIGNMENT' || effect.type === 'SEARCH_HEART') {
        const shuffle = card.params.effects.find(candidate => candidate.type === 'SHUFFLE_ALIGNMENT');
        const search = card.params.effects.find(candidate => candidate.type === 'SEARCH_HEART');
        if (shuffle && search) {
          const alignment = shuffle.alignment;
          const target = `${alignment[0]}${alignment.slice(1).toLowerCase()}`;
          const targets = shuffle.count === 1 ? `A ${target} target` : `${shuffle.count} ${target} targets`;
          const cards = search.count === 1 ? 'a card' : `${search.count} cards`;
          return failure('NO_SEARCH_TARGET', `${targets} and ${cards} in your Heart are required.`);
        }
        if (shuffle) return failure('NO_SEARCH_TARGET', 'There are not enough matching Alignment targets.');
        return failure('NO_SEARCH_TARGET', 'There are not enough cards in your Heart.');
      }
      return failure('NO_EFFECT_TARGET', 'There are not enough available actions.');
    }
    if (effect.type === 'DISCARD') {
      const discard_validation = validate_available_discard(game, player_id, source, effect);
      if (!discard_validation.success) return discard_validation;
    }
    if (effect.type === 'ACTION_CHOICE') {
      const available = effect.options.filter(option => option.maximum > 0
        && is_effect_available(game, player_id, source, option.effect));
      if (available.every(option => option.effect.type === 'DISCARD')) {
        const discard_validation = validate_available_discard(game, player_id, source, available[0].effect);
        if (!discard_validation.success) return discard_validation;
      }
    }
  }
  return { success: true };
}

function is_choice_effect(card) {
  return card.effect_type === 'CARD_EFFECTS';
}

function discard_choice_options(game, context, effect) {
  const source = { from_hand: false, zone_index: context.zone_index };
  return get_effect_discard_targets(game, context.player_id, source, effect)
    .filter(target => validate_discard_triggers(game, target, context.player_id).success).map(target => {
      if (target.zone === 'GEOMANCY') {
        const card = game.center_abode_slots[target.index].geomancy_on_top;
        return { id: `GEOMANCY:${target.index}`, label: `${card.name} on Abode ${target.index + 1}`, target };
      }
      const card = game.players[target.player_id].field_card_slots[target.index];
      const label = card.is_face_down ? 'face-down card' : card.name;
      return { id: `FIELD:${target.player_id}:${target.index}`,
        label: `Player ${game.players[target.player_id].name} Field ${target.index + 1}: ${label}`, target };
    });
}

function request_card_step(game, context, step, options, selection) {
  context.step = step;
  return request_choice(game, context.player_id, options, { type: 'CARD_EFFECT', context }, selection);
}

function log_choice_card(game, context) {
  if (context.trigger) {
    log_action(game, game.players[context.player_id], 'TRIGGER_EFFECT', {}, {
      card_id: context.card_id, effects: context.result.effects, dice_rolls: context.result.dice_rolls
    });
  } else if (context.source_discarded) {
    log_action(game, game.players[context.player_id], 'PLAY_EFFECT', {}, {
      card_id: context.card_id, ...context.result
    });
  } else {
    finish_card_play(game, context.player_id, context.zone_index, 'PLAY_EFFECT', context.result);
  }
}

function finish_choice_card(game, context) {
  log_choice_card(game, context);
  if (context.trigger && context.parent_context) return advance_card_effects(game, context.parent_context);
  check_battle_end(game);
  return { success: true, state_changed: true };
}

function request_effect_choice(game, context) {
  const effect = context.current_effect;
  const source = { from_hand: false, zone_index: context.zone_index };
  const options = effect.options.map(option => ({
    id: option.id, label: option.label,
    disabled: !option.actions.every(action => (
      is_effect_available(game, context.player_id, source, effect.actions[action])
    ))
  }));
  return request_card_step(game, context, 'CHOOSE', options, {
    minimum: effect.minimum, maximum: effect.maximum
  });
}

function request_action_choice(game, context) {
  const effect = context.current_effect;
  const source = { from_hand: false, zone_index: context.zone_index };
  const options = [];
  for (const action of effect.options) {
    if (effect.progress.counts[action.id] >= action.maximum
        || (action.finish_after && effect.progress.total + 1 < effect.minimum)
        || !is_effect_available(game, context.player_id, source, action.effect)) continue;
    if (action.target_in_choice) {
      for (const index of get_uncovered_abodes(game)) {
        if (!effect.progress.used_targets.includes(index)) {
          options.push({ id: `ABODE:${index}`, label: `${action.label} Abode ${index + 1}`, action_id: action.id, index });
        }
      }
    } else if (action.effect.type === 'DISCARD') {
      const targets = discard_choice_options(game, context, action.effect);
      if (targets.length >= action.effect.count) {
        options.push(...targets.map(option => ({ ...option, action_id: action.id })));
      }
    } else {
      options.push({ id: action.id, label: action.label, action_id: action.id });
    }
  }
  if (effect.progress.total >= effect.minimum) options.push({ id: 'DONE', label: effect.done_label });
  return request_card_step(game, context, 'ACTION_CHOICE', options);
}

function request_alignment_target(game, context) {
  const effect = context.current_effect;
  const alignment = effect.alignment;
  const options = get_alignment_targets(game, alignment)
    .filter(target => !effect.used_targets.includes(target.index))
    .map(target => ({
      id: `${target.zone}:${target.index}`,
      label: `${alignment[0]}${alignment.slice(1).toLowerCase()} ${target.zone === 'ABODE' ? 'Abode' : 'Geomancy'} ${target.index + 1}`,
      target
    }));
  return request_card_step(game, context, 'SHUFFLE_ALIGNMENT_TARGET', options);
}

function request_matching_shuffle(game, context) {
  const effect = context.current_effect;
  const options = get_matching_alignment_targets(game, effect.alignments)
    .filter(target => !effect.excluded_abodes.includes(target.index))
    .map(target => ({ id: `${target.zone}:${target.index}`, label: `${target.zone} ${target.index + 1}`, target }));
  options.push({ id: 'DONE', label: effect.done_label });
  return request_card_step(game, context, 'SHUFFLE_MATCHING_TARGET', options);
}

function request_heart_search(game, context) {
  const count = context.current_effect.count;
  const search = search_heart(game.players[context.player_id], count, count);
  return request_card_step(game, context, 'SEARCH_HEART', search.cards.map((heart_card, index) => ({
    id: `HEART:${index}`, label: heart_card.name, index
  })), { minimum: count, maximum: count });
}

function begin_choice_card(game, player_id, card, source, payment, values = {}) {
  const context = {
    player_id, zone_index: source.zone_index, card_id: card.id, source_discarded: false,
    remaining_effects: JSON.parse(JSON.stringify(card.params.effects)),
    values, result: { type: 'CHOICE_EFFECT', payment, dice_rolls: [], effects: [] }
  };
  return advance_card_effects(game, context);
}

function validate_discard_triggers(game, source, caused_by_player_id) {
  if (!['p1', 'p2'].includes(caused_by_player_id)) {
    return failure('INVALID_PLAYER', 'Discard requires a valid causing player.');
  }
  const validation = validate_tech_discard(game, source);
  if (!validation.success) return validation;
  const card = validation.card;
  if (source.zone !== 'FIELD' || !Object.hasOwn(card, 'triggers')) {
    return { success: true, card, triggers: [] };
  }
  if (!Array.isArray(card.triggers)) return failure('INVALID_CARD', 'Card triggers must be an array.');
  for (const trigger of card.triggers) {
    if (!trigger || trigger.event !== 'DISCARDED_FROM_FIELD'
        || !['FACE_UP', 'ANY_POSITION'].includes(trigger.condition)
        || !['ANY', 'OPPONENT'].includes(trigger.caused_by)) {
      return failure('INVALID_CARD', 'Card has an invalid discard trigger.');
    }
  }
  const triggers = card.triggers.filter(trigger => (
    (trigger.condition === 'ANY_POSITION' || !card.is_face_down)
      && (trigger.caused_by === 'ANY' || caused_by_player_id !== source.player_id)
  ));
  for (const trigger of triggers) {
    const effect_validation = validate_card_effects(trigger.effects);
    if (!effect_validation.success) return effect_validation;
  }
  return { success: true, card, triggers };
}

function discard_with_triggers(game, source, caused_by_player_id, parent_context = null) {
  const validation = validate_discard_triggers(game, source, caused_by_player_id);
  if (!validation.success) return validation;
  const { card, triggers } = validation;
  const discarded = discard_tech(game, source);
  if (!discarded.success) return discarded;
  if (triggers.length === 0) {
    return parent_context ? advance_card_effects(game, parent_context) : discarded;
  }
  const context = {
    player_id: source.player_id, caused_by_player_id, card_id: card.id, trigger: true, parent_context,
    remaining_effects: JSON.parse(JSON.stringify(triggers.flatMap(trigger => trigger.effects))),
    values: {}, result: { effects: [], dice_rolls: [] }
  };
  return advance_card_effects(game, context);
}

function resolve_choice_damage(game, context, effect) {
  const target_id = context.player_id === 'p1' ? 'p2' : 'p1';
  const amount = Object.hasOwn(effect, 'dice')
    ? roll_effect_dice(game.players[context.player_id], effect.dice, context.result.dice_rolls, 'damage')
    : typeof effect.amount === 'number' ? effect.amount
      : GAME_RULES.ROUND_UP
        ? Math.ceil(context.values[effect.amount.source] / effect.amount.divisor)
        : Math.floor(context.values[effect.amount.source] / effect.amount.divisor);
  if (!Number.isFinite(amount)) throw new Error('Damage scaling requires a recorded payment.');
  context.damage_type = effect.damage_type;
  const damage_details = {
    amount, defer_battle_end: true, defender_id: target_id, after_damage: [], effect_changes: [], damage_bonuses: []
  };
  const damage = resolve_damage(game, effect.damage_type, context.player_id, target_id, damage_details);
  if (damage && damage.pending) {
    game.pending_interaction.continuation.card_effect = context;
    return { success: true, state_changed: true };
  }
  return resume_card_damage(game, context, target_id, damage, damage_details.damage_bonuses);
}

function resume_card_damage(game, context, target_id, damage, damage_bonuses = []) {
  context.result.effects.push({ type: 'DAMAGE', target_id, damage, damage_type: context.damage_type, damage_bonuses });
  return advance_card_effects(game, context);
}

function advance_card_effects(game, context) {
  while (context.remaining_effects.length > 0) {
    const effect = context.remaining_effects.shift();
    context.current_effect = effect;
    if (effect.type === 'DISCARD') {
      effect.remaining = effect.count;
      request_card_step(game, context, 'DISCARD_TARGET', discard_choice_options(game, context, effect));
    } else if (effect.type === 'STAT_CHOICE') {
      request_card_step(game, context, 'STAT_CHOICE', effect.choices.map(stat => ({ id: stat, label: stat, stat })), {
        minimum: effect.count, maximum: effect.count
      });
    } else if (effect.type === 'CHOOSE') {
      request_effect_choice(game, context);
    } else if (effect.type === 'ACTION_CHOICE') {
      if (!Object.hasOwn(effect, 'progress')) {
        effect.progress = {
          total: 0, counts: Object.fromEntries(effect.options.map(option => [option.id, 0])), used_targets: []
        };
      }
      request_action_choice(game, context);
    } else if (effect.type === 'TERRAFORM') {
      request_card_step(game, context, 'TERRAFORM_TARGET', get_uncovered_abodes(game).map(index => ({
        id: `ABODE:${index}`, label: `Abode ${index + 1}`, index
      })));
    } else if (effect.type === 'CHANGE_ALIGNMENT') {
      request_card_step(game, context, 'MONSTER_ALIGNMENT', GAME_RULES.ALIGNMENTS.map(alignment => ({
        id: alignment, label: alignment, alignment
      })));
    } else if (effect.type === 'SHUFFLE_ALIGNMENT') {
      effect.remaining = effect.count;
      effect.used_targets = [];
      request_alignment_target(game, context);
    } else if (effect.type === 'SEARCH_HEART') {
      request_heart_search(game, context);
    } else if (effect.type === 'SHUFFLE_ABODE') {
      request_card_step(game, context, 'SHUFFLE_ABODE_TARGET', get_uncovered_abodes(game).map(index => ({
        id: `ABODE:${index}`, label: `Shuffle Abode ${index + 1}`, index
      })));
    } else if (effect.type === 'DRAW') {
      const count = typeof effect.count === 'number' ? effect.count : context.values[effect.count.source];
      if (!Number.isInteger(count) || count < 0) throw new Error('Draw requires a recorded count.');
      const drawn = draw_battle_cards(game, context.player_id, count, [], 0, context);
      if (game.pending_interaction) return { success: true, state_changed: true };
      context.result.effects.push({ type: 'DRAW', count: drawn.length });
      continue;
    } else if (effect.type === 'DRAW_MODIFIER') {
      const target_id = effect.target === 'SELF' ? context.player_id : (context.player_id === 'p1' ? 'p2' : 'p1');
      game.players[target_id].draw_modifiers.push({
        id: context.card_id, target: 'TURN_START_DRAW', operation: effect.operation,
        value: effect.value, remaining_uses: effect.remaining_uses
      });
      context.result.effects.push({
        type: 'DRAW_MODIFIER', target_id, operation: effect.operation,
        value: effect.value, remaining_uses: effect.remaining_uses
      });
      continue;
    } else if (effect.type === 'ADD_BONUS') {
      const target_id = effect.target === 'SELF' ? context.player_id : (context.player_id === 'p1' ? 'p2' : 'p1');
      game.players[target_id].bonuses[effect.bonus].push({
        id: context.card_id, amount: effect.amount, remaining_uses: effect.remaining_uses
      });
      context.result.effects.push({
        type: 'BONUS', target_id, bonus: effect.bonus, amount: effect.amount, remaining_uses: effect.remaining_uses
      });
      continue;
    } else if (effect.type === 'STAT_BONUS') {
      for (const stat of effect.stats) {
        game.players[context.player_id].bonuses.stats[stat].push({
          id: context.card_id, amount: effect.amount, remaining_uses: null,
          scope: effect.scope, expires_at_turn: game.current_battle_turn_number
        });
        context.result.effects.push({ type: 'STAT_BONUS', stat, amount: effect.amount });
      }
      continue;
    } else if (effect.type === 'ROLL_DAMAGE') {
      const count = count_alignment(game, effect.alignments);
      const rolls = roll_dice_for_player(game.players[context.player_id], effect.sides, count);
      if (count > 0) {
        context.result.dice_rolls.push({
          player_id: context.player_id, purpose: 'damage', expression: `${count}d${effect.sides}`,
          rolls, total: rolls.reduce((sum, roll) => sum + roll.value, 0)
        });
      }
      const successes = rolls.filter(roll => effect.success_values.includes(roll.value)).length;
      context.remaining_effects.unshift(...Array.from({ length: successes }, () => (
        JSON.parse(JSON.stringify(effect.damage))
      )));
      continue;
    } else if (effect.type === 'PAY_AMOUNT') {
      const maximum = game.players[context.player_id].stats.current[effect.resource] - effect.reserve;
      context.step = 'PAY_AMOUNT';
      request_number_choice(game, context.player_id, {
        minimum: effect.minimum, maximum, resource: effect.resource
      }, { type: 'CARD_EFFECT', context });
    } else if (effect.type === 'SHUFFLE_MATCHING') {
      effect.excluded_abodes = [];
      context.values[effect.store] = 0;
      request_matching_shuffle(game, context);
    } else if (effect.type === 'STAT_REDUCTION_CHOICE') {
      request_card_step(game, context, 'STAT_REDUCTION_CHOICE', effect.choices.map(stat => ({
        id: stat, label: stat, stat
      })));
    } else if (effect.type === 'DISCARD_ALL') {
      if (!Object.hasOwn(effect, 'targets')) {
        effect.targets = get_effect_discard_targets(
          game, context.player_id, { from_hand: false, zone_index: context.zone_index }, effect
        );
        context.values[effect.store] = 0;
      }
      if (effect.targets.length === 0) continue;
      const target = effect.targets.shift();
      const validation = validate_discard_triggers(game, target, context.player_id);
      if (!validation.success) throw new Error(validation.message);
      const label = target.zone === 'GEOMANCY'
        ? `${validation.card.name} on Abode ${target.index + 1}`
        : `Player ${game.players[target.player_id].name} Field ${target.index + 1}: ${validation.card.is_face_down ? 'face-down card' : validation.card.name}`;
      context.result.effects.push({ type: 'DISCARD', target: label });
      context.values[effect.store] += 1;
      context.remaining_effects.unshift(effect);
      return discard_with_triggers(game, target, context.player_id, context);
    } else if (effect.type === 'DAMAGE') {
      return resolve_choice_damage(game, context, effect);
    } else {
      throw new Error(`Unsupported card effect: ${effect.type}`);
    }
    return { success: true, state_changed: true };
  }
  return finish_choice_card(game, context);
}

function resume_card_effect(game, interaction, options) {
  const context = interaction.continuation.context;
  const effect = context.current_effect;
  const player = game.players[context.player_id];
  const source = { from_hand: false, zone_index: context.zone_index };
  const option = options[0];
  if (context.step === 'CHOOSE' || (context.step === 'ACTION_CHOICE' && option.id !== 'DONE')) {
    const actions = options.flatMap(choice => {
      const selected = effect.options.find(candidate => candidate.id === (choice.action_id || choice.id));
      return context.step === 'CHOOSE'
        ? selected.actions.map(action => effect.actions[action]) : [selected.effect];
    });
    for (const action of actions) {
      if (action.type === 'DISCARD') {
        const validation = validate_available_discard(game, context.player_id, source, action);
        if (!validation.success) return validation;
      }
    }
  }
  if (context.step === 'DISCARD_TARGET' || (context.step === 'ACTION_CHOICE' && option.target)
      || (context.step === 'SHUFFLE_ALIGNMENT_TARGET' && option.target.zone === 'GEOMANCY')) {
    const validation = validate_discard_triggers(game, option.target, context.player_id);
    if (!validation.success) return validation;
  }
  if (context.step === 'PAY_AMOUNT'
      && option.amount > player.stats.current[effect.resource] - effect.reserve) {
    return failure('INSUFFICIENT_RESOURCE', `Not enough ${effect.resource} to pay that amount.`);
  }
  game.pending_interaction = null;
  if (context.step === 'STAT_CHOICE') {
    const functions = { mana: gain_mana, faith: gain_faith, power: increase_power,
      resolve: increase_resolve, speed: increase_speed };
    for (const selected of options) {
      const before = player.stats.current[selected.stat];
      functions[selected.stat](player, effect.amount);
      const after = player.stats.current[selected.stat];
      context.result.effects.push({ type: 'STAT_CHANGE', stat: selected.stat, before, after, amount: after - before });
    }
  } else if (context.step === 'PAY_AMOUNT') {
    const before = player.stats.current[effect.resource];
    const bonus_sources = get_card_cost_bonus_sources(player, effect.resource);
    if (!pay_card_cost(player, effect.resource, option.amount)) throw new Error('Payment became unaffordable.');
    const paid = before - player.stats.current[effect.resource];
    context.values[effect.store] = paid;
    context.result.effects.push({ type: 'PAYMENT', resource: effect.resource, amount: paid,
      ...(bonus_sources.length > 0 ? { bonus_sources } : {}) });
  } else if (context.step === 'STAT_REDUCTION_CHOICE') {
    const target_id = context.player_id === 'p1' ? 'p2' : 'p1';
    const target = game.players[target_id];
    const amount = Math.max(0, context.values[effect.amount.source] - effect.amount.offset);
    if (!Number.isFinite(amount)) throw new Error('Stat reduction requires a recorded payment.');
    const before = target.stats.current[option.stat];
    const functions = {
      power: decrease_power, resolve: decrease_resolve, speed: decrease_speed,
      mana: (player, value) => spend_mana(player, Math.min(value, player.stats.current.mana)),
      faith: (player, value) => spend_faith(player, Math.min(value, player.stats.current.faith))
    };
    functions[option.stat](target, amount);
    context.result.effects.push({
      type: 'STAT_CHANGE', target_id, stat: option.stat, before,
      after: target.stats.current[option.stat], amount: target.stats.current[option.stat] - before
    });
  } else if (context.step === 'DISCARD_TARGET') {
    if (option.target.zone === 'FIELD' && option.target.player_id === context.player_id
        && option.target.index === context.zone_index) context.source_discarded = true;
    context.result.effects.push({ type: 'DISCARD', target: option.label });
    effect.remaining -= 1;
    if (effect.remaining > 0) {
      context.remaining_effects.unshift({ ...effect, count: effect.remaining });
    }
    return discard_with_triggers(game, option.target, context.player_id, context);
  } else if (context.step === 'CHOOSE') {
    const selected_ids = options.map(selected => selected.id);
    const ordered_ids = effect.resolution_order === 'OPTIONS'
      ? effect.options.filter(candidate => selected_ids.includes(candidate.id)).map(candidate => candidate.id)
      : selected_ids;
    const actions = ordered_ids.flatMap(id => effect.options.find(candidate => candidate.id === id).actions)
      .map(action => JSON.parse(JSON.stringify(effect.actions[action])));
    context.remaining_effects.unshift(...actions);
  } else if (context.step === 'ACTION_CHOICE') {
    if (option.id !== 'DONE') {
      const action = effect.options.find(candidate => candidate.id === option.action_id);
      effect.progress.total += 1;
      effect.progress.counts[action.id] += 1;
      if (!action.finish_after) context.remaining_effects.unshift(effect);
      if (action.target_in_choice) {
        const result = abode_discard(game, option.index);
        if (!result.success) throw new Error(result.message);
        effect.progress.used_targets.push(option.index);
        context.result.effects.push({ type: 'SHUFFLE_ABODE', index: option.index });
      } else if (action.effect.type === 'DISCARD') {
        context.current_effect = JSON.parse(JSON.stringify(action.effect));
        context.current_effect.remaining = context.current_effect.count;
        context.step = 'DISCARD_TARGET';
        return resume_card_effect(game, interaction, [option]);
      } else {
        context.remaining_effects.unshift(JSON.parse(JSON.stringify(action.effect)));
      }
    }
  } else if (context.step === 'TERRAFORM_TARGET') {
    effect.abode_index = option.index;
    request_card_step(game, context, 'TERRAFORM_ALIGNMENT', GAME_RULES.ALIGNMENTS
      .map(alignment => ({
        id: alignment, label: alignment, alignment, disabled: !game.abode_deck.includes(alignment)
      })));
    return { success: true, state_changed: true };
  } else if (context.step === 'TERRAFORM_ALIGNMENT') {
    const result = terraform_abode(game, effect.abode_index, option.alignment);
    if (!result.success) throw new Error(result.message);
    context.result.effects.push({ type: 'TERRAFORM', index: effect.abode_index, alignment: option.alignment });
  } else if (context.step === 'MONSTER_ALIGNMENT') {
    transmute_alignment(player, option.alignment);
    context.result.effects.push({ type: 'ALIGNMENT', alignment: option.alignment });
  } else if (context.step === 'SHUFFLE_MATCHING_TARGET') {
    if (option.id !== 'DONE') {
      const result = option.target.zone === 'ABODE'
        ? abode_discard(game, option.target.index)
        : shuffle_geomancy_into_heart(game, option.target.index);
      if (!result.success) throw new Error(result.message);
      context.values[effect.store] += 1;
      if (option.target.zone === 'ABODE') effect.excluded_abodes.push(option.target.index);
      context.result.effects.push({ type: 'SHUFFLE_ALIGNMENT', target: option.label });
      request_matching_shuffle(game, context);
      return { success: true, state_changed: true };
    }
  } else if (context.step === 'SHUFFLE_ALIGNMENT_TARGET') {
    const result = shuffle_alignment(game, effect.alignment, option.target);
    if (!result.success) throw new Error(result.message);
    context.result.effects.push({
      type: option.target.zone === 'ABODE' ? 'SHUFFLE_ALIGNMENT' : 'DISCARD', target: option.label
    });
    effect.remaining -= 1;
    effect.used_targets.push(option.target.index);
    if (effect.remaining > 0) {
      request_alignment_target(game, context);
      return { success: true, state_changed: true };
    }
  } else if (context.step === 'SEARCH_HEART') {
    search_heart(player, effect.count, effect.count).resolve(options.map(selected => selected.index));
    context.result.effects.push(...options.map(() => ({ type: 'SEARCH' })));
  } else if (context.step === 'SHUFFLE_ABODE_TARGET') {
    const result = abode_discard(game, option.index);
    if (!result.success) throw new Error(result.message);
    context.result.effects.push({ type: 'SHUFFLE_ABODE', index: option.index });
  } else {
    throw new Error(`Unsupported card choice step: ${context.step}`);
  }
  return advance_card_effects(game, context);
}

function count_active_treasures(game) {
  return Object.values(game.players).reduce((total, player) => (
    total + player.treasures.length + player.field_card_slots.filter(card => (
      card && !card.is_face_down && card.sub_type === 'TREASURE'
        && !player.treasures.some(treasure => treasure.instance_id === card.instance_id)
    )).length
  ), 0);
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
  const modifiers = player.draw_modifiers.filter(entry => (
    entry.target === 'TURN_START_DRAW' && entry.remaining_uses !== 0
  ));
  const invalid = modifiers.find(entry => (
    !Number.isInteger(entry.value) || (entry.operation === 'SET_BASELINE' && entry.value < 0)
  ));
  if (invalid) return invalid.value;
  const overrides = modifiers.filter(entry => entry.operation === 'SET_BASELINE');
  const baseline = overrides.length > 0
    ? Math.max(...overrides.map(entry => entry.value)) : GAME_RULES.BATTLE_STARTING_DRAW_COUNT;
  const additive = modifiers.filter(entry => entry.operation === 'ADD')
    .reduce((total, entry) => total + entry.value, 0);
  return Math.max(0, baseline + additive);
}

function draw_battle_cards(game, player_id, count, draw_modifiers, previously_drawn, card_context) {
  return draw_from_heart(game, player_id, count, draw_modifiers, {
    previously_drawn,
    on_vitality_loss: (vitality_before, remaining, drawn_count) => (
      vitality_before > 0 && request_ichor(game, player_id, {
        type: 'DRAW', player_id, remaining, draw_modifiers,
        previously_drawn: previously_drawn + drawn_count, card_context
      })
    )
  });
}

function draw_at_battle_turn_start(game, player_id) {
  const player = game.players[player_id];
  const draw_count = get_battle_turn_draw_count(player);
  if (!Number.isInteger(draw_count) || draw_count < 0) {
    throw new RangeError('Battle turn start draw count must be a non-negative integer.');
  }
  resolve_start_of_turn_actions(game, player);
  const vitality_before = player.stats.current.vitality;
  const active_modifiers = player.draw_modifiers.filter(modifier => (
    modifier.target === 'TURN_START_DRAW' && modifier.remaining_uses !== 0
  ));
  const overrides = active_modifiers.filter(modifier => modifier.operation === 'SET_BASELINE');
  const highest_override = overrides.length > 0 ? Math.max(...overrides.map(modifier => modifier.value)) : null;
  const draw_modifiers = active_modifiers.filter(modifier => (
    (modifier.operation === 'ADD' && modifier.value !== 0)
    || (modifier.operation === 'SET_BASELINE' && modifier.value === highest_override
      && modifier.value !== GAME_RULES.BATTLE_STARTING_DRAW_COUNT)
  )).map(modifier => ({ id: modifier.id, operation: modifier.operation, value: modifier.value }));
  const drawn_cards = draw_battle_cards(game, player_id, draw_count, draw_modifiers, 0, null);
  for (const modifier of player.draw_modifiers) {
    if (modifier.target === 'TURN_START_DRAW' && modifier.remaining_uses !== null && modifier.remaining_uses > 0) {
      modifier.remaining_uses -= 1;
    }
  }
  player.draw_modifiers = player.draw_modifiers.filter(modifier => (
    modifier.target !== 'TURN_START_DRAW' || modifier.remaining_uses !== 0
  ));
  if (game.current_phase === GAME_PHASES.BATTLE && player.stats.current.vitality < vitality_before) {
    check_battle_end(game);
  }
  return drawn_cards;
}

module.exports = {
  failure, count_alignment, count_unique_alignment, count_reliquary,
  get_attack_accuracy_modifiers, calculate_temporary_state, validate_attack,
  attack, deal_attack_damage, check_battle_end,
  expire_turn_stat_bonuses,
  request_choice, request_number_choice, validate_number_choice, open_response_window, resolve_battle_choice,
  resolve_damage, deal_spell_damage, validate_effect_card,
  resolve_card_effect, get_battle_card_options, get_activatable_field_slots,
  finish_card_play, finish_attack_play, fill_abode,
  abode_discard, terraform_abode, shuffle_geomancy_into_heart,
  get_discard_targets, shuffle_alignment, validate_choice_play,
  is_choice_effect, begin_choice_card, discard_with_triggers, count_active_treasures,
  begin_monster_ability,
  has_implemented_treasure, validate_card_effects,
  get_unsupported_start_of_turn_action, get_unsupported_end_of_turn_action, resolve_end_of_turn_actions,
  get_battle_turn_draw_count, draw_at_battle_turn_start
};
