const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { create_card_deck, shuffle_array, fill_river } = require('../decks');
const { transition_to_phase } = require('../phase-transitions');
const { deck_building_phase } = require('./deck-building-phase');
const { roll_dice, roll_dice_for_player, roll_work_dice } = require('../dice-helper');
const { use_consumable_item, resolve_monster_fan } = require('./items');
const { log_action, log_system_text } = require('../log-and-replay');
const { draft_discard } = require('./raising-draft');
const {
  decrease_vitality,
  raising_heal,
  gain_gold,
  spend_gold,
  gain_exp,
  spend_exp,
  level_up,
  transmute_alignment
} = require('../player-statistics');

function raising_phase(game) {
  roll_off_for_raising_order(game);
  game.current_season_number = 1;
  game.current_raising_round_number = 1;

  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.remaining_main_raising_actions = 1;
    player.pending_work_reward = null;
    set_current_stats_from_monster(player);
  });

  create_raising_decks(game);

  log_system_text(game, 'RAISING_SEASON_START', `Raising Season ${game.current_season_number} begins.`);
  log_system_text(game, 'RAISING_ROUND_START', `Raising Round ${game.current_raising_round_number} begins.`);

  game.initial_state_raising = {
    players: {
      p1: {
        selected_monster: JSON.parse(JSON.stringify(game.players.p1.selected_monster)),
        draft_pool_cards: JSON.parse(JSON.stringify(game.players.p1.draft_pool_cards))
      },
      p2: {
        selected_monster: JSON.parse(JSON.stringify(game.players.p2.selected_monster)),
        draft_pool_cards: JSON.parse(JSON.stringify(game.players.p2.draft_pool_cards))
      }
    },
    river_deck: JSON.parse(JSON.stringify(game.river_deck)),
    item_deck: JSON.parse(JSON.stringify(game.item_deck)),
    river_cards: JSON.parse(JSON.stringify(game.river_cards)),
    item_market_cards: JSON.parse(JSON.stringify(game.item_market_cards))
  };
}

function roll_off_for_raising_order(game) {
  let round = 1;
  while (true) {
    const rolls = {
      p1: roll_dice(GAME_RULES.DICE_RAISING_ROLL_OFF),
      p2: roll_dice(GAME_RULES.DICE_RAISING_ROLL_OFF)
    };
    if (rolls.p1 === rolls.p2) {
      log_system_text(
        game,
        'RAISING_ROLL_OFF',
        `Raising roll-off round ${round}: Player ${game.players.p1.name} rolled ${rolls.p1} and Player ${game.players.p2.name} rolled ${rolls.p2} on d${GAME_RULES.DICE_RAISING_ROLL_OFF}. Tie; rerolling.`
      );
      round += 1;
      continue;
    }

    game.active_player_id = rolls.p1 > rolls.p2 ? 'p1' : 'p2';
    game.raising_roll_off_winner_id = game.active_player_id;
    const winner = game.players[game.active_player_id];
    log_system_text(
      game,
      'RAISING_ROLL_OFF',
      `Raising roll-off round ${round}: Player ${game.players.p1.name} rolled ${rolls.p1} and Player ${game.players.p2.name} rolled ${rolls.p2} on d${GAME_RULES.DICE_RAISING_ROLL_OFF}. Player ${winner.name} goes first.`
    );
    return rolls;
  }
}

function create_raising_decks(game) {
  game.river_deck = shuffle_array(create_card_deck(
    card_database.techs,
    GAME_RULES.DECK_CARD_COPY_LIMIT
  ));
  fill_river(game);

  deal_initial_draft_pool_cards(game);

  game.item_deck = shuffle_array(create_card_deck(
    card_database.items,
    GAME_RULES.ITEM_CARD_COPY_LIMIT
  ));
  fill_item_market(game);
}

function deal_initial_draft_pool_cards(game) {
  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.draft_pool_cards = game.river_deck.splice(
      0,
      GAME_RULES.RAISING_INITIAL_TECHS_DEALT
    );
  });
}

