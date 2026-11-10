const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { create_card_deck, shuffle_array } = require('../decks');
const { transition_to_phase } = require('../phase-transitions');
const { roll_dice, roll_work_dice } = require('../dice-helper');
const { log_action } = require('../log-and-replay');
const {
  decrease_vitality
} = require('../player-statistics');

function raising_phase(game) {
  game.active_player_id = 'p1';
  game.current_season_number = 1;
  game.current_raising_round_number = 1;

  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.has_taken_main_raising_action = false;
    player.pending_work_reward = null;
    set_current_stats_from_monster(player);
  });

  create_raising_decks(game);
}

function create_raising_decks(game) {
  game.river_deck = shuffle_array(create_card_deck(
    card_database.techs,
    GAME_RULES.DECK_CARD_COPY_LIMIT
  ));
  fill_river(game);

  deal_initial_draft_pool_cards(game);

  game.item_deck = shuffle_array(create_card_deck(
    card_database.items,
    GAME_RULES.ITEM_CARD_COPY_LIMIT
  ));
  fill_item_market(game);
}

function deal_initial_draft_pool_cards(game) {
  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.draft_pool_cards = game.river_deck.splice(
      0,
      GAME_RULES.RAISING_INITIAL_TECHS_DEALT
    );
  });
}

function fill_river(game) {
  const cards_needed = GAME_RULES.RAISING_RIVER_SIZE - game.river_cards.length;
  if (cards_needed > 0) {
    game.river_cards.push(...game.river_deck.splice(0, cards_needed));
  }
}

function fill_item_market(game) {
  const cards_needed = GAME_RULES.RAISING_MARKET_SIZE - game.item_market_cards.length;
  if (cards_needed > 0) {
    game.item_market_cards.push(...game.item_deck.splice(0, cards_needed));
  }
}

