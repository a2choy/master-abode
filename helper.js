const GAME_RULES = require('./constants');

let activeRollCapture = null;

const roll_dice = (sides) => {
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

const roll_dice_for_player_with_details = (player, sides, count = 1, applyBonus = true) => {
  const bonus = applyBonus ? player.flags?.nextRollBonus || 0 : 0;
  if (bonus) player.flags.nextRollBonus = 0;
  return Array.from({ length: count }, () => {
    const raw = roll_dice(sides);
    const capturedRoll = activeRollCapture?.rolls[activeRollCapture.rolls.length - 1];
    if (capturedRoll) {
      capturedRoll.playerId = player.id;
      capturedRoll.bonus = bonus;
      capturedRoll.value = raw + bonus;
    }
    return { raw, bonus, value: raw + bonus };
  });
};

const roll_dice_for_player = (player, sides, count = 1, applyBonus = true) => (
  roll_dice_for_player_with_details(player, sides, count, applyBonus)
    .map(roll => roll.value)
);

const shuffle_array = arr => [...arr].sort(() => Math.random() - 0.5);

const create_card_deck = (cardArray, copies = GAME_RULES.DECK_CARD_COPY_LIMIT) => {
  const deck = [];
  cardArray.forEach(card => {
    for (let i = 1; i <= copies; i++) {
      const clone = JSON.parse(JSON.stringify(card));
      clone.instanceId = `${card.id || card.name}_copy${i}_${Math.random().toString(36).substring(2, 7)}`;
      deck.push(clone);
    }
  });
  return shuffle_array(deck);
};

const modifyStat = (target, stat, amount) => { target.stats[stat] += amount; };
const increase_power = (target, amount) => modifyStat(target, 'power', amount);
const decrease_power = (target, amount) => modifyStat(target, 'power', -amount);
const increase_resolve = (target, amount) => modifyStat(target, 'resolve', amount);
const decrease_resolve = (target, amount) => modifyStat(target, 'resolve', -amount);
const increase_speed = (target, amount) => modifyStat(target, 'speed', amount);
const decrease_speed = (target, amount) => modifyStat(target, 'speed', -amount);

const roll_dice_expression = (diceString, player = null) => {
  const parts = diceString.toLowerCase().split('d');
  if (parts.length === 2) {
    const count = parseInt(parts[0]) || 1;
    const sides = parseInt(parts[1]) || 6;
    const rolls = player
      ? roll_dice_for_player_with_details(player, sides, count)
      : Array.from({ length: count }, () => {
        const raw = roll_dice(sides);
        return { raw, bonus: 0, value: raw };
      });
    return {
      expression: `${count}d${sides}`,
      rolls,
      total: rolls.reduce((total, roll) => total + roll.value, 0)
    };
  }
  return { expression: null, rolls: [], total: parseInt(diceString) || 0 };
};

const parse_and_roll_dice = (diceString, player = null) => (
  roll_dice_expression(diceString, player).total
);

module.exports = {
  roll_dice,
  begin_roll_capture,
  finish_roll_capture,
  roll_dice_for_player,
  roll_dice_for_player_with_details,
  roll_dice_expression,
  shuffle_array,
  create_card_deck,
  modifyStat,
  increase_power,
  decrease_power,
  increase_resolve,
  decrease_resolve,
  increase_speed,
  decrease_speed,
  parse_and_roll_dice
};
