const test = require('node:test');
const assert = require('node:assert/strict');

const { create_game, GAME_PHASES } = require('../game-state');
const {
  get_default_game_options,
  validate_game_options
} = require('../game-options');

test('game option requests avoid duplicate slashes for hosted server URLs', async () => {
  const {
    build_server_endpoint,
    normalize_server_url
  } = await import('../abode-client/src/server-url.js');

  assert.equal(
    normalize_server_url('https://master-abode.onrender.com/'),
    'https://master-abode.onrender.com'
  );
  assert.equal(
    build_server_endpoint('https://master-abode.onrender.com/', '/game-options'),
    'https://master-abode.onrender.com/game-options'
  );
  assert.equal(
    build_server_endpoint('http://localhost:3001', '/game-options'),
    'http://localhost:3001/game-options'
  );
});

test('game option defaults match the constants-backed map', () => {
  const defaults = get_default_game_options();
  const game = create_game();

  for (const [option_name, value] of Object.entries(defaults)) {
    assert.equal(game.rules[option_name], value);
  }
});

test('game options apply to fixed state shape and are room-isolated', () => {
  const custom_game = create_game({
    field_zone_count: 4,
    center_abode_count: 3,
    raising_initial_techs_dealt: 10,
    raising_starting_gold: 40,
    raising_starting_experience_points: 50
  });
  const default_game = create_game();

  assert.equal(custom_game.players.p1.field_card_slots.length, 4);
  assert.equal(custom_game.players.p2.field_card_slots.length, 4);
  assert.equal(custom_game.center_abode_slots.length, 3);
  assert.equal(custom_game.players.p1.gold_amount, 40);
  assert.equal(custom_game.players.p1.experience_points, 50);
  assert.notEqual(
    custom_game.rules.raising_initial_techs_dealt,
    default_game.rules.raising_initial_techs_dealt
  );
});

test('game option validation rejects bad types, unknown keys, and impossible heart sizes', () => {
  assert.equal(validate_game_options({ round_up: 1 }).success, false);
  assert.equal(validate_game_options({ unknown_option: 1 }).success, false);
  assert.equal(validate_game_options({ field_zone_count: 0 }).success, false);
  assert.equal(validate_game_options({
    minimum_monster_heart_size: 12,
    raising_initial_techs_dealt: 10
  }).success, false);
  assert.equal(validate_game_options({
    round_up: false,
    hand_discard_at_turn_end: false,
    enable_battle_consumables: true
  }).success, true);
});
