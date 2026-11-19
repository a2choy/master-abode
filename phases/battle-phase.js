const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { create_card_deck, shuffle_array, validate_tech_discard, discard_tech } = require('../decks');
const { log_action } = require('../log-and-replay');
const { use_consumable_item } = require('./items');
const { get_card_cost, get_card_cost_bonus_sources, pay_card_cost, transmute_alignment } = require('../player-statistics');
const {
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
} = require('./battle-phase-helper');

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
    if (player.selected_monster && player.selected_monster.id === 'M010') {
      for (const key of ['attack_damage', 'spell_damage']) {
        player.bonuses[key].push({
          id: 'M010', amount: -1, remaining_uses: null,
          direction: 'INCOMING', minimum_damage: 2, scope: 'BATTLE'
        });
      }
    }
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
      if (game.pending_interaction.continuation.type === 'PAYMENT_CHOICE') {
        const choice = payload.choice;
        if (Array.isArray(choice) && choice.length !== 1) {
          return failure('INVALID_CHOICE', 'Select exactly one payment option.');
        }
        return resume_payment_choice(game, player_id, Array.isArray(choice) ? choice[0] : choice);
      }
      return resolve_battle_choice(game, player_id, payload.choice);
    }
    return failure('PENDING_INTERACTION', 'Resolve the pending interaction first.');
  }
  if (game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can act during their turn.');
  }
  if (action === 'ACTIVATE_MONSTER_ABILITY') {
    return begin_monster_ability(game, player_id);
  }
  if (action === 'USE_ITEM') {
    if (!game.rules.enable_battle_consumables) {
      return failure('BATTLE_CONSUMABLES_DISABLED', 'Consumable items are disabled during Battle.');
    }
    const result = use_consumable_item(game, player_id, payload);
    if (result.success && game.players[player_id].stats.current.vitality <= 0) check_battle_end(game);
    return result;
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
    return discard_with_triggers(game, source, player_id);
  }
  if (action === 'END_TURN') {
    return end_turn(game, player_id);
  }
  return failure('BATTLE_NOT_IMPLEMENTED', 'Battle action has not been implemented yet.');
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

function set_card(game, player, card_index, zone_index) {
  const [card] = player.hand_cards.splice(card_index, 1);
  card.is_face_down = true;
  card.set_on_turn_number = game.current_battle_turn_number;
  player.field_card_slots[zone_index] = card;
  return { success: true, state_changed: true };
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
  } else if (card.sub_type === 'SPELL' || card.sub_type === 'INSTANT') {
    if (result.effect_result.type === 'CHOICE_EFFECT') return result;
    if (result.effect_result.type === 'DAMAGE'
        && result.effect_result.damage && result.effect_result.damage.pending) {
      game.pending_interaction.continuation.played_effect = {
        player_id, zone_index: source.zone_index, effect_result: result.effect_result
      };
      return result;
    }
    finish_card_play(game, player_id, source.zone_index, 'PLAY_EFFECT', result.effect_result);
  }
  check_battle_end(game);
  return result;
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

function play_spell(game, player_id, card, source) {
  return play_effect_card(game, player_id, card, source);
}

function play_instant(game, player_id, card, source) {
  return play_effect_card(game, player_id, card, source);
}

function play_effect_card(game, player_id, card, source) {
  const player = game.players[player_id];
  const discard_source = source.from_hand
    ? { zone: 'HAND', player_id, index: source.card_index }
    : { zone: 'FIELD', player_id, index: source.zone_index };
  const discard_validation = validate_tech_discard(game, discard_source);
  if (!discard_validation.success) return discard_validation;
  const effect_validation = validate_effect_card(game, player, card);
  if (!effect_validation.success) return effect_validation;
  if (is_choice_effect(card)) {
    const choice_validation = validate_choice_play(game, player_id, card, source);
    if (!choice_validation.success) return choice_validation;
  }

  if (card.cost && ['VARIABLE', 'RESOURCE_CHOICE'].includes(card.cost.type)) {
    return begin_payment_choice(game, player_id, card, source);
  }

  let payment = null;
  if (card.cost !== null) {
    const [[resource, base_amount]] = Object.entries(card.cost)
      .filter(([key]) => !['discount_scaling', 'discount_per'].includes(key));
    const amount = card.cost.discount_scaling === 'reliquary_size'
      ? Math.max(0, base_amount - count_reliquary(player) * card.cost.discount_per) : base_amount;
    const before = player.stats.current[resource];
    const bonus_sources = get_card_cost_bonus_sources(player, resource);
    if (!pay_card_cost(player, resource, amount)) {
      return failure('INSUFFICIENT_RESOURCE', `Not enough ${resource} to play this card.`);
    }
    payment = { resource, amount: before - player.stats.current[resource],
      ...(bonus_sources.length > 0 ? { bonus_sources } : {}) };
  }
  return start_effect_card(game, player_id, card, source, payment);
}

