const test = require('node:test');
const assert = require('node:assert/strict');

const { create_game, GAME_PHASES } = require('../game-state');
const {
  should_show_post_game_screen,
  complete_battle_round,
  handle_post_game_action
} = require('../post-game');
const {
  battle_order_selection_phase,
  handle_battle_order_action
} = require('../phases/battle-order-phase');

function create_result_game(score) {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE_RESULTS;
  game.match_wins_by_player_id = { p1: score.p1, p2: score.p2 };
  return game;
}

test('post-game screen stays hidden at 1-0 and 1-1', () => {
  assert.equal(
    should_show_post_game_screen(create_result_game({ p1: 1, p2: 0 })),
    false
  );
  assert.equal(
    should_show_post_game_screen(create_result_game({ p1: 1, p2: 1 })),
    false
  );
});

test('post-game screen unlocks at 2-0 and remains unlocked', () => {
  const game = create_result_game({ p1: 2, p2: 0 });

  const result = complete_battle_round(game, 'p1');

  assert.equal(result.status, 'post_game');
  assert.equal(game.post_game_screen_unlocked, true);
  game.match_wins_by_player_id.p2 += 1;
  assert.equal(should_show_post_game_screen(game), true);
});

test('post-game screen uses configured wins needed', () => {
  const game = create_result_game({ p1: 3, p2: 0 });
  game.rules.match_rounds_to_win = 4;
  assert.equal(should_show_post_game_screen(game), false);
  game.match_wins_by_player_id.p1 = 4;
  assert.equal(should_show_post_game_screen(game), true);
});

test('rounds before unlock continue directly to Deck Building', () => {
  const game = create_result_game({ p1: 1, p2: 0 });

  const result = complete_battle_round(game, 'p1');

  assert.equal(result.success, true);
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);
});

test('Continue Game remains available after a two-win score', () => {
  const game = create_result_game({ p1: 2, p2: 0 });
  game.post_game_screen_unlocked = true;
  game.match_winner_player_id = 'p1';

  const result = handle_post_game_action(game, 'p1', 'CONTINUE');

  assert.equal(result.success, true);
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);
});

test('New Game is available from any post-game screen', () => {
  const game = create_result_game({ p1: 1, p2: 1 });
  game.post_game_screen_unlocked = true;
  game.players.p1.name = 'One';
  game.players.p2.name = 'Two';
  game.rules.raising_initial_techs_dealt = 10;

  const result = handle_post_game_action(game, 'p1', 'NEW_GAME');

  assert.equal(result.success, true);
  assert.equal(game.current_phase, GAME_PHASES.MONSTER_SELECTION);
  assert.equal(game.players.p1.name, 'One');
  assert.equal(game.players.p2.name, 'Two');
  assert.equal(game.post_game_screen_unlocked, false);
  assert.equal(game.rules.raising_initial_techs_dealt, 10);
});

test('Battle after a decisive round gives turn order to the loser', () => {
  const game = create_result_game({ p1: 1, p2: 0 });
  game.battle_number = 1;
  game.previous_battle_loser_player_id = 'p2';
  battle_order_selection_phase(game);

  assert.equal(game.battle_order_reason, 'LOSER_CHOICE');
  assert.equal(game.battle_order_chooser_player_id, 'p2');
  assert.equal(game.battle_order_rolls.length, 0);
});

test('Battle after a draw reuses the last chooser without rolling', () => {
  const game = create_result_game({ p1: 1, p2: 0 });
  game.battle_number = 2;
  game.previous_battle_loser_player_id = null;
  game.last_battle_order_chooser_player_id = 'p1';
  battle_order_selection_phase(game);

  assert.equal(game.battle_order_reason, 'DRAW_PREVIOUS_CHOOSER');
  assert.equal(game.battle_order_chooser_player_id, 'p1');
  assert.equal(game.battle_order_rolls.length, 0);
});
