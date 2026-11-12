const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { GAME_PHASES } = require('../game-state');
const { create_card_deck, shuffle_array } = require('../decks');
const { transition_to_phase } = require('../phase-transitions');
const { deck_building_phase } = require('./deck-building-phase');
const { roll_dice, roll_work_dice } = require('../dice-helper');
const { log_action, log_system_text } = require('../log-and-replay');
const { request_deck_selection } = require('../decks');
const {
  decrease_vitality,
  heal_vitality,
  gain_gold,
  spend_gold,
  gain_exp,
  spend_exp,
  level_up_stat
} = require('../player-statistics');

function raising_phase(game) {
  game.active_player_id = 'p1';
  game.current_season_number = 1;
  game.current_raising_round_number = 1;

  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    player.has_taken_main_raising_action = false;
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

function fill_river(game) {
  const cards_needed = GAME_RULES.RAISING_RIVER_SIZE - game.river_cards.length;
  if (cards_needed > 0) {
    game.river_cards.push(...game.river_deck.splice(0, cards_needed));
  }
}

function fill_item_market(game) {
  const cards_needed = GAME_RULES.RAISING_MARKET_SIZE - game.item_market_cards.length;
  if (cards_needed > 0) {
    game.item_market_cards.push(...game.item_deck.splice(0, cards_needed));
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
    LEVEL_UP: level_up,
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
  const fatigue = roll_dice(GAME_RULES.DICE_WORK_FATIGUE);
  const total_reward = work_rolls.reduce((total, roll) => total + roll.value, 0);
  player.pending_work_reward = {
    first_roll: work_rolls[0].value,
    second_roll: work_rolls[1].value,
    total_reward,
    fatigue
  };
  player.has_taken_main_raising_action = true;
  log_action(game, player, 'WORK', payload, {
    player_id: player.player_id,
    current_season_number: game.current_season_number,
    current_raising_round_number: game.current_raising_round_number,
    event_id: game.combat_log.length + 1,
    work_rolls: work_rolls.map(roll => ({ raw: roll.raw, bonus: roll.bonus })),
    fatigue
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

  const { total_reward, fatigue } = player.pending_work_reward;
  const gold_amount = payload.gold_amount;
  const experience_points = payload.experience_points;

  if (!validate_work_allocation(total_reward, gold_amount, experience_points)) {
    return failure(
      'INVALID_WORK_ALLOCATION',
      'Work reward must be allocated entirely to gold or entirely to experience.'
    );
  }

  const gold_gain = gain_gold(player, gold_amount);
  const exp_gain = gain_exp(player, experience_points);
  decrease_vitality(player, fatigue);
  player.stats.current.vitality = Math.max(0, player.stats.current.vitality);

  if (player.stats.current.vitality <= 0) {
    const monster_name = player.selected_monster.name;
    log_system_text(
      game,
      'MONSTER_EXHAUSTED',
      `Player ${player.name}'s ${monster_name} is exhausted and must rest next turn.`
    );
  }

  player.pending_work_reward = null;
  log_action(game, player, 'DISTRIBUTE_WORK', payload, {
    player_id: player.player_id,
    current_season_number: game.current_season_number,
    current_raising_round_number: game.current_raising_round_number,
    event_id: game.combat_log.length + 1,
    gold_gain,
    exp_gain
  });

  return {
    success: true,
    state_changed: true,
    gold_amount_gained: gold_gain.total_amount,
    experience_points_gained: exp_gain.total_amount,
    fatigue
  };
}

function perform_rest(game, player_id, payload = {}) {
  const action_check = can_take_main_raising_action(game, player_id);
  if (!action_check.success) return action_check;

  const player = game.players[player_id];
  const heal_roll = roll_dice(GAME_RULES.DICE_REST_HEAL);
  const heal = heal_vitality(player, heal_roll);
  player.has_taken_main_raising_action = true;
  log_action(game, player, 'REST', payload, {
    player_id: player.player_id,
    current_season_number: game.current_season_number,
    current_raising_round_number: game.current_raising_round_number,
    event_id: game.combat_log.length + 1,
    heal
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
  if (player?.stats?.current?.vitality <= 0) {
    return failure(
      'ZERO_VITALITY',
      'The active monster has 0 Vitality and cannot take this action.'
    );
  }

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
  player.has_taken_main_raising_action = true;

  const is_final_raising_round = game.current_raising_round_number >= GAME_RULES.RAISING_ROUNDS_PER_SEASON;

  if (!is_final_raising_round) {
    fill_river(game);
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

function draft_discard(game, player_id, payload = {}) {
  const player = game.players[player_id];
  if (!player) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }

  if (game.river_discard_pile.length === 0) {
    return failure(
      'NO_DISCARD_CARDS',
      'There are no cards in the river discard pile.'
    );
  }

  const pending_interaction = game.pending_interaction;
  const pending_discard_selection = pending_interaction
    && pending_interaction.type === 'DRAFT_DISCARD'
    && pending_interaction.player_id === player_id;

  if (payload.selected_indices !== undefined) {
    if (!Array.isArray(payload.selected_indices)
        || payload.selected_indices.length !== 1
        || !Number.isInteger(payload.selected_indices[0])
        || payload.selected_indices[0] < 0
        || payload.selected_indices[0] >= game.river_discard_pile.length) {
      return failure(
        'INVALID_DISCARD_SELECTION',
        'Select a valid card from the river discard pile.'
      );
    }

    const selection = pending_discard_selection
      ? pending_interaction.selection
      : request_deck_selection(
        game.river_discard_pile,
        player.draft_pool_cards,
        1,
        1
      );

    const result = selection.resolve(payload.selected_indices);
    const drafted_card = result.selected_cards[0];

    drafted_card.is_public = true;
    if (pending_discard_selection) {
      game.pending_interaction = null;
    }

    return {
      success: true,
      state_changed: true,
      drafted_card
    };
  }

  if (pending_interaction && !pending_discard_selection) {
    return failure('PENDING_INTERACTION', 'Another interaction must be resolved first.');
  }

  const selection = request_deck_selection(
    game.river_discard_pile,
    player.draft_pool_cards,
    1,
    1
  );

  game.pending_interaction = {
    type: 'DRAFT_DISCARD',
    player_id,
    selection
  };

  return {
    success: true,
    state_changed: true,
    pending_interaction: game.pending_interaction
  };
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

  fill_item_market(game);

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

function level_up(game, player_id, payload = {}) {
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

  level_up_stat(player, stat);
  player.stats.raising[stat] += 1;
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

  if (game.current_phase !== GAME_PHASES.RAISING || game.active_player_id !== player_id) {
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

function transmute_alignment(player, alignment) {
  player.selected_monster.alignment = alignment;

  return {
    success: true,
    state_changed: true,
    alignment
  };
}

function transmute_monster(player, monster_id) {
  const monster = card_database.monsters.find(candidate => candidate.id === monster_id);

  if (!monster) {
    return failure('INVALID_MONSTER', 'Monster not found.');
  }

  const damage = player.stats.current.maximum_vitality - player.stats.current.vitality;
  const maximum_vitality = monster.stats.maximum_vitality + player.stats.raising.maximum_vitality;

  player.selected_monster = JSON.parse(JSON.stringify(monster));
  player.stats.current = {
    power: monster.stats.power + player.stats.raising.power,
    resolve: monster.stats.resolve + player.stats.raising.resolve,
    speed: monster.stats.speed + player.stats.raising.speed,
    mana: monster.stats.mana + player.stats.raising.mana,
    faith: monster.stats.faith + player.stats.raising.faith,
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

  if (game.players[player_id].pending_work_reward) {
    return failure(
      'PENDING_WORK_REWARD',
      'Allocate the pending Work reward before ending the turn.'
    );
  }

  game.active_player_id = player_id === 'p1' ? 'p2' : 'p1';
  game.players[game.active_player_id].has_taken_main_raising_action = false;

  if (game.active_player_id === 'p1') {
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

  if (player.has_taken_main_raising_action) {
    return failure(
      'MAIN_ACTION_ALREADY_TAKEN',
      'The player has already taken a main Raising action this turn.'
    );
  }

  return { success: true };
}

function validate_work_allocation(total_reward, gold_amount, experience_points) {
  return Number.isInteger(gold_amount)
    && Number.isInteger(experience_points)
    && gold_amount >= 0
    && experience_points >= 0
    && (gold_amount === 0 || experience_points === 0)
    && gold_amount + experience_points === total_reward;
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
    start_next_raising_season(game);
    log_system_text(game, 'RAISING_SEASON_START', `Raising Season ${game.current_season_number} begins.`);
    log_system_text(game, 'RAISING_ROUND_START', `Raising Round ${game.current_raising_round_number} begins.`);
    return;
  }

  finish_raising_phase(game);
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
    const monster_statistics = player.selected_monster.stats;
    player.stats.battle_base = {
      power: Number(monster_statistics.power) + player.stats.raising.power,
      resolve: Number(monster_statistics.resolve) + player.stats.raising.resolve,
      speed: Number(monster_statistics.speed) + player.stats.raising.speed,
      mana: Number(monster_statistics.mana) + player.stats.raising.mana,
      faith: Number(monster_statistics.faith) + player.stats.raising.faith,
      vitality: Number(monster_statistics.vitality),
      maximum_vitality: player.selected_monster.stats.maximum_vitality
        + Number(player.stats.raising.maximum_vitality)
    };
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
  handle_raising_action,
  draft_discard,
  end_raising_turn,
  advance_raising_round,
  fill_river,
  fill_item_market
};
