const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { create_card_deck, shuffle_array } = require('../decks');
const { transition_to_phase } = require('../phase-transitions');

function raising_phase(game) {
  game.active_player_id = 'p1';
  game.current_season_number = 1;
  game.current_raising_round_number = 1;

  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.has_taken_main_raising_action = false;
    player.pending_work_reward = null;
  });

  create_raising_decks(game);
}

function create_raising_decks(game) {
  game.river_deck = shuffle_array(create_card_deck(
    card_database.techs,
    GAME_RULES.DECK_CARD_COPY_LIMIT
  ));
  fill_river(game);

  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.draft_pool_cards = game.river_deck.splice(
      0,
      GAME_RULES.RAISING_INITIAL_TECHS_DEALT
    );
  });

  game.item_deck = shuffle_array(create_card_deck(
    card_database.items,
    GAME_RULES.ITEM_CARD_COPY_LIMIT
  ));
  fill_item_market(game);
}

function fill_river(game) {
  const cards_needed = GAME_RULES.RAISING_RIVER_SIZE - game.river_cards.length;
  if (cards_needed > 0) {
    game.river_cards.push(...game.river_deck.splice(0, cards_needed));
  }
}

function fill_item_market(game) {
  while (game.item_market_cards.length < GAME_RULES.RAISING_MARKET_SIZE) {
    if (game.item_deck.length === 0 && game.item_discard_pile.length > 0) {
      game.item_deck = shuffle_array(game.item_discard_pile.splice(0));
    }

    if (game.item_deck.length === 0) return;
    game.item_market_cards.push(game.item_deck.pop());
  }
}

function handle_raising_action(game, player_id, action, payload = {}) {
  if (action === 'END_TURN') {
    return end_raising_turn(game, player_id);
  }

  const action_handlers = {
    WORK: perform_work,
    REST: perform_rest,
    DRAFT_RIVER: draft_river,
    DISTRIBUTE_WORK: distribute_work,
    DRAFT_DISCARD: draft_discard,
    BUY_ITEM: buy_item,
    LEVEL_UP: level_up,
    TRANSMUTE_ALIGN: transmute_align,
    TRANSMUTE_MONSTER: transmute_monster
  };
  const action_handler = action_handlers[action];

  if (action_handler) {
    return action_handler(game, player_id, payload);
  }

  return not_implemented_failure(
    'RAISING_ACTION_NOT_IMPLEMENTED',
    `${action} is not implemented yet.`
  );
}

function perform_work() {
  return raising_action_not_implemented('WORK');
}

function perform_rest() {
  return raising_action_not_implemented('REST');
}

function draft_river() {
  return raising_action_not_implemented('DRAFT_RIVER');
}

function distribute_work() {
  return raising_action_not_implemented('DISTRIBUTE_WORK');
}

function draft_discard() {
  return raising_action_not_implemented('DRAFT_DISCARD');
}

function buy_item() {
  return raising_action_not_implemented('BUY_ITEM');
}

function level_up() {
  return raising_action_not_implemented('LEVEL_UP');
}

function transmute_align() {
  return raising_action_not_implemented('TRANSMUTE_ALIGN');
}

function transmute_monster() {
  return raising_action_not_implemented('TRANSMUTE_MONSTER');
}

function end_raising_turn(game, player_id) {
  if (game.current_phase !== GAME_PHASES.RAISING
      || game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can end the turn.');
  }

  const player = game.players[player_id];
  if (player.pending_work_reward) {
    return failure(
      'PENDING_WORK_REWARD',
      'Distribute the pending Work reward before ending the turn.'
    );
  }

  game.active_player_id = player_id === 'p1' ? 'p2' : 'p1';
  game.players[game.active_player_id].has_taken_main_raising_action = false;

  if (game.active_player_id === 'p1') {
    advance_raising_round(game);
  }

  game.game_state_version += 1;
  return { success: true, state_changed: true };
}

function advance_raising_round(game) {
  if (game.current_raising_round_number < GAME_RULES.RAISING_ROUNDS_PER_SEASON) {
    game.current_raising_round_number += 1;
    return;
  }

  if (game.current_season_number < GAME_RULES.RAISING_SEASONS_COUNT) {
    game.current_season_number += 1;
    game.current_raising_round_number = 1;
    start_next_raising_season(game);
    return;
  }

  finish_raising_phase(game);
}

function start_next_raising_season(game) {
  game.river_discard_pile.push(...game.river_cards.splice(0));
  if (game.river_deck.length < GAME_RULES.RAISING_RIVER_SIZE) {
    game.river_deck.push(...shuffle_array(game.river_discard_pile.splice(0)));
  }
  fill_river(game);

  game.item_discard_pile.push(...game.item_market_cards.splice(0));
  fill_item_market(game);
}

function finish_raising_phase(game) {
  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    const monster_statistics = player.selected_monster?.stats
      || player.selected_monster?.statistics
      || {};

    player.battle_base_statistics = { ...monster_statistics };
    Object.entries(player.raising_statistics).forEach(([statistic_name, bonus]) => {
      const base_value = Number(player.battle_base_statistics[statistic_name]) || 0;
      player.battle_base_statistics[statistic_name] = base_value + bonus;
    });
  });

  const transition_result = transition_to_phase(game, GAME_PHASES.DRAFTING);
  if (!transition_result.success) return transition_result;
  game.active_player_id = null;
}

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

function not_implemented_failure(error_code, message) {
  return failure(error_code, message);
}

function raising_action_not_implemented(action) {
  return not_implemented_failure(
    'RAISING_ACTION_NOT_IMPLEMENTED',
    `${action} is not implemented yet.`
  );
}

module.exports = {
  raising_phase,
  handle_raising_action,
  end_raising_turn,
  advance_raising_round,
  fill_river,
  fill_item_market
};
