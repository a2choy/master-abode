const test = require('node:test');
const assert = require('node:assert/strict');
const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { gain_faith, spend_faith, pay_card_cost } = require('../player-statistics');
const {
  recalculate_dynamic_monster_bonuses,
  clear_dynamic_monster_bonuses
} = require('../phases/monster-bonuses');

function create_mara_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.players.p1.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M003')
  );
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M001')
  );
  game.players.p1.stats.current.speed = 4;
  game.players.p1.stats.current.faith = 2;
  game.players.p2.stats.current.faith = 5;
  return game;
}

test('Mara gains Speed from the absolute Faith difference without stacking recalculations', () => {
  const game = create_mara_game();

  recalculate_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.current.speed, 7);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 3);

  recalculate_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.current.speed, 7);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 3);

  game.players.p2.stats.current.faith = 1;
  recalculate_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.current.speed, 5);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 1);
});

test('successful Faith gains, spends, and costs recalculate Mara immediately', () => {
  const game = create_mara_game();
  recalculate_dynamic_monster_bonuses(game);

  gain_faith(game.players.p1, 2, game);
  assert.equal(game.players.p1.stats.current.speed, 5);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 1);

  assert.equal(spend_faith(game.players.p2, 2, game), true);
  assert.equal(game.players.p1.stats.current.speed, 5);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 1);

  assert.equal(pay_card_cost(game.players.p1, 'faith', 1, game), true);
  assert.equal(game.players.p1.stats.current.speed, 4);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 0);
});

test('clearing Mara bonuses removes only the dynamic Speed', () => {
  const game = create_mara_game();
  recalculate_dynamic_monster_bonuses(game);

  clear_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.current.speed, 4);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 0);

  clear_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.current.speed, 4);
});

test('Mara has no dynamic Speed bonus outside Battle', () => {
  const game = create_mara_game();
  game.current_phase = GAME_PHASES.RAISING;

  recalculate_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.current.speed, 4);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 0);
});
