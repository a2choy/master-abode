const { GAME_PHASES } = require('../game-state');

function drafting_phase(game) {
  game.current_phase = GAME_PHASES.DRAFTING;
  game.active_player_id = null;
}

function handle_drafting_action() {
  return {
    success: false,
    state_changed: false,
    error_code: 'DRAFTING_NOT_IMPLEMENTED',
    message: 'Drafting actions have not been implemented yet.'
  };
}

module.exports = { drafting_phase, handle_drafting_action };
