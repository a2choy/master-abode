const card_database = require('./cards');
const { log_action } = require('./log-and-replay');
const { random_value } = require('./dice-helper');
const { record_alignment_created } = require('./phases/monster-effects');
const { decrease_vitality } = require('./player-statistics');
const { log_goddess_slate_bonus } = require('./player-statistics');

function clone_card(card) {
  return JSON.parse(JSON.stringify(card));
}

function create_card_deck(card_array, copies_per_card) {
  if (!Array.isArray(card_array) || !Number.isInteger(copies_per_card) || copies_per_card < 0) {
    throw new TypeError('create_card_deck requires a card array and a non-negative integer copy count.');
  }

  const card_deck = [];

  card_array.forEach(card => {
    for (let copy_number = 1; copy_number <= copies_per_card; copy_number += 1) {
      const card_copy = clone_card(card);
      if (typeof card_copy !== 'string') {
        card_copy.instance_id = `${card.id}_copy_${copy_number}_${random_value().toString(36).slice(2, 7)}`;
      }
      card_deck.push(card_copy);
    }
  });

  return card_deck;
}

function shuffle_array(array) {
  const shuffled_array = [...array];

  for (let index = shuffled_array.length - 1; index > 0; index -= 1) {
    const random_index = Math.floor(random_value() * (index + 1));
    [shuffled_array[index], shuffled_array[random_index]] = [
      shuffled_array[random_index],
      shuffled_array[index]
    ];
  }

  return shuffled_array;
}

function fill_river(game, insertion_index = game.river_cards.length) {
  const cards_needed = game.rules.raising_river_size - game.river_cards.length;
  if (cards_needed > 0) {
    const replacement_cards = game.river_deck.splice(0, cards_needed);
    game.river_cards.splice(insertion_index, 0, ...replacement_cards);
  }
}

function validate_tech_discard(game, source) {
  const { zone, player_id, index } = source;
  let card;
  if (zone === 'GEOMANCY') {
    if (!Number.isInteger(index) || index < 0 || index >= game.center_abode_slots.length) {
      return { success: false, state_changed: false, error_code: 'INVALID_ABODE_SLOT', message: 'Select a valid Abode.' };
    }
    const abode = game.center_abode_slots[index];
    card = abode && abode.geomancy_on_top;
  } else {
    const zone_names = { HAND: 'hand_cards', FIELD: 'field_card_slots', HEART: 'monster_heart_cards' };
    const zone_name = Object.hasOwn(zone_names, zone) ? zone_names[zone] : null;
    if (!['p1', 'p2'].includes(player_id) || !zone_name) {
      return { success: false, state_changed: false, error_code: 'INVALID_DISCARD_SOURCE', message: 'Select a valid discard source.' };
    }
    const cards = game.players[player_id][zone_name];
    if (!Number.isInteger(index) || index < 0 || index >= cards.length) {
      return { success: false, state_changed: false, error_code: 'INVALID_CARD', message: 'Select a valid card to discard.' };
    }
    card = cards[index];
  }
  const tech = card && card_database.techs.find(candidate => candidate.id === card.id);
  if (!tech || (zone === 'GEOMANCY' && tech.sub_type !== 'GEOMANCY')) {
    return { success: false, state_changed: false, error_code: 'INVALID_CARD', message: 'Only Tech cards can be discarded to a Reliquary.' };
  }
  if (!['p1', 'p2'].includes(card.owner_id)) {
    return { success: false, state_changed: false, error_code: 'INVALID_CARD_OWNER', message: 'The card must have a valid owner.' };
  }
  return { success: true, card };
}

function discard_tech(game, source) {
  const validation = validate_tech_discard(game, source);
  if (!validation.success) return validation;

  const { zone, player_id, index } = source;
  const card = validation.card;
  if (zone === 'GEOMANCY') {
    const abode = game.center_abode_slots[index];
    abode.geomancy_on_top = abode.covered_geomancies.length > 0
      ? abode.covered_geomancies.pop()
      : null;
  } else if (zone === 'FIELD') {
    game.players[player_id].field_card_slots[index] = null;
    game.players[player_id].treasures = game.players[player_id].treasures.filter(treasure => (
      treasure.instance_id !== card.instance_id
    ));
    game.players[player_id].draw_modifiers = game.players[player_id].draw_modifiers.filter(modifier => (
      modifier.source_instance_id !== card.instance_id || !Object.hasOwn(modifier, 'source_instance_id')
    ));
  } else {
    const cards = zone === 'HAND' ? game.players[player_id].hand_cards : game.players[player_id].monster_heart_cards;
    cards.splice(index, 1);
  }
  if (card.id === 'T034') {
    delete card.chosen_alignment;
  }
  card.is_face_down = true;
  game.players[card.owner_id].reliquary_cards.push(card);
  if (zone === 'GEOMANCY' && game.current_phase === 'BATTLE') {
    const exposed_card = game.center_abode_slots[index].geomancy_on_top;
    const exposed_alignment = exposed_card
      ? exposed_card.params.alignment
      : game.center_abode_slots[index].base_alignment;
    record_alignment_created(game, exposed_alignment);
    const { recalculate_dynamic_monster_bonuses } = require('./phases/monster-bonuses');
    recalculate_dynamic_monster_bonuses(game);
    const { sync_sanctuary_resolve_bonuses } = require('./phases/battle-phase-helper');
    sync_sanctuary_resolve_bonuses(game);
  }
  if (zone === 'FIELD' && card.sub_type === 'TREASURE' && game.current_phase === 'BATTLE') {
    const { recalculate_dynamic_monster_bonuses } = require('./phases/monster-bonuses');
    recalculate_dynamic_monster_bonuses(game);
    if (card.id === 'T038') {
      log_goddess_slate_bonus(game, game.players[player_id], true);
    }
  }
  return { success: true, state_changed: true, card };
}

