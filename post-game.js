const { create_game, deal_monster_selection_options, GAME_PHASES } = require('./game-state');
const { transition_to_phase } = require('./phase-transitions');
const { deck_building_phase } = require('./phases/deck-building-phase');
const { monster_selection_phase } = require('./phases/monster-selection-phase');
const { log_system_text } = require('./log-and-replay');
const { get_game_option_overrides } = require('./game-options');

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

function should_show_post_game_screen(game) {
  return game.post_game_screen_unlocked
    || game.match_wins_by_player_id.p1 >= game.rules.match_rounds_to_win
    || game.match_wins_by_player_id.p2 >= game.rules.match_rounds_to_win;
}

function continue_battle_match(game) {
  const transition = transition_to_phase(game, GAME_PHASES.DECK_BUILDING);
  if (!transition.success) return failure('INVALID_PHASE_TRANSITION', transition.message);
  deck_building_phase(game);
  log_system_text(
    game,
    'PHASE_TRANSITION',
    `Battle ${game.battle_number} result accepted. Deck Building begins.`
  );
  return { success: true, state_changed: true };
}

function complete_battle_round(game, winner_id) {
  game.match_winner_player_id = winner_id !== null
    && game.match_wins_by_player_id[winner_id] >= game.rules.match_rounds_to_win
    ? winner_id
    : null;
  if (should_show_post_game_screen(game)) {
    game.post_game_screen_unlocked = true;
    return { status: 'post_game', winner_id };
  }
  return continue_battle_match(game);
}

function handle_post_game_action(game, player_id, action) {
  if (!['p1', 'p2'].includes(player_id)) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }
  if (game.current_phase !== GAME_PHASES.BATTLE_RESULTS) {
    return failure('INVALID_PHASE', 'Battle results are not active.');
  }
  if (action === 'CONTINUE') {
    return continue_battle_match(game);
  }
  if (action === 'NEW_GAME') {
    const player_names = {
      p1: game.players.p1.name,
      p2: game.players.p2.name
    };
    const game_options = get_game_option_overrides(game.rules);
    Object.assign(game, create_game(game_options));
    for (const current_player_id of ['p1', 'p2']) {
      game.players[current_player_id].name = player_names[current_player_id];
    }
    deal_monster_selection_options(game);
    monster_selection_phase(game);
    log_system_text(
      game,
      'GAME_RESET',
      'The match was reset for Monster selection.'
    );
    return { success: true, state_changed: true };
  }
  return failure(
    'POST_GAME_ACTION_NOT_IMPLEMENTED',
    `${action} is not available on the result screen.`
  );
}

module.exports = {
  should_show_post_game_screen,
  complete_battle_round,
  handle_post_game_action
};
