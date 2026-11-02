const test = require('node:test');
const assert = require('node:assert/strict');
const cardDB = require('../cards');
const GAME_RULES = require('../constants');
const random = require('../random');
const raising = require('../raising');

const clone = value => JSON.parse(JSON.stringify(value));

const makePlayer = id => ({
  id,
  flags: { extraRaisingTurns: 0 },
  inventory: [],
  stats: { vitality: 10, maxVitality: 10, power: 3, resolve: 3, speed: 1, mana: 1, faith: 1 },
  monster: null,
  xp: 30,
  gold: 20,
  draftPool: [],
  pendingWork: null
});

const withFixedWorkRolls = callback => {
  const originalRoll = random.roll_dice;
  const originalRollForPlayer = random.roll_dice_for_player;
  const originalRollWorkDice = random.roll_work_dice;
  random.roll_dice = () => 4;
  random.roll_dice_for_player = () => [{ raw: 1, bonus: 0, value: 1 }];
  random.roll_work_dice = () => [
    { raw: 3, bonus: 0, value: 3 },
    { raw: 4, bonus: 0, value: 4 }
  ];
  try {
    callback();
  } finally {
    random.roll_dice = originalRoll;
    random.roll_dice_for_player = originalRollForPlayer;
    random.roll_work_dice = originalRollWorkDice;
  }
};

const makeWorkState = () => ({
  phase: 'RAISING',
  combatLog: [],
  players: { p1: makePlayer('p1'), p2: makePlayer('p2') }
});

test('season changes refresh the Market and recycle its discard when needed', () => {
  const state = {
    phase: 'RAISING',
    activePlayer: 'p2',
    currentSeason: 1,
    currentRound: 4,
    river: [],
    riverDeck: [],
    riverDiscard: [],
    itemMarket: [{ id: 'old-1' }, { id: 'old-2' }],
    itemDeck: [{ id: 'fresh-1' }, { id: 'fresh-2' }],
    itemDiscard: [{ id: 'discarded-1' }],
    combatLog: [],
    players: { p1: makePlayer('p1'), p2: makePlayer('p2') }
  };

  raising.advance_raising_turn(state);

  assert.equal(state.currentSeason, 2);
  assert.equal(state.currentRound, 1);
  assert.equal(state.itemMarket.length, 5);
  assert.equal(state.itemDeck.length, 0);
  assert.equal(state.itemDiscard.length, 0);
  assert.ok(state.itemMarket.some(item => item.id === 'fresh-1'));
  assert.ok(state.itemMarket.some(item => item.id === 'fresh-2'));
  assert.ok(state.itemMarket.some(item => item.id === 'old-1'));
  assert.ok(state.itemMarket.some(item => item.id === 'old-2'));
});

test('Lucky Cat and Votive Figure apply their bonus once for each Work die', () => {
  const luckyCatState = makeWorkState();
  const luckyCatPlayer = luckyCatState.players.p1;
  luckyCatPlayer.stats.vitality -= 2;
  luckyCatPlayer.inventory.push(clone(cardDB.items.find(item => item.id === 'I011')));

  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(luckyCatState, 'p1'), true);
    const reward = luckyCatPlayer.pendingWork.totalReward;
    assert.equal(raising.distribute_work(luckyCatState, 'p1', 1, reward - 1), true);
  });
  assert.equal(luckyCatPlayer.gold, 20 + 1 + 4);

  const votiveFigureState = makeWorkState();
  const votiveFigurePlayer = votiveFigureState.players.p1;
  votiveFigurePlayer.stats.vitality -= 2;
  votiveFigurePlayer.inventory.push(clone(cardDB.items.find(item => item.id === 'I010')));

  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(votiveFigureState, 'p1'), true);
    const reward = votiveFigurePlayer.pendingWork.totalReward;
    assert.equal(raising.distribute_work(votiveFigureState, 'p1', reward - 1, 1), true);
  });
  assert.equal(votiveFigurePlayer.xp, 30 + 1 + 4);
});

test('full Vitality applies the near-max Work bonus once for each of the two dice', () => {
  const fullHealthState = makeWorkState();
  const fullHealthPlayer = fullHealthState.players.p1;

  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(fullHealthState, 'p1'), true);
    assert.equal(fullHealthPlayer.pendingWork.hpBonus, 2);
    assert.equal(fullHealthPlayer.pendingWork.totalReward, 3 + 4 + 2 * 2);
  });

  const belowThresholdState = makeWorkState();
  const belowThresholdPlayer = belowThresholdState.players.p1;
  belowThresholdPlayer.stats.vitality -= 2;
  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(belowThresholdState, 'p1'), true);
    assert.equal(belowThresholdPlayer.pendingWork.hpBonus, 0);
    assert.equal(belowThresholdPlayer.pendingWork.totalReward, 3 + 4);
  });
});

test('Diamond Pickaxe sets Work fatigue to 1 instead of the rolled value', () => {
  const withPickaxe = makeWorkState();
  withPickaxe.players.p1.inventory.push(clone(cardDB.items.find(item => item.id === 'I008')));
  const withoutPickaxe = makeWorkState();

  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(withPickaxe, 'p1'), true);
    assert.equal(raising.perform_work(withoutPickaxe, 'p1'), true);
  });
  assert.equal(withPickaxe.players.p1.pendingWork.fatigue, 1);
  assert.equal(withoutPickaxe.players.p1.pendingWork.fatigue, 4);
});

test('Fragrance heals and grants XP per copy at a season transition', () => {
  const player = makePlayer('p1');
  player.stats.maxVitality = 20;
  player.stats.vitality = 2;
  player.inventory.push(
    clone(cardDB.items.find(item => item.id === 'I015')),
    clone(cardDB.items.find(item => item.id === 'I015')),
    clone(cardDB.items.find(item => item.id === 'I010'))
  );
  const state = {
    phase: 'RAISING',
    activePlayer: 'p2',
    currentSeason: 1,
    currentRound: 4,
    river: [],
    riverDeck: [],
    riverDiscard: [],
    itemMarket: [],
    itemDeck: [],
    itemDiscard: [],
    combatLog: [],
    players: { p1: player, p2: makePlayer('p2') }
  };

  raising.advance_raising_turn(state);

  assert.equal(state.currentSeason, 2);
  assert.equal(player.stats.vitality, 18);
  assert.equal(player.xp, 30 + 16 + 2);
});

test('monster transmutation rejects a monster already selected by either player', () => {
  const first = clone(cardDB.monsters[0]);
  const second = clone(cardDB.monsters[1]);
  const unused = clone(cardDB.monsters[2]);
  const state = {
    players: {
      p1: makePlayer('p1'),
      p2: makePlayer('p2')
    },
    combatLog: []
  };
  state.players.p1.monster = first;
  state.players.p1.stats = clone(first.stats);
  state.players.p2.monster = second;
  state.players.p2.stats = clone(second.stats);

  assert.equal(raising.transmute_monster(state, 'p1', second.id), false);
  assert.equal(state.players.p1.xp, 30);
  assert.equal(raising.transmute_monster(state, 'p1', unused.id), true);
  assert.equal(state.players.p1.monster.id, unused.id);
  assert.equal(state.players.p1.xp, 0);
});
