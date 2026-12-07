const GAME_RULES = require('../constants');
const { roll_dice } = require('../dice-helper');
const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { log_system_text } = require('../log-and-replay');
const { battle_phase } = require('./battle-phase');

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

function battle_order_selection_phase(game) {
  game.active_player_id = null;
  game.pending_interaction = null;
  game.battle_order_rolls = [];
  game.battle_order_choice_completed = false;
  game.next_battle_first_player_id = null;

  if (game.battle_number === 0) {
    game.battle_order_reason = 'ROLL_OFF';
    let round = 1;
    while (true) {
      const rolls = {
        round,
        p1: roll_dice(GAME_RULES.DICE_BATTLE_ROLL_OFF),
        p2: roll_dice(GAME_RULES.DICE_BATTLE_ROLL_OFF)
      };
      game.battle_order_rolls.push(rolls);
      if (rolls.p1 === rolls.p2) {
        log_system_text(
          game,
          'BATTLE_ROLL_OFF',
          `Battle roll-off round ${round}: Player ${game.players.p1.name} rolled ${rolls.p1} and Player ${game.players.p2.name} rolled ${rolls.p2} on d${GAME_RULES.DICE_BATTLE_ROLL_OFF}. Tie; rerolling.`
        );
        round += 1;
        continue;
      }

      game.battle_order_chooser_player_id = rolls.p1 > rolls.p2 ? 'p1' : 'p2';
      const winner = game.players[game.battle_order_chooser_player_id];
      log_system_text(
        game,
        'BATTLE_ROLL_OFF',
        `Battle roll-off round ${round}: Player ${game.players.p1.name} rolled ${rolls.p1} and Player ${game.players.p2.name} rolled ${rolls.p2} on d${GAME_RULES.DICE_BATTLE_ROLL_OFF}. Player ${winner.name} chooses turn order.`
      );
      return;
    }
  } else if (game.previous_battle_loser_player_id !== null) {
    game.battle_order_reason = 'LOSER_CHOICE';
    game.battle_order_chooser_player_id = game.previous_battle_loser_player_id;
    const loser = game.players[game.battle_order_chooser_player_id];
    log_system_text(
      game,
      'BATTLE_ORDER_SELECTION',
      `Player ${loser.name} lost the previous battle and chooses the turn order for this battle.`
    );
    return;
  } else {
    game.battle_order_reason = 'DRAW_PREVIOUS_CHOOSER';
    game.battle_order_chooser_player_id =
      game.last_battle_order_chooser_player_id;
    if (!['p1', 'p2'].includes(game.battle_order_chooser_player_id)) {
      throw new Error('A drawn Battle requires a previous turn-order chooser.');
    }
    log_system_text(
      game,
      'BATTLE_ORDER_SELECTION',
      `The previous Battle was a draw. Player ${game.players[game.battle_order_chooser_player_id].name} chooses turn order again.`
    );
    return;
  }
}

function handle_battle_order_action(game, player_id, action, payload = {}) {
  if (game.current_phase !== GAME_PHASES.BATTLE_ORDER_SELECTION) {
    return failure('INVALID_PHASE', 'Battle order selection is not active.');
  }
  if (player_id !== game.battle_order_chooser_player_id) {
    return failure('INVALID_BATTLE_ORDER_PLAYER', 'Only the roll-off winner may choose turn order.');
  }
  if (action !== 'CHOOSE_BATTLE_ORDER') {
    return failure('BATTLE_ORDER_ACTION_NOT_IMPLEMENTED', `${action} is not available.`);
  }
  if (typeof payload.go_first !== 'boolean') {
    return failure('INVALID_BATTLE_ORDER', 'Choose whether to go first or second.');
  }

  const opponent_id = player_id === 'p1' ? 'p2' : 'p1';
  game.next_battle_first_player_id = payload.go_first ? player_id : opponent_id;
  game.last_battle_order_chooser_player_id = player_id;
  game.battle_order_choice_completed = true;
  log_system_text(
    game,
    'BATTLE_ORDER_CHOSEN',
    `Player ${game.players[player_id].name} chose to go ${payload.go_first ? 'first' : 'second'}. Player ${game.players[game.next_battle_first_player_id].name} will act first.`
  );

  const transition = transition_to_phase(game, GAME_PHASES.BATTLE);
  if (!transition.success) return failure('INVALID_PHASE_TRANSITION', transition.message);
  battle_phase(game);
  return { success: true, state_changed: true, first_player_id: game.active_player_id };
}

module.exports = { battle_order_selection_phase, handle_battle_order_action };
