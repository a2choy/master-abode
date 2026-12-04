const GAME_RULES = require('../constants');
const { GAME_PHASES } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { fill_river } = require('../decks');
const { level_up } = require('../player-statistics');
const { log_action } = require('../log-and-replay');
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
      && game.bonus_draft_player_id !== null) {
    const bonus_player = game.players[game.bonus_draft_player_id];
    if (action === 'DRAFT_BONUS_CARD') {
      return draft_bonus_card(game, player_id, payload);
    }
    if (action === 'LEVEL_UP') {
      return complete_bonus_level_up(game, player_id, payload);
    }
    if (action === 'CHOOSE_BATTLE_ORDER') {
      return choose_battle_order(game, player_id, payload);
    }
    if (!game.bonus_draft_completed
        || !bonus_player.inter_battle_level_up_completed
        || !game.battle_order_choice_completed) {
      return failure(
        'INTER_BATTLE_CHOICES_INCOMPLETE',
        'The Battle loser must draft a bonus card, level up once, and choose turn order.'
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
    if (game.deck_building_mode === 'INTER_BATTLE'
        && player_id === game.bonus_draft_player_id
        && !heart.some(card => (
          card.instance_id === player.bonus_heart_card_instance_id
        ))) {
      return failure(
        'BONUS_CARD_REQUIRED',
        'The inter-Battle bonus card must be included in your Monster Heart.'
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
  player.bonus_heart_card_instance_id = drafted_card.instance_id;
  game.bonus_draft_completed = true;
  if (payload.source === 'river') fill_river(game);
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
  if (!Object.hasOwn(player.stats.raising, payload.stat)) {
    return failure('INVALID_LEVEL_UP_STAT', 'Select a valid stat to level up.');
  }

  level_up(game, player_id, payload.stat);
  player.inter_battle_level_up_completed = true;
  log_action(game, player, 'BONUS_LEVEL_UP', payload, { stat: payload.stat });
  return { success: true, state_changed: true, stat: payload.stat };
}

function choose_battle_order(game, player_id, payload) {
  if (player_id !== game.battle_order_chooser_player_id) {
    return failure('INVALID_BATTLE_ORDER_PLAYER', 'Only the Battle loser may choose the next turn order.');
  }
  if (game.battle_order_choice_completed) {
    return failure('BATTLE_ORDER_CHOICE_COMPLETED', 'The next Battle order has already been chosen.');
  }
  if (typeof payload.go_first !== 'boolean') {
    return failure('INVALID_BATTLE_ORDER', 'Choose whether to go first or second.');
  }
  const opponent_id = player_id === 'p1' ? 'p2' : 'p1';
  game.next_battle_first_player_id = payload.go_first ? player_id : opponent_id;
  game.battle_order_choice_completed = true;
  return { success: true, state_changed: true, first_player_id: game.next_battle_first_player_id };
}

module.exports = { deck_building_phase, handle_deck_building_action };