function start_effect_card(game, player_id, card, source, payment, values = {}) {
  const player = game.players[player_id];
  if (source.from_hand) {
    player.hand_cards.splice(source.card_index, 1);
    player.field_card_slots[source.zone_index] = card;
  }
  card.is_face_down = false;
  if (is_choice_effect(card)) {
    begin_choice_card(game, player_id, card, source, payment, values);
    return {
      success: true, state_changed: true,
      effect_result: { type: 'CHOICE_EFFECT', pending: game.pending_interaction !== null }
    };
  }
  const effect_result = resolve_card_effect(game, player_id, card);
  return { success: true, state_changed: true, effect_result: { ...effect_result, payment } };
}

function get_payment_options(player, cost, selected) {
  const options = cost.choices.filter(choice => (
    !selected.includes(choice.resource)
    && get_card_cost(player, choice.resource, choice.amount) <= player.stats.current[choice.resource] - choice.reserve
  )).map(choice => ({ id: choice.resource, label: choice.resource, resource: choice.resource }));
  if (selected.length >= cost.minimum) options.push({ id: 'DONE', label: 'Finish' });
  return options;
}

function get_variable_payment_bounds(player, cost) {
  const offset = player.bonuses[cost.resource]
    .filter(bonus => bonus.type === 'cost').reduce((total, bonus) => total + bonus.amount, 0);
  return {
    offset,
    minimum: Math.max(cost.minimum, cost.minimum + offset),
    maximum: player.stats.current[cost.resource]
  };
}

function begin_payment_choice(game, player_id, card, source) {
  const player = game.players[player_id];
  const continuation = {
    type: 'PAYMENT_CHOICE', player_id, source, card_id: card.id, selected: []
  };
  if (card.cost.type === 'VARIABLE') {
    const { minimum, maximum } = get_variable_payment_bounds(player, card.cost);
    if (minimum > maximum) return failure('INSUFFICIENT_RESOURCE', 'Not enough resources to play this card.');
    request_number_choice(game, player_id, { minimum, maximum, resource: card.cost.resource }, continuation);
  } else {
    const options = get_payment_options(player, card.cost, []);
    if (options.length < card.cost.minimum) {
      return failure('INSUFFICIENT_RESOURCE', 'Not enough resources to play this card.');
    }
    request_choice(game, player_id, options, continuation);
  }
  return { success: true, state_changed: true, effect_result: { type: 'CHOICE_EFFECT', pending: true } };
}

function resume_payment_choice(game, player_id, choice_id) {
  const interaction = game.pending_interaction;
  if (interaction.player_id !== player_id) return failure('INVALID_PLAYER', 'Only the chosen player can resolve this interaction.');
  const context = interaction.continuation;
  const player = game.players[player_id];
  const card = context.source.from_hand
    ? player.hand_cards[context.source.card_index] : player.field_card_slots[context.source.zone_index];
  if (!card || card.id !== context.card_id) return failure('INVALID_CARD', 'The selected card is no longer available.');
  const cost = card.cost;
  let option;
  if (cost.type === 'VARIABLE') {
    const validation = validate_number_choice(interaction, player_id, choice_id);
    if (!validation.success) return validation;
    const { offset } = get_variable_payment_bounds(player, cost);
    const amount = choice_id - offset;
    if (amount < cost.minimum || get_card_cost(player, cost.resource, amount) !== choice_id) {
      return failure('INVALID_CHOICE', 'The selected payment is no longer valid.');
    }
    option = { amount };
  } else {
    option = interaction.options.find(candidate => candidate.id === choice_id);
    if (!option) return failure('INVALID_CHOICE', 'Select an available choice.');
  }
  if (cost.type === 'RESOURCE_CHOICE' && option.id !== 'DONE') {
    context.selected.push(option.resource);
    game.pending_interaction = null;
    request_choice(game, player_id, get_payment_options(player, cost, context.selected), context);
    return { success: true, state_changed: true };
  }
  const selected_costs = cost.type === 'VARIABLE'
    ? [{ resource: cost.resource, amount: option.amount, reserve: 0 }]
    : cost.choices.filter(choice => context.selected.includes(choice.resource));
  for (const choice of selected_costs) {
    const actual = get_card_cost(player, choice.resource, choice.amount);
    if (actual > player.stats.current[choice.resource] - choice.reserve) {
      return failure('INSUFFICIENT_RESOURCE', `Not enough ${choice.resource} to play this card.`);
    }
  }
  const payments = selected_costs.map(choice => {
    const before = player.stats.current[choice.resource];
    const bonus_sources = get_card_cost_bonus_sources(player, choice.resource);
    if (!pay_card_cost(player, choice.resource, choice.amount)) throw new Error('Validated payment became unaffordable.');
    return { resource: choice.resource, amount: before - player.stats.current[choice.resource],
      ...(bonus_sources.length > 0 ? { bonus_sources } : {}) };
  });
  game.pending_interaction = null;
  const value = cost.type === 'VARIABLE' ? payments[0].amount : payments.length;
  return start_effect_card(game, player_id, card, context.source,
    payments.length === 1 ? payments[0] : payments, { [cost.store]: value });
}