function fill_item_market(game, insertion_index = game.item_market_cards.length) {
  const cards_needed = GAME_RULES.RAISING_MARKET_SIZE - game.item_market_cards.length;
  if (cards_needed > 0) {
    const replacement_items = game.item_deck.splice(0, cards_needed);
    game.item_market_cards.splice(insertion_index, 0, ...replacement_items);
  }
}

function handle_raising_action(game, player_id, action, payload = {}) {
  if (game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can act during their turn.');
  }
  if (game.pending_interaction && action !== game.pending_interaction.type) {
    return failure('PENDING_INTERACTION', 'Resolve the pending interaction first.');
  }
  if (game.players[player_id].pending_work_reward && action !== 'DISTRIBUTE_WORK') {
    return failure('PENDING_WORK_REWARD', 'Allocate the pending Work reward first.');
  }

  if (action === 'END_TURN') {
    return end_raising_turn(game, player_id);
  }

  if (action === 'SKIP_RAISING') {
    return skip_raising_phase(game, player_id);
  }

  const action_handlers = {
    WORK: perform_work,
    DISTRIBUTE_WORK: distribute_work,
    REST: perform_rest,
    DRAFT_RIVER: draft_river,
    DRAFT_DISCARD: draft_discard_during_raising,
    BUY_ITEM: buy_item,
    USE_ITEM: (game, player_id, payload) => use_consumable_item(game, player_id, payload),
    MONSTER_FAN_SELECTION: resolve_monster_fan,
    LEVEL_UP: level_up_raising,
    TRANSMUTE_ALIGNMENT_DURING_RAISING: transmute_alignment_during_raising,
    TRANSMUTE_MONSTER_DURING_RAISING: transmute_monster_during_raising
  };
  const action_handler = action_handlers[action];

  if (action_handler) {
    return action_handler(game, player_id, payload);
  }

  return not_implemented_failure(
    'RAISING_ACTION_NOT_IMPLEMENTED',
    `${action} is not implemented yet.`
  );
}

function perform_work(game, player_id, payload = {}) {
  const action_check = can_take_main_raising_action(game, player_id);
  if (!action_check.success) return action_check;

  const player = game.players[player_id];
  if (player.stats.current.vitality <= 0) {
    return failure(
      'ZERO_VITALITY',
      'The active monster has 0 Vitality and cannot take this action.'
    );
  }

  const work_rolls = roll_work_dice(player, GAME_RULES.DICE_WORK_REWARDS);
  const fatigue_modifier = player.inventory_items.find(item => (
    item.effect_type === 'PASSIVE_MODIFIER' && item.params.target === 'work_fatigue'
      && item.params.operation === 'SET_RESULT'
  ));
  const fatigue_roll = fatigue_modifier ? null : roll_dice_for_player(player, GAME_RULES.DICE_WORK_FATIGUE)[0];
  const fatigue = fatigue_modifier ? fatigue_modifier.params.value : fatigue_roll.value;
  player.pending_work_reward = {
    work_rolls,
    fatigue
  };
  player.remaining_main_raising_actions -= 1;
  log_action(game, player, 'WORK', payload, {
    player_id: player.player_id,
    current_season_number: game.current_season_number,
    current_raising_round_number: game.current_raising_round_number,
    event_id: game.combat_log.length + 1,
    work_rolls,
    fatigue,
    fatigue_roll,
    ...(fatigue_modifier ? { fatigue_item_id: fatigue_modifier.id } : {})
  });

  return {
    success: true,
    state_changed: true,
    pending_work_reward: player.pending_work_reward
  };
}

