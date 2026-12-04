const { create_game, deal_monster_selection_options, GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { deck_building_phase } = require('./deck-building-phase');
const { monster_selection_phase } = require('./monster-selection-phase');
const { log_system_text } = require('../log-and-replay');

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

function handle_battle_results_action(game, player_id, action) {
  if (!['p1', 'p2'].includes(player_id)) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }
  if (game.current_phase !== GAME_PHASES.BATTLE_RESULTS) {
    return failure('INVALID_PHASE', 'Battle results are not active.');
  }

  if (action === 'CONTINUE') {
    if (game.match_winner_player_id !== null) {
      return failure('MATCH_COMPLETE', 'The match is over. End the game to start a new match.');
    }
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

  if (action === 'END_GAME') {
    if (game.match_winner_player_id === null) {
      return failure('MATCH_NOT_COMPLETE', 'The match is not over yet.');
    }
    const player_names = {
      p1: game.players.p1.name,
      p2: game.players.p2.name
    };
    Object.assign(game, create_game());
    for (const current_player_id of ['p1', 'p2']) {
      game.players[current_player_id].name = player_names[current_player_id];
    }
    deal_monster_selection_options(game);
    monster_selection_phase(game);
    log_system_text(game, 'GAME_RESET', 'The completed match was reset for Monster selection.');
    return { success: true, state_changed: true };
  }

  return failure('BATTLE_RESULTS_ACTION_NOT_IMPLEMENTED', `${action} is not available on the result screen.`);
}

module.exports = { handle_battle_results_action };