function play_counter() {
  return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'Playing Counter cards is not implemented yet.');
}

function play_treasure(game, player_id, card, source) {
  if (!has_implemented_treasure(card) || card.cost !== null) {
    return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'This Treasure effect is not implemented yet.');
  }
  if (card.effect_type === 'TURN_START_DRAW_BASELINE') {
    if (!card.params || !Number.isInteger(card.params.target_draw_count) || card.params.target_draw_count < 0
        || typeof card.instance_id !== 'string') {
      return failure('INVALID_CARD', 'Draw baseline Treasure requires a valid count and card instance.');
    }
  } else {
    for (const trigger of card.triggers) {
      if (trigger.event !== 'DISCARDED_FROM_FIELD'
          || !['FACE_UP', 'ANY_POSITION'].includes(trigger.condition)
          || !['ANY', 'OPPONENT'].includes(trigger.caused_by)) {
        return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'This Treasure trigger is not implemented yet.');
      }
      const validation = validate_card_effects(trigger.effects);
      if (!validation.success) return validation;
    }
  }
  const player = game.players[player_id];
  if (source.from_hand) {
    player.hand_cards.splice(source.card_index, 1);
    player.field_card_slots[source.zone_index] = card;
  }
  card.is_face_down = false;
  if (card.effect_type === 'TURN_START_DRAW_BASELINE') {
    player.draw_modifiers.push({
      id: card.id, source_instance_id: card.instance_id, target: 'TURN_START_DRAW',
      operation: 'SET_BASELINE', value: card.params.target_draw_count, remaining_uses: null
    });
  }
  log_action(game, player, 'PLAY_CARD', {}, { card_id: card.id });
  return { success: true, state_changed: true };
}

function play_geomancy(game, player_id, card, source) {
  const player = game.players[player_id];
  if (source.destination === 'FIELD') {
    if (card.effect_type !== 'CHANGE_MONSTER_ALIGNMENT') {
      return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'This Geomancy effect is not implemented yet.');
    }
    if (card.cost !== null) {
      return failure('GEOMANCY_COST_NOT_IMPLEMENTED', 'Geomancy card costs are not implemented yet.');
    }
    if (!player.selected_monster) {
      return failure('INVALID_MONSTER', 'Select a Monster before playing this Geomancy.');
    }
    const alignment = card.params.alignment;
    if (!GAME_RULES.ALIGNMENTS.includes(alignment)) {
      return failure('INVALID_ALIGNMENT', 'This Geomancy has an invalid Alignment.');
    }
    const discard_source = source.from_hand
      ? { zone: 'HAND', player_id, index: source.card_index }
      : { zone: 'FIELD', player_id, index: source.zone_index };
    const validation = validate_tech_discard(game, discard_source);
    if (!validation.success) return validation;
    if (source.from_hand) {
      player.hand_cards.splice(source.card_index, 1);
      player.field_card_slots[source.zone_index] = card;
    }
    card.is_face_down = false;
    transmute_alignment(player, alignment);
    const discarded = discard_tech(game, { zone: 'FIELD', player_id, index: source.zone_index });
    if (!discarded.success) throw new Error(discarded.message);
    log_action(game, player, 'PLAY_GEOMANCY_ALIGNMENT', {}, { card_id: card.id, alignment });
    return { success: true, state_changed: true, alignment };
  }
  const abode_index = source.abode_index;
  if (!source.from_hand || source.destination !== 'ABODE') {
    return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'Playing this Geomancy is not implemented yet.');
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
  expire_turn_stat_bonuses(game);
  game.active_player_id = next_player_id;
  game.current_battle_turn_number += 1;
  draw_at_battle_turn_start(game, next_player_id);
  return { success: true, state_changed: true };
}

module.exports = {
  battle_phase, handle_battle_action, fill_abode, abode_discard, terraform_abode, shuffle_alignment,
  shuffle_geomancy_into_heart, get_discard_targets, count_active_treasures,
  draw_at_battle_turn_start, get_battle_card_options, get_activatable_field_slots,
  attack, get_attack_accuracy_modifiers,
  calculate_temporary_state, deal_attack_damage, deal_spell_damage, resolve_damage,
  request_choice, open_response_window, check_battle_end, count_alignment, count_unique_alignment
};