function distribute_work(game, player_id, payload = {}) {
  const player = game.players[player_id];

  if (game.current_phase !== GAME_PHASES.RAISING || !player?.pending_work_reward) {
    return failure(
      'NO_PENDING_WORK_REWARD',
      'There is no Work reward awaiting allocation.'
    );
  }

  const { work_rolls, fatigue } = player.pending_work_reward;
  const allocations = payload.allocations;

  if (!validate_work_allocations(work_rolls, allocations)) {
    return failure(
      'INVALID_WORK_ALLOCATION',
      'Each Work die must be allocated to either XP or GOLD.'
    );
  }

  const work_gains = apply_work_rewards(player, work_rolls, allocations);
  decrease_vitality(player, fatigue);
  player.stats.current.vitality = Math.max(0, player.stats.current.vitality);

  if (player.stats.current.vitality <= 0) {
    const monster_name = player.selected_monster.name;
    log_system_text(
      game,
      'MONSTER_EXHAUSTED',
      `Player ${player.name}'s ${monster_name} is exhausted and cannot Work.`
    );
  }

  player.pending_work_reward = null;
  log_action(game, player, 'DISTRIBUTE_WORK', payload, {
    player_id: player.player_id,
    current_season_number: game.current_season_number,
    current_raising_round_number: game.current_raising_round_number,
    event_id: game.combat_log.length + 1,
    work_gains
  });

  return {
    success: true,
    state_changed: true,
    gold_amount_gained: work_gains.reduce((total, gain) => (
      gain.resource === 'GOLD' ? total + gain.total_amount : total
    ), 0),
    experience_points_gained: work_gains.reduce((total, gain) => (
      gain.resource === 'XP' ? total + gain.total_amount : total
    ), 0),
    fatigue
  };
}

function apply_work_rewards(player, work_rolls, allocations) {
  return work_rolls.map((roll, index) => {
    const resource = allocations[index];
    const gain = resource === 'GOLD' ? gain_gold(player, roll.value) : gain_exp(player, roll.value);
    return { resource, ...gain };
  });
}

function perform_rest(game, player_id, payload = {}) {
  const action_check = can_take_main_raising_action(game, player_id);
  if (!action_check.success) return action_check;

  const player = game.players[player_id];
  if (player.stats.current.vitality >= player.stats.current.maximum_vitality) {
    return failure('FULL_VITALITY', 'Cannot Rest at full Vitality.');
  }
  const heal_roll = roll_dice_for_player(player, GAME_RULES.DICE_REST_HEAL)[0];
  const heal = raising_heal(player, heal_roll.value);
  player.remaining_main_raising_actions -= 1;
  log_action(game, player, 'REST', payload, {
    player_id: player.player_id,
    current_season_number: game.current_season_number,
    current_raising_round_number: game.current_raising_round_number,
    event_id: game.combat_log.length + 1,
    heal,
    heal_roll
  });

  return {
    success: true,
    state_changed: true,
    heal_amount: heal.total_healed,
    heal_bonus_amount: heal.bonus_amount,
    heal_bonus_id: heal.bonus_id
  };
}

function draft_river(game, player_id, payload = {}) {
  const action_check = can_take_main_raising_action(game, player_id);
  if (!action_check.success) return action_check;

  const player = game.players[player_id];

  const selected_index = Number.isInteger(payload?.index)
    ? payload.index
    : Array.isArray(payload?.selected_indices) && payload.selected_indices.length === 1
      ? Number(payload.selected_indices[0])
      : null;

  if (!Number.isInteger(selected_index) || selected_index < 0 || selected_index >= game.river_cards.length) {
    return failure(
      'INVALID_RIVER_SELECTION',
      'Select a valid card from the river to draft.'
    );
  }

  const drafted_card = game.river_cards.splice(selected_index, 1)[0];
  if (!drafted_card) {
    return failure(
      'INVALID_RIVER_SELECTION',
      'The selected river card could not be drafted.'
    );
  }

  drafted_card.is_public = true;
  player.draft_pool_cards.push(drafted_card);
  player.remaining_main_raising_actions -= 1;

  const is_final_raising_round = game.current_raising_round_number >= GAME_RULES.RAISING_ROUNDS_PER_SEASON;

  if (!is_final_raising_round) {
    fill_river(game, selected_index);
  }

  log_action(game, player, 'DRAFT_RIVER', payload, {
    player_id: player.player_id,
    current_season_number: game.current_season_number,
    current_raising_round_number: game.current_raising_round_number,
    event_id: game.combat_log.length + 1,
    drafted_card: {
      id: drafted_card.id,
      name: drafted_card.name
    }
  });

  return {
    success: true,
    state_changed: true,
    drafted_card
  };
}

