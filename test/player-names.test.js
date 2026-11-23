const test = require('node:test');
const assert = require('node:assert/strict');
const GAME_RULES = require('../constants');
const { create_game } = require('../game-state');
const { choose_player_name, get_or_create_room, rooms } = require('../server');

test('standalone player state uses distinct display names without changing player IDs', () => {
  const game = create_game();

  assert.equal(game.players.p1.player_id, 'p1');
  assert.equal(game.players.p2.player_id, 'p2');
  assert.deepEqual(
    [game.players.p1.name, game.players.p2.name],
    GAME_RULES.DEFAULT_PLAYER_NAMES.slice(0, 2)
  );
});

test('blank player names choose distinct defaults', () => {
  const room = get_or_create_room('blank-player-name-test');
  const first_result = choose_player_name(room, 'p1', '   ');
  assert.equal(first_result.success, true);
  room.player_names.p1 = first_result.name;

  const second_result = choose_player_name(room, 'p2', '');
  assert.equal(second_result.success, true);
  assert.ok(GAME_RULES.DEFAULT_PLAYER_NAMES.includes(first_result.name));
  assert.ok(GAME_RULES.DEFAULT_PLAYER_NAMES.includes(second_result.name));
  assert.notEqual(second_result.name, first_result.name);

  rooms.delete('blank-player-name-test');
});

test('duplicate custom names are rejected without regard to case', () => {
  const room = get_or_create_room('duplicate-player-name-test');
  room.player_names.p1 = 'Simone';

  assert.deepEqual(choose_player_name(room, 'p2', '  simone '), {
    success: false,
    message: 'The name "Simone" is already in use. Choose a different name.'
  });

  rooms.delete('duplicate-player-name-test');
});

test('default names do not duplicate an explicit opponent name', () => {
  const room = get_or_create_room('custom-default-player-name-test');
  room.player_names.p1 = 'Pici';

  const result = choose_player_name(room, 'p2', '');
  assert.equal(result.success, true);
  assert.notEqual(result.name, 'Pici');

  rooms.delete('custom-default-player-name-test');
});
