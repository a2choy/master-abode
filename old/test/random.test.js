const test = require('node:test');
const assert = require('node:assert/strict');
const random = require('../random');

const makePlayer = () => ({
  id: 'p1',
  rollBonuses: [{ id: 'test-bonus', amount: 3, remainingUses: 1 }]
});

test('parse_dice_expression parses dice and fixed values without rolling', () => {
  assert.deepEqual(random.parse_dice_expression('2d6'), {
    count: 2,
    sides: 6,
    fixedValue: null,
    expression: '2d6'
  });
  assert.deepEqual(random.parse_dice_expression('5'), {
    count: 0,
    sides: 0,
    fixedValue: 5,
    expression: null
  });
});

test('roll_dice_for_player consumes one bonus use per die', () => {
  const player = makePlayer();
  random.begin_roll_capture('p1', { rolls: [{ raw: 2 }, { raw: 4 }] });
  const rolls = random.roll_dice_for_player(player, 6, 2);
  random.finish_roll_capture();

  assert.deepEqual(rolls.map(roll => roll.value), [5, 4]);
  assert.deepEqual(player.rollBonuses, []);
});

test('roll_work_dice applies one bonus use to both Work dice', () => {
  const player = makePlayer();
  random.begin_roll_capture('p1', { rolls: [{ raw: 2 }, { raw: 4 }] });
  const rolls = random.roll_work_dice(player, 6);
  random.finish_roll_capture();

  assert.deepEqual(rolls.map(roll => roll.value), [5, 7]);
  assert.deepEqual(player.rollBonuses, []);
});