function mill_cards(game, player_id, count = 0) {
  if (!['p1', 'p2'].includes(player_id)) {
    throw new TypeError('mill_cards requires a valid player.');
  }
  const player = game.players[player_id];

  const safe_count = Number.isInteger(count) ? Math.max(0, count) : 0;
  const actual_count = Math.min(safe_count, player.monster_heart_cards.length);
  const start_index = player.monster_heart_cards.length - actual_count;
  for (let index = start_index; index < player.monster_heart_cards.length; index += 1) {
    const validation = validate_tech_discard(game, { zone: 'HEART', player_id, index });
    if (!validation.success) throw new Error(validation.message);
  }

  const milled_cards = [];
  for (let index = 0; index < actual_count; index += 1) {
    const result = discard_tech(game, { zone: 'HEART', player_id, index: start_index });
    milled_cards.push(result.card);
  }
  return milled_cards;
}

function draw_from_heart(
  game,
  player_id,
  count = 0,
  draw_modifiers = [],
  { on_vitality_loss, on_card_drawn, previously_drawn = 0 } = {}
) {
  const player = game.players[player_id];
  if (!player || !Array.isArray(player.monster_heart_cards) || !Array.isArray(player.hand_cards)) {
    throw new TypeError('draw_from_heart requires a player object with monster_heart_cards and hand_cards arrays.');
  }

  const safe_count = Number.isInteger(count) ? Math.max(0, count) : 0;
  const drawn_cards = [];
  let remaining_to_draw = safe_count;

  while (remaining_to_draw > 0) {
    if (player.monster_heart_cards.length === 0) {
      if (!Array.isArray(player.reliquary_cards) || player.reliquary_cards.length === 0) {
        break;
      }

      const reshuffled_cards = shuffle_array(player.reliquary_cards);
      player.reliquary_cards = [];
      player.monster_heart_cards.push(...reshuffled_cards);

      const vitality_before = player.stats.current.vitality;
      decrease_vitality(player, game.rules.deckout_reshuffle_vitality_penalty, game);
      log_action(game, player, 'DECKOUT_RESHUFFLE', {}, {
        vitality_lost: vitality_before - player.stats.current.vitality
      });
      if (on_vitality_loss && on_vitality_loss(vitality_before, remaining_to_draw, drawn_cards.length)) {
        return drawn_cards;
      }
    }

    if (player.monster_heart_cards.length === 0) {
      break;
    }

    const drawn_card = player.monster_heart_cards.pop();
    if (!drawn_card) {
      break;
    }

    drawn_card.is_face_down = false;
    player.hand_cards.push(drawn_card);
    drawn_cards.push(drawn_card);
    remaining_to_draw -= 1;
    if (on_card_drawn?.(drawn_card, remaining_to_draw)) break;
  }

  if (safe_count > 0 || draw_modifiers.length > 0) {
    log_action(game, player, 'DRAW', {}, {
      count: previously_drawn + drawn_cards.length,
      ...(draw_modifiers.length > 0 ? { draw_modifiers } : {})
    });
  }
  return drawn_cards;
}

function search_heart(player, min_count = 1, max_count = null) {
  if (!player || !Array.isArray(player.monster_heart_cards)) {
    throw new TypeError('search_heart requires a player object with a monster_heart_cards array.');
  }

  const legacy_count_mode = max_count === null || max_count === undefined;
  const normalized_min = legacy_count_mode
    ? 0
    : (Number.isInteger(min_count) ? Math.max(0, min_count) : 0);
  const resolved_max = legacy_count_mode
    ? (Number.isInteger(min_count) ? Math.max(0, min_count) : player.monster_heart_cards.length)
    : (Number.isInteger(max_count) ? Math.max(normalized_min, max_count) : player.monster_heart_cards.length);

  const source_deck = player.monster_heart_cards;
  const target_deck = player.hand_cards;

  return {
    source_deck,
    target_deck,
    source_name: 'monster_heart_cards',
    target_name: 'hand_cards',
    min_count: normalized_min,
    max_count: resolved_max,
    cards: [...source_deck],
    selected_indices: [],
    resolve(selected_indices = []) {
      const result = resolve_search_and_select(source_deck, target_deck, selected_indices, normalized_min, resolved_max);
      result.selected_cards.forEach(card => { card.is_face_down = false; });
      return result;
    }
  };
}

