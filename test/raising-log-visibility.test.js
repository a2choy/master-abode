const test = require('node:test');
const assert = require('node:assert/strict');

const { create_game, GAME_PHASES } = require('../game-state');
const { create_player_state_view } = require('../state-view');

function create_log_game() {
  const game = create_game();
  game.combat_log = [
    {
      action: 'TRANSMUTE_ALIGNMENT_DURING_RAISING',
      player_id: 'p1',
      text: 'alignment secret'
    },
    {
      action: 'TRANSMUTE_MONSTER_DURING_RAISING',
      player_id: 'p2',
      text: 'monster secret'
    },
    {
      action: 'REST',
      player_id: 'p1',
      text: 'public resting log'
    }
  ];
  return game;
}

test('Raising transmutation logs are hidden from both player views', () => {
  const game = create_log_game();
  game.current_phase = GAME_PHASES.RAISING;

  for (const player_id of ['p1', 'p2']) {
    const { game: view } = create_player_state_view(game, player_id);
    assert.deepEqual(
      view.combat_log.map(entry => entry.action),
      ['REST']
    );
  }

  assert.equal(game.combat_log.length, 3);
});

test('Raising transmutation logs become visible after Raising', () => {
  const game = create_log_game();
  game.current_phase = GAME_PHASES.DECK_BUILDING;

  const { game: view } = create_player_state_view(game, 'p1');

  assert.deepEqual(
    view.combat_log.map(entry => entry.action),
    [
      'TRANSMUTE_ALIGNMENT_DURING_RAISING',
      'TRANSMUTE_MONSTER_DURING_RAISING',
      'REST'
    ]
  );
});