function draft_discard_during_raising(game, player_id, payload = {}) {
  const player = game.players[player_id];
  if (player.experience_points < GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD) {
    return failure('INSUFFICIENT_XP', 'Player does not have enough experience to draft from the discard pile.');
  }
  if (game.pending_interaction
      && (game.pending_interaction.type !== 'DRAFT_DISCARD'
        || game.pending_interaction.player_id !== player_id)) {
    return failure('PENDING_INTERACTION', 'Another interaction must be resolved first.');
  }

  const result = draft_discard(game, player_id, payload);
  if (!result.success || !result.drafted_card) return result;

  spend_exp(player, GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD);
  log_action(game, player, 'DRAFT_DISCARD', payload, {
    drafted_card: {
      id: result.drafted_card.id,
      name: result.drafted_card.name
    }
  });

  return result;
}

function buy_item(game, player_id, payload = {}) {
  const player = game.players[player_id];
  if (!player) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }

  const selected_index = Number.isInteger(payload.index)
    ? payload.index
    : Array.isArray(payload.selected_indices) && payload.selected_indices.length === 1
      ? Number(payload.selected_indices[0])
      : null;

  if (!Number.isInteger(selected_index)
      || selected_index < 0
      || selected_index >= game.item_market_cards.length) {
    return failure(
      'INVALID_ITEM_SELECTION',
      'Select a valid item from the item market.'
    );
  }

  const purchased_item = game.item_market_cards[selected_index];
  const item_cost = purchased_item.cost;

  if (!Number.isSafeInteger(item_cost) || item_cost < 0) {
    return failure('INVALID_ITEM_COST', 'The item has an invalid gold cost.');
  }

  if (player.gold_amount < item_cost) {
    return failure(
      'INSUFFICIENT_GOLD',
      'Player does not have enough gold to buy that item.'
    );
  }

  if (player.inventory_items.length >= GAME_RULES.MAX_INVENTORY_ITEMS) {
    return failure(
      'INVENTORY_FULL',
      `Cannot carry more than ${GAME_RULES.MAX_INVENTORY_ITEMS} items.`
    );
  }

  game.item_market_cards.splice(selected_index, 1);
  spend_gold(player, item_cost);
  player.inventory_items.push(purchased_item);
  purchased_item.is_public = true;

  apply_passive_item_bonus(player, purchased_item);
  if (game.current_raising_round_number < GAME_RULES.RAISING_ROUNDS_PER_SEASON) {
    fill_item_market(game, selected_index);
  }

  log_action(game, player, 'BUY_ITEM', payload, {
    player_id: player.player_id,
    purchased_item: {
      id: purchased_item.id,
      name: purchased_item.name
    },
    cost: item_cost
  });

  return {
    success: true,
    state_changed: true,
    purchased_item,
    cost: item_cost
  };
}

function apply_passive_item_bonus(player, purchased_item) {
  const bonus_targets = {
    xp_gain: 'exp',
    gold_gain: 'gold',
    attack_damage: 'attack_damage'
  };
  if (purchased_item.effect_type === 'PASSIVE_MODIFIER'
      && Object.hasOwn(bonus_targets, purchased_item.params.target)) {
    player.bonuses[bonus_targets[purchased_item.params.target]].push({
      id: purchased_item.id, amount: purchased_item.params.value, remaining_uses: null
    });
  } else if (purchased_item.effect_type === 'PASSIVE_MODIFIER'
      && purchased_item.params.target === 'spell_cost') {
    player.bonuses[purchased_item.params.resource].push({
      id: purchased_item.id, type: 'cost', amount: purchased_item.params.value, remaining_uses: null
    });
  }
}

