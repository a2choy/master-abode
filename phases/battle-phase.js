const { GAME_PHASES } = require('../game-state');

function battle_phase(game) {
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 1;
  game.active_player_id = 'p1';
  game.battle_number += 1;
  game.pending_interaction = null;
  game.pending_interaction_stack = [];
}

function handle_battle_action() {
  return {
    success: false,
    state_changed: false,
    error_code: 'BATTLE_NOT_IMPLEMENTED',
    message: 'Battle actions have not been implemented yet.'
  };
}

module.exports = { battle_phase, handle_battle_action };
