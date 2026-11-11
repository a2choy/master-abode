const GAME_RULES = require('./constants');
const { log_system_text } = require('./log-and-replay');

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
      card_copy.instance_id = `${card.id}_copy_${copy_number}_${Math.random().toString(36).slice(2, 7)}`;
      card_deck.push(card_copy);
    }
  });

  return card_deck;
}

function shuffle_array(array) {
  const shuffled_array = [...array];

  for (let index = shuffled_array.length - 1; index > 0; index -= 1) {
    const random_index = Math.floor(Math.random() * (index + 1));
    [shuffled_array[index], shuffled_array[random_index]] = [
      shuffled_array[random_index],
      shuffled_array[index]
    ];
  }

  return shuffled_array;
}

function mill_cards(player, count = 0) {
  if (!player || !Array.isArray(player.monster_heart_cards) || !Array.isArray(player.reliquary_cards)) {
    throw new TypeError('mill_cards requires a player object with monster_heart_cards and reliquary_cards arrays.');
  }

  const safe_count = Number.isInteger(count) ? Math.max(0, count) : 0;
  const actual_count = Math.min(safe_count, player.monster_heart_cards.length);

  if (actual_count <= 0) {
    return [];
  }

  const milled_cards = player.monster_heart_cards.splice(-actual_count);
  player.reliquary_cards.push(...milled_cards);
  return milled_cards;
}

function draw_from_heart(player, count = 0) {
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

      player.stats.current.vitality = Math.max(0, player.stats.current.vitality - GAME_RULES.DECKOUT_RESHUFFLE_VITALITY_PENALTY);

      const game = player.game;
      if (game && Array.isArray(game.combat_log)) {
        log_system_text(
          game,
          'DECKOUT_RESHUFFLE',
          `Player ${player.name} reshuffled their heart and took ${GAME_RULES.DECKOUT_RESHUFFLE_VITALITY_PENALTY} damage.`
        );
      }
    }

    if (player.monster_heart_cards.length === 0) {
      break;
    }

    const drawn_card = player.monster_heart_cards.pop();
    if (!drawn_card) {
      break;
    }

    player.hand_cards.push(drawn_card);
    drawn_cards.push(drawn_card);
    remaining_to_draw -= 1;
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
      return resolve_search_and_select(source_deck, target_deck, selected_indices, normalized_min, resolved_max);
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
  mill_cards,
  draw_from_heart,
  search_heart,
  request_deck_selection,
  resolve_search_and_select,
  search_and_select
};