function level_up_raising(game, player_id, payload = {}) {
  const player = game.players[player_id];
  if (!player) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }

  const allowed_stats = ['power', 'resolve', 'speed', 'mana', 'faith', 'maximum_vitality'];
  const stat = payload.stat;

  if (!allowed_stats.includes(stat)) {
    return failure('INVALID_LEVEL_UP_STAT', 'Invalid stat selected.');
  }

  if (player.experience_points < GAME_RULES.XP_COST_LEVEL_UP) {
    return failure('INSUFFICIENT_XP', 'Not enough experience to level up.');
  }

  level_up(game, player_id, stat);
  player.experience_points -= GAME_RULES.XP_COST_LEVEL_UP;

  log_action(game, player, 'LEVEL_UP', { ...payload, stat }, {
    player_id: player.player_id,
    stat
  });

  return {
    success: true,
    state_changed: true
  };
}

function transmute_alignment_during_raising(game, player_id, payload = {}) {
  const player = game.players[player_id];
  const valid_alignments = GAME_RULES.ALIGNMENTS;
  const alignment = payload.alignment;

  if (!player) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }

  if (player.experience_points < GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT) {
    return failure('INSUFFICIENT_XP', 'Not enough experience to transmute alignment.');
  }

  if (!valid_alignments.includes(alignment)) {
    return failure('INVALID_ALIGNMENT', 'Invalid alignment selected.');
  }

  const result = transmute_alignment(player, alignment);
  if (!result.success) {
    return result;
  }

  spend_exp(player, GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT);

  log_action(game, player, 'TRANSMUTE_ALIGNMENT_DURING_RAISING', { alignment }, {
    player_id: player.player_id,
    alignment,
    exp_spent: GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT
  });

  return {
    success: true,
    state_changed: true,
    alignment
  };
}

function transmute_monster_during_raising(game, player_id, payload = {}) {
  const player = game.players[player_id];

  if (!player) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }

  if (game.current_phase !== GAME_PHASES.RAISING && game.current_phase !== GAME_PHASES.DECK_BUILDING) {
    return failure('INVALID_PHASE', 'Monster transmutation is only available during Raising or Deck Building.');
  }
  if (game.current_phase === GAME_PHASES.RAISING && game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can transmute their monster.');
  }

  if (player.experience_points < GAME_RULES.XP_COST_TRANSMUTATION_FULL) {
    return failure('INSUFFICIENT_XP', 'Not enough experience to transmute monster.');
  }

  if (['p1', 'p2'].some(id => game.players[id].selected_monster.id === payload.monster_id)) {
    return failure('MONSTER_IN_USE', 'That monster is already in use.');
  }

  const result = transmute_monster(player, payload.monster_id);
  if (!result.success) {
    return result;
  }

  spend_exp(player, GAME_RULES.XP_COST_TRANSMUTATION_FULL);

  log_action(game, player, 'TRANSMUTE_MONSTER_DURING_RAISING', {
    monster: result.monster.name
  }, {
    player_id: player.player_id,
    monster: result.monster,
    exp_spent: GAME_RULES.XP_COST_TRANSMUTATION_FULL
  });

  return {
    success: true,
    state_changed: true,
    monster: result.monster
  };
}

function transmute_monster(player, monster_id) {
  const monster = card_database.monsters.find(candidate => candidate.id === monster_id);

  if (!monster) {
    return failure('INVALID_MONSTER', 'Monster not found.');
  }

  const damage = player.stats.current.maximum_vitality - player.stats.current.vitality;
  const maximum_vitality = Math.max(0, monster.stats.maximum_vitality + player.stats.raising.maximum_vitality);

  player.selected_monster = JSON.parse(JSON.stringify(monster));
  player.stats.current = {
    power: Math.max(0, monster.stats.power + player.stats.raising.power),
    resolve: Math.max(0, monster.stats.resolve + player.stats.raising.resolve),
    speed: Math.max(0, monster.stats.speed + player.stats.raising.speed),
    mana: Math.max(0, monster.stats.mana + player.stats.raising.mana),
    faith: Math.max(0, monster.stats.faith + player.stats.raising.faith),
    vitality: maximum_vitality - damage,
    maximum_vitality
  };

  return {
    success: true,
    state_changed: true,
    monster
  };
}

