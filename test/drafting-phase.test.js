const test = require('node:test');
const assert = require('node:assert/strict');

const { create_game, GAME_PHASES } = require('../game-state');
const { drafting_phase, handle_drafting_action } = require('../phases/drafting-phase');

test('DRAFTING can select cards from the draft pool into the monster heart', () => {
  const game = create_game();
  const player = game.players.p1;

  player.draft_pool_cards = [
    { id: 'a', name: 'Alpha' },
    { id: 'b', name: 'Beta' },
    { id: 'c', name: 'Gamma' },
    { id: 'd', name: 'Delta' },
    { id: 'e', name: 'Epsilon' },
    { id: 'f', name: 'Zeta' },
    { id: 'g', name: 'Eta' },
    { id: 'h', name: 'Theta' }
  ];

  game.current_phase = GAME_PHASES.DRAFTING;
  drafting_phase(game);

  const result = handle_drafting_action(game, 'p1', 'SELECT_HEART_CARDS', {
    selected_indices: [0, 1, 2, 3, 4, 5, 6, 7]
  });

  assert.equal(result.success, true);
  assert.deepEqual(player.monster_heart_cards.map(card => card.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  assert.deepEqual(player.draft_pool_cards.map(card => card.id), []);
  assert.equal(game.current_phase, GAME_PHASES.DRAFTING);
});

test('DRAFTING accepts the App.jsx lock-in payload with heart and sideboard arrays', () => {
  const game = create_game();
  const player = game.players.p1;

  player.draft_pool_cards = [
    { id: 'a', name: 'Alpha' },
    { id: 'b', name: 'Beta' },
    { id: 'c', name: 'Gamma' },
    { id: 'd', name: 'Delta' },
    { id: 'e', name: 'Epsilon' },
    { id: 'f', name: 'Zeta' },
    { id: 'g', name: 'Eta' },
    { id: 'h', name: 'Theta' },
    { id: 'i', name: 'Iota' },
    { id: 'j', name: 'Kappa' }
  ];

  game.current_phase = GAME_PHASES.DRAFTING;

  const result = handle_drafting_action(game, 'p1', 'SUBMIT_DECK', {
    heart: player.draft_pool_cards.slice(0, 8),
    sideboard: player.draft_pool_cards.slice(8)
  });

  assert.equal(result.success, true);
  assert.deepEqual(player.monster_heart_cards.map(card => card.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  assert.deepEqual(player.sideboard_cards.map(card => card.id), ['i', 'j']);
  assert.deepEqual(player.draft_pool_cards, []);
  assert.equal(player.is_ready, true);
});

test('DRAFTING rejects submissions that do not meet the minimum monster heart size', () => {
  const game = create_game();
  const player = game.players.p1;

  player.draft_pool_cards = [{ id: 'a', name: 'Alpha' }];
  player.monster_heart_cards = [];
  game.current_phase = GAME_PHASES.DRAFTING;

  const result = handle_drafting_action(game, 'p1', 'SUBMIT_DECK', {
    selected_indices: [0]
  });

  assert.equal(result.success, false);
  assert.equal(result.error_code, 'INVALID_DECK_SIZE');
});
