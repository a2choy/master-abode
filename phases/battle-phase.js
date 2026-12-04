const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const {
  create_card_deck, shuffle_array, validate_tech_discard, discard_tech,
  set_card_face_down_in_field
} = require('../decks');
const { log_action, log_system_text } = require('../log-and-replay');
const { use_consumable_item } = require('./items');
const { recalculate_dynamic_monster_bonuses } = require('./monster-bonuses');
const {
  apply_armor_battle_effect,
  consume_mahoraga_spell_counter,
  record_alignment_created
} = require('./monster-effects');
const { get_card_cost, get_card_cost_bonus_sources, pay_card_cost, transmute_alignment } = require('../player-statistics');
const {
  failure, count_alignment, count_unique_alignment, count_reliquary,
  get_attack_accuracy_modifiers, calculate_temporary_state, validate_attack,
  attack, deal_attack_damage, check_battle_end,
  expire_turn_stat_bonuses,
  request_choice, request_number_choice, validate_number_choice, open_response_window, resolve_battle_choice,
  begin_counter_response_window,
  resolve_damage, deal_spell_damage, validate_effect_card,
  resolve_card_effect, get_battle_card_options, get_activatable_field_slots,
  resume_spell_after_mahoraga,
  finish_card_play, finish_attack_play, fill_abode,
  abode_discard, terraform_abode, shuffle_geomancy_into_heart,
  get_discard_targets, shuffle_alignment, validate_choice_play,
  is_choice_effect, begin_choice_card, resolve_discard, count_active_treasures,
  begin_monster_ability, resolve_battle_start_actions, begin_attack_declaration_ability,
  request_monster_stat_choices,
  has_implemented_treasure, validate_card_effects,
  resolve_end_of_turn_actions, complete_battle_end_turn,
  finalize_battle_turn,
  sync_sanctuary_resolve_bonuses,
  get_battle_turn_draw_count, draw_at_battle_turn_start
} = require('./battle-phase-helper');

function battle_phase(game) {
  game.current_battle_turn_number = 1;
  game.active_player_id = game.next_battle_first_player_id || 'p1';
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
    player.battle_base_alignment = player.selected_monster
      ? player.selected_monster.alignment
      : null;
    apply_armor_battle_effect(player);
    if (player.selected_monster?.id === 'M010') {
      log_action(game, player, 'MONSTER_ABILITY', {}, {
        ability: 'ARMOR',
        message: `Player ${player.name}'s Armor activated: damage events of 2 or more are reduced by 1.`
      });
    }
    player.monster_heart_cards = shuffle_array(player.monster_heart_cards);
  }
  game.next_battle_first_player_id = null;
  game.battle_order_chooser_player_id = null;
  game.battle_order_choice_completed = false;
  game.bonus_draft_completed = false;
  game.bonus_draft_player_id = null;
  game.deck_building_mode = null;
  for (const player of Object.values(game.players)) {
    player.inter_battle_level_up_completed = false;
    player.ability_counters = {};
    player.flags.spell_play_blocked_turn = null;
    player.flags.damage_taken_turn = null;
    player.flags.damage_blocked_turn = null;
    player.flags.automobile_overload_turn = null;
  }
  game.battle_water_alignment_count = null;
  game.pending_ayuyu_player_ids = [];
  game.pending_mimic_player_ids = [];
  recalculate_dynamic_monster_bonuses(game);
  resolve_battle_start_actions(game);
  log_system_text(
    game,
    'PHASE_TRANSITION',
    `Battle ${game.battle_number} begins. Player ${game.players[game.active_player_id].name} goes first.`
  );
}

