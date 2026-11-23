const { request_deck_selection } = require('../decks');

function draft_from_source(
  game, player_id, payload, source, type, source_name, empty_code, selection_code,
  selection_limit = source.length
) {
  const player = game.players[player_id];
  if (!player) {
    return { success: false, state_changed: false, error_code: 'INVALID_PLAYER', message: 'Player not found.' };
  }
  if (source.length === 0) {
    return { success: false, state_changed: false, error_code: empty_code, message: `There are no cards in the ${source_name}.` };
  }

  const pending_interaction = game.pending_interaction;
  const pending_selection = pending_interaction
    && pending_interaction.type === type && pending_interaction.player_id === player_id;

  if (payload.selected_indices !== undefined) {
    if (!Array.isArray(payload.selected_indices)
        || payload.selected_indices.length !== 1
        || !Number.isInteger(payload.selected_indices[0])
        || payload.selected_indices[0] < 0
        || payload.selected_indices[0] >= Math.min(source.length, selection_limit)) {
      return { success: false, state_changed: false, error_code: selection_code, message: `Select a valid card from the ${source_name}.` };
    }

    const selection = pending_selection
      ? pending_interaction.selection
      : request_deck_selection(source, player.draft_pool_cards, 1, 1);
    const drafted_card = selection.resolve(payload.selected_indices).selected_cards[0];
    drafted_card.is_public = true;
    if (pending_selection) game.pending_interaction = null;
    return { success: true, state_changed: true, drafted_card };
  }

  if (pending_interaction && !pending_selection) {
    return { success: false, state_changed: false, error_code: 'PENDING_INTERACTION', message: 'Another interaction must be resolved first.' };
  }
  const selection = request_deck_selection(source, player.draft_pool_cards, 1, 1);
  game.pending_interaction = { type, player_id, selection };
  return { success: true, state_changed: true, pending_interaction: game.pending_interaction };
}

function draft_discard(game, player_id, payload = {}) {
  return draft_from_source(game, player_id, payload, game.river_discard_pile, 'DRAFT_DISCARD',
    'river discard pile', 'NO_DISCARD_CARDS', 'INVALID_DISCARD_SELECTION');
}

function draft_river_deck(game, player_id, payload = {}) {
  return draft_from_source(game, player_id, payload, game.river_deck, 'DRAFT_RIVER_DECK',
    'top 10 cards of the river deck', 'NO_RIVER_DECK_CARDS', 'INVALID_RIVER_DECK_SELECTION', 10);
}

module.exports = { draft_discard, draft_river_deck };
