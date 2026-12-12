const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const {
  draw_from_heart, search_heart, shuffle_array, validate_tech_discard, discard_tech, mill_cards,
  search_selected_cards, search_card_into_field
} = require('../decks');
const { roll_dice_for_player, parse_dice_expression } = require('../dice-helper');
const { log_action, log_system_text } = require('../log-and-replay');
const { capture_battle_turn_snapshot } = require('../replay');
const { complete_battle_round } = require('../post-game');
const {
  apply_celestial_maiden_attack_damage,
  apply_celestial_maiden_turn_start,
  resolve_wisp_battle_start_effect,
  reset_mahoraga_spell_counter,
  reset_mushroomin_turn_counter,
  reset_laddy_turn_counter,
  consume_mushroomin_turn_counter,
  apply_sleyeme_alignment,
  consume_djinn_wish,
  consume_moai_activation,
  apply_mimic_battle_start,
  apply_horangi_attack_discard,
  apply_salamander_spell_damage_trigger,
  record_alignment_created
} = require('./monster-effects');
const {
  count_alignment, count_unique_alignment, create_battle_alignment_handlers
} = require('./battle-alignments');
const {
  clear_dynamic_monster_bonuses, recalculate_dynamic_monster_bonuses
} = require('./monster-bonuses');
const {
  decrease_vitality, consume_bonus_details, battle_heal,
  increase_power, decrease_power, increase_resolve, decrease_resolve,
  increase_speed, decrease_speed, increase_maximum_vitality, decrease_maximum_vitality,
  gain_mana, spend_mana, gain_faith, spend_faith, pay_card_cost, get_card_cost_bonus_sources,
  get_stat_gap, transmute_alignment, level_up, apply_materialized_stat_bonus,
  validate_level_up_allocations, apply_level_up_allocations
} = require('../player-statistics');
const {
  calculate_damage_bonuses,
  apply_calculated_damage,
  apply_damage_bonuses,
  apply_labyrinth_illusion_damage,
  deal_attack_damage,
  deal_spell_damage,
  expire_battle_damage_bonuses,
  calculate_resolved_damage,
  create_damage_handlers
} = require('./damage-calculator');
const { create_counter_handlers } = require('./counters');
const { create_attack_handlers } = require('./battle-attacks');
const { create_discard_handlers } = require('./battle-discard');

const MONSTER_STAT_OPTIONS = [
  ['power', 'Power'],
  ['resolve', 'Resolve'],
  ['maximum_vitality', 'Maximum Vitality'],
  ['mana', 'Mana'],
  ['faith', 'Faith'],
  ['speed', 'Speed']
];

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

let damage_handlers;
let counter_handlers;

const attack_handlers = create_attack_handlers({
  resolve_damage: (...args) => damage_handlers.resolve_damage(...args),
  request_ichor
});

const {
  get_attack_accuracy_modifiers,
  roll_effect_dice,
  calculate_temporary_state,
  validate_attack_effects,
  apply_attack_effects,
  calculate_attack_stat,
  validate_attack,
  attack,
  continue_attack
} = attack_handlers;

const alignment_handlers = create_battle_alignment_handlers({
  failure,
  recalculate_dynamic_monster_bonuses,
  abode_discard,
  advance_card_effects,
  discard_tech,
  shuffle_array,
  spend_faith
});
const {
  clear_abode_geomancies,
  get_uncovered_abodes,
  get_terraform_target_indices,
  get_alignment_targets,
  get_matching_alignment_targets,
  shuffle_alignment,
  finish_terraform_effect,
  terraform_abode
} = alignment_handlers;

const discard_handlers = create_discard_handlers({
  failure,
  validate_card_effects,
  request_choice,
  advance_card_effects,
  request_moai_reliquary_choice,
  resume_attack_declaration,
  request_card_step
});
const {
  get_discard_targets,
  get_effect_discard_targets,
  validate_available_discard,
  discard_choice_options,
  build_discard_choice_options,
  validate_discard_triggers,
  get_laddy_for_discard,
  validate_discard_request,
  resolve_discard,
  perform_discard,
  resume_discard_continuation,
  resume_discard_effect,
  finish_laddy_discard_cancel
} = discard_handlers;

damage_handlers = create_damage_handlers({
  open_response_window,
  begin_counter_response_window: (...args) => (
    counter_handlers.begin_counter_response_window(...args)
  ),
  request_ichor,
  apply_attack_effects,
  apply_salamander_spell_damage_trigger,
  apply_mushroomin_damage_trigger,
  request_monster_stat_choices,
  check_battle_end,
  finalize_battle_turn,
  resolve_spiral_storms,
  resolve_counter_damage_followup: (...args) => (
    counter_handlers.resolve_counter_damage_followup(...args)
  ),
  resume_spell_after_mahoraga,
  finish_laddy_discard_cancel,
  resume_card_damage,
  finish_attack_play,
  finish_card_play,
  resume_mushroomin_damage
});
const {
  resolve_damage,
  begin_damage_resolution,
  apply_resolved_damage,
  continue_resolved_damage,
  finish_resumed_damage,
  finish_prevented_damage
} = damage_handlers;

counter_handlers = create_counter_handlers({
  failure,
  request_choice,
  attack,
  check_battle_end,
  apply_resolved_damage,
  finish_resumed_damage,
  finish_prevented_damage,
  resolve_damage
});
const {
  begin_counter_response_window,
  resume_counter_continuation,
  resolve_counter_choice,
  resolve_counter_damage_followup
} = counter_handlers;

