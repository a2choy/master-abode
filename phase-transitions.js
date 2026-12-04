const { GAME_PHASES } = require('./game-state');

const allowed_phase_transitions = Object.freeze({
  [GAME_PHASES.MONSTER_SELECTION]: [GAME_PHASES.RAISING],
  [GAME_PHASES.RAISING]: [GAME_PHASES.DECK_BUILDING, GAME_PHASES.BATTLE],
  [GAME_PHASES.DECK_BUILDING]: [GAME_PHASES.BATTLE_ORDER_SELECTION],
  [GAME_PHASES.BATTLE_ORDER_SELECTION]: [GAME_PHASES.BATTLE],
  [GAME_PHASES.BATTLE]: [
    GAME_PHASES.RAISING,
    GAME_PHASES.DECK_BUILDING,
    GAME_PHASES.BATTLE_RESULTS,
    GAME_PHASES.MATCH_COMPLETE
  ],
  [GAME_PHASES.BATTLE_RESULTS]: [
    GAME_PHASES.DECK_BUILDING,
    GAME_PHASES.MONSTER_SELECTION
  ],
  [GAME_PHASES.MATCH_COMPLETE]: [
    GAME_PHASES.MONSTER_SELECTION,
    GAME_PHASES.DECK_BUILDING
  ]
});

function transition_to_phase(game, next_phase) {
  const allowed_next_phases = allowed_phase_transitions[game.current_phase] || [];

  if (!allowed_next_phases.includes(next_phase)) {
    return {
      success: false,
      message: `Cannot transition from ${game.current_phase} to ${next_phase}.`
    };
  }

  game.current_phase = next_phase;
  return { success: true };
}

module.exports = {
  transition_to_phase
};
