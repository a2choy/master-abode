const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { fill_river } = require('../decks');
const {
  validate_level_up_allocations,
  apply_level_up_allocations
} = require('../player-statistics');
const { log_action } = require('../log-and-replay');
const { log_system_text } = require('../log-and-replay');

function failure(error_code, message) {
  return {
    success: false,
    state_changed: false,
    error_code,
    message
  };
}

function deck_building_phase(game) {
  game.active_player_id = null;
  game.pending_interaction = null;

  ['p1', 'p2'].forEach(player_id => {
    const player = game.players[player_id];
    if (player) {
      player.is_ready = false;
    }
  });
}

function handle_deck_building_action(game, player_id, action, payload = {}) {
  const player = game.players[player_id];
  if (!player) {
    return failure('INVALID_PLAYER', 'Player not found.');
  }

  if (game.current_phase !== GAME_PHASES.DECK_BUILDING) {
    return failure('INVALID_PHASE', 'Deck building phase is not active.');
  }

  if (game.deck_building_mode === 'INTER_BATTLE'
      && game.bonus_draft_player_id !== null) {
    const bonus_player = game.players[game.bonus_draft_player_id];
    if (action === 'DRAFT_BONUS_CARD') {
      return draft_bonus_card(game, player_id, payload);
    }
    if (action === 'LEVEL_UP') {
      return complete_bonus_level_up(game, player_id, payload);
    }
    if (!game.bonus_draft_completed
        || !bonus_player.inter_battle_level_up_completed) {
      return failure(
        'INTER_BATTLE_CHOICES_INCOMPLETE',
        'The Battle loser must draft a bonus card and level up once.'
      );
    }
  }

  if (['LEVEL_UP', 'TRANSMUTE_ALIGNMENT_DURING_RAISING',
    'TRANSMUTE_MONSTER_DURING_RAISING', 'DRAFT_DISCARD'].includes(action)) {
    const {
      level_up_raising,
      transmute_alignment_during_raising,
      transmute_monster_during_raising,
      draft_discard_during_raising
    } = require('./raising-phase');
    const raising_action_handlers = {
      LEVEL_UP: level_up_raising,
      TRANSMUTE_ALIGNMENT_DURING_RAISING: transmute_alignment_during_raising,
      TRANSMUTE_MONSTER_DURING_RAISING: transmute_monster_during_raising,
      DRAFT_DISCARD: draft_discard_during_raising
    };
    return raising_action_handlers[action](game, player_id, payload);
  }

  const minimum_size = game.rules.minimum_monster_heart_size;

  function normalize_heart_and_sideboard() {
    if (Array.isArray(payload.heart) && Array.isArray(payload.sideboard)) {
      return {
        heart: [...payload.heart],
        sideboard: [...payload.sideboard]
      };
    }

    const selected_indices = Array.isArray(payload.selected_indices)
      ? payload.selected_indices
      : [];

    const draft_pool = [...player.draft_pool_cards];
    const selected_cards = selected_indices
      .map(index => draft_pool[Number(index)])
      .filter(Boolean);

    const selected_ids = new Set(
      selected_cards.map(card => card.instance_id || card.id || JSON.stringify(card))
    );

    return {
      heart: selected_cards,
      sideboard: draft_pool.filter(card => !selected_ids.has(card.instance_id || card.id || JSON.stringify(card)))
    };
  }

  if (action === 'SELECT_HEART_CARDS') {
    if (player.draft_pool_cards.length < minimum_size) {
      return failure(
        'INVALID_DECK_SIZE',
        `Select at least ${minimum_size} cards for your Monster Heart.`
      );
    }

    const { heart, sideboard } = normalize_heart_and_sideboard();
    const selected_count = heart.length;

    if (selected_count < minimum_size) {
      return failure(
        'INVALID_DECK_SIZE',
        `Select at least ${minimum_size} cards for your Monster Heart.`
      );
    }

    player.monster_heart_cards = [...heart];
    player.draft_pool_cards = [...sideboard];
    game.pending_interaction = null;

    return {
      success: true,
      state_changed: true,
      selected_cards: heart,
      monster_heart_cards: player.monster_heart_cards,
      draft_pool_cards: player.draft_pool_cards
    };
  }

  if (action === 'SUBMIT_DECK') {
    const { heart, sideboard } = normalize_heart_and_sideboard();

    if (heart.length < minimum_size) {
      return failure(
        'INVALID_DECK_SIZE',
        `Your Monster Heart must contain at least ${minimum_size} cards.`
      );
    }
    player.monster_heart_cards = heart.map(card => ({ ...card, owner_id: player_id }));
    player.sideboard_cards = sideboard.map(card => ({ ...card, owner_id: player_id }));
    player.selected_heart_ids = heart.map(card => card.instance_id);
    player.draft_pool_cards = [];
    player.is_ready = true;
    game.pending_interaction = null;
    log_action(game, player, 'HEART_LOCKED', {}, {
      heart_count: heart.length,
      sideboard_count: sideboard.length
    });

    const both_players_ready = game.players.p1.is_ready && game.players.p2.is_ready;
    if (both_players_ready) {
      ['p1', 'p2'].forEach(finalize_player_id => {
        const finalize_player = game.players[finalize_player_id];
        finalize_player.deck_building_card_order = finalize_player.draft_pool_cards.map(card => card.instance_id);
        const monster_statistics = finalize_player.selected_monster.stats;
        finalize_player.stats.battle_base = {
          power: Math.max(0, Number(monster_statistics.power) + finalize_player.stats.raising.power),
          resolve: Math.max(0, Number(monster_statistics.resolve) + finalize_player.stats.raising.resolve),
          speed: Math.max(0, Number(monster_statistics.speed) + finalize_player.stats.raising.speed),
          mana: Math.max(0, Number(monster_statistics.mana) + finalize_player.stats.raising.mana),
          faith: Math.max(0, Number(monster_statistics.faith) + finalize_player.stats.raising.faith),
          vitality: Math.max(0, Number(monster_statistics.vitality) + finalize_player.stats.raising.maximum_vitality),
          maximum_vitality: Math.max(0, finalize_player.selected_monster.stats.maximum_vitality
            + Number(finalize_player.stats.raising.maximum_vitality))
        };
        finalize_player.stats.current = {
          power: finalize_player.stats.battle_base.power,
          resolve: finalize_player.stats.battle_base.resolve,
          speed: finalize_player.stats.battle_base.speed,
          mana: finalize_player.stats.battle_base.mana,
          faith: finalize_player.stats.battle_base.faith,
          vitality: finalize_player.stats.battle_base.vitality,
          maximum_vitality: finalize_player.stats.battle_base.maximum_vitality
        };
      });
      const transition_result = transition_to_phase(game, GAME_PHASES.BATTLE_ORDER_SELECTION);
      if (!transition_result.success) return transition_result;
      const { battle_order_selection_phase } = require('./battle-order-phase');
      battle_order_selection_phase(game);
      log_system_text(game, 'PHASE_TRANSITION', 'Both Hearts are locked. Battle order roll-off begins.');
    }

    return {
      success: true,
      state_changed: true,
      monster_heart_cards: player.monster_heart_cards,
      sideboard_cards: player.sideboard_cards,
      ready: player.is_ready,
      both_players_ready
    };
  }

  return failure(
    'DECK_BUILDING_ACTION_NOT_IMPLEMENTED',
    `Deck building action ${action} is not implemented yet.`
  );
}