function handle_raising_action(game, player_id, action, payload = {}) {
  if (action === 'END_TURN') {
    return end_raising_turn(game, player_id);
  }

  const action_handlers = {
    WORK: perform_work,
    DISTRIBUTE_WORK: distribute_work,
    REST: perform_rest,
    DRAFT_RIVER: draft_river,
    DRAFT_DISCARD: draft_discard,
    BUY_ITEM: buy_item,
    LEVEL_UP: level_up,
    TRANSMUTE_ALIGNMENT_DURING_RAISING: transmute_alignment_during_raising,
    TRANSMUTE_MONSTER_DURING_RAISING: transmute_monster_during_raising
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

function perform_work(game, player_id, payload = {}) {
  const action_check = can_take_main_raising_action(game, player_id);
  if (!action_check.success) return action_check;

  const player = game.players[player_id];
  const work_rolls = roll_work_dice(player, GAME_RULES.DICE_WORK_REWARDS);
  const fatigue = roll_dice(GAME_RULES.DICE_WORK_FATIGUE);
  const total_reward = work_rolls.reduce((total, roll) => total + roll.value, 0);
  player.pending_work_reward = {
    first_roll: work_rolls[0].value,
    second_roll: work_rolls[1].value,
    total_reward,
    fatigue
  };
  player.has_taken_main_raising_action = true;
  log_action(game, player, 'WORK', payload, player.pending_work_reward);
  game.game_state_version += 1;

  return {
    success: true,
    state_changed: true,
    pending_work_reward: player.pending_work_reward
  };
}

function distribute_work(game, player_id, payload = {}) {
  const player = game.players[player_id];

  if (game.current_phase !== GAME_PHASES.RAISING || !player?.pending_work_reward) {
    return failure(
      'NO_PENDING_WORK_REWARD',
      'There is no Work reward awaiting allocation.'
    );
  }

  const { total_reward, fatigue } = player.pending_work_reward;
  const gold_amount = payload.gold_amount;
  const experience_points = payload.experience_points;

  if (!validate_work_allocation(total_reward, gold_amount, experience_points)) {
    return failure(
      'INVALID_WORK_ALLOCATION',
      'Gold and experience allocation must equal the Work reward.'
    );
  }

  player.gold_amount += gold_amount;
  player.experience_points += experience_points;
  decrease_vitality(player, fatigue);
  player.pending_work_reward = null;
  game.game_state_version += 1;

  return {
    success: true,
    state_changed: true,
    gold_amount_gained: gold_amount,
    experience_points_gained: experience_points,
    fatigue
  };
}

function perform_rest() {
  return raising_action_not_implemented('REST');
}

function draft_river() {
  return raising_action_not_implemented('DRAFT_RIVER');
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

function transmute_alignment_during_raising(game, player_id, payload) {
  return transmute_alignment(game, player_id, payload);
}

function transmute_monster_during_raising(game, player_id, payload) {
  return transmute_monster(game, player_id, payload);
}

function transmute_alignment() {
  return raising_action_not_implemented('TRANSMUTE_ALIGNMENT');
}

function transmute_monster() {
  return raising_action_not_implemented('TRANSMUTE_MONSTER');
}

function end_raising_turn(game, player_id) {
  if (game.current_phase !== GAME_PHASES.RAISING
      || game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can end the turn.');
  }

  if (game.players[player_id].pending_work_reward) {
    return failure(
      'PENDING_WORK_REWARD',
      'Allocate the pending Work reward before ending the turn.'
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

function can_take_main_raising_action(game, player_id) {
  const player = game.players[player_id];

  if (game.current_phase !== GAME_PHASES.RAISING
      || game.active_player_id !== player_id
      || !player) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can take a main action.');
  }

  if (player.has_taken_main_raising_action) {
    return failure(
      'MAIN_ACTION_ALREADY_TAKEN',
      'The player has already taken a main Raising action this turn.'
    );
  }

  return { success: true };
}

function validate_work_allocation(total_reward, gold_amount, experience_points) {
  return Number.isInteger(gold_amount)
    && Number.isInteger(experience_points)
    && gold_amount >= 0
    && experience_points >= 0
    && gold_amount + experience_points === total_reward;
}

function get_current_monster_vitality(player) {
  const monster_statistics = player.selected_monster?.stats
    || player.selected_monster?.statistics
    || {};

  return Number(monster_statistics.vitality
    ?? monster_statistics.maximum_vitality
    ?? monster_statistics.maxVitality
    ?? monster_statistics.max_vitality) || 0;
}

function set_current_stats_from_monster(player) {
  const monster_statistics = player.selected_monster?.stats || {};

  player.stats.current = {
    power: Number(monster_statistics.power) || 0,
    resolve: Number(monster_statistics.resolve) || 0,
    speed: Number(monster_statistics.speed) || 0,
    mana: Number(monster_statistics.mana) || 0,
    vitality: get_current_monster_vitality(player),
    maximum_vitality: get_maximum_monster_vitality(player)
  };
}

function get_maximum_monster_vitality(player) {
  const monster_statistics = player.selected_monster?.stats
    || player.selected_monster?.statistics
    || {};

  return Number(monster_statistics.maximum_vitality
    ?? monster_statistics.maxVitality
    ?? monster_statistics.max_vitality
    ?? monster_statistics.vitality) || 0;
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
  refresh_river(game);
  refresh_item_market(game);
}

function refresh_river(game) {
  game.river_discard_pile.push(...game.river_cards.splice(0));
  fill_river(game);
}

function refresh_item_market(game) {
  game.item_discard_pile.push(...game.item_market_cards.splice(0));
  fill_item_market(game);
}

function finish_raising_phase(game) {
  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    const monster_statistics = player.selected_monster?.stats || {};
    player.stats.battle_base = {
      power: Number(monster_statistics.power) || 0,
      resolve: Number(monster_statistics.resolve) || 0,
      speed: Number(monster_statistics.speed) || 0,
      mana: Number(monster_statistics.mana) || 0,
      faith: Number(monster_statistics.faith) || 0,
      vitality: Number(monster_statistics.vitality) || 0,
      maximum_vitality: get_maximum_monster_vitality(player)
        + (Number(player.stats.raising.maximum_vitality) || 0)
    };
    player.stats.current = {
      power: player.stats.battle_base.power,
      resolve: player.stats.battle_base.resolve,
      speed: player.stats.battle_base.speed,
      mana: player.stats.battle_base.mana,
      vitality: player.stats.current.vitality,
      maximum_vitality: player.stats.battle_base.maximum_vitality
    };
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