function end_raising_turn(game, player_id) {
  if (game.current_phase !== GAME_PHASES.RAISING
      || game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can end the turn.');
  }

  if (can_take_main_raising_action(game, player_id).success) {
    return failure(
      'MAIN_ACTION_REQUIRED',
      'Take all available main Raising actions before ending the turn.'
    );
  }

  if (game.players[player_id].pending_work_reward) {
    return failure(
      'PENDING_WORK_REWARD',
      'Allocate the pending Work reward before ending the turn.'
    );
  }

  game.players[player_id].remaining_main_raising_actions = 0;
  game.active_player_id = player_id === 'p1' ? 'p2' : 'p1';
  game.players[game.active_player_id].remaining_main_raising_actions = 1;
  log_system_text(
    game,
    'RAISING_TURN_END',
    `Player ${game.players[player_id].name} ended their Raising turn. Player ${game.players[game.active_player_id].name} is active.`
  );

  if (game.active_player_id === get_raising_season_starter(game)) {
    advance_raising_round(game);
  }

  return { success: true, state_changed: true };
}

function skip_raising_phase(game, player_id) {
  if (game.current_phase !== GAME_PHASES.RAISING
      || game.active_player_id !== player_id) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can skip the Raising phase.');
  }

  const result = finish_raising_phase(game);
  if (!result.success) return result;

  game.players.p1.pending_work_reward = null;
  game.players.p2.pending_work_reward = null;
  log_system_text(game, 'RAISING_SKIPPED', 'The Raising phase was skipped.');
  return result;
}

function can_take_main_raising_action(game, player_id) {
  const player = game.players[player_id];

  if (game.current_phase !== GAME_PHASES.RAISING
      || game.active_player_id !== player_id
      || !player) {
    return failure('INVALID_ACTIVE_PLAYER', 'Only the active player can take a main action.');
  }

  if (player.remaining_main_raising_actions <= 0) {
    return failure(
      'MAIN_ACTION_ALREADY_TAKEN',
      'The player has no main Raising actions remaining this turn.'
    );
  }

  return { success: true };
}

function validate_work_allocations(work_rolls, allocations) {
  return Array.isArray(allocations)
    && allocations.length === work_rolls.length
    && allocations.every(allocation => allocation === 'XP' || allocation === 'GOLD');
}

function get_current_monster_vitality(player) {
  return Number(player.selected_monster.stats.vitality);
}

function set_current_stats_from_monster(player) {
  const monster_statistics = player.selected_monster.stats;

  player.stats.current = {
    power: Number(monster_statistics.power),
    resolve: Number(monster_statistics.resolve),
    speed: Number(monster_statistics.speed),
    mana: Number(monster_statistics.mana),
    faith: Number(monster_statistics.faith),
    vitality: get_current_monster_vitality(player),
    maximum_vitality: player.selected_monster.stats.maximum_vitality
  };
}

function advance_raising_round(game) {
  if (game.current_raising_round_number < GAME_RULES.RAISING_ROUNDS_PER_SEASON) {
    game.current_raising_round_number += 1;
    log_system_text(game, 'RAISING_ROUND_START', `Raising Round ${game.current_raising_round_number} begins.`);
    return;
  }

  if (game.current_season_number < GAME_RULES.RAISING_SEASONS_COUNT) {
    game.current_season_number += 1;
    game.current_raising_round_number = 1;
    game.active_player_id = get_raising_season_starter(game);
    for (const player_id of ['p1', 'p2']) {
      game.players[player_id].remaining_main_raising_actions =
        player_id === game.active_player_id ? 1 : 0;
    }
    start_next_raising_season(game);
    log_system_text(game, 'RAISING_SEASON_START', `Raising Season ${game.current_season_number} begins.`);
    apply_season_start_item_effects(game);
    log_system_text(game, 'RAISING_ROUND_START', `Raising Round ${game.current_raising_round_number} begins.`);
    return;
  }

  finish_raising_phase(game);
}

