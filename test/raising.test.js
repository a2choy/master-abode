const test = require('node:test');
const assert = require('node:assert/strict');
const cardDB = require('../cards');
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

  raising.advanceRaisingTurn(state);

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

  assert.equal(raising.transmuteMonster(state, 'p1', second.id), false);
  assert.equal(state.players.p1.xp, 30);
  assert.equal(raising.transmuteMonster(state, 'p1', unused.id), true);
  assert.equal(state.players.p1.monster.id, unused.id);
  assert.equal(state.players.p1.xp, 0);
});
