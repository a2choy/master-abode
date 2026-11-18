const { randomUUID } = require('node:crypto');
const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { create_card_deck, shuffle_array } = require('../decks');
const { transition_to_phase } = require('../phase-transitions');
const { deck_building_phase } = require('../phases/deck-building-phase');
const { roll_dice, roll_work_dice } = require('../dice-helper');
const { log_action, log_system_text } = require('../log-and-replay');
const {
  heal_vitality, gain_gold, gain_exp, spend_exp, level_up_stat
} = require('../player-statistics');

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

function secret_raising_phase(game) {
  game.active_player_id = 'p1';
  game.current_season_number = 1;
  game.current_raising_round_number = 1;
  game.river_deck = shuffle_array(create_card_deck(card_database.techs, GAME_RULES.DECK_CARD_COPY_LIMIT));
  game.item_deck = shuffle_array(create_card_deck(card_database.items, GAME_RULES.ITEM_CARD_COPY_LIMIT));
  game.river_cards = create_card_deck(card_database.techs, 1);
  game.item_market_cards = create_card_deck(card_database.items, 1);
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    player.has_taken_main_raising_action = false;
    player.pending_work_reward = null;
    player.stats.current = structuredClone(player.selected_monster.stats);
    player.draft_pool_cards = game.river_deck.splice(0, GAME_RULES.RAISING_INITIAL_TECHS_DEALT);
  }
  log_system_text(game, 'RAISING_SEASON_START', 'Raising Season 1 begins.');
  log_system_text(game, 'RAISING_ROUND_START', 'Raising Round 1 begins.');
  game.initial_state_raising = {
    players: Object.fromEntries(['p1', 'p2'].map(player_id => [player_id, {
      selected_monster: structuredClone(game.players[player_id].selected_monster),
      draft_pool_cards: structuredClone(game.players[player_id].draft_pool_cards)
    }])),
    river_deck: structuredClone(game.river_deck),
    item_deck: structuredClone(game.item_deck),
    river_cards: structuredClone(game.river_cards),
    item_market_cards: structuredClone(game.item_market_cards)
  };
}

function set_test_stat(game, player, payload) {
  const { stat, value } = payload;
  if (!Object.hasOwn(player.stats.current, stat) || !Number.isSafeInteger(value)) {
    return failure('INVALID_STAT', 'Enter a whole number for a valid stat.');
  }
  player.stats.current[stat] = value;
  player.selected_monster.stats[stat] = stat === 'vitality'
    ? value
    : value - player.stats.raising[stat];
  log_system_text(game, 'TEST_STAT_SET', `Player ${player.name} set ${stat} to ${value}.`);
  return { success: true, state_changed: true };
}

function perform_work(game, player, payload) {
  const work_rolls = roll_work_dice(player, GAME_RULES.DICE_WORK_REWARDS);
  player.pending_work_reward = { work_rolls, fatigue: 0 };
  log_action(game, player, 'WORK', payload, { work_rolls, fatigue: 0 });
  return { success: true, state_changed: true, pending_work_reward: player.pending_work_reward };
}

function distribute_work(game, player, payload) {
  const { work_rolls, fatigue } = player.pending_work_reward;
  if (!Array.isArray(payload.allocations)
      || payload.allocations.length !== work_rolls.length
      || !payload.allocations.every(value => value === 'XP' || value === 'GOLD')) {
    return failure('INVALID_WORK_ALLOCATION', 'Each Work die must be allocated to either XP or GOLD.');
  }
  const sum_allocated = resource => work_rolls.reduce(
    (total, roll, index) => payload.allocations[index] === resource ? total + roll.value : total, 0
  );
  const gold_gain = gain_gold(player, sum_allocated('GOLD'));
  const exp_gain = gain_exp(player, sum_allocated('XP'));
  player.pending_work_reward = null;
  log_action(game, player, 'DISTRIBUTE_WORK', payload, { gold_gain, exp_gain });
  return { success: true, state_changed: true, fatigue };
}

function draft_catalog_card(game, player, payload, is_item) {
  const catalog = is_item ? game.item_market_cards : game.river_cards;
  if (!Number.isInteger(payload.index) || !catalog[payload.index]) {
    return failure('INVALID_CARD_SELECTION', 'Select a valid card.');
  }
  const card = structuredClone(catalog[payload.index]);
  card.instance_id = `${card.id}_test_${randomUUID()}`;
  card.is_public = true;
  if (is_item) {
    player.inventory_items.push(card);
    log_action(game, player, 'BUY_ITEM', payload, { purchased_item: card, cost: 0 });
  } else {
    player.draft_pool_cards.push(card);
    log_action(game, player, 'DRAFT_RIVER', payload, { drafted_card: card });
  }
  return { success: true, state_changed: true };
}

function finish_secret_raising(game) {
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    player.stats.battle_base = { ...player.stats.current };
    player.pending_work_reward = null;
  }
  const result = transition_to_phase(game, GAME_PHASES.DECK_BUILDING);
  if (!result.success) return result;
  deck_building_phase(game);
  return { success: true, state_changed: true };
}

