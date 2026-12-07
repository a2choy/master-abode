const { GAME_PHASES } = require('../game-state');
const { fill_river } = require('../decks');
const { parse_dice_expression, roll_dice_for_player } = require('../dice-helper');
const {
  raising_heal,
  battle_heal,
  validate_level_up_allocations,
  apply_level_up_allocations,
  apply_level_down_allocations
} = require('../player-statistics');
const { log_action } = require('../log-and-replay');
const { draft_discard, draft_river_deck } = require('./raising-draft');

class MonsterFanRefillError extends Error {}

function consume_item(game, player, item) {
  const item_index = player.inventory_items.indexOf(item);
  if (item_index < 0) throw new Error('The item is no longer in the inventory.');
  player.inventory_items.splice(item_index, 1);
  game.item_discard_pile.push(item);
}

function use_drafting_item(game, player, payload, item, draft) {
  if (game.current_phase !== GAME_PHASES.RAISING) {
    return { success: false, state_changed: false, error_code: 'INVALID_PHASE', message: 'This item can only be used during Raising.' };
  }
  if (!Array.isArray(payload.selected_indices)) {
    return { success: false, state_changed: false, error_code: 'INVALID_CARD_SELECTION', message: 'Select a card to draft.' };
  }
  const result = draft(game, player.player_id, payload);
  if (!result.success) return result;
  consume_item(game, player, item);
  log_action(game, player, 'USE_ITEM', payload, { item_id: item.id, drafted_card: result.drafted_card });
  return { success: true, state_changed: true, drafted_card: result.drafted_card };
}

function use_offering_fruit(game, player, payload, item) {
  return use_drafting_item(game, player, payload, item, draft_discard);
}

function use_looking_glass(game, player, payload, item) {
  return use_drafting_item(game, player, payload, item, draft_river_deck);
}

function use_monster_fan(game, player, payload, item) {
  if (game.current_phase !== GAME_PHASES.RAISING) {
    return { success: false, state_changed: false, error_code: 'INVALID_PHASE', message: 'This item can only be used during Raising.' };
  }
  game.pending_interaction = {
    type: 'MONSTER_FAN_SELECTION', player_id: player.player_id, item_index: payload.index,
    item_id: item.id, item_instance_id: item.instance_id
  };
  return { success: true, state_changed: true };
}

function use_funny_flower(game, player, payload, item) {
  const allocations = payload.allocations || (payload.stat ? { [payload.stat]: 1 } : null);
  const level_validation = validate_level_up_allocations(allocations, 1, 1);
  if (!level_validation.success) {
    return {
      success: false,
      state_changed: false,
      error_code: 'INVALID_LEVEL_DOWN_ALLOCATION',
      message: level_validation.message
    };
  }
  const vitality_before = player.stats.current.vitality;
  player.stats.current.vitality = player.stats.current.maximum_vitality;
  const application = apply_level_down_allocations(game, player.player_id, allocations);
  if (!application.success) {
    player.stats.current.vitality = vitality_before;
    return {
      success: false,
      state_changed: false,
      error_code: 'INVALID_LEVEL_DOWN_ALLOCATION',
      message: application.message
    };
  }
  const [stat] = Object.keys(allocations).filter(key => allocations[key] > 0);
  consume_item(game, player, item);
  const result = {
    item_id: item.id,
    stat,
    stat_change: -1,
    vitality_before,
    vitality_after: player.stats.current.vitality
  };
  log_action(game, player, 'USE_ITEM', payload, result);
  return { success: true, state_changed: true, ...result };
}

function resolve_level_up_item(game, player, payload, item) {
  const allocations = payload.allocations || (payload.stat ? { [payload.stat]: 1 } : null);
  const validation = validate_level_up_allocations(allocations, 1, 1);
  if (!validation.success) {
    return {
      success: false,
      state_changed: false,
      error_code: 'INVALID_LEVEL_UP_ALLOCATION',
      message: validation.message
    };
  }
  apply_level_up_allocations(game, player.player_id, allocations);
  consume_item(game, player, item);
  const result = { item_id: item.id, allocations, stat_change: 1 };
  log_action(game, player, 'USE_ITEM', payload, result);
  return { success: true, state_changed: true, ...result };
}

function resolve_extra_turn_draft_item(game, player, payload, item) {
  if (game.current_phase !== GAME_PHASES.RAISING) {
    return { success: false, state_changed: false, error_code: 'INVALID_PHASE', message: 'This item can only be used during Raising.' };
  }
  player.remaining_main_raising_actions += 1;
  consume_item(game, player, item);
  log_action(game, player, 'USE_ITEM', payload, { item_id: item.id, extra_main_actions: 1 });
  return { success: true, state_changed: true, extra_main_actions: 1 };
}

