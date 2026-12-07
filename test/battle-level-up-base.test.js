const test = require('node:test');
const assert = require('node:assert/strict');

const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { level_up } = require('../player-statistics');
const { level_up_raising } = require('../phases/raising-phase');
const {
  request_monster_stat_choices,
  resolve_battle_choice
} = require('../phases/battle-phase-helper');
const { handle_deck_building_action } = require('../phases/deck-building-phase');

function create_player_game(phase) {
  const game = create_game();
  game.current_phase = phase;
  const player = game.players.p1;
  player.selected_monster = structuredClone(card_database.monsters[0]);
  player.stats.current = structuredClone(player.selected_monster.stats);
  player.stats.battle_base = structuredClone(player.stats.current);
  return { game, player };
}

test('Battle level-ups do not change battle_base', () => {
  const { game, player } = create_player_game(GAME_PHASES.BATTLE);
  const battle_base = structuredClone(player.stats.battle_base);

  level_up(game, 'p1', 'power');

  assert.equal(player.stats.current.power, 6);
  assert.equal(player.stats.raising.power, 1);
  assert.deepEqual(player.stats.battle_base, battle_base);
});

test('Battle Maximum Vitality level-ups do not change battle_base Vitality', () => {
  const { game, player } = create_player_game(GAME_PHASES.BATTLE);
  const battle_base = structuredClone(player.stats.battle_base);

  level_up(game, 'p1', 'maximum_vitality');

  assert.equal(player.stats.current.maximum_vitality, 19);
  assert.equal(player.stats.current.vitality, 19);
  assert.deepEqual(player.stats.battle_base, battle_base);
});

test('Deck Building level-ups update battle_base', () => {
  const { game, player } = create_player_game(GAME_PHASES.DECK_BUILDING);

  level_up(game, 'p1', 'power');

  assert.equal(player.stats.current.power, 6);
  assert.equal(player.stats.battle_base.power, 6);
  assert.equal(player.stats.raising.power, 1);
});

test('XP level-up allocation is atomic and spends only submitted points', () => {
  const { game, player } = create_player_game(GAME_PHASES.RAISING);
  player.experience_points = 155;

  const result = level_up_raising(game, 'p1', {
    allocations: { power: 2, resolve: 1 }
  });

  assert.equal(result.success, true);
  assert.equal(result.level_ups, 3);
  assert.equal(player.experience_points, 125);
  assert.equal(player.stats.current.power, 7);
  assert.equal(player.stats.current.resolve, 6);
  assert.equal(player.stats.raising.power, 2);
  assert.equal(player.stats.raising.resolve, 1);
});

test('XP level-up rejects over-allocation and negative staged values without mutation', () => {
  const { game, player } = create_player_game(GAME_PHASES.RAISING);
  player.experience_points = 20;
  const before = structuredClone(player.stats);

  const too_many = level_up_raising(game, 'p1', {
    allocations: { power: 2, resolve: 1 }
  });
  const negative = level_up_raising(game, 'p1', {
    allocations: { power: -1, resolve: 2 }
  });

  assert.equal(too_many.success, false);
  assert.equal(negative.success, false);
  assert.deepEqual(player.stats, before);
  assert.equal(player.experience_points, 20);
});

test('Battle batch Level Ups require the exact number of points', () => {
  const { game, player } = create_player_game(GAME_PHASES.BATTLE);
  request_monster_stat_choices(game, 'p1', 2, null);

  const incomplete = resolve_battle_choice(game, 'p1', {
    allocations: { power: 1 }
  });

  assert.equal(incomplete.success, false);
  assert.equal(player.stats.current.power, 5);
  assert.ok(game.pending_interaction);

  const complete = resolve_battle_choice(game, 'p1', {
    allocations: { power: 1, resolve: 1 }
  });

  assert.equal(complete.success, true);
  assert.equal(player.stats.current.power, 6);
  assert.equal(player.stats.current.resolve, 6);
});

test('Battle batch Level Ups reject negative allocations', () => {
  const { game, player } = create_player_game(GAME_PHASES.BATTLE);
  request_monster_stat_choices(game, 'p1', 2, null);
  const before = structuredClone(player.stats);

  const result = resolve_battle_choice(game, 'p1', {
    allocations: { power: -2, resolve: 4 }
  });

  assert.equal(result.success, false);
  assert.deepEqual(player.stats, before);
});

test('Inter-battle bonus Level Up accepts exactly one staged point', () => {
  const { game, player } = create_player_game(GAME_PHASES.DECK_BUILDING);
  game.deck_building_mode = 'INTER_BATTLE';
  game.bonus_draft_player_id = 'p1';
  game.bonus_draft_completed = true;

  const too_many = handle_deck_building_action(game, 'p1', 'LEVEL_UP', {
    allocations: { power: 1, resolve: 1 }
  });
  const valid = handle_deck_building_action(game, 'p1', 'LEVEL_UP', {
    allocations: { speed: 1 }
  });

  assert.equal(too_many.success, false);
  assert.equal(valid.success, true);
  assert.equal(player.stats.current.speed, 1);
  assert.equal(player.inter_battle_level_up_completed, true);
});

test('Level Down allocations cannot reduce a stat below zero', () => {
  const { game, player } = create_player_game(GAME_PHASES.RAISING);
  player.stats.current.speed = 0;
  player.stats.raising.speed = 0;
  const before = structuredClone(player.stats);
  const { apply_level_down_allocations } = require('../player-statistics');

  const result = apply_level_down_allocations(game, 'p1', { speed: 1 });

  assert.equal(result.success, false);
  assert.deepEqual(player.stats, before);
});
