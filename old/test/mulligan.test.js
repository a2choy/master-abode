const test = require('node:test');
const assert = require('node:assert/strict');
const {
  get_mulligan_rolls,
  get_mulligan_eligible_player,
  create_mulligan_interaction,
  is_valid_mulligan_roll
} = require('../mulligan');

const player = inventory => ({ inventory });

const makeState = () => ({
  players: {
    p1: player([]),
    p2: player([])
  }
});

const rolls = [
  { index: 0, sides: 20, raw: 7, value: 7, bonus: 0, playerId: 'p1' },
  { index: 1, sides: 6, raw: 3, value: 5, bonus: 2, playerId: 'p2' }
];

test('Mulligan only exposes dice rolled by the Cube owner', () => {
  assert.deepEqual(get_mulligan_rolls(rolls, 'p2'), [{
    index: 1,
    sides: 6,
    value: 5,
    bonus: 2,
    playerId: 'p2'
  }]);
});

test('Mulligan eligibility requires a Cube and an owned die', () => {
  const state = makeState();
  state.players.p1.inventory = [{ id: 'I014' }];

  assert.equal(get_mulligan_eligible_player(state, rolls), 'p1');
  assert.equal(get_mulligan_eligible_player(state, rolls, ['p1']), null);

  state.players.p1.inventory = [];
  state.players.p2.inventory = [{ id: 'I014' }];
  assert.equal(get_mulligan_eligible_player(state, rolls), 'p2');
});

test('Mulligan interaction contains only public reroll choices', () => {
  assert.deepEqual(create_mulligan_interaction('p1', rolls), {
    type: 'MULLIGAN_ROLL',
    playerId: 'p1',
    rolls: [{
      index: 0,
      sides: 20,
      value: 7,
      bonus: 0,
      playerId: 'p1'
    }]
  });
});

test('Mulligan validates keep and selected roll indices', () => {
  const interaction = create_mulligan_interaction('p1', rolls);

  assert.equal(is_valid_mulligan_roll(interaction, null), true);
  assert.equal(is_valid_mulligan_roll(interaction, 0), true);
  assert.equal(is_valid_mulligan_roll(interaction, 1), false);
  assert.equal(is_valid_mulligan_roll(interaction, '0'), false);
});
