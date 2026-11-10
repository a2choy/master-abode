// Dice rolling utilities shared by game systems and tests.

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

const get_roll_bonus = (player, roll_type = 'any') => {
  const bonuses = player.bonuses.roll;
  const applicableBonuses = bonuses.filter(bonus => (
    Number.isFinite(bonus.amount)
    && (bonus.remaining_uses === null || bonus.remaining_uses > 0)
    && ((bonus.applies_to || 'any') === 'any'
      || (bonus.applies_to || 'any') === roll_type)
  ));
  const amount = applicableBonuses.reduce((total, bonus) => total + bonus.amount, 0);
  applicableBonuses.forEach(bonus => {
    if (bonus.remaining_uses !== null) {
      bonus.remaining_uses -= 1;
    }
  });
  player.bonuses.roll = bonuses.filter(bonus => (
    bonus.remaining_uses === null || bonus.remaining_uses > 0
  ));
  return amount;
};

const roll_dice_for_player = (player, sides, count = 1, roll_type = 'any') => Array.from({ length: count }, () => {
  const bonus = get_roll_bonus(player, roll_type);
  const raw = roll_dice(sides);
  return { raw, bonus, value: raw + bonus };
});

const roll_work_dice = (player, sides, count = 2) => {
  const bonus = get_roll_bonus(player, 'work');
  return Array.from({ length: count }, () => {
    const raw = roll_dice(sides);
    return { raw, bonus, value: raw + bonus };
  });
};

module.exports = {
  roll_dice,
  parse_dice_expression, roll_dice_for_player, roll_work_dice
};
