const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { raising_phase, apply_season_start_item_effects } = require('./raising-phase');
const { log_action, log_system_text } = require('../log-and-replay');

function monster_selection_phase(game) {
  game.active_player_id = null;
}

function select_monster_for_player(game, player_id, monster_choice_index) {
  const player = game.players[player_id];
  const selected_monster_card = player?.offered_monster_cards[monster_choice_index];

  if (game.current_phase !== GAME_PHASES.MONSTER_SELECTION
      || !player
      || player.is_ready
      || !Number.isInteger(monster_choice_index)
      || !selected_monster_card) {
    return failure('INVALID_MONSTER_SELECTION', 'That Monster selection is not valid.');
  }

  player.selected_monster = JSON.parse(JSON.stringify(selected_monster_card));
  player.is_ready = true;
  log_action(game, player, 'MONSTER_SELECTED', {}, {});

  if (game.players.p1.is_ready && game.players.p2.is_ready) {
    discard_unselected_monster_cards(game);
    game.players.p1.is_ready = false;
    game.players.p2.is_ready = false;
    const transition_result = transition_to_phase(game, GAME_PHASES.RAISING);
    if (!transition_result.success) return transition_result;
    raising_phase(game);
    apply_season_start_item_effects(game);
    log_system_text(game, 'PHASE_TRANSITION', 'Monster selection complete. Raising phase begins.');
  }

  return { success: true, state_changed: true };
}

function discard_unselected_monster_cards(game) {
  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.offered_monster_cards.forEach(monster_card => {
      if (monster_card.instance_id !== player.selected_monster?.instance_id) {
        game.monster_selection_discard_pile.push(monster_card);
      }
    });
    player.offered_monster_cards = [];
  });
}

function handle_monster_selection_action(game, player_id, action, payload = {}) {
  if (action !== 'SELECT_MONSTER') {
    return failure('INVALID_ACTION', 'Only SELECT_MONSTER is available during Monster selection.');
  }

  return select_monster_for_player(game, player_id, payload.index);
}

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

module.exports = {
  monster_selection_phase,
  select_monster_for_player,
  handle_monster_selection_action
};
