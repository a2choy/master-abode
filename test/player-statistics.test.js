const test = require('node:test');
const assert = require('node:assert/strict');
const card_database = require('../cards');
const { create_game } = require('../game-state');
const { get_stat_gap } = require('../player-statistics');
const statistics = require('../player-statistics');

test('healing cannot reduce Vitality, including when a negative bonus exceeds the heal', () => {
  for (const monster_id of ['M001', 'M002']) {
    const player = create_game().players.p1;
    player.selected_monster = card_database.monsters.find(monster => monster.id === monster_id);
    player.stats.current.vitality = 10;
    player.stats.current.maximum_vitality = 16;
    player.bonuses.heal.push({ id: 'penalty', amount: -6, remaining_uses: 1 });
    const result = statistics.battle_heal(player, 4);
    assert.equal(result.total_requested_heal, -2);
    assert.equal(result.total_healed, 0);
    assert.equal(player.stats.current.vitality, 10);
    assert.deepEqual(player.bonuses.heal, []);
  }
});

test('healing preserves existing overheal and Banyan can heal above maximum', () => {
  const player = create_game().players.p1;
  player.selected_monster = card_database.monsters.find(monster => monster.id === 'M001');
  player.stats.current.maximum_vitality = 16;
  player.stats.current.vitality = 18;
  assert.equal(statistics.battle_heal(player, 4).total_healed, 0);
  assert.equal(player.stats.current.vitality, 18);

  player.stats.current.vitality = 14;
  assert.equal(statistics.battle_heal(player, 4).total_healed, 2);
  assert.equal(player.stats.current.vitality, 16);

  player.selected_monster = card_database.monsters.find(monster => monster.id === 'M002');
  player.stats.current.vitality = 18;
  assert.equal(statistics.battle_heal(player, 4).total_healed, 4);
  assert.equal(player.stats.current.vitality, 22);
  player.stats.current.vitality = 14;
  assert.equal(statistics.raising_heal(player, 4).total_healed, 2);
  assert.equal(player.stats.current.vitality, 16);
});

test('leveling Maximum Vitality also increases current and Battle base Vitality', () => {
  for (const phase of ['RAISING', 'DECK_BUILDING', 'BATTLE']) {
    const game = create_game();
    game.current_phase = phase;
    const player = game.players.p1;
    player.selected_monster = structuredClone(card_database.monsters[0]);
    player.stats.current.maximum_vitality = 18;
    player.stats.current.vitality = 14;
    player.stats.battle_base.maximum_vitality = 18;
    player.stats.battle_base.vitality = 14;

    statistics.level_up(game, 'p1', 'maximum_vitality');

    assert.equal(player.stats.current.maximum_vitality, 19);
    assert.equal(player.stats.current.vitality, 15);
    assert.equal(player.stats.raising.maximum_vitality, 1);
    if (phase === 'RAISING') {
      assert.equal(player.stats.battle_base.vitality, 14);
    } else {
      assert.equal(player.stats.battle_base.maximum_vitality, 19);
      assert.equal(player.stats.battle_base.vitality, 15);
    }
  }
});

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
