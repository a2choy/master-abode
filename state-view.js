function clone_value(value) {
  return JSON.parse(JSON.stringify(value));
}

function create_waiting_state_view(player_id) {
  return {
    room_status: 'WAITING_FOR_OTHER_PLAYER',
    connected_player_id: player_id,
    current_phase: null,
    game: null
  };
}

function create_player_state_view(game, requesting_player_id) {
  const view = clone_value(game);
  const opponent_player_id = requesting_player_id === 'p1' ? 'p2' : 'p1';
  const opponent_player = view.players[opponent_player_id];

  opponent_player.offered_monster_cards = opponent_player.offered_monster_cards
    .map(() => ({ hidden: true }));
  opponent_player.hand_cards = opponent_player.hand_cards.map(() => ({ hidden: true }));
  opponent_player.monster_heart_cards = opponent_player.monster_heart_cards
    .map(() => ({ hidden: true }));
  opponent_player.inventory_items = opponent_player.inventory_items
    .map(() => ({ hidden: true }));
  opponent_player.selected_monster = opponent_player.selected_monster
    ? { hidden: true }
    : null;

  view.monster_selection_deck = [];
  view.monster_card_database = [];
  view.item_deck = [];
  view.abode_deck = [];
  view.pending_interaction_stack = [];

  return {
    room_status: 'GAME_STARTED',
    game: view
  };
}

module.exports = {
  create_waiting_state_view,
  create_player_state_view
};
