// Dice rolling utilities shared by game systems and tests.

const GAME_RULES = require('./constants');
const { consume_bonus_details } = require('./player-statistics');
const { log_action } = require('./log-and-replay');

let roll_session = null;
let active_game = null;

function set_active_random_game(game) {
  if (active_game && game) throw new Error('A random game context is already active.');
  active_game = game;
}

function seeded_random(game) {
  if (!Number.isInteger(game?.rng_state) || game.rng_state < 0) {
    throw new Error('Game RNG state is invalid.');
  }
  let state = game.rng_state;
  state = (state + 0x6D2B79F5) >>> 0;
  game.rng_state = state;
  let value = state;
  value = Math.imul(value ^ value >>> 15, value | 1);
  value ^= value + Math.imul(value ^ value >>> 7, value | 61);
  return ((value ^ value >>> 14) >>> 0) / 4294967296;
}

class MulliganPrompt extends Error {
  constructor(player_id, sides, raw, bonus) {
    super('A Mulligan Cube decision is required.');
    this.player_id = player_id;
    this.roll = { sides, raw, bonus, value: raw + bonus };
  }
}

function begin_roll_session(game, random_values, choices) {
  if (roll_session) throw new Error('A roll session is already active.');
  roll_session = { game, random_values, choices, random_index: 0, choice_index: 0 };
  return roll_session;
}

function end_roll_session() {
  if (!roll_session) throw new Error('No roll session is active.');
  roll_session = null;
}

function random_value() {
  if (!roll_session) {
    return active_game ? seeded_random(active_game) : Math.random();
  }
  const index = roll_session.random_index++;
  if (index === roll_session.random_values.length) {
    roll_session.random_values.push(
      roll_session.game
        ? seeded_random(roll_session.game)
        : active_game ? seeded_random(active_game) : Math.random()
    );
  }
  return roll_session.random_values[index];
}

const roll_dice = sides => {
  return Math.floor(random_value() * sides) + 1;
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

const roll_dice_for_player = (player, sides, count = 1, display_bonus = 0) => {
  if (count === 0) return [];
  const roll_group = { roll: player.bonuses.roll.filter(bonus => bonus.scope === 'ROLL') };
  const die_group = { roll: player.bonuses.roll.filter(bonus => bonus.scope !== 'ROLL') };
  const roll_bonus = consume_bonus_details(player, 'roll', roll_group);
  const rolls = Array.from({ length: count }, () => {
    const die_bonus = consume_bonus_details(player, 'roll', die_group);
    const bonus = roll_bonus.bonus_amount + die_bonus.bonus_amount;
    const bonus_sources = [...roll_bonus.bonus_sources, ...die_bonus.bonus_sources];
    let raw = roll_dice(sides);
    if (roll_session) {
      let cube_index = player.inventory_items.findIndex(item => item.effect_type === 'REROLL_DICE');
      while (cube_index !== -1) {
        const index = roll_session.choice_index++;
        if (index === roll_session.choices.length) {
          throw new MulliganPrompt(player.player_id, sides, raw, bonus + display_bonus);
        }
        const choice = roll_session.choices[index];
        if (choice === 'NO') break;
        if (choice !== 'YES') throw new Error('Invalid recorded Mulligan Cube choice.');
        const [item] = player.inventory_items.splice(cube_index, 1);
        roll_session.game.item_discard_pile.push(item);
        const previous_raw = raw;
        raw = roll_dice(sides);
        log_action(roll_session.game, player, 'MULLIGAN_CUBE', {}, {
          sides, previous_raw, raw, bonus: bonus + display_bonus
        });
        cube_index = player.inventory_items.findIndex(candidate => candidate.effect_type === 'REROLL_DICE');
      }
    }
    return { raw, bonus, value: raw + bonus,
      ...(bonus_sources.length > 0 ? { bonus_sources } : {}) };
  });
  player.bonuses.roll = player.bonuses.roll.filter(bonus => (
    bonus.remaining_uses === null || bonus.remaining_uses > 0
  ));
  return rolls;
};

const roll_work_dice = (player, sides, count = 2) => {
  const vitality_gap = player.stats.current.maximum_vitality - player.stats.current.vitality;
  const rule_bonus = vitality_gap < GAME_RULES.WORK_D12_NEAR_MAX_VITALITY_THRESHOLD
    ? GAME_RULES.WORK_D12_NEAR_MAX_VITALITY_BONUS
    : 0;

  return roll_dice_for_player(player, sides, count, rule_bonus).map(roll => ({
    ...roll, rule_bonus, bonus: roll.bonus + rule_bonus, value: roll.value + rule_bonus
  }));
};

module.exports = {
  roll_dice,
  parse_dice_expression, roll_dice_for_player, roll_work_dice,
  random_value, begin_roll_session, end_roll_session, MulliganPrompt,
  set_active_random_game
};