function request_deck_selection(source_deck, target_deck = [], min_count = 1, max_count = null) {
  if (!Array.isArray(source_deck)) {
    throw new TypeError('request_deck_selection requires source_deck to be an array.');
  }

  if (!Array.isArray(target_deck)) {
    throw new TypeError('request_deck_selection requires target_deck to be an array.');
  }

  const normalized_min = Number.isInteger(min_count) ? Math.max(0, min_count) : 1;
  const resolved_max = max_count === null || max_count === undefined
    ? source_deck.length
    : Math.max(normalized_min, Number(max_count));

  return {
    source_deck,
    target_deck,
    min_count: normalized_min,
    max_count: resolved_max,
    cards: [...source_deck],
    selected_indices: [],
    resolve(selected_indices = []) {
      return resolve_search_and_select(source_deck, target_deck, selected_indices, normalized_min, resolved_max);
    }
  };
}

function search_selected_cards(source_deck, target_deck, selected_indices, min_count = 1, max_count = min_count) {
  return request_deck_selection(
    source_deck,
    target_deck,
    min_count,
    max_count
  ).resolve(selected_indices).selected_cards;
}

function set_card_face_down_in_field(game, player_id, card, field_index) {
  const player = game.players[player_id];
  if (!player
      || !Number.isInteger(field_index)
      || field_index < 0
      || field_index >= player.field_card_slots.length
      || player.field_card_slots[field_index] !== null) {
    throw new Error('Select an empty Field slot for the searched card.');
  }
  card.is_face_down = true;
  card.set_on_turn_number = game.current_battle_turn_number;
  player.field_card_slots[field_index] = card;
  return card;
}

function search_card_into_field(game, player_id, source_deck, card_index, field_index) {
  const [card] = search_selected_cards(source_deck, [], [card_index], 1, 1);
  return set_card_face_down_in_field(game, player_id, card, field_index);
}

function search_and_select(source_deck, target_deck = [], selected_indices = [], min_count = 1, max_count = null) {
  return resolve_search_and_select(source_deck, target_deck, selected_indices, min_count, max_count);
}

function resolve_search_and_select(source_deck, target_deck, selected_indices = [], min_count = 1, max_count = null) {
  if (!Array.isArray(source_deck) || !Array.isArray(target_deck)) {
    throw new TypeError('resolve_search_and_select requires source_deck and target_deck to be arrays.');
  }

  const normalized_min = Number.isInteger(min_count) ? Math.max(0, min_count) : 1;
  const resolved_max = max_count === null || max_count === undefined
    ? source_deck.length
    : Math.max(normalized_min, Number(max_count));

  if (normalized_min > source_deck.length) {
    throw new RangeError(`Requested minimum selection of ${normalized_min} exceeds deck size ${source_deck.length}.`);
  }

  if (!Array.isArray(selected_indices) || selected_indices.length === 0) {
    return {
      source_deck,
      target_deck,
      min_count: normalized_min,
      max_count: resolved_max,
      selected_cards: [],
      selected_indices: [],
      cards: [...source_deck]
    };
  }

  const unique_indices = [...new Set(selected_indices
    .map(index => Number(index))
    .filter(index => Number.isInteger(index) && index >= 0 && index < source_deck.length))]
    .sort((left, right) => left - right);

  if (unique_indices.length < normalized_min || unique_indices.length > resolved_max) {
    throw new RangeError(`Selected card count must be between ${normalized_min} and ${resolved_max}.`);
  }

  const selected_cards = unique_indices
    .map(index => source_deck[index])
    .filter(Boolean);

  unique_indices
    .slice()
    .reverse()
    .forEach(index => source_deck.splice(index, 1));

  target_deck.push(...selected_cards);

  return {
    source_deck,
    target_deck,
    min_count: normalized_min,
    max_count: resolved_max,
    selected_cards,
    selected_indices: unique_indices,
    cards: [...source_deck]
  };
}

module.exports = {
  create_card_deck,
  shuffle_array,
  fill_river,
  validate_tech_discard,
  discard_tech,
  mill_cards,
  draw_from_heart,
  search_heart,
  request_deck_selection,
  search_selected_cards,
  set_card_face_down_in_field,
  search_card_into_field,
  resolve_search_and_select,
  search_and_select
};
