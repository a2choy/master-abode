const { create_game } = require('./game-state');
const { GAME_PHASES } = require('./game-state');
const { get_battle_card_options, get_activatable_field_slots } = require('./phases/battle-phase');

function clone_value(value) {
  return JSON.parse(JSON.stringify(value));
}

function create_waiting_state_view(player_id) {
  const waiting_game = create_game();
  waiting_game.players[player_id].is_ready = true;

  return {
    room_status: 'WAITING_FOR_OTHER_PLAYER',
    connected_player_id: player_id,
    current_phase: waiting_game.current_phase,
    game: waiting_game
  };
}

function create_player_state_view(game, requesting_player_id) {
  const view = clone_value(game);
  const opponent_player_id = requesting_player_id === 'p1' ? 'p2' : 'p1';
  const opponent_player = view.players[opponent_player_id];

  opponent_player.offered_monster_cards = opponent_player.offered_monster_cards
    .map(() => ({ hidden: true }));
  opponent_player.hand_cards = opponent_player.hand_cards.map(() => ({ hidden: true }));
  opponent_player.reliquary_cards = opponent_player.reliquary_cards.map(() => ({ hidden: true }));
  opponent_player.monster_heart_cards = opponent_player.monster_heart_cards
    .map(() => ({ hidden: true }));
  opponent_player.field_card_slots = opponent_player.field_card_slots
    .map(card => card && card.is_face_down ? { is_face_down: true } : card);
  if (view.current_phase === GAME_PHASES.DECK_BUILDING && view.deck_building_mode === 'INTER_BATTLE') {
    opponent_player.draft_pool_cards = opponent_player.draft_pool_cards.map(() => ({ hidden: true }));
  }
  if (view.current_phase === GAME_PHASES.BATTLE) {
    view.battleCardOptions = get_battle_card_options(game, requesting_player_id);
    view.activatableFieldSlots = get_activatable_field_slots(game, requesting_player_id);
  }
  if (view.current_phase === GAME_PHASES.MONSTER_SELECTION) {
    opponent_player.selected_monster = opponent_player.selected_monster
      ? { hidden: true }
      : null;
  }

  view.monster_selection_deck = [];
  view.item_deck = [];
  view.abode_deck = [];
  view.pending_interaction_stack = [];
  if (view.pending_interaction && view.pending_interaction.type === 'MULLIGAN_CHOICE') {
    const { type, player_id, roll } = view.pending_interaction;
    view.pending_interaction = { type, player_id };
    if (player_id === requesting_player_id) {
      view.pending_interaction.title = 'Use Mulligan Cube?';
      view.pending_interaction.presentation = 'YES_NO';
      view.pending_interaction.options = [{ id: 'YES', label: 'Yes' }, { id: 'NO', label: 'No' }];
      view.pending_interaction.roll = roll;
    }
  }
  if (view.pending_interaction && view.pending_interaction.type === 'MONSTER_FAN_SELECTION') {
    const { type, player_id } = view.pending_interaction;
    view.pending_interaction = { type, player_id };
  }
  if (view.pending_interaction && view.pending_interaction.type === 'BATTLE_CHOICE') {
    const { type, player_id, options, selection, number, continuation } = view.pending_interaction;
    view.pending_interaction = { type, player_id };
    if ((continuation.type === 'MONSTER_ABILITY' && continuation.step === 'DEVA_TARGET')
        || (continuation.type === 'CARD_EFFECT'
        && (['DISCARD_TARGET', 'TERRAFORM_TARGET', 'SHUFFLE_ALIGNMENT_TARGET', 'SHUFFLE_ABODE_TARGET', 'SHUFFLE_MATCHING_TARGET']
          .includes(continuation.context.step)
          || (continuation.context.step === 'ACTION_CHOICE' && options.every(option => (
            option.id === 'DONE' || option.target || (option.action_id && Number.isInteger(option.index))
          )))))) {
      view.pending_interaction.presentation = 'BOARD_TARGETS';
    }
    if (player_id === requesting_player_id) {
      if (continuation.type === 'ICHOR') {
        view.pending_interaction.title = 'Use Ichor?';
        view.pending_interaction.presentation = 'YES_NO';
      }
      if (continuation.type === 'MONSTER_ABILITY') {
        view.pending_interaction.title = continuation.step === 'SLEYEME_ALIGNMENT' ? 'Change Alignment' : 'Terraform';
      }
      if (continuation.type === 'CARD_EFFECT') {
        if (continuation.context.step === 'TERRAFORM_ALIGNMENT') {
          view.pending_interaction.title = 'Terraform';
        } else if (continuation.context.step === 'MONSTER_ALIGNMENT') {
          view.pending_interaction.title = 'Transmute Alignment';
        }
      }
      if (number) {
        view.pending_interaction.number = number;
      } else if (continuation.type === 'CARD_EFFECT' && continuation.context.step === 'SEARCH_HEART') {
        view.pending_interaction.presentation = 'CARD_TILES';
        view.pending_interaction.options = options.map(option => ({
          id: option.id,
          card: { ...game.players[player_id].monster_heart_cards[option.index], is_face_down: false }
        }));
        view.pending_interaction.selection = selection;
      } else {
        view.pending_interaction.options = options.map(({ id, label, disabled }) => ({
          id, label: label.charAt(0).toUpperCase() + label.slice(1),
          ...(disabled === undefined ? {} : { disabled })
        }));
        view.pending_interaction.selection = selection;
      }
    }
  }

  return {
    room_status: 'GAME_STARTED',
    game: view
  };
}

module.exports = {
  create_waiting_state_view,
  create_player_state_view
};
