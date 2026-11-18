const GAME_RULES = require('../constants');
const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { battle_phase } = require('./battle-phase');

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
      && game.bonus_draft_player_id !== null
      && (!game.bonus_draft_completed || !game.battle_order_choice_completed)) {
    return failure(
      'INTER_BATTLE_CHOICES_NOT_IMPLEMENTED',
      'The Battle loser must choose a bonus card and turn order; those choices are not implemented yet.'
    );
  }

  const minimum_size = GAME_RULES.MIN_MONSTER_HEART_SIZE;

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
    player.draft_pool_cards = [];
    player.is_ready = true;
    game.pending_interaction = null;

    const both_players_ready = game.players.p1.is_ready && game.players.p2.is_ready;
    if (both_players_ready) {
      const transition_result = transition_to_phase(game, GAME_PHASES.BATTLE);
      if (!transition_result.success) return transition_result;
      battle_phase(game);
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

module.exports = { deck_building_phase, handle_deck_building_action };
