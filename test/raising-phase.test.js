const test = require('node:test');
const assert = require('node:assert/strict');

const { create_game, GAME_PHASES } = require('../game-state');
const { handle_raising_action } = require('../phases/raising-phase');

function setup_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.RAISING;
  game.active_player_id = 'p1';
  game.players.p1.stats.current.vitality = 5;
  game.players.p1.has_taken_main_raising_action = false;
  game.players.p1.draft_pool_cards = [];
  game.river_cards = [
    { id: 'tech-1', name: 'Test Tech 1' },
    { id: 'tech-2', name: 'Test Tech 2' }
  ];
  return game;
}

test('DRAFT_RIVER moves the selected river card into the player draft pool', () => {
  const game = setup_game();

  const result = handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 });

  assert.equal(result.success, true);
  assert.equal(game.players.p1.has_taken_main_raising_action, true);
  assert.deepEqual(game.players.p1.draft_pool_cards.map(card => card.id), ['tech-1']);
  assert.deepEqual(game.river_cards.map(card => card.id), ['tech-2']);
});

test('DRAFT_RIVER logs the drafted card with the player name', () => {
  const game = setup_game();
  game.players.p1.name = 'Alice';

  handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 });

  assert.equal(game.combat_log.at(-1).action, 'DRAFT_RIVER');
  assert.equal(game.combat_log.at(-1).text, 'Player Alice drafted Test Tech 1.');
});

test('DRAFT_RIVER refuses to run when vitality is 0', () => {
  const game = setup_game();
  game.players.p1.stats.current.vitality = 0;

  const result = handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 });

  assert.equal(result.success, false);
  assert.equal(result.error_code, 'ZERO_VITALITY');
});

test('DRAFT_DISCARD asks for a 1-card selection from the river discard pile', () => {
  const game = setup_game();
  game.river_discard_pile = [
    { id: 'discard-1', name: 'Discard Tech 1' },
    { id: 'discard-2', name: 'Discard Tech 2' }
  ];

  const result = handle_raising_action(game, 'p1', 'DRAFT_DISCARD');

  assert.equal(result.success, true);
  assert.equal(game.pending_interaction.type, 'DRAFT_DISCARD');
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.equal(game.pending_interaction.selection.min_count, 1);
  assert.equal(game.pending_interaction.selection.max_count, 1);
  assert.deepEqual(
    game.pending_interaction.selection.cards.map(card => card.id),
    ['discard-1', 'discard-2']
  );
});

test('DRAFT_DISCARD resolves the selected discard into the player draft pool', () => {
  const game = setup_game();
  game.river_discard_pile = [
    { id: 'discard-1', name: 'Discard Tech 1' },
    { id: 'discard-2', name: 'Discard Tech 2' }
  ];

  const result = handle_raising_action(game, 'p1', 'DRAFT_DISCARD', { selected_indices: [1] });

  assert.equal(result.success, true);
  assert.deepEqual(game.players.p1.draft_pool_cards.map(card => card.id), ['discard-2']);
  assert.deepEqual(game.river_discard_pile.map(card => card.id), ['discard-1']);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.has_taken_main_raising_action, true);
});

test('TRANSMUTE_ALIGNMENT_DURING_RAISING logs the alignment change', () => {
  const game = setup_game();
  game.players.p1.name = 'Alice';
  game.players.p1.selected_monster = { name: 'Sleyeme', alignment: 'WATER' };
  game.players.p1.experience_points = 15;

  const result = handle_raising_action(game, 'p1', 'TRANSMUTE_ALIGNMENT_DURING_RAISING', { alignment: 'FIRE' });

  assert.equal(result.success, true);
  assert.equal(game.combat_log.at(-1).action, 'TRANSMUTE_ALIGNMENT_DURING_RAISING');
  assert.equal(game.combat_log.at(-1).text, "Player Alice changed Sleyeme's alignment to FIRE.");
});

test('TRANSMUTE_MONSTER_DURING_RAISING logs the monster transmute', () => {
  const game = setup_game();
  game.players.p1.name = 'Alice';
  game.players.p1.selected_monster = { name: 'Sleyeme', alignment: 'WATER' };
  game.players.p1.experience_points = 20;

  const result = handle_raising_action(game, 'p1', 'TRANSMUTE_MONSTER_DURING_RAISING', { monsterId: 'M002' });

  assert.equal(result.success, true);
  assert.equal(game.combat_log.at(-1).action, 'TRANSMUTE_MONSTER_DURING_RAISING');
  assert.equal(game.combat_log.at(-1).text, 'Player Alice transmuted their monster to Banyan.');
});