function handle_battle_action(game, player_id, action, payload = {}) {
  const result = perform_battle_action(game, player_id, action, payload);
  if (result?.counter_continuation) {
    const continuation = result.counter_continuation;
    const player = game.players[continuation.player_id];
    const card = player.field_card_slots[continuation.zone_index];
    const resumed = resolve_played_card(
      game,
      continuation.player_id,
      card,
      continuation.source,
      continuation.payment,
      continuation.values,
      continuation.from_declaration
    );
    return complete_played_card(
      game,
      continuation.player_id,
      card,
      continuation.source,
      resumed
    );
  }
  activate_pending_ayuyu_choice(game);
  const active_player = game.players[game.active_player_id];
  if (active_player?.flags.automobile_overload_turn === game.current_battle_turn_number
      && game.pending_interaction === null) {
    active_player.flags.automobile_overload_turn = null;
    return finalize_battle_turn(game, active_player.player_id);
  }
  return result;
}

function perform_battle_action(game, player_id, action, payload = {}) {
  if (!game.players[player_id]) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }
  if (game.current_phase !== GAME_PHASES.BATTLE) {
    return failure('INVALID_PHASE', 'Battle phase is not active.');
  }
  if (game.pending_interaction) {
    if (game.pending_interaction.type === 'BATTLE_CHOICE' && action === 'RESOLVE_INTERACTION') {
      if (game.pending_interaction.continuation.type === 'PAYMENT_RESOURCE_CHOICE') {
        return resume_payment_resource_choice(game, player_id, payload.choice);
      }
      if (game.pending_interaction.continuation.type === 'PAYMENT_CHOICE') {
        const choice = payload.choice;
        if (game.pending_interaction.number && Array.isArray(choice) && choice.length !== 1) {
          return failure('INVALID_CHOICE', 'Select exactly one payment option.');
        }
        return resume_payment_choice(
          game,
          player_id,
          game.pending_interaction.number && Array.isArray(choice) ? choice[0] : choice
        );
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
    const result = resolve_discard(game, source, player_id, { cause: 'VOLUNTARY' });
    if (result.success) {
      log_action(game, game.players[player_id], 'DISCARD_CARD', {}, {
        zone: source.zone, index: source.index
      });
    }
    return result;
  }
  if (action === 'END_TURN') {
    return end_turn(game, player_id);
  }
  return failure('BATTLE_NOT_IMPLEMENTED', 'Battle action has not been implemented yet.');
}

function activate_pending_ayuyu_choice(game) {
  if (game.pending_ayuyu_player_ids.length === 0
      || game.pending_interaction?.continuation?.type === 'MONSTER_STAT_CHOICE') {
    return;
  }
  if (game.pending_interaction !== null) {
    game.pending_interaction_stack.push(game.pending_interaction);
    game.pending_interaction = null;
  }
  const player_id = game.pending_ayuyu_player_ids.shift();
  request_monster_stat_choices(game, player_id, 2, null);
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
  set_card_face_down_in_field(game, player.player_id, card, zone_index);
  log_action(game, player, 'SET_CARD', {}, { zone_index });
  return { success: true, state_changed: true };
}

function activate_field_card(game, player_id, zone_index) {
  const player = game.players[player_id];
  if (!Number.isInteger(zone_index) || zone_index < 0
      || zone_index >= GAME_RULES.FIELD_ZONE_COUNT || !player.field_card_slots[zone_index]) {
    return failure('INVALID_FIELD_SLOT', 'Select a Field card to activate.');
  }
  const card = player.field_card_slots[zone_index];
  if (!card.is_face_down) {
    return failure('CARD_NOT_READY', 'A set card can be activated starting on your next turn.');
  }
  // Balance toggle:
  // if (!card.is_face_down || !Number.isInteger(card.set_on_turn_number)
  //     || card.set_on_turn_number >= game.current_battle_turn_number) {
  //   return failure('CARD_NOT_READY', 'A set card can be activated starting on your next turn.');
  // }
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
  return complete_played_card(game, player_id, card, source, result);
}

function complete_played_card(game, player_id, card, source, result) {
  if (!result.success) return result;
  if (result.pending_choice) return result;
  if (card.sub_type === 'ATTACK') {
    if (result.attack_result.pending_declaration) return result;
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
  if (begin_counter_response_window(game, player_id, 'CARD_PLAY', {
    type: 'RESUME_CARD_PLAY',
    player_id,
    card_index: source.card_index,
    zone_index: source.zone_index,
    source,
    from_declaration: 'ATTACK'
  })) {
    return {
      success: true,
      state_changed: true,
      attack_result: { pending_declaration: true }
    };
  }
  return resolve_played_card(game, player_id, card, source, null, {}, 'ATTACK');
}

function resolve_played_card(game, player_id, card, source, payment, values = {}, from_declaration = null) {
  if (card.sub_type === 'ATTACK' || from_declaration === 'ATTACK') {
    return resolve_declared_attack(game, player_id, card, source);
  }
  return continue_effect_card(game, player_id, card, source, payment, values, from_declaration);
}

function resolve_declared_attack(game, player_id, card, source) {
  const declaration = begin_attack_declaration_ability(
    game,
    player_id,
    card,
    source.zone_index
  );
  if (declaration.pending) {
    return {
      success: true,
      state_changed: true,
      attack_result: { pending_declaration: true }
    };
  }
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
  if (card.sub_type === 'SPELL'
      && player.flags.spell_play_blocked_turn === game.current_battle_turn_number) {
    return failure('SPELL_PLAY_BLOCKED', 'Abjuration Field prevents another Spell cast this turn.');
  }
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

  if (card.cost !== null) {
    const [[resource, base_amount]] = Object.entries(card.cost)
      .filter(([key]) => !['minimum', 'discount_scaling', 'discount_per'].includes(key));
    const amount = card.cost.discount_scaling === 'reliquary_size'
      ? Math.max(card.cost.minimum ?? 0, base_amount - count_reliquary(player) * card.cost.discount_per)
      : base_amount;
    return begin_card_payment_sequence(game, player_id, card, source, [{
      resource,
      amount,
      minimum: card.cost.minimum ?? 0,
      reserve: 0
    }], {});
  }
  return start_effect_card(game, player_id, card, source, null);
}

function start_effect_card(game, player_id, card, source, payment, values = {}) {
  const player = game.players[player_id];
  if (source.from_hand) {
    player.hand_cards.splice(source.card_index, 1);
    player.field_card_slots[source.zone_index] = card;
  }
  card.is_face_down = false;
  if (begin_counter_response_window(game, player_id, 'CARD_PLAY', {
    type: 'RESUME_CARD_PLAY',
    player_id,
    card_index: source.card_index,
    zone_index: source.zone_index,
    source,
    payment,
    values,
    from_declaration: card.sub_type
  })) {
    return {
      success: true,
      state_changed: true,
      effect_result: { type: 'CHOICE_EFFECT', pending: true }
    };
  }
  return continue_effect_card(game, player_id, card, source, payment, values, card.sub_type);
}

function continue_effect_card(game, player_id, card, source, payment, values, declaration_type) {
  const player = game.players[player_id];
  if (card.sub_type === 'SPELL'
      && consume_mahoraga_spell_counter(player)) {
    log_action(game, player, 'MONSTER_ABILITY', {}, {
      ability: 'SPELL RULER',
      message: `Player ${player.name}'s Mahoraga activated Spell Ruler for ${card.name}.`
    });
    const opponent_id = player_id === 'p1' ? 'p2' : 'p1';
    const damage = resolve_damage(game, 'SPELL', player_id, opponent_id, {
      amount: 1,
      defer_battle_end: true,
      damage_bonuses: []
    }, []);
    if (damage?.pending) {
      game.pending_interaction.continuation.mahoraga_spell = {
        player_id,
        zone_index: source.zone_index,
        card_instance_id: card.instance_id,
        payment,
        values
      };
      return {
        success: true,
        state_changed: true,
        effect_result: { type: 'CHOICE_EFFECT', pending: true, mahoraga_damage: damage }
      };
    }
  }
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
  return cost.choices.map(choice => ({
    id: choice.resource,
    label: choice.resource,
    resource: choice.resource,
    disabled: selected.includes(choice.resource)
      || !get_payment_resource_options(player, choice).some(Boolean)
  }));
}

function get_variable_payment_bounds(player, cost) {
  const offset = player.bonuses[cost.resource]
    .filter(bonus => bonus.type === 'cost').reduce((total, bonus) => total + bonus.amount, 0);
  const has_syncretism = player.treasures.some(card => card.id === 'T050');
  const maximum_resource = has_syncretism
    ? Math.max(player.stats.current.mana, player.stats.current.faith)
    : player.stats.current[cost.resource];
  return {
    offset,
    minimum: Math.max(cost.minimum, cost.minimum + offset),
    maximum: maximum_resource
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
    if (options.filter(option => !option.disabled).length < card.cost.minimum) {
      return failure('INSUFFICIENT_RESOURCE', 'Not enough resources to play this card.');
    }
    request_choice(
      game,
      player_id,
      options,
      continuation,
      {
        minimum: card.cost.minimum,
        maximum: options.filter(option => !option.disabled).length
      }
    );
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
    const selected_ids = Array.isArray(choice_id) ? choice_id : [choice_id];
    const selected_options = selected_ids.map(id => (
      interaction.options.find(candidate => candidate.id === id)
    ));
    if (selected_options.some(candidate => !candidate || candidate.disabled)) {
      return failure('INVALID_CHOICE', 'Select available resources.');
    }
    if (selected_ids.length < cost.minimum
        || selected_ids.length > interaction.selection.maximum
        || new Set(selected_ids).size !== selected_ids.length) {
      return failure('INVALID_CHOICE', 'Select the required number of distinct resources.');
    }
    context.selected = selected_ids;
    option = selected_options[0];
  }
  const selected_costs = cost.type === 'VARIABLE'
    ? [{ resource: cost.resource, amount: option.amount, reserve: 0 }]
    : cost.choices.filter(choice => context.selected.includes(choice.resource));
  if (!can_allocate_card_payments(player, selected_costs)) {
    return failure('INSUFFICIENT_RESOURCE', 'Not enough resources for the selected card payments.');
  }
  game.pending_interaction = null;
  const result = begin_card_payment_sequence(
    game,
    player_id,
    card,
    context.source,
    selected_costs.map(choice => ({
      ...choice,
      minimum: 0
    })),
    { [cost.store]: cost.type === 'VARIABLE' ? null : selected_costs.length }
  );
  if (game.pending_interaction?.continuation?.type === 'PAYMENT_RESOURCE_CHOICE') return result;
  return complete_played_card(game, player_id, card, context.source, result);
}

function get_payment_resource_options(player, payment) {
  const actual = get_card_cost(player, payment.resource, payment.amount, payment.minimum ?? 0);
  const resources = payment.resource === 'vitality'
    ? ['vitality']
    : player.treasures.some(card => card.id === 'T050') ? ['mana', 'faith'] : [payment.resource];
  return resources
    .filter(resource => (
      player.stats.current[resource] - (payment.reserve ?? 0) >= actual
    ))
    .map(resource => ({
      id: resource,
      label: resource,
      resource
    }));
}

function can_allocate_card_payments(player, entries) {
  const balances = {
    mana: player.stats.current.mana,
    faith: player.stats.current.faith,
    vitality: player.stats.current.vitality
  };
  const has_syncretism = player.treasures.some(card => card.id === 'T050');
  const can_allocate = index => {
    if (index >= entries.length) return true;
    const entry = entries[index];
    const amount = get_card_cost(player, entry.resource, entry.amount, entry.minimum ?? 0);
    const resources = entry.resource === 'vitality'
      ? ['vitality']
      : has_syncretism ? ['mana', 'faith'] : [entry.resource];
    return resources.some(resource => {
      if (balances[resource] - (entry.reserve ?? 0) < amount) return false;
      const previous = balances[resource];
      balances[resource] -= amount;
      const result = can_allocate(index + 1);
      balances[resource] = previous;
      return result;
    });
  };
  return can_allocate(0);
}

function begin_card_payment_sequence(game, player_id, card, source, entries, values) {
  return continue_card_payment_sequence(game, {
    type: 'CARD_PAYMENT_SEQUENCE',
    player_id,
    card_id: card.id,
    source,
    entries,
    next_index: 0,
    payments: [],
    values
  });
}

function continue_card_payment_sequence(game, context) {
  const player = game.players[context.player_id];
  const card = context.source.from_hand
    ? player.hand_cards[context.source.card_index]
    : player.field_card_slots[context.source.zone_index];
  if (!card || card.id !== context.card_id) {
    return failure('INVALID_CARD', 'The selected card is no longer available.');
  }
  while (context.next_index < context.entries.length) {
    const entry = context.entries[context.next_index];
    const options = get_payment_resource_options(player, entry);
    if (options.length === 0) {
      return failure('INSUFFICIENT_RESOURCE', `Not enough ${entry.resource} to play this card.`);
    }
    if (options.length > 1) {
      request_choice(game, context.player_id, options, {
        type: 'PAYMENT_RESOURCE_CHOICE',
        payment_context: context
      });
      return { success: true, state_changed: true, effect_result: { type: 'CHOICE_EFFECT', pending: true } };
    }
    pay_card_payment_entry(
      game,
      player,
      card,
      entry,
      options[0].resource,
      context.payments,
      options[0].resource !== entry.resource
    );
    context.next_index += 1;
  }
  if (card.cost?.type === 'VARIABLE') {
    context.values[card.cost.store] = context.payments[0].amount;
  }
  const payment = context.payments.length === 1 ? context.payments[0] : context.payments;
  return start_effect_card(
    game,
    context.player_id,
    card,
    context.source,
    payment,
    context.values
  );
}

function pay_card_payment_entry(
  game, player, card, entry, payment_resource, payments, syncretism_used = false
) {
  const before = player.stats.current[payment_resource];
  const bonus_sources = get_card_cost_bonus_sources(player, entry.resource);
  if (!pay_card_cost(
    player,
    entry.resource,
    entry.amount,
    game,
    entry.minimum ?? 0,
    payment_resource
  )) {
    throw new Error('Validated card payment became unaffordable.');
  }
  payments.push({
    resource: payment_resource,
    amount: before - player.stats.current[payment_resource],
    ...(bonus_sources.length > 0 ? { bonus_sources } : {})
  });
  if (syncretism_used && ['mana', 'faith'].includes(entry.resource)
      && player.treasures.some(treasure => treasure.id === 'T050')) {
    log_action(game, player, 'SYNCRETISM_PAYMENT', {}, {
      card_id: card.id,
      original_resource: entry.resource,
      payment_resource,
      amount: before - player.stats.current[payment_resource]
    });
  }
}

function resume_payment_resource_choice(game, player_id, choice_id) {
  const interaction = game.pending_interaction;
  if (interaction.player_id !== player_id) {
    return failure('INVALID_PLAYER', 'Only the chosen player can resolve this interaction.');
  }
  const selected_id = Array.isArray(choice_id) ? choice_id[0] : choice_id;
  const option = interaction.options.find(candidate => candidate.id === selected_id);
  if (!option || option.disabled || (Array.isArray(choice_id) && choice_id.length !== 1)) {
    return failure('INVALID_CHOICE', 'Select an available payment resource.');
  }
  const context = interaction.continuation.payment_context;
  const entry = context.entries[context.next_index];
  const player = game.players[player_id];
  const card = context.source.from_hand
    ? player.hand_cards[context.source.card_index]
    : player.field_card_slots[context.source.zone_index];
  game.pending_interaction = null;
  pay_card_payment_entry(
    game,
    player,
    card,
    entry,
    option.resource,
    context.payments,
    true
  );
  context.next_index += 1;
  const result = continue_card_payment_sequence(game, context);
  if (game.pending_interaction?.continuation?.type === 'PAYMENT_RESOURCE_CHOICE') return result;
  return complete_played_card(game, player_id, card, context.source, result);
}

function play_counter() {
  return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'Playing Counter cards is not implemented yet.');
}

function play_treasure(game, player_id, card, source) {
  const player = game.players[player_id];
  if (!has_implemented_treasure(card) || card.cost !== null) {
    return failure('BATTLE_CARD_PLAY_NOT_IMPLEMENTED', 'This Treasure effect is not implemented yet.');
  }
  if (card.effect_type === 'TURN_START_DRAW_BASELINE') {
    if (!card.params || !Number.isInteger(card.params.target_draw_count) || card.params.target_draw_count < 0
        || typeof card.instance_id !== 'string') {
      return failure('INVALID_CARD', 'Draw baseline Treasure requires a valid count and card instance.');
    }
  } else {
    if (card.effect_type === 'TREASURE_ALIGNMENT_CHOICE') {
      if (source.from_hand) {
        player.hand_cards.splice(source.card_index, 1);
        player.field_card_slots[source.zone_index] = card;
      }
      card.is_face_down = false;
      request_choice(game, player_id, GAME_RULES.ALIGNMENTS.map(alignment => ({
        id: alignment, label: alignment
      })), {
        type: 'TREASURE_ALIGNMENT_CHOICE',
        card_instance_id: card.instance_id,
        zone_index: source.zone_index
      });
      return { success: true, state_changed: true, pending_choice: true };
    }
    if (Array.isArray(card.triggers)) {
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
  }
  if (source.from_hand) {
    player.hand_cards.splice(source.card_index, 1);
    player.field_card_slots[source.zone_index] = card;
  }
  card.is_face_down = false;
  if (!player.treasures.some(treasure => treasure.instance_id === card.instance_id)) {
    player.treasures.push(card);
  }
  if (card.effect_type === 'TURN_START_DRAW_BASELINE') {
    player.draw_modifiers.push({
      id: card.id, source_instance_id: card.instance_id, target: 'TURN_START_DRAW',
      operation: 'SET_BASELINE', value: card.params.target_draw_count, remaining_uses: null
    });
  }
  if (card.id === 'T043') card.uses_remaining_this_turn = 1;
  recalculate_dynamic_monster_bonuses(game);
  log_action(game, player, 'PLAY_CARD', {}, {
    card_id: card.id,
    ...(card.id === 'T038' ? {
      faith: player.stats.current.faith,
      goddess_slate_amount: player.stats.current.faith
        * player.treasures.filter(treasure => treasure.id === 'T038').length
    } : {})
  });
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
    transmute_alignment(player, alignment, game);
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
  sync_sanctuary_resolve_bonuses(game);
  record_alignment_created(game, card.params.alignment);
  recalculate_dynamic_monster_bonuses(game);
  log_action(game, player, 'PLAY_CARD', {}, { card_id: card.id, area: 'ABODE' });
  return { success: true, state_changed: true };
}

function end_turn(game, player_id) {
  const next_player_id = player_id === 'p1' ? 'p2' : 'p1';
  const draw_count = get_battle_turn_draw_count(game.players[next_player_id]);
  if (!Number.isInteger(draw_count) || draw_count < 0) {
    return failure('INVALID_BATTLE_DRAW_COUNT', 'Battle turn start draw count must be a non-negative integer.');
  }

  return finalize_battle_turn(game, player_id);
}

module.exports = {
  battle_phase, handle_battle_action, fill_abode, abode_discard, terraform_abode, shuffle_alignment,
  shuffle_geomancy_into_heart, get_discard_targets, count_active_treasures,
  draw_at_battle_turn_start, get_battle_card_options, get_activatable_field_slots,
  attack, get_attack_accuracy_modifiers,
  calculate_temporary_state, deal_attack_damage, deal_spell_damage, resolve_damage,
  request_choice, open_response_window, check_battle_end, count_alignment, count_unique_alignment
};