function draft_bonus_card(game, player_id, payload) {
  if (player_id !== game.bonus_draft_player_id) {
    return failure('INVALID_BONUS_DRAFT_PLAYER', 'Only the Battle loser may draft the bonus card.');
  }
  if (game.bonus_draft_completed) {
    return failure('BONUS_DRAFT_COMPLETED', 'The bonus card has already been drafted.');
  }
  const source_names = {
    river: 'river_cards',
    riverDeck: 'river_deck',
    riverDiscard: 'river_discard_pile'
  };
  const source_name = source_names[payload.source];
  const source_cards = source_name ? game[source_name] : null;
  if (!Array.isArray(source_cards)
      || !Number.isInteger(payload.index)
      || payload.index < 0
      || payload.index >= source_cards.length) {
    return failure('INVALID_BONUS_DRAFT', 'Select a valid bonus card.');
  }

  const player = game.players[player_id];
  const [drafted_card] = source_cards.splice(payload.index, 1);
  drafted_card.is_public = true;
  player.draft_pool_cards.push(drafted_card);
  player.deck_building_card_order.push(drafted_card.instance_id);
  player.selected_heart_ids.push(drafted_card.instance_id);
  game.bonus_draft_completed = true;
  if (payload.source === 'river') fill_river(game, payload.index);
  log_action(game, player, 'DRAFT_BONUS_CARD', payload, { card_id: drafted_card.id });
  return { success: true, state_changed: true, drafted_card };
}

function complete_bonus_level_up(game, player_id, payload) {
  const player = game.players[player_id];
  if (player_id !== game.bonus_draft_player_id) {
    return failure('INVALID_BONUS_LEVEL_UP_PLAYER', 'Only the Battle loser may receive the bonus level-up.');
  }
  if (player.inter_battle_level_up_completed) {
    return failure('BONUS_LEVEL_UP_COMPLETED', 'The bonus level-up has already been used.');
  }
  const allocations = payload.allocations || (payload.stat ? { [payload.stat]: 1 } : null);
  const validation = validate_level_up_allocations(allocations, 1, 1);
  if (!validation.success) {
    return failure('INVALID_LEVEL_UP_ALLOCATION', validation.message);
  }

  apply_level_up_allocations(game, player_id, allocations);
  player.inter_battle_level_up_completed = true;
  for (const [stat] of Object.entries(allocations).filter(([, count]) => count > 0)) {
    log_action(game, player, 'BONUS_LEVEL_UP', payload, { stat });
  }
  return { success: true, state_changed: true, allocations };
}

module.exports = { deck_building_phase, handle_deck_building_action };