function end_secret_raising_turn(game, player_id) {
  game.active_player_id = player_id === 'p1' ? 'p2' : 'p1';
  if (game.active_player_id === 'p1') {
    if (game.current_raising_round_number < GAME_RULES.RAISING_ROUNDS_PER_SEASON) {
      game.current_raising_round_number += 1;
    } else if (game.current_season_number < GAME_RULES.RAISING_SEASONS_COUNT) {
      game.current_season_number += 1;
      game.current_raising_round_number = 1;
      log_system_text(game, 'RAISING_SEASON_START', `Raising Season ${game.current_season_number} begins.`);
    } else {
      return finish_secret_raising(game);
    }
    log_system_text(game, 'RAISING_ROUND_START', `Raising Round ${game.current_raising_round_number} begins.`);
  }
  return { success: true, state_changed: true };
}

function transmute_secret_monster(game, player, payload) {
  if (player.experience_points < GAME_RULES.XP_COST_TRANSMUTATION_FULL) {
    return failure('INSUFFICIENT_XP', 'Not enough experience to transmute monster.');
  }
  const monster = card_database.monsters.find(candidate => candidate.id === payload.monster_id);
  if (!monster) return failure('INVALID_MONSTER', 'Monster not found.');
  const damage = player.stats.current.maximum_vitality - player.stats.current.vitality;
  player.selected_monster = structuredClone(monster);
  for (const stat of Object.keys(player.stats.raising)) {
    player.stats.current[stat] = monster.stats[stat] + player.stats.raising[stat];
  }
  player.stats.current.vitality = player.stats.current.maximum_vitality - damage;
  spend_exp(player, GAME_RULES.XP_COST_TRANSMUTATION_FULL);
  log_action(game, player, 'TRANSMUTE_MONSTER_DURING_RAISING', payload, { monster });
  return { success: true, state_changed: true };
}

function handle_secret_raising_action(game, player_id, action, payload = {}) {
  const player = game.players[player_id];
  if (game.current_phase !== GAME_PHASES.RAISING || !player || game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can act during their turn.');
  }
  if (player.pending_work_reward && action !== 'DISTRIBUTE_WORK') {
    return failure('PENDING_WORK_REWARD', 'Allocate the pending Work reward first.');
  }
  if (action === 'DISTRIBUTE_WORK') {
    if (!player.pending_work_reward) return failure('NO_PENDING_WORK_REWARD', 'There is no Work reward awaiting allocation.');
    return distribute_work(game, player, payload);
  }
  if (action === 'WORK') return perform_work(game, player, payload);
  if (action === 'SET_TEST_STAT') return set_test_stat(game, player, payload);
  if (action === 'DRAFT_RIVER') return draft_catalog_card(game, player, payload, false);
  if (action === 'BUY_ITEM') return draft_catalog_card(game, player, payload, true);
  if (action === 'END_TURN') return end_secret_raising_turn(game, player_id);
  if (action === 'SKIP_RAISING') {
    const result = finish_secret_raising(game);
    if (result.success) log_system_text(game, 'RAISING_SKIPPED', 'The Raising phase was skipped.');
    return result;
  }
  if (action === 'REST') {
    const heal = heal_vitality(player, roll_dice(GAME_RULES.DICE_REST_HEAL));
    log_action(game, player, 'REST', payload, { heal });
    return { success: true, state_changed: true };
  }
  if (action === 'LEVEL_UP') {
    if (!Object.hasOwn(player.stats.raising, payload.stat)) return failure('INVALID_LEVEL_UP_STAT', 'Invalid stat selected.');
    if (player.experience_points < GAME_RULES.XP_COST_LEVEL_UP) return failure('INSUFFICIENT_XP', 'Not enough experience to level up.');
    level_up_stat(player, payload.stat);
    player.stats.raising[payload.stat] += 1;
    spend_exp(player, GAME_RULES.XP_COST_LEVEL_UP);
    log_action(game, player, 'LEVEL_UP', payload, { stat: payload.stat });
    return { success: true, state_changed: true };
  }
  if (action === 'TRANSMUTE_ALIGNMENT_DURING_RAISING') {
    if (player.experience_points < GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT) return failure('INSUFFICIENT_XP', 'Not enough experience to transmute alignment.');
    if (!GAME_RULES.ALIGNMENTS.includes(payload.alignment)) return failure('INVALID_ALIGNMENT', 'Invalid alignment selected.');
    player.selected_monster.alignment = payload.alignment;
    spend_exp(player, GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT);
    log_action(game, player, action, payload, { alignment: payload.alignment });
    return { success: true, state_changed: true };
  }
  if (action === 'TRANSMUTE_MONSTER_DURING_RAISING') return transmute_secret_monster(game, player, payload);
  return failure('RAISING_ACTION_NOT_IMPLEMENTED', `${action} is not implemented yet.`);
}

module.exports = { secret_raising_phase, handle_secret_raising_action };