function resolve_healing_item(game, player, payload, item) {
  const params = item.params;
  const has_flat = Object.hasOwn(params, 'flat');
  const has_dice = Object.hasOwn(params, 'dice');
  if (has_flat === has_dice || (has_flat && (!Number.isInteger(params.flat) || params.flat < 0))
      || (Object.hasOwn(params, 'bonus_if_max') && (params.bonus_if_max !== true
        || !Number.isInteger(params.roll_bonus) || params.roll_bonus <= 0))) {
    return { success: false, state_changed: false, error_code: 'INVALID_ITEM', message: 'Invalid healing item configuration.' };
  }
  let rolls = [];
  let amount = params.flat;
  if (has_dice) {
    const dice = parse_dice_expression(params.dice);
    if (dice.fixedValue !== null || dice.count < 1 || dice.sides < 1) {
      return { success: false, state_changed: false, error_code: 'INVALID_ITEM', message: 'Healing item requires dice.' };
    }
    rolls = roll_dice_for_player(player, dice.sides, dice.count);
    amount = rolls.reduce((total, roll) => total + roll.value, 0);
  }
  const heal = game.current_phase === GAME_PHASES.RAISING
    ? raising_heal(player, amount)
    : battle_heal(player, amount, game);
  const roll_bonus = params.bonus_if_max && heal.total_healed > 0
    && player.stats.current.vitality >= player.stats.current.maximum_vitality
    ? params.roll_bonus : 0;
  if (roll_bonus > 0) {
    player.bonuses.roll.push({ id: item.id, amount: roll_bonus, remaining_uses: 1, scope: 'ROLL' });
  }
  consume_item(game, player, item);
  log_action(game, player, 'USE_ITEM', payload, { item_id: item.id, heal, rolls, dice: params.dice, roll_bonus });
  return { success: true, state_changed: true, heal, roll_bonus };
}

function use_consumable_item(game, player_id, payload) {
  const player = game.players[player_id];
  if (!Number.isInteger(payload.index) || payload.index < 0 || payload.index >= player.inventory_items.length) {
    return { success: false, state_changed: false, error_code: 'INVALID_ITEM_SELECTION', message: 'Select a valid item.' };
  }
  const item = player.inventory_items[payload.index];
  if (item.type !== 'Consumable') {
    return { success: false, state_changed: false, error_code: 'ITEM_EFFECT_NOT_IMPLEMENTED', message: 'This item cannot be used yet.' };
  }
  const handlers = {
    handle_offering_fruit: use_offering_fruit,
    handle_looking_glass: use_looking_glass,
    handle_monster_fan: use_monster_fan,
    handle_funny_flower: use_funny_flower
  };
  if (Object.hasOwn(handlers, item.handler_name)) {
    return handlers[item.handler_name](game, player, payload, item);
  }
  const resolvers = {
    LEVEL_UP: resolve_level_up_item,
    EXTRA_TURN_DRAFT: resolve_extra_turn_draft_item,
    HEAL: resolve_healing_item
  };
  if (Object.hasOwn(resolvers, item.effect_type)) {
    return resolvers[item.effect_type](game, player, payload, item);
  }
  return { success: false, state_changed: false, error_code: 'ITEM_EFFECT_NOT_IMPLEMENTED', message: 'This item cannot be used yet.' };
}

function resolve_monster_fan(game, player_id, payload) {
  const interaction = game.pending_interaction;
  if (!interaction || interaction.type !== 'MONSTER_FAN_SELECTION' || interaction.player_id !== player_id) {
    return { success: false, state_changed: false, error_code: 'INVALID_INTERACTION', message: 'There is no Monster Fan selection to resolve.' };
  }
  const player = game.players[player_id];
  const item = player.inventory_items[interaction.item_index];
  if (!item || item.id !== interaction.item_id || item.instance_id !== interaction.item_instance_id
      || item.handler_name !== 'handle_monster_fan') {
    return { success: false, state_changed: false, error_code: 'INVALID_ITEM_SELECTION', message: 'The selected Monster Fan is no longer available.' };
  }
  const indices = payload.selected_indices;
  if (!Array.isArray(indices) || new Set(indices).size !== indices.length
      || !indices.every(index => Number.isInteger(index) && index >= 0 && index < game.river_cards.length)) {
    return { success: false, state_changed: false, error_code: 'INVALID_RIVER_SELECTION', message: 'Select valid River cards without duplicates.' };
  }
  if (game.river_cards.length - indices.length + game.river_deck.length < game.rules.raising_river_size) {
    throw new MonsterFanRefillError(`Monster Fan cannot refill the River to ${game.rules.raising_river_size} cards.`);
  }
  const selected_indices = new Set(indices);
  const selected_cards = game.river_cards.filter((card, index) => selected_indices.has(index));
  game.river_cards = game.river_cards.filter((card, index) => !selected_indices.has(index));
  game.river_discard_pile.push(...selected_cards);
  fill_river(game);
  player.inventory_items.splice(interaction.item_index, 1);
  game.item_discard_pile.push(item);
  game.pending_interaction = null;
  log_action(game, player, 'USE_ITEM', { index: interaction.item_index, selected_indices: indices }, {
    item_id: item.id, discarded_cards: selected_cards
  });
  return { success: true, state_changed: true };
}

module.exports = { use_consumable_item, resolve_monster_fan, MonsterFanRefillError };