function get_raising_season_starter(game) {
  const roll_off_winner_id = game.raising_roll_off_winner_id;
  if (!['p1', 'p2'].includes(roll_off_winner_id)) {
    throw new Error('Raising roll-off winner is not set.');
  }
  return game.current_season_number % 2 === 1
    ? roll_off_winner_id
    : roll_off_winner_id === 'p1' ? 'p2' : 'p1';
}

function apply_season_start_item_effects(game) {
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    for (const item of player.inventory_items) {
      if (item.type === 'Passive' && item.effect_type === 'PASSIVE_TRIGGER'
          && item.params.trigger === 'season_start') {
        const heal = raising_heal(player, item.params.heal);
        const exp_gain = gain_exp(player, item.params.xp);
        log_action(game, player, 'SEASON_START_ITEM', {}, { item_id: item.id, heal, exp_gain });
      }
    }
  }
}

function start_next_raising_season(game) {
  refresh_river(game);
  refresh_item_market(game);
}

function refresh_river(game) {
  game.river_discard_pile.push(...game.river_cards.splice(0));
  fill_river(game);
}

function refresh_item_market(game) {
  game.item_discard_pile.push(...game.item_market_cards.splice(0));
  fill_item_market(game);
}

function finish_raising_phase(game) {
  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.deck_building_card_order = player.draft_pool_cards.map(card => card.instance_id);
    const monster_statistics = player.selected_monster.stats;
    player.stats.battle_base = {
      power: Math.max(0, Number(monster_statistics.power) + player.stats.raising.power),
      resolve: Math.max(0, Number(monster_statistics.resolve) + player.stats.raising.resolve),
      speed: Math.max(0, Number(monster_statistics.speed) + player.stats.raising.speed),
      mana: Math.max(0, Number(monster_statistics.mana) + player.stats.raising.mana),
      faith: Math.max(0, Number(monster_statistics.faith) + player.stats.raising.faith),
      vitality: Number(monster_statistics.vitality),
      maximum_vitality: Math.max(0, player.selected_monster.stats.maximum_vitality
        + Number(player.stats.raising.maximum_vitality))
    };
    player.stats.battle_base.vitality = Math.min(player.stats.battle_base.vitality, player.stats.battle_base.maximum_vitality);
    player.stats.current = {
      power: player.stats.battle_base.power,
      resolve: player.stats.battle_base.resolve,
      speed: player.stats.battle_base.speed,
      mana: player.stats.battle_base.mana,
      faith: player.stats.battle_base.faith,
      vitality: player.stats.current.vitality,
      maximum_vitality: player.stats.battle_base.maximum_vitality
    };
  });

  const transition_result = transition_to_phase(game, GAME_PHASES.DECK_BUILDING);
  if (!transition_result.success) return transition_result;
  log_system_text(game, 'PHASE_TRANSITION', 'Raising complete. Deck Building begins.');
  deck_building_phase(game);
  return { success: true, state_changed: true };
}

function failure(error_code, message) {
  return { success: false, state_changed: false, error_code, message };
}

function not_implemented_failure(error_code, message) {
  return failure(error_code, message);
}

function raising_action_not_implemented(action) {
  return not_implemented_failure(
    'RAISING_ACTION_NOT_IMPLEMENTED',
    `${action} is not implemented yet.`
  );
}

module.exports = {
  raising_phase,
  roll_off_for_raising_order,
  get_raising_season_starter,
  handle_raising_action,
  draft_discard,
  draft_discard_during_raising,
  level_up_raising,
  transmute_alignment_during_raising,
  transmute_monster_during_raising,
  end_raising_turn,
  advance_raising_round,
  apply_work_rewards,
  apply_passive_item_bonus,
  apply_season_start_item_effects,
  fill_river,
  fill_item_market
};
