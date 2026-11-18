const test = require('node:test');
const assert = require('node:assert/strict');
const card_database = require('../cards');
const GAME_RULES = require('../constants');
const { create_game, GAME_PHASES } = require('../game-state');
const { count_alignment, count_unique_alignment } = require('../phases/battle-phase');

function get_card(id) {
  return card_database.techs.find(card => card.id === id);
}

test('counts both Monsters, exposed Abodes and Geomancies, and both players Treasures', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.players.p1.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M001'));
  game.players.p2.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M002'));
  game.players.p1.treasures.push({ ...get_card('T034'), chosen_alignment: 'WATER' });
  game.players.p2.treasures.push({ ...get_card('T034'), chosen_alignment: 'STAR' }, get_card('T033'));
  game.center_abode_slots = [
    { base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: [] },
    { base_alignment: 'WATER', geomancy_on_top: get_card('T059'), covered_geomancies: [get_card('T058')] },
    { base_alignment: 'MOON', geomancy_on_top: get_card('T037'), covered_geomancies: [] },
    null,
    null
  ];

  assert.equal(count_alignment(game, ['WATER']), 3);
  assert.equal(count_alignment(game, ['WATER', 'FIRE', 'WATER']), 4);
  assert.equal(count_alignment(game, ['FOREST', 'STAR']), 2);
  assert.equal(count_alignment(game, ['MOON']), 0);
  assert.equal(count_alignment(game, []), 0);
  assert.equal(count_unique_alignment(game), 4);
});

test('ALL contributes each alignment and World Turtle triples its presence during Battle', () => {
  const game = create_game();
  game.players.p1.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M011'));
  game.players.p2.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M021'));
  game.current_phase = GAME_PHASES.BATTLE;

  assert.equal(count_alignment(game, ['WATER', 'FIRE']), 5);
  assert.equal(count_unique_alignment(game), GAME_RULES.ALIGNMENTS.length);
  game.players.p1.selected_monster.alignment = 'ALL';
  assert.equal(count_alignment(game, GAME_RULES.ALIGNMENTS), 32);
  game.current_phase = GAME_PHASES.RAISING;
  assert.equal(count_alignment(game, ['WATER', 'FIRE']), 4);
});

test('empty fields count zero and Crystal Terrarium requires a selected alignment', () => {
  const game = create_game();
  assert.equal(count_alignment(game, ['FIRE']), 0);
  assert.equal(count_unique_alignment(game), 0);
  game.players.p1.treasures.push(get_card('T034'));
  assert.throws(() => count_alignment(game, ['FIRE']), /chosen alignment/);
  assert.throws(() => count_unique_alignment(game), /chosen alignment/);
});
