// Dice rolling and replay-capture utilities shared by game systems and tests.

let activeRollCapture = null;

const roll_dice = sides => {
  const index = activeRollCapture?.rolls.length || 0;
  const replayRoll = activeRollCapture?.replay?.rolls[index];
  const isReroll = activeRollCapture?.replay?.rerollIndex === index;
  const raw = replayRoll && !isReroll
    ? replayRoll.raw
    : Math.floor(Math.random() * sides) + 1;
  activeRollCapture?.rolls.push({ index, sides, raw, value: raw, playerId: activeRollCapture.playerId });
  return raw;
};

const begin_roll_capture = (playerId, replay = null) => {
  activeRollCapture = { playerId, replay, rolls: [] };
};

const finish_roll_capture = () => {
  const rolls = activeRollCapture?.rolls || [];
  activeRollCapture = null;
  return rolls;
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

const get_roll_bonus = player => {
  const bonuses = Array.isArray(player.rollBonuses) ? player.rollBonuses : [];
  const applicableBonuses = bonuses.filter(bonus => (
    Number.isFinite(bonus.amount) && bonus.remainingUses > 0
  ));
  const amount = applicableBonuses.reduce((total, bonus) => total + bonus.amount, 0);
  applicableBonuses.forEach(bonus => { bonus.remainingUses -= 1; });
  player.rollBonuses = bonuses.filter(bonus => bonus.remainingUses > 0);
  return amount;
};

const capture_player_roll = (player, raw, bonus) => {
  const capturedRoll = activeRollCapture?.rolls[activeRollCapture.rolls.length - 1];
  if (capturedRoll) {
    capturedRoll.playerId = player.id;
    capturedRoll.bonus = bonus;
    capturedRoll.value = raw + bonus;
  }
};

const roll_dice_for_player = (player, sides, count = 1) => Array.from({ length: count }, () => {
  const bonus = get_roll_bonus(player);
  const raw = roll_dice(sides);
  capture_player_roll(player, raw, bonus);
  return { raw, bonus, value: raw + bonus };
});

const roll_work_dice = (player, sides, count = 2) => {
  const bonus = get_roll_bonus(player);
  return Array.from({ length: count }, () => {
    const raw = roll_dice(sides);
    capture_player_roll(player, raw, bonus);
    return { raw, bonus, value: raw + bonus };
  });
};

module.exports = {
  roll_dice, begin_roll_capture, finish_roll_capture,
  parse_dice_expression, roll_dice_for_player, roll_work_dice
};