function count_reliquary(player) {
  return player.reliquary_cards.length;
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
  if (game.pending_ayuyu_player_ids.length > 0) return { status: 'pending' };
  const defeated = ['p1', 'p2'].filter(player_id => game.players[player_id].stats.current.vitality <= 0);
  if (defeated.length === 0) return { status: 'ongoing' };

  for (const player_id of defeated) {
    if (request_ichor(game, player_id, { type: 'CHECK_BATTLE_END' }, declined_player_ids)) {
      return { status: 'pending' };
    }
  }

  const winner_id = defeated.length === 1 ? (defeated[0] === 'p1' ? 'p2' : 'p1') : null;
  log_system_text(
    game,
    'BATTLE_RESULT',
    winner_id
      ? `Battle ${game.battle_number} ended. Player ${game.players[winner_id].name} won. Score ${game.match_wins_by_player_id.p1 + (winner_id === 'p1' ? 1 : 0)}-${game.match_wins_by_player_id.p2 + (winner_id === 'p2' ? 1 : 0)}.`
      : `Battle ${game.battle_number} ended in a draw. Score ${game.match_wins_by_player_id.p1}-${game.match_wins_by_player_id.p2}.`
  );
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
  const transition = transition_to_phase(game, GAME_PHASES.BATTLE_RESULTS);
  if (!transition.success) throw new Error(transition.message);
  expire_turn_stat_bonuses(game);
  expire_battle_damage_bonuses(game);
  clear_dynamic_monster_bonuses(game);
  if (winner_id !== null) game.match_wins_by_player_id[winner_id] += 1;
  game.last_battle_winner_player_id = winner_id;
  game.last_battle_loser_player_id = defeated.length === 1 ? defeated[0] : null;
  game.previous_battle_loser_player_id = game.last_battle_loser_player_id;
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    player.stats.current = { ...player.stats.battle_base };
    if (player.battle_base_alignment !== null) {
      player.selected_monster.alignment = player.battle_base_alignment;
    }
    cards_by_owner[player_id].forEach(card => { card.is_face_down = false; });
    const card_by_instance_id = new Map(
      cards_by_owner[player_id].map(card => [card.instance_id, card])
    );
    player.draft_pool_cards = player.deck_building_card_order
      .map(instance_id => card_by_instance_id.get(instance_id))
      .filter(Boolean);
    const ordered_instance_ids = new Set(player.deck_building_card_order);
    player.draft_pool_cards.push(...cards_by_owner[player_id].filter(
      card => !ordered_instance_ids.has(card.instance_id)
    ));
    player.monster_heart_cards = [];
    player.sideboard_cards = [];
    player.hand_cards = [];
    player.reliquary_cards = [];
    player.field_card_slots = Array(game.rules.field_zone_count).fill(null);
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
  game.center_abode_slots = Array(game.rules.center_abode_count).fill(null);
  game.active_player_id = null;
  game.deck_building_mode = winner_id !== null ? 'INTER_BATTLE' : null;
  game.bonus_draft_player_id = game.last_battle_loser_player_id;
  game.battle_order_chooser_player_id = null;
  game.battle_order_reason = null;
  game.bonus_draft_completed = false;
  game.battle_order_choice_completed = false;
  const round_result = complete_battle_round(game, winner_id);
  return round_result.success === false
    ? round_result
    : { ...round_result, winner_id };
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
  if (!['COMPLETE', 'APPLY_DAMAGE', 'CARD_EFFECT', 'PAYMENT_CHOICE', 'PAYMENT_RESOURCE_CHOICE',
    'START_OF_TURN_TREASURE', 'ICHOR', 'MONSTER_ABILITY',
    'COUNTER_RESPONSE', 'COUNTER_FOLLOWUP', 'TREASURE_ALIGNMENT_CHOICE',
    'MONSTER_STAT_CHOICE', 'ATTACK_DECLARATION'].includes(continuation.type)) {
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

function request_monster_stat_choices(game, player_id, remaining, continuation) {
  return request_choice(
    game,
    player_id,
    MONSTER_STAT_OPTIONS.map(([id, label]) => ({
      id,
      label,
      icon: `/images/icons/${id === 'maximum_vitality' ? 'vitality' : id}.png`
    })),
    { type: 'MONSTER_STAT_CHOICE', remaining, continuation }
  );
}

function request_moai_reliquary_choice(game, player_id) {
  const player = game.players[player_id];
  request_choice(
    game,
    player_id,
    player.reliquary_cards.map((card, index) => ({
      id: `RELIQUARY:${index}`,
      label: card.name,
      index
    })),
    { type: 'MONSTER_ABILITY', step: 'MOAI_RELIQUARY' }
  );
  return { success: true, state_changed: true };
}

function resume_monster_continuation(game, player_id, continuation, interaction_continuation = {}) {
  if (continuation.type === 'TURN_START_COMPLETE') {
    check_battle_end(game);
    return { success: true, state_changed: true };
  }
  if (continuation.type === 'DAMAGE_RESUME') {
    const damage = continue_resolved_damage(game, continuation.resume);
    if (damage?.pending) return { success: true, state_changed: true };
    return finish_resumed_damage(
      game,
      interaction_continuation,
      continuation.resume.target_id,
      damage,
      continuation.resume.details
    );
  }
  throw new Error(`Unsupported Monster continuation: ${continuation.type}`);
}

function begin_mimic_battle_start(game) {
  game.pending_mimic_player_ids = ['p1', 'p2'].filter(player_id => {
    const player = game.players[player_id];
    return player.selected_monster?.id === 'M015'
      && player.monster_heart_cards.length > 0
      && player.field_card_slots.some(card => card === null);
  });
  return continue_mimic_battle_start(game);
}

function resolve_battle_start_actions(game) {
  resolve_wisp_battle_start_effect(game);
  const result = begin_mimic_battle_start(game);
  return result.pending
    ? result
    : complete_battle_start(game);
}

function complete_battle_start(game) {
  const draw_result = draw_at_battle_turn_start(game, game.active_player_id);
  capture_battle_turn_snapshot(game);
  return { success: true, state_changed: true, draw_result };
}

function continue_mimic_battle_start(game) {
  if (game.pending_mimic_player_ids.length === 0) return { pending: false };
  const player_id = game.pending_mimic_player_ids.shift();
  const player = game.players[player_id];
  request_choice(game, player_id, [
    { id: 'SKIP', label: 'Skip Mimic' },
    ...player.monster_heart_cards.map((card, index) => ({
      id: `HEART:${index}`,
      label: card.name,
      index
    }))
  ], { type: 'MONSTER_ABILITY', step: 'MIMIC_HEART' });
  return { success: true, state_changed: true, pending: true };
}

function get_own_field_discard_targets(game, player_id) {
  return game.players[player_id].field_card_slots.flatMap((card, index) => (
    card === null ? [] : [{ zone: 'FIELD', player_id, index }]
  ));
}

function begin_attack_declaration_ability(game, player_id, card, zone_index) {
  const player = game.players[player_id];
  const attack = {
    type: 'ATTACK_DECLARATION',
    player_id,
    card_instance_id: card.instance_id,
    zone_index
  };
  if (player.selected_monster?.id === 'M007') {
    const options = build_discard_choice_options(
      game,
      player_id,
      get_discard_targets(game).filter(target => !(
        target.zone === 'FIELD'
        && target.player_id === player_id
        && target.index === zone_index
      ))
    );
    if (options.length === 0) return { pending: false };
    request_choice(game, player_id, [
      { id: 'SKIP', label: 'Skip Hunting Eyes' },
      ...options
    ], { type: 'MONSTER_ABILITY', step: 'HORANGI_ATTACK', attack });
    return { pending: true };
  }
  if (player.selected_monster?.id === 'M016') {
    const effect = {
      type: 'TERRAFORM',
      target: 'ANY_ABODE',
      alignment: 'WATER',
      clear_geomancies: true,
      skip_replacement_if_matching: true
    };
    if (get_terraform_target_indices(game, effect).length === 0) return { pending: false };
    const context = {
      type: 'SEA_CREATURE_TERRAFORM',
      player_id,
      card_id: player.selected_monster.id,
      attack,
      values: {},
      result: { effects: [], dice_rolls: [] },
      remaining_effects: [effect]
    };
    const result = advance_card_effects(game, context);
    return {
      ...result,
      pending: game.pending_interaction?.continuation?.type === 'CARD_EFFECT'
    };
  }
  return { pending: false };
}



function resume_attack_declaration(game, declaration) {
  const player = game.players[declaration.player_id];
  const card = player.field_card_slots[declaration.zone_index];
  if (!card || card.instance_id !== declaration.card_instance_id || card.sub_type !== 'ATTACK') {
    throw new Error('Attack declaration could not find the original Attack.');
  }
  const attack_result = attack(game, declaration.player_id, card, [], true);
  if (attack_result.damage?.pending) {
    game.pending_interaction.continuation.played_attack = {
      player_id: declaration.player_id,
      zone_index: declaration.zone_index,
      attack_result
    };
    return { success: true, state_changed: true, attack_result };
  }
  finish_attack_play(game, declaration.player_id, declaration.zone_index, attack_result);
  check_battle_end(game);
  return { success: true, state_changed: true, attack_result };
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
    const effect = {
      type: 'TERRAFORM',
      target: 'UNCOVERED_ABODE',
      alignment: 'CHOOSE',
      cost: { faith: 2 }
    };
    if (get_terraform_target_indices(game, effect).length === 0) {
      return failure('NO_TERRAFORM_TARGET', 'There is no available Terraform target.');
    }
    return advance_card_effects(game, {
      type: 'DEVA_TERRAFORM',
      player_id,
      card_id: player.selected_monster.id,
      values: {},
      result: { effects: [], dice_rolls: [] },
      remaining_effects: [effect]
    });
  }
  if (player.selected_monster.id === 'M014') {
    const own_turn_number = player.ability_counters.own_turn_number || 1;
    const targets = get_own_field_discard_targets(game, player_id);
    if ((player.ability_counters.moai_activations || 0) >= GAME_RULES.MOAI_MAX_ACTIVATIONS_PER_BATTLE) {
      return failure('MOAI_LIMIT_REACHED', 'Mo’ai has used all five activations this Battle.');
    }
    const last_used_own_turn = player.ability_counters.moai_last_used_own_turn;
    if (Number.isInteger(last_used_own_turn)
        && own_turn_number - last_used_own_turn < GAME_RULES.MOAI_MIN_TURN_GAP) {
      return failure('MOAI_COOLDOWN', 'Mo’ai can be used on every other one of its turns.');
    }
    if (targets.length === 0) {
      return failure('NO_MOAI_DISCARD_TARGET', 'Mo’ai needs one of its own Field cards to discard.');
    }
    if (player.reliquary_cards.length === 0) {
      return failure('NO_MOAI_SET_TARGET', 'Mo’ai needs a card in its own Reliquary.');
    }
    if (!player.field_card_slots.some(card => card === null)) {
      return failure('NO_EMPTY_FIELD_SLOT', 'Mo’ai needs an empty own Field slot.');
    }
    request_choice(game, player_id, targets.map(target => ({
      id: `FIELD:${target.index}`,
      label: `Field ${target.index + 1}`,
      target
    })), { type: 'MONSTER_ABILITY', step: 'MOAI_DISCARD' });
    return { success: true, state_changed: true };
  }
  return failure('MONSTER_ABILITY_NOT_IMPLEMENTED', 'This Monster ability cannot be activated.');
}

function resume_monster_ability(game, player_id, options, continuation) {
  const option = options[0];
  const player = game.players[player_id];
  if (continuation.step === 'SLEYEME_ALIGNMENT') {
    apply_sleyeme_alignment(player, option.id, game, transmute_alignment);
    game.pending_interaction = null;
    log_action(game, player, 'MONSTER_ABILITY', {}, { alignment: option.id });
  } else if (continuation.step === 'MOAI_DISCARD') {
    consume_moai_activation(player);
    game.pending_interaction = null;
    return resolve_discard(game, option.target, player_id, {
      cause: 'VOLUNTARY',
      continuation: {
        type: 'MOAI_AFTER_DISCARD',
        player_id
      }
    });
  } else if (continuation.step === 'MOAI_RELIQUARY') {
    game.pending_interaction = null;
    request_choice(
      game,
      player_id,
      player.field_card_slots.flatMap((card, index) => (
        card === null ? [{ id: `FIELD:${index}`, label: `Field ${index + 1}`, index }] : []
      )),
      {
        type: 'MONSTER_ABILITY',
        step: 'MOAI_FIELD',
        card_index: option.index
      }
    );
    return { success: true, state_changed: true };
  } else if (continuation.step === 'MOAI_FIELD') {
    game.pending_interaction = null;
    search_card_into_field(
      game,
      player_id,
      player.reliquary_cards,
      continuation.card_index,
      option.index
    );
    log_action(game, player, 'MOAI_DISCARD_SET', {}, {});
    return { success: true, state_changed: true };
  } else if (continuation.step === 'DJINN_DRAW') {
    game.pending_interaction = null;
    if (option.id === 'DRAW') {
      draw_at_battle_turn_start(
        game,
        player_id,
        { turn_start_resumed: true, djinn_resolved: true }
      );
      log_action(game, player, 'DJINN_NORMAL_DRAW', {}, {});
      return { success: true, state_changed: true };
    }
    consume_djinn_wish(player);
    request_choice(game, player_id, [
      {
        id: 'SEARCH',
        label: 'Search for two Heart cards',
        disabled: player.monster_heart_cards.length < 2
      },
      { id: 'STATS', label: 'Gain two Level Ups' }
    ], { type: 'MONSTER_ABILITY', step: 'DJINN_WISH' });
    return { success: true, state_changed: true };
  } else if (continuation.step === 'DJINN_WISH') {
    game.pending_interaction = null;
    if (option.id === 'STATS') {
      log_action(game, player, 'DJINN_LEVEL_UPS', {}, {});
      request_monster_stat_choices(game, player_id, 2, {
        type: 'TURN_START_COMPLETE'
      });
      return { success: true, state_changed: true };
    }
    request_choice(
      game,
      player_id,
      player.monster_heart_cards.map((card, index) => ({
        id: `HEART:${index}`,
        label: card.name,
        index
      })),
      { type: 'MONSTER_ABILITY', step: 'DJINN_SEARCH' },
      { minimum: 2, maximum: 2 }
    );
    return { success: true, state_changed: true };
  } else if (continuation.step === 'DJINN_SEARCH') {
    game.pending_interaction = null;
    const selected_cards = search_selected_cards(
      player.monster_heart_cards,
      player.hand_cards,
      options.map(selected => selected.index),
      2,
      2
    );
    selected_cards.forEach(card => { card.is_face_down = false; });
    log_action(game, player, 'DJINN_HEART_SEARCH', {}, {});
    return resume_monster_continuation(game, player_id, { type: 'TURN_START_COMPLETE' });
  } else if (continuation.step === 'MIMIC_HEART') {
    game.pending_interaction = null;
    if (option.id === 'SKIP') {
      log_action(game, player, 'MIMIC_SET', {}, { skipped: true });
      const result = continue_mimic_battle_start(game);
      return result.pending ? result : complete_battle_start(game);
    }
    request_choice(
      game,
      player_id,
      player.field_card_slots.flatMap((card, index) => (
        card === null ? [{ id: `FIELD:${index}`, label: `Field ${index + 1}`, index }] : []
      )),
      {
        type: 'MONSTER_ABILITY',
        step: 'MIMIC_FIELD',
        card_index: option.index
      }
    );
    return { success: true, state_changed: true };
  } else if (continuation.step === 'MIMIC_FIELD') {
    game.pending_interaction = null;
    apply_mimic_battle_start(
      game,
      player,
      continuation.card_index,
      option.index,
      search_card_into_field
    );
    log_action(game, player, 'MIMIC_SET', {}, { skipped: false });
    const result = continue_mimic_battle_start(game);
    return result.pending ? result : complete_battle_start(game);
  } else if (continuation.step === 'LADDY_DISCARD_RESPONSE') {
    game.pending_interaction = null;
    const discard_request = continuation.discard_request;
    if (option.id === 'PASS') {
      return resolve_discard(
        game,
        discard_request.source,
        discard_request.caused_by_player_id,
        { ...discard_request, laddy_response_resolved: true }
      );
    }
    if (option.id !== 'CANCEL_DISCARD'
        || (player.ability_counters.laddy_monolith_guard_uses || 0) < 1) {
      return failure('INVALID_LADDY_RESPONSE', 'Cancel Discard requires an available Monolith Guard use.');
    }
    player.ability_counters.laddy_monolith_guard_uses -= 1;
    log_action(game, player, 'MONSTER_ABILITY', {}, {
      ability: 'MONOLITH GUARD',
      message: `Player ${player.name}'s Laddy activated Monolith Guard and will prevent the discard by paying 2 Vitality.`
    });
    const laddy_discard_cancel = {
      discard_request
    };
    const damage = resolve_damage(game, 'VITALITY_LOSS', player_id, player_id, {
      amount: 2,
      defer_battle_end: true,
      damage_bonuses: [],
      laddy_discard_cancel
    });
    if (damage?.pending) {
      game.pending_interaction.continuation.laddy_discard_cancel = laddy_discard_cancel;
      return { success: true, state_changed: true, pending: true };
    }
    return finish_laddy_discard_cancel(game, laddy_discard_cancel);
  } else if (continuation.step === 'HORANGI_ATTACK') {
    game.pending_interaction = null;
    if (option.id === 'SKIP') {
      log_action(game, player, 'HORANGI_DISCARD', {}, { skipped: true });
      return resume_attack_declaration(game, continuation.attack);
    }
    return apply_horangi_attack_discard(
      game,
      player,
      option.target,
      continuation.attack,
      resolve_discard
    );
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
  const continuation = interaction.continuation;
  if (continuation.type === 'MONSTER_STAT_CHOICE'
      && choice_id
      && typeof choice_id === 'object'
      && !Array.isArray(choice_id)
      && choice_id.allocations) {
    const validation = validate_level_up_allocations(
      choice_id.allocations,
      continuation.remaining,
      continuation.remaining
    );
    if (!validation.success) {
      return failure('INVALID_LEVEL_UP_ALLOCATION', validation.message);
    }
    apply_level_up_allocations(game, player_id, choice_id.allocations);
    for (const [stat, count] of Object.entries(choice_id.allocations)) {
      for (let index = 0; index < count; index += 1) {
        log_action(game, game.players[player_id], 'LEVEL_UP', { stat }, {
          player_id,
          stat,
          in_battle: true
        });
      }
    }
    game.pending_interaction = null;
    if (continuation.continuation) {
      return resume_monster_continuation(
        game,
        player_id,
        continuation.continuation,
        interaction.continuation.interaction_continuation
          || interaction.continuation
      );
    }
    if (game.pending_interaction_stack.length > 0) {
      game.pending_interaction = game.pending_interaction_stack.pop();
    }
    return {
      success: true,
      state_changed: true,
      allocations: choice_id.allocations
    };
  }
  const choice_ids = Array.isArray(choice_id) ? choice_id : [choice_id];
  if (choice_ids.length < interaction.selection.minimum || choice_ids.length > interaction.selection.maximum
      || new Set(choice_ids).size !== choice_ids.length) {
    return failure('INVALID_CHOICE', 'Select the required number of distinct choices.');
  }
  const options = choice_ids.map(id => interaction.options.find(candidate => candidate.id === id));
  if (options.some(option => !option || option.disabled)) return failure('INVALID_CHOICE', 'Select an available choice.');
  const option = options[0];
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
    return resume_monster_ability(game, player_id, options, continuation);
  }
  if (continuation.type === 'COUNTER_FOLLOWUP') {
    return resolve_counter_choice(
      game,
      player_id,
      option,
      options,
      interaction
    );
  }
  if (continuation.type === 'TREASURE_ALIGNMENT_CHOICE') {
    const player = game.players[player_id];
    const card = player.field_card_slots[continuation.zone_index];
    if (!card || card.instance_id !== continuation.card_instance_id
        || card.effect_type !== 'TREASURE_ALIGNMENT_CHOICE' || card.is_face_down) {
      return failure('INVALID_CARD', 'Crystal Terrarium is no longer available to choose an Alignment.');
    }
    if (!GAME_RULES.ALIGNMENTS.includes(option.id)) {
      return failure('INVALID_ALIGNMENT', 'Select a valid Alignment.');
    }
    game.pending_interaction = null;
    card.chosen_alignment = option.id;
    card.is_face_down = false;
    if (!player.treasures.some(treasure => treasure.instance_id === card.instance_id)) {
      player.treasures.push(card);
    }
    record_alignment_created(game, option.id);
    recalculate_dynamic_monster_bonuses(game);
    log_action(game, player, 'TREASURE_ALIGNMENT', {}, {
      card_id: card.id,
      alignment: option.id
    });
    return { success: true, state_changed: true };
  }
  if (continuation.type === 'START_OF_TURN_TREASURE'
      && continuation.step === 'GILT_BRONZE_BURNER') {
    const player = game.players[player_id];
    const burner = player.treasures.find(card => (
      card.instance_id === continuation.card_instance_id && card.id === 'T020'
    ));
    if (!burner || !burner.params.choices.includes(option.id)) {
      return failure('INVALID_CHOICE', 'Select a valid Gilt-Bronze Burner resource.');
    }
    game.pending_interaction = null;
    const gain_resource = option.id === 'mana' ? gain_mana : gain_faith;
    gain_resource(player, burner.params.amount, game);
    log_action(game, player, 'TURN_START_RESOURCE_GAIN', {}, {
      card_id: burner.id,
      resource: option.id,
      amount: burner.params.amount
    });
    const next_index = continuation.next_index + 1;
    const burners = continuation.burner_instance_ids.map(instance_id => (
      player.treasures.find(card => card.instance_id === instance_id)
    )).filter(Boolean);
    if (next_index < burners.length) {
      request_gilt_bronze_burner_choice(game, player, burners, next_index);
      return { success: true, state_changed: true, pending: true };
    }
    const draw_result = draw_at_battle_turn_start(game, player_id, {
      turn_start_resumed: true,
      djinn_available: can_use_djinn_turn_start(player)
    });
    return { success: true, state_changed: true, draw_result };
  }
  if (continuation.type === 'COUNTER_RESPONSE') {
    return resolve_counter_choice(
      game,
      player_id,
      option,
      options,
      interaction
    );
  }
  if (continuation.type === 'MONSTER_STAT_CHOICE') {
    level_up(game, player_id, option.id);
    log_action(game, game.players[player_id], 'LEVEL_UP', { stat: option.id }, {
      player_id,
      stat: option.id,
      in_battle: true
    });
    continuation.remaining -= 1;
    game.pending_interaction = null;
    if (continuation.remaining > 0) {
      if (continuation.continuation) {
        const interaction_continuation = {};
        for (const key of [
          'counter_followups',
          'end_turn_continuation',
          'card_effect',
          'played_attack',
          'played_effect',
          'mahoraga_spell',
          'mushroomin_resume'
        ]) {
          if (interaction.continuation[key]) {
            interaction_continuation[key] = interaction.continuation[key];
          }
        }
        continuation.continuation = {
          ...continuation.continuation,
          interaction_continuation
        };
      }
      request_monster_stat_choices(
        game,
        player_id,
        continuation.remaining,
        continuation.continuation
      );
      return {
        success: true,
        state_changed: true,
        stat: option.id,
        remaining: continuation.remaining
      };
    }
    if (continuation.continuation) {
      return resume_monster_continuation(
        game,
        player_id,
        continuation.continuation,
        continuation.continuation.interaction_continuation || interaction.continuation
      );
    }
    if (game.pending_interaction_stack.length > 0) {
      game.pending_interaction = game.pending_interaction_stack.pop();
    }
    const result = { success: true, state_changed: true, stat: option.id, remaining: continuation.remaining };
    if (continuation.remaining === 0
        && game.pending_ayuyu_player_ids.length === 0
        && game.pending_interaction === null) {
      check_battle_end(game);
    }
    return result;
  }
  if (!['PASS', 'PREVENT', 'REDIRECT'].includes(option.effect)) {
    return failure('RESPONSE_NOT_IMPLEMENTED', 'This response effect is not implemented yet.');
  }
  if (option.effect === 'REDIRECT' && !['p1', 'p2'].includes(option.target_player_id)) {
    return failure('INVALID_PLAYER', 'The response has an invalid damage target.');
  }
  game.pending_interaction = null;
  if (option.effect === 'PREVENT') {
    if (continuation.mahoraga_spell) {
      return resume_spell_after_mahoraga(game, continuation.mahoraga_spell);
    }
    return finish_prevented_damage(game, continuation);
  }
  const target_id = option.effect === 'REDIRECT'
    ? option.target_player_id
    : continuation.target_id;
  const damage = begin_damage_resolution(
    game,
    continuation.kind,
    continuation.source_id,
    target_id,
    continuation.details,
    continuation.source_card
  );
  if (damage && damage.pending) {
    for (const key of ['counter_followups', 'end_turn_continuation', 'card_effect', 'played_attack', 'played_effect', 'mahoraga_spell']) {
      if (continuation[key]) game.pending_interaction.continuation[key] = continuation[key];
    }
    return { success: true, state_changed: true };
  }
  return finish_resumed_damage(game, continuation, target_id, damage, continuation.details);
}







function apply_mushroomin_damage_trigger(game, resume) {
  const player = game.players[resume.target_id];
  if (resume.damage <= 0
      || !consume_mushroomin_turn_counter(player)) return false;
  const opponent_id = player.player_id === 'p1' ? 'p2' : 'p1';
  const [roll] = roll_dice_for_player(player, 4);

  if (roll.value === 1) {
    log_action(game, player, 'MUSHROOMIN_ROLL', {}, {
      roll: roll.value,
      effect: `Player ${game.players[opponent_id].name} takes 2 Vitality loss`
    });
    const damage = resolve_damage(game, 'VITALITY_LOSS', player.player_id, opponent_id, {
      amount: 2,
      defer_battle_end: true,
      damage_bonuses: []
    });
    if (damage?.pending) {
      game.pending_interaction.continuation.mushroomin_resume = resume;
      return true;
    }
    return false;
  }

  if (roll.value === 2) {
    const context = create_mushroomin_effect_context(game, resume, [{
      type: 'DISCARD',
      target: 'BOARD',
      count: 1,
      exclude_source: true,
      skippable: true
    }]);
    const options = discard_choice_options(game, context, context.remaining_effects[0]);
    log_action(game, player, 'MUSHROOMIN_ROLL', {}, {
      roll: roll.value,
      effect: options.length > 0
        ? 'Discard one board card'
        : 'Discard one board card, but no eligible card is available'
    });
    if (!options.some(option => option.id !== 'SKIP')) return false;
    const result = advance_card_effects(game, context);
    return result;
  }

  if (roll.value === 3) {
    const options = get_uncovered_abodes(game).map(index => ({
      id: `ABODE:${index}`,
      label: `Abode ${index + 1}`,
      index
    }));
    log_action(game, player, 'MUSHROOMIN_ROLL', {}, {
      roll: roll.value,
      effect: options.length > 0 && game.abode_deck.length > 0
        ? 'Terraform one Abode'
        : 'Terraform one Abode, but no eligible Abode is available'
    });
    if (options.length === 0 || game.abode_deck.length === 0) return false;
    return advance_card_effects(game, create_mushroomin_effect_context(game, resume, [{
      type: 'TERRAFORM',
      target: 'UNCOVERED_ABODE',
      alignment: 'CHOOSE'
    }]));
  }

  game.players[opponent_id].draw_modifiers.push({
    id: 'M017',
    target: 'TURN_START_DRAW',
    operation: 'ADD',
    value: -1,
    remaining_uses: 1
  });
  log_action(game, player, 'MUSHROOMIN_ROLL', {}, {
    roll: roll.value,
    effect: `Player ${game.players[opponent_id].name} draws 1 fewer card on their next Turn`
  });
  return false;
}

function create_mushroomin_effect_context(game, resume, effects) {
  return {
    type: 'MUSHROOMIN_DAMAGE_EFFECT',
    player_id: resume.target_id,
    zone_index: resume.details.source_zone_index,
    source_player_id: resume.details.source_player_id,
    card_id: 'M017',
    source_discarded: false,
    remaining_effects: JSON.parse(JSON.stringify(effects)),
    values: {},
    result: { type: 'CHOICE_EFFECT', payment: null, dice_rolls: [], effects: [] },
    mushroomin_resume: resume
  };
}

function resume_mushroomin_damage(game, resume, interaction_continuation = {}) {
  const damage = continue_resolved_damage(game, resume);
  if (damage?.pending) {
    for (const key of [
      'counter_followups', 'end_turn_continuation', 'card_effect',
      'played_attack', 'played_effect', 'mahoraga_spell'
    ]) {
      if (interaction_continuation[key]) {
        game.pending_interaction.continuation[key] = interaction_continuation[key];
      }
    }
    return { success: true, state_changed: true };
  }
  const parent_continuation = { ...interaction_continuation };
  delete parent_continuation.mushroomin_resume;
  return finish_resumed_damage(
    game,
    parent_continuation,
    resume.target_id,
    damage,
    resume.details
  );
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
    player.stats.current.vitality = game.rules.round_up ? Math.ceil(half) : Math.floor(half);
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
    const parent_attack_resume = continuation.parent_attack_resume;
    const damage = continue_resolved_damage(
      game,
      parent_attack_resume || continuation.resume
    );
    if (damage && damage.pending) {
      for (const key of ['counter_followups', 'end_turn_continuation', 'card_effect', 'played_attack', 'played_effect', 'mahoraga_spell']) {
        if (continuation[key]) game.pending_interaction.continuation[key] = continuation[key];
      }
      return { success: true, state_changed: true };
    }
    if (continuation.prevented_damage_continuation) {
      return finish_prevented_damage(game, {
        ...continuation.prevented_damage_continuation,
        attack_after_damage_resolved: true
      });
    }
    const completed_resume = parent_attack_resume || continuation.resume;
    const details = completed_resume.details;
    return finish_resumed_damage(
      game,
      continuation,
      completed_resume.target_id,
      damage,
      details
    );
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
  const resume = continuation.parent_attack_resume || continuation.resume;
  if (continuation.prevented_damage_continuation) {
    finish_prevented_damage(game, {
      ...continuation.prevented_damage_continuation,
      attack_after_damage_resolved: true
    });
    return;
  }
  if (resume.type === 'DAMAGE' && (continuation.end_turn_continuation
      || continuation.counter_followups?.some(followup => followup.type !== 'ADRENALINE'))) {
    finish_resumed_damage(
      game,
      continuation,
      resume.target_id,
      resume.damage,
      resume.details
    );
    return;
  }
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
      || card.effect_type === 'TREASURE_ALIGNMENT_CHOICE'
      || ['TURN_START_RESOURCE_CHOICE', 'PASSIVE_STAT_SCALING', 'DAMAGE_TO_MANA',
        'D20_DAMAGE_PREVENTION', 'ALTERNATE_RESOURCE_PAYMENT'].includes(card.effect_type)
      || (card.effect_type === 'TREASURE' && Array.isArray(card.triggers) && card.triggers.length > 0));
}

