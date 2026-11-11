// Dice rolling utilities shared by game systems and tests.

const GAME_RULES = require('./constants');
const { consume_bonus_details } = require('./player-statistics');

const roll_dice = sides => {
  return Math.floor(Math.random() * sides) + 1;
};

const parse_dice_expression = diceString => {
  if (typeof diceString === 'number' && Number.isFinite(diceString)) {
    return { count: 0, sides: 0, fixedValue: diceString, expression: null };
  }
  if (typeof diceString !== 'string') {
    return { count: 0, sides: 0, fixedValue: 0, expression: null };
  }
  const value = diceString.trim();
  const match = value.match(/^(\d+)d(\d+)$/i);
  if (match) {
    return {
      count: Number(match[1]),
      sides: Number(match[2]),
      fixedValue: null,
      expression: `${Number(match[1])}d${Number(match[2])}`
    };
  }
  if (/^\d+$/.test(value)) {
    return { count: 0, sides: 0, fixedValue: Number(value), expression: null };
  }
  throw new Error(`Invalid dice expression: ${diceString}`);
};

const roll_dice_for_player = (player, sides, count = 1) => Array.from({ length: count }, () => {
  const { bonus_amount } = consume_bonus_details(player, 'roll');
  const raw = roll_dice(sides);
  return { raw, bonus: bonus_amount, value: raw + bonus_amount };
});

const roll_work_dice = (player, sides, count = 2) => {
  const vitality_gap = player.stats.current.maximum_vitality - player.stats.current.vitality;
  const bonus = vitality_gap < GAME_RULES.WORK_D12_NEAR_MAX_VITALITY_THRESHOLD
    ? GAME_RULES.WORK_D12_NEAR_MAX_VITALITY_BONUS
    : 0;

  return Array.from({ length: count }, () => {
    const raw = roll_dice(sides);
    return { raw, bonus, value: raw + bonus };
  });
};

module.exports = {
  roll_dice,
  parse_dice_expression, roll_dice_for_player, roll_work_dice
};
