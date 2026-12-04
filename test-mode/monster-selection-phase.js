const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { secret_raising_phase } = require('./raising-phase');
const { apply_season_start_item_effects } = require('../phases/raising-phase');
const { log_action, log_system_text } = require('../log-and-replay');

function secret_monster_selection_phase(game) {
  game.active_player_id = null;
  for (const player_id of ['p1', 'p2']) {
    game.players[player_id].offered_monster_cards = structuredClone(card_database.monsters);
  }
}

function handle_secret_monster_selection_action(game, player_id, action, payload = {}) {
  const player = game.players[player_id];
  if (action !== 'SELECT_MONSTER') {
    return { success: false, state_changed: false, error_code: 'INVALID_ACTION', message: 'Only SELECT_MONSTER is available during Monster selection.' };
  }
  if (game.current_phase !== GAME_PHASES.MONSTER_SELECTION || !player || player.is_ready
      || !Number.isInteger(payload.index) || !player.offered_monster_cards[payload.index]) {
    return { success: false, state_changed: false, error_code: 'INVALID_MONSTER_SELECTION', message: 'That Monster selection is not valid.' };
  }
  player.selected_monster = structuredClone(player.offered_monster_cards[payload.index]);
  player.is_ready = true;
  log_action(game, player, 'MONSTER_SELECTED', {}, {});
  if (game.players.p1.is_ready && game.players.p2.is_ready) {
    for (const id of ['p1', 'p2']) {
      game.players[id].offered_monster_cards = [];
      game.players[id].is_ready = false;
    }
    const result = transition_to_phase(game, GAME_PHASES.RAISING);
    if (!result.success) return result;
    secret_raising_phase(game);
    apply_season_start_item_effects(game);
    log_system_text(game, 'PHASE_TRANSITION', 'Monster selection complete. Raising phase begins.');
  }
  return { success: true, state_changed: true };
}

module.exports = { secret_monster_selection_phase, handle_secret_monster_selection_action };
