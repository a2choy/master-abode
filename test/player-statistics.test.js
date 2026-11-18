const test = require('node:test');
const assert = require('node:assert/strict');
const { create_game } = require('../game-state');
const { get_stat_gap } = require('../player-statistics');
const statistics = require('../player-statistics');

test('stat change helpers floor values at zero and preserve unaffordable spend failures', () => {
  const player = create_game().players.p1;
  for (const [stat, increase, decrease] of [
    ['power', statistics.increase_power, statistics.decrease_power],
    ['resolve', statistics.increase_resolve, statistics.decrease_resolve],
    ['speed', statistics.increase_speed, statistics.decrease_speed],
    ['maximum_vitality', statistics.increase_maximum_vitality, statistics.decrease_maximum_vitality]
  ]) {
    player.stats.current[stat] = 2;
    decrease(player, 5);
    assert.equal(player.stats.current[stat], 0, stat);
    decrease(player, 1);
    assert.equal(player.stats.current[stat], 0, stat);
    increase(player, 3);
    assert.equal(player.stats.current[stat], 3, stat);
    increase(player, -5);
    assert.equal(player.stats.current[stat], 0, stat);
  }
  for (const [stat, gain, spend] of [
    ['mana', statistics.gain_mana, statistics.spend_mana],
    ['faith', statistics.gain_faith, statistics.spend_faith]
  ]) {
    player.stats.current[stat] = 2;
    assert.equal(spend(player, 3), false, stat);
    assert.equal(player.stats.current[stat], 2, stat);
    assert.equal(spend(player, 2), true, stat);
    assert.equal(player.stats.current[stat], 0, stat);
    assert.equal(spend(player, 1), false, stat);
    assert.equal(player.stats.current[stat], 0, stat);
    gain(player, 2);
    gain(player, -3);
    assert.equal(player.stats.current[stat], 0, stat);
  }
  player.stats.current.vitality = 1;
  statistics.decrease_vitality(player, 3);
  assert.equal(player.stats.current.vitality, -2);
});

test('stat gap is the absolute difference between current player stats', () => {
  const game = create_game();
  game.players.p1.stats.current.mana = 10;
  game.players.p2.stats.current.mana = 4;
  assert.equal(get_stat_gap(game, 'mana'), 6);
  game.players.p1.stats.current.mana = 4;
  game.players.p2.stats.current.mana = 10;
  assert.equal(get_stat_gap(game, 'mana'), 6);
  game.players.p1.stats.current.mana = 10;
  assert.equal(get_stat_gap(game, 'mana'), 0);
  game.players.p1.stats.current.vitality = -3;
  game.players.p2.stats.current.vitality = 2;
  assert.equal(get_stat_gap(game, 'vitality'), 5);
});

test('stat gap rejects an unknown stat', () => {
  assert.throws(() => get_stat_gap(create_game(), 'unknown'), /Unknown player stat/);
});

test('stat bonus arrays cover current stats without sharing entries across stats or players', () => {
  const game = create_game();
  const p1 = game.players.p1;
  const p2 = game.players.p2;
  assert.deepEqual(Object.keys(p1.bonuses.stats), Object.keys(p1.stats.current));
  for (const bonuses of Object.values(p1.bonuses.stats)) assert.deepEqual(bonuses, []);

  p1.bonuses.stats.power.push({ id: 'test', amount: 1, remaining_uses: 1 });
  assert.deepEqual(p1.bonuses.stats.resolve, []);
  assert.deepEqual(p2.bonuses.stats.power, []);
});