function validate_effect_requirement(game, player, card) {
  const requirement = card.params?.requires;
  if (!requirement) return { success: true };
  if (requirement.type !== 'NO_DAMAGE_TAKEN' || requirement.target !== 'OPPONENT') {
    return failure('INVALID_CARD', 'This card has an invalid requirement.');
  }
  const opponent_id = player.player_id === 'p1' ? 'p2' : 'p1';
  if (game.players[opponent_id].flags.damage_taken_turn === game.current_battle_turn_number) {
    return failure('OPPONENT_ALREADY_DAMAGED', 'The opponent has already taken Damage this turn.');
  }
  return { success: true };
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
  const requirement = validate_effect_requirement(game, player, card);
  if (!requirement.success) return requirement;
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
    const entries = Object.entries(card.cost)
      .filter(([key]) => !['minimum', 'discount_scaling', 'discount_per'].includes(key));
    if (entries.length !== 1 || !['mana', 'faith', 'vitality'].includes(entries[0][0])
        || !Number.isInteger(entries[0][1]) || entries[0][1] < 0
        || Object.keys(card.cost).some(key => ![entries[0][0], 'minimum', 'discount_scaling', 'discount_per'].includes(key))
        || (Object.hasOwn(card.cost, 'minimum')
          && (!Number.isInteger(card.cost.minimum) || card.cost.minimum < 0
            || card.cost.minimum > entries[0][1]))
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
      && count_alignment(game, [params.condition_alignment], true) === 0) {
    return { type: 'NO_EFFECT', alignment: params.condition_alignment, dice_rolls };
  }

  if (card.effect_type === 'GAIN_RESOURCE' || card.effect_type === 'MODIFY_STAT') {
    const stat = card.effect_type === 'GAIN_RESOURCE' ? params.type : params.stat;
    const amount = Object.hasOwn(params, 'dice')
      ? roll_effect_dice(player, params.dice, dice_rolls, stat)
      : count_alignment(game, [params.scaling_alignment], true) * params.amount_per;
    const before = player.stats.current[stat];
    const stat_functions = {
      mana: gain_mana, faith: gain_faith, power: increase_power,
      resolve: increase_resolve, speed: increase_speed
    };
    stat_functions[stat](player, amount, game);
    const after = player.stats.current[stat];
    return { type: 'STAT_CHANGE', stat, before, after, amount: after - before, dice_rolls };
  }
  if (card.effect_type === 'HEAL') {
    const amount = roll_effect_dice(player, params.dice, dice_rolls, 'healing');
    const before = player.stats.current.vitality;
    const healing = battle_heal(player, amount, game);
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
      const world_turtle = Object.values(game.players).find(
        player => player.selected_monster?.id === 'M011'
      );
      if (world_turtle) {
        log_action(game, world_turtle, 'MONSTER_ABILITY', {}, {
          ability: 'TURTLE ISLAND',
          message: 'World Turtle\'s Turtle Island applied to a unique-Alignment calculation.'
        });
      }
    } else if (params.scaling === 'reliquary_size') {
      amount = count_reliquary(player);
    } else {
      amount = count_alignment(game, [params.alignment], true);
    }
    const damage_details = {
      amount,
      defer_battle_end: true,
      damage_bonuses: [],
      source_player_id: player_id,
      source_zone_index: player.field_card_slots.findIndex(slot => (
        slot?.instance_id === card.instance_id
      ))
    };
    const damage = resolve_damage(
      game,
      'SPELL',
      player_id,
      opponent_id,
      damage_details,
      card
    );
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
  const can_play_card = card => (
    card.sub_type !== 'SPELL'
    || player.flags.spell_play_blocked_turn !== game.current_battle_turn_number
  );
  const field_slots = can_act
    ? player.field_card_slots.flatMap((card, index) => card === null ? [index] : [])
    : [];
  return player.hand_cards.map((card, card_index) => ({
    canPlay: can_act && can_play_card(card) && (card.sub_type === 'ATTACK'
      || (has_implemented_effect(card) && validate_effect_requirement(game, player, card).success && (!is_choice_effect(card)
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
      && (card.sub_type !== 'SPELL'
        || game.players[player_id].flags.spell_play_blocked_turn !== game.current_battle_turn_number)
      && (card.sub_type === 'ATTACK'
        || (has_implemented_effect(card) && validate_effect_requirement(game, game.players[player_id], card).success && (!is_choice_effect(card)
          || validate_choice_play(game, player_id, card, { from_hand: false, zone_index: index }).success))
        || has_implemented_treasure(card)
        || (card.sub_type === 'GEOMANCY' && card.effect_type === 'CHANGE_MONSTER_ALIGNMENT'))
      // Balance toggle: require the card to have been set on an earlier turn.
      // && Number.isInteger(card.set_on_turn_number)
      // && card.set_on_turn_number < game.current_battle_turn_number
      ? [index] : []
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
  if (game.center_abode_slots[abode_index].base_alignment === 'WATER') {
    record_alignment_created(game, 'WATER');
  }
  recalculate_dynamic_monster_bonuses(game);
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
  if (game.current_phase === 'BATTLE') {
    const exposed_alignment = abode.geomancy_on_top
      ? abode.geomancy_on_top.params.alignment
      : abode.base_alignment;
    record_alignment_created(game, exposed_alignment);
  }
  recalculate_dynamic_monster_bonuses(game);
  return { success: true, state_changed: true };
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
    } else if (effect.type === 'MILL_HEART') {
      if (effect.target !== 'ALL' || !positive_count) {
        return failure('INVALID_CARD', 'Heart milling requires all players and a positive count.');
      }
    } else if (effect.type === 'BLOCK_DAMAGE') {
      if (effect.target !== 'OPPONENT' || effect.duration !== 'TURN') {
        return failure('INVALID_CARD', 'Damage blocking requires an opponent and turn duration.');
      }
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
  if (context.type === 'MUSHROOMIN_DAMAGE_EFFECT') {
    log_action(game, game.players[context.player_id], 'TRIGGER_EFFECT', {}, {
      card_id: context.card_id,
      effects: context.result.effects,
      dice_rolls: context.result.dice_rolls
    });
    return resume_mushroomin_damage(
      game,
      context.mushroomin_resume,
      context.interaction_continuation || {}
    );
  }
  if (context.type === 'DEVA_TERRAFORM') {
    const terraform = context.result.effects.filter(effect => effect.type === 'TERRAFORM').at(-1);
    if (!terraform) throw new Error('Deva Terraform did not resolve.');
    log_action(game, game.players[context.player_id], 'MONSTER_ABILITY', {}, {
      alignment: terraform.alignment,
      abode_index: terraform.index
    });
    check_battle_end(game);
    return { success: true, state_changed: true };
  }
  if (context.type === 'SEA_CREATURE_TERRAFORM') {
    const terraform = context.result.effects.filter(effect => effect.type === 'TERRAFORM').at(-1);
    if (!terraform) return resume_attack_declaration(game, context.attack);
    log_action(game, game.players[context.player_id], 'SEA_CREATURE_WATER', {}, {
      abode_index: terraform.index,
      returned_geomancies: context.values.returned_geomancies
    });
    return resume_attack_declaration(game, context.attack);
  }
  log_choice_card(game, context);
  if (context.trigger && context.parent_context) return resume_discard_continuation(game, context.parent_context);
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
  if (options.length === 0 && effect.progress.total >= effect.minimum) {
    return advance_card_effects(game, context);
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
    source_card: card,
    remaining_effects: JSON.parse(JSON.stringify(card.params.effects)),
    values, result: { type: 'CHOICE_EFFECT', payment, dice_rolls: [], effects: [] }
  };
  return advance_card_effects(game, context);
}













function resolve_choice_damage(game, context, effect) {
  const target_id = context.player_id === 'p1' ? 'p2' : 'p1';
  const amount = Object.hasOwn(effect, 'dice')
    ? roll_effect_dice(game.players[context.player_id], effect.dice, context.result.dice_rolls, 'damage')
    : typeof effect.amount === 'number' ? effect.amount
      : game.rules.round_up
        ? Math.ceil(context.values[effect.amount.source] / effect.amount.divisor)
        : Math.floor(context.values[effect.amount.source] / effect.amount.divisor);
  if (!Number.isFinite(amount)) throw new Error('Damage scaling requires a recorded payment.');
  context.damage_type = effect.damage_type;
  const damage_details = {
    amount, defer_battle_end: true, defender_id: target_id, after_damage: [], effect_changes: [], damage_bonuses: []
  };
  const damage = resolve_damage(
    game,
    effect.damage_type,
    context.player_id,
    target_id,
    damage_details,
    context.source_card
  );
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
    if (['DISCARD', 'DISCARD_ALL'].includes(effect.type)) {
      return resume_discard_effect(game, context, effect);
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
      request_card_step(game, context, 'TERRAFORM_TARGET', get_terraform_target_indices(game, effect).map(index => ({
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
      const count = count_alignment(game, effect.alignments, true);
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
    } else if (effect.type === 'DAMAGE') {
      return resolve_choice_damage(game, context, effect);
    } else if (effect.type === 'MILL_HEART') {
      const milled = [];
      for (const player_id of ['p1', 'p2']) {
        milled.push(...mill_cards(game, player_id, effect.count).map(card => ({
          player_id, card_id: card.id
        })));
      }
      context.result.effects.push({ type: 'MILL_HEART', count: effect.count, cards: milled });
      continue;
    } else if (effect.type === 'BLOCK_DAMAGE') {
      const target_id = context.player_id === 'p1' ? 'p2' : 'p1';
      game.players[target_id].flags.damage_blocked_turn = game.current_battle_turn_number;
      context.result.effects.push({ type: 'BLOCK_DAMAGE', target_id });
      continue;
    } else {
      throw new Error(`Unsupported card effect: ${effect.type}`);
    }
    return { success: true, state_changed: true };
  }
  return finish_choice_card(game, context);
}





function resume_card_effect(game, interaction, options) {
  const context = interaction.continuation.context;
  if (context.type === 'MUSHROOMIN_DAMAGE_EFFECT') {
    context.interaction_continuation = {
      ...(context.interaction_continuation || {}),
      ...(interaction.continuation.counter_followups?.length
        ? { counter_followups: [...interaction.continuation.counter_followups] }
        : {}),
      ...(interaction.continuation.end_turn_continuation
        ? { end_turn_continuation: interaction.continuation.end_turn_continuation }
        : {}),
      ...(interaction.continuation.mahoraga_spell
        ? { mahoraga_spell: interaction.continuation.mahoraga_spell }
        : {}),
      ...(interaction.continuation.played_attack
        ? { played_attack: interaction.continuation.played_attack }
        : {}),
      ...(interaction.continuation.played_effect
        ? { played_effect: interaction.continuation.played_effect }
        : {}),
      ...(interaction.continuation.card_effect
        ? { card_effect: interaction.continuation.card_effect }
        : {})
    };
  }
  const effect = context.current_effect;
  const player = game.players[context.player_id];
  const source = { from_hand: false, zone_index: context.zone_index };
  const option = options[0];
  if (context.step === 'DISCARD_TARGET' && option.id === 'SKIP') {
    game.pending_interaction = null;
    return advance_card_effects(game, context);
  }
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
      functions[selected.stat](player, effect.amount, game);
      const after = player.stats.current[selected.stat];
      context.result.effects.push({ type: 'STAT_CHANGE', stat: selected.stat, before, after, amount: after - before });
    }
  } else if (context.step === 'PAY_AMOUNT') {
    const before = player.stats.current[effect.resource];
    const bonus_sources = get_card_cost_bonus_sources(player, effect.resource);
    if (!pay_card_cost(player, effect.resource, option.amount, game)) throw new Error('Payment became unaffordable.');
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
      mana: (player, value) => spend_mana(
        player,
        Math.min(value, player.stats.current.mana),
        game
      ),
      faith: (player, value) => spend_faith(player, Math.min(value, player.stats.current.faith), game)
    };
    functions[option.stat](target, amount);
    context.result.effects.push({
      type: 'STAT_CHANGE', target_id, stat: option.stat, before,
      after: target.stats.current[option.stat], amount: target.stats.current[option.stat] - before
    });
  } else if (context.step === 'DISCARD_TARGET') {
    return resolve_discard(game, option.target, context.player_id, {
      cause: 'EFFECT',
      continuation: {
        type: 'CARD_DISCARD',
        context,
        effect,
        target: option.target,
        label: option.label,
        mode: 'SINGLE'
      }
    });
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
      } else if (action.effect.type === 'DISCARD' && option.target) {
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
    if (effect.alignment !== 'CHOOSE') {
      return finish_terraform_effect(game, context, effect, effect.alignment);
    }
    request_card_step(game, context, 'TERRAFORM_ALIGNMENT', GAME_RULES.ALIGNMENTS
      .map(alignment => ({
        id: alignment, label: alignment, alignment, disabled: !game.abode_deck.includes(alignment)
      })));
    return { success: true, state_changed: true };
  } else if (context.step === 'TERRAFORM_ALIGNMENT') {
    return finish_terraform_effect(game, context, effect, option.alignment);
  } else if (context.step === 'MONSTER_ALIGNMENT') {
    transmute_alignment(player, option.alignment, game);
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
      type: 'SHUFFLE_ALIGNMENT', target: option.label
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
    total + player.treasures.length
  ), 0);
}

function sync_sanctuary_resolve_bonuses(game) {
  const sanctuaries = game.center_abode_slots.flatMap(abode => (
    abode?.geomancy_on_top?.id === 'T037' ? [abode.geomancy_on_top] : []
  ));
  const sanctuary_bonuses = sanctuaries.map(sanctuary => ({
    id: sanctuary.id,
    source_instance_id: sanctuary.instance_id,
    amount: sanctuary.params.exposed_global_stat_buff.amount,
    remaining_uses: null
  }));
  let previous_total = 0;
  let next_total = 0;
  for (const player of Object.values(game.players)) {
    const totals = apply_materialized_stat_bonus(
      player,
      'resolve',
      'SANCTUARY',
      sanctuary_bonuses
    );
    previous_total = totals.previous_total;
    next_total = totals.next_total;
  }
  if (next_total !== previous_total) {
    const amount = Math.abs(next_total - previous_total);
    log_system_text(
      game,
      'SANCTUARY_BONUS',
      next_total > previous_total
        ? `Sanctuary is exposed: both Monsters gained ${amount} Resolve.`
        : `Sanctuary is no longer exposed: both Monsters lost ${amount} Resolve.`
    );
  }
}

function resolve_start_of_turn_actions(game, player) {
  resolve_monster_turn_counter_start_of_turn_effect(player);
  resolve_mahoraga_start_of_turn_effect(game);
  resolve_mushroomin_start_of_turn_effect(game);
  resolve_laddy_start_of_turn_effect(game);
  resolve_celestial_maiden_start_of_turn_effect(game);
  resolve_hyper_speed_start_of_turn_effect(game);

  const result = resolve_gilt_bronze_burner_start_of_turn_effect(game, player);
  if (result.pending) return result;
  return resolve_djinn_start_of_turn_effect(player);
}

function resolve_monster_turn_counter_start_of_turn_effect(player) {
  if (player.selected_monster) {
    player.ability_counters.own_turn_number
      = (player.ability_counters.own_turn_number || 0) + 1;
  }
}

function resolve_mahoraga_start_of_turn_effect(game) {
  for (const current_player of Object.values(game.players)) {
    reset_mahoraga_spell_counter(current_player);
  }
}

function resolve_mushroomin_start_of_turn_effect(game) {
  for (const player of Object.values(game.players)) {
    reset_mushroomin_turn_counter(player);
  }
}

function resolve_laddy_start_of_turn_effect(game) {
  for (const player of Object.values(game.players)) {
    reset_laddy_turn_counter(player);
  }
}

function resolve_celestial_maiden_start_of_turn_effect(game) {
  apply_celestial_maiden_turn_start(game, battle_heal);
}

function resolve_hyper_speed_start_of_turn_effect(game) {
  for (const current_player of Object.values(game.players)) {
    for (const treasure of current_player.treasures) {
      if (treasure.id === 'T043') treasure.uses_remaining_this_turn = 1;
    }
  }
}

function resolve_gilt_bronze_burner_start_of_turn_effect(game, player) {
  const burners = player.treasures.filter(card => (
    card.id === 'T020' && card.effect_type === 'TURN_START_RESOURCE_CHOICE'
  ));
  if (burners.length > 0) {
    request_gilt_bronze_burner_choice(game, player, burners, 0);
    return { pending: true };
  }
  return { pending: false };
}

function resolve_djinn_start_of_turn_effect(player) {
  return can_use_djinn_turn_start(player);
}

function can_use_djinn_turn_start(player) {
  return (
    player.selected_monster?.id === 'M008'
    && (player.ability_counters.own_turn_number || 0) >= 2
    && (player.ability_counters.djinn_wishes_used || 0)
      < GAME_RULES.DJINN_MAX_WISHES_PER_BATTLE
    && player.ability_counters.djinn_last_used_own_turn
      !== (player.ability_counters.own_turn_number || 1) - 1
  );
}

function request_gilt_bronze_burner_choice(game, player, burners, next_index) {
  const burner = burners[next_index];
  if (!burner) throw new Error('Gilt-Bronze Burner continuation is missing its Treasure.');
  request_choice(game, player.player_id, burner.params.choices.map(resource => ({
    id: resource,
    label: resource
  })), {
    type: 'START_OF_TURN_TREASURE',
    step: 'GILT_BRONZE_BURNER',
    card_instance_id: burner.instance_id,
    burner_instance_ids: burners.map(card => card.instance_id),
    next_index
  });
}

function resume_spell_after_mahoraga(game, continuation) {
  const player = game.players[continuation.player_id];
  const card = player.field_card_slots[continuation.zone_index];
  if (!card || card.instance_id !== continuation.card_instance_id || card.sub_type !== 'SPELL') {
    throw new Error('Mahoraga Spell continuation could not find the original Spell.');
  }
  if (is_choice_effect(card)) {
    begin_choice_card(
      game,
      continuation.player_id,
      card,
      { from_hand: false, zone_index: continuation.zone_index },
      continuation.payment,
      continuation.values || {}
    );
    return { success: true, state_changed: true };
  }
  const effect_result = resolve_card_effect(game, continuation.player_id, card);
  if (effect_result.type === 'DAMAGE' && effect_result.damage?.pending) {
    game.pending_interaction.continuation.played_effect = {
      player_id: continuation.player_id,
      zone_index: continuation.zone_index,
      effect_result: { ...effect_result, payment: continuation.payment }
    };
    return { success: true, state_changed: true };
  }
  finish_card_play(game, continuation.player_id, continuation.zone_index, 'PLAY_EFFECT', {
    ...effect_result,
    payment: continuation.payment
  });
  check_battle_end(game);
  return { success: true, state_changed: true, effect_result };
}

function complete_battle_end_turn(game, player_id) {
  const next_player_id = player_id === 'p1' ? 'p2' : 'p1';
  expire_turn_stat_bonuses(game);
  game.active_player_id = next_player_id;
  game.current_battle_turn_number += 1;
  log_system_text(
    game,
    'BATTLE_TURN_START',
    `Player ${game.players[player_id].name} ended Turn ${game.current_battle_turn_number - 1}. Player ${game.players[next_player_id].name} begins Turn ${game.current_battle_turn_number}.`
  );
  const draw_result = draw_at_battle_turn_start(game, next_player_id);
  capture_battle_turn_snapshot(game);
  return { success: true, state_changed: true, draw_result };
}

function finalize_battle_turn(game, player_id) {
  const player = game.players[player_id];
  if (game.rules.hand_discard_at_turn_end) {
    for (let index = 0; index < player.hand_cards.length; index += 1) {
      const validation = validate_tech_discard(game, {
        zone: 'HAND', player_id, index
      });
      if (!validation.success) return validation;
    }
    const discarded_hand_count = player.hand_cards.length;
    while (player.hand_cards.length > 0) {
      const discarded = discard_tech(game, {
        zone: 'HAND', player_id, index: 0
      });
      if (!discarded.success) return discarded;
    }
    if (discarded_hand_count > 0) {
      log_action(game, player, 'END_TURN_DISCARD', {}, {
        count: discarded_hand_count
      });
    }
  }
  return resolve_end_of_turn_actions(game, player_id);
}

function resolve_spiral_storms(game, ending_player_id, storms, next_index = 0) {
  while (next_index < storms.length) {
    const storm = storms[next_index];
    const source_id = storm.controller_id;
    const amount = count_active_treasures(game);
    const details = {
      amount,
      defer_battle_end: true,
      damage_bonuses: []
    };
    const damage = resolve_damage(
      game,
      'SPELL',
      source_id,
      ending_player_id,
      details,
      storm
    );
    const end_turn_continuation = {
      ending_player_id,
      storms,
      next_index: next_index + 1,
      source_id,
      card_instance_id: storm.instance_id
    };
    if (damage?.pending) {
      game.pending_interaction.continuation.end_turn_continuation = end_turn_continuation;
      return { success: true, state_changed: true, pending: true };
    }
    log_action(game, game.players[source_id], 'SPIRAL_STORM_DAMAGE', {}, {
      target_id: ending_player_id,
      damage,
      card_instance_id: storm.instance_id,
      damage_bonuses: details.damage_bonuses
    });
    check_battle_end(game);
    if (game.current_phase !== GAME_PHASES.BATTLE) {
      return { success: true, state_changed: true, battle_ended: true };
    }
    next_index += 1;
  }
  return complete_battle_end_turn(game, ending_player_id);
}

function resolve_end_of_turn_actions(game, player_id) {
  return resolve_spiral_storm_end_of_turn_effect(game, player_id);
}

function resolve_spiral_storm_end_of_turn_effect(game, player_id) {
  const storms = game.center_abode_slots.flatMap(slot => (
    slot?.geomancy_on_top?.id === 'T036'
    && slot.geomancy_on_top.controller_id !== player_id
      ? [slot.geomancy_on_top]
      : []
  ));
  return resolve_spiral_storms(game, player_id, storms);
}

function get_battle_turn_draw_count(game, player) {
  const modifiers = player.draw_modifiers.filter(entry => (
    entry.target === 'TURN_START_DRAW' && entry.remaining_uses !== 0
  ));
  const invalid = modifiers.find(entry => (
    !Number.isInteger(entry.value) || (entry.operation === 'SET_BASELINE' && entry.value < 0)
  ));
  if (invalid) return invalid.value;
  const overrides = modifiers.filter(entry => entry.operation === 'SET_BASELINE');
  const baseline = overrides.length > 0
    ? Math.max(...overrides.map(entry => entry.value)) : game.rules.battle_starting_draw_count;
  const additive = modifiers.filter(entry => entry.operation === 'ADD')
    .reduce((total, entry) => total + entry.value, 0);
  return Math.max(0, baseline + additive);
}

function draw_battle_cards(game, player_id, count, draw_modifiers, previously_drawn, card_context) {
  const player = game.players[player_id];
  return draw_from_heart(game, player_id, count, draw_modifiers, {
    previously_drawn,
    on_card_drawn: () => apply_automobile_draw_effect(game, player),
    on_vitality_loss: (vitality_before, remaining, drawn_count) => (
      vitality_before > 0 && request_ichor(game, player_id, {
        type: 'DRAW', player_id, remaining, draw_modifiers,
        previously_drawn: previously_drawn + drawn_count, card_context
      })
    )
  });
}

function apply_automobile_draw_effect(game, player) {
  if (player.selected_monster?.id !== 'M020') return false;
  gain_mana(player, 1, game);
  log_action(game, player, 'MONSTER_ABILITY', {}, {
    ability: 'MANUAL',
    message: `Player ${player.name}'s Automobile activated Manual and gained 1 Mana (${player.stats.current.mana} total).`
  });
  if (player.stats.current.mana < GAME_RULES.AUTOMOBILE_MAX_DRAW_LIMIT) return false;
  const lost_mana = player.stats.current.mana;
  if (!spend_mana(player, lost_mana, game)) {
    throw new Error('Automobile overload could not spend its Mana.');
  }
  player.flags.automobile_overload_turn = game.current_battle_turn_number;
  const damage = resolve_damage(game, 'VITALITY_LOSS', player.player_id, player.player_id, {
    amount: lost_mana,
    defer_battle_end: true,
    damage_bonuses: []
  });
  log_action(game, player, 'AUTOMOBILE_OVERLOAD', {}, {
    mana_lost: lost_mana,
    vitality_lost: damage?.pending ? lost_mana : damage
  });
  return true;
}

function draw_at_battle_turn_start(game, player_id, options = {}) {
  const player = game.players[player_id];
  const draw_count = get_battle_turn_draw_count(game, player);
  if (!Number.isInteger(draw_count) || draw_count < 0) {
    throw new RangeError('Battle turn start draw count must be a non-negative integer.');
  }
  const start_effect = options.turn_start_resumed
    ? Boolean(options.djinn_available)
    : resolve_start_of_turn_actions(game, player);
  if (start_effect?.pending) return start_effect;
  if (!options.djinn_resolved
      && start_effect) {
    request_choice(game, player_id, [
      { id: 'DRAW', label: 'Normal draw' },
      { id: 'WISH', label: 'Use Wish' }
    ], { type: 'MONSTER_ABILITY', step: 'DJINN_DRAW' });
    return { pending: true };
  }
  const vitality_before = player.stats.current.vitality;
  const active_modifiers = player.draw_modifiers.filter(modifier => (
    modifier.target === 'TURN_START_DRAW' && modifier.remaining_uses !== 0
  ));
  const overrides = active_modifiers.filter(modifier => modifier.operation === 'SET_BASELINE');
  const highest_override = overrides.length > 0 ? Math.max(...overrides.map(modifier => modifier.value)) : null;
  const draw_modifiers = active_modifiers.filter(modifier => (
    (modifier.operation === 'ADD' && modifier.value !== 0)
    || (modifier.operation === 'SET_BASELINE' && modifier.value === highest_override
    && modifier.value !== game.rules.battle_starting_draw_count)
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
  if (player.flags.automobile_overload_turn === game.current_battle_turn_number
      && game.pending_interaction === null
      && game.active_player_id === player_id) {
    player.flags.automobile_overload_turn = null;
    return finalize_battle_turn(game, player_id);
  }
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
  begin_counter_response_window, begin_damage_resolution, resume_counter_continuation,
  request_monster_stat_choices, begin_mimic_battle_start, begin_attack_declaration_ability,
  resolve_battle_start_actions,
  resume_spell_after_mahoraga,
  resolve_damage, deal_spell_damage, validate_effect_card,
  resolve_card_effect, get_battle_card_options, get_activatable_field_slots,
  finish_card_play, finish_attack_play, fill_abode,
  abode_discard, terraform_abode, shuffle_geomancy_into_heart,
  get_discard_targets, shuffle_alignment, validate_choice_play,
  is_choice_effect, begin_choice_card, resolve_discard, count_active_treasures,
  begin_monster_ability,
  has_implemented_treasure, validate_card_effects,
  resolve_end_of_turn_actions, complete_battle_end_turn,
  finalize_battle_turn,
  sync_sanctuary_resolve_bonuses, resolve_spiral_storms,
  get_battle_turn_draw_count, draw_at_battle_turn_start
};
