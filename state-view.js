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

function get_deck_search_view(game, player_id, continuation, options, selection) {
  const search_sources = {
    SEARCH_HEART: game.players[player_id].monster_heart_cards,
    DJINN_SEARCH: game.players[player_id].monster_heart_cards,
    MIMIC_HEART: game.players[player_id].monster_heart_cards,
    COUNTER_ATTACK_SEARCH: game.players[player_id].monster_heart_cards,
    MOAI_RELIQUARY: game.players[player_id].reliquary_cards
  };
  const step = continuation.type === 'CARD_EFFECT'
    ? continuation.context.step
    : continuation.step;
  const source_cards = search_sources[step];
  if (!source_cards) return null;
  return {
    title: step === 'MOAI_RELIQUARY'
      ? 'Search your Reliquary'
      : step === 'COUNTER_ATTACK_SEARCH' ? 'Choose an Attack' : 'Search your Heart',
    presentation: 'CARD_TILES',
    options: options
      .filter(option => option.id !== 'SKIP')
      .map(option => ({
        id: option.id,
        card: {
          ...source_cards[option.index],
          is_face_down: false
        }
      })),
    selection,
    cancel_option: options.find(option => option.id === 'SKIP') || null
  };
}

function create_player_state_view(game, requesting_player_id) {
  const view = clone_value(game);
  view.battle_replay = null;
  view.battle_replay_series = [];
  if (view.current_phase === GAME_PHASES.RAISING) {
    const hidden_raising_actions = new Set([
      'TRANSMUTE_ALIGNMENT_DURING_RAISING',
      'TRANSMUTE_MONSTER_DURING_RAISING'
    ]);
    view.combat_log = view.combat_log.filter(
      entry => !hidden_raising_actions.has(entry.action)
    );
  }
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
  if ((view.current_phase === GAME_PHASES.DECK_BUILDING && view.deck_building_mode === 'INTER_BATTLE')
      || view.current_phase === GAME_PHASES.BATTLE_RESULTS) {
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
    if ((continuation.type === 'MONSTER_ABILITY'
        && continuation.step === 'HORANGI_ATTACK')
        || (continuation.type === 'CARD_EFFECT'
        && (['DISCARD_TARGET', 'TERRAFORM_TARGET', 'SHUFFLE_ALIGNMENT_TARGET', 'SHUFFLE_ABODE_TARGET', 'SHUFFLE_MATCHING_TARGET']
          .includes(continuation.context.step)
          || (continuation.context.step === 'ACTION_CHOICE' && options.some(option => (
            option.target || Number.isInteger(option.index)
          )))))) {
      view.pending_interaction.presentation = 'BOARD_TARGETS';
    }
    if (player_id === requesting_player_id) {
      if (continuation.type === 'ICHOR') {
        view.pending_interaction.title = 'Use Ichor?';
        view.pending_interaction.presentation = 'YES_NO';
      }
      if (continuation.type === 'MONSTER_ABILITY') {
        if (continuation.step === 'SLEYEME_ALIGNMENT') {
          view.pending_interaction.title = 'Change Alignment';
          view.pending_interaction.presentation = 'ALIGNMENT_CHOICE';
        } else if (continuation.step === 'HORANGI_ATTACK') {
          view.pending_interaction.title = 'Hunting Eyes';
          view.pending_interaction.presentation = 'BOARD_TARGETS';
        } else if (continuation.step === 'DJINN_DRAW') {
          view.pending_interaction.title = 'Djinn Wish';
        } else if (continuation.step === 'DJINN_WISH') {
          view.pending_interaction.title = 'Choose a Wish';
        } else if (continuation.step === 'MOAI_DISCARD') {
          view.pending_interaction.title = 'Discard a Field Card';
        } else if (continuation.step === 'MOAI_FIELD') {
          view.pending_interaction.title = 'Choose a Field Slot';
        } else if (continuation.step === 'MIMIC_FIELD') {
          view.pending_interaction.title = 'Choose a Field Slot';
        } else if (continuation.step === 'LADDY_DISCARD_RESPONSE') {
          view.pending_interaction.title = '';
        } else {
          view.pending_interaction.title = 'Monster Ability';
        }
      }
      if (continuation.type === 'MONSTER_STAT_CHOICE') {
        view.pending_interaction.title = `Monster Level Up (${continuation.remaining} remaining)`;
        view.pending_interaction.presentation = 'LEVEL_UP_CHOICE';
        view.pending_interaction.level_up_points = continuation.remaining;
        view.pending_interaction.level_up_stats = {
          ...game.players[player_id].stats.current
        };
      }
      if (continuation.type === 'COUNTER_RESPONSE') {
        view.pending_interaction.title = continuation.timing === 'CARD_PLAY'
          ? 'Respond to Card Play'
          : 'Respond to Damage';
        view.pending_interaction.presentation = 'COUNTER_CARDS';
      }
      if (continuation.type === 'COUNTER_FOLLOWUP') {
        view.pending_interaction.title = continuation.step === 'ADRENALINE_STAT'
          ? 'Adrenaline'
          : 'Choose an Attack';
      }
      if (continuation.type === 'START_OF_TURN_TREASURE'
          && continuation.step === 'GILT_BRONZE_BURNER') {
        view.pending_interaction.title = 'Gilt-Bronze Burner';
      }
      if (continuation.type === 'PAYMENT_CHOICE' && !number) {
        view.pending_interaction.title = 'Choose Offerings';
      }
      if (continuation.type === 'PAYMENT_RESOURCE_CHOICE') {
        view.pending_interaction.title = 'Use:';
      }
      if (continuation.type === 'TREASURE_ALIGNMENT_CHOICE') {
        view.pending_interaction.title = 'Select Alignment';
      }
      if (continuation.type === 'CARD_EFFECT') {
        if (continuation.context.step === 'TERRAFORM_ALIGNMENT') {
          view.pending_interaction.title = 'Terraform';
          view.pending_interaction.presentation = 'ALIGNMENT_CHOICE';
        } else if (continuation.context.step === 'MONSTER_ALIGNMENT') {
          view.pending_interaction.title = 'Transmute Alignment';
          view.pending_interaction.presentation = 'ALIGNMENT_CHOICE';
        }
      }
      if (number) {
        view.pending_interaction.number = number;
      } else if (continuation.type === 'COUNTER_RESPONSE') {
        const pass_option = options.find(option => option.id === 'PASS');
        view.pending_interaction.options = options
          .filter(option => option.id !== 'PASS')
          .sort((a, b) => (
            (a.field_index ?? Number.MAX_SAFE_INTEGER)
            - (b.field_index ?? Number.MAX_SAFE_INTEGER)
          ))
          .map(option => ({
            id: option.id,
            card: {
              ...(option.response_type === 'TREASURE'
                ? game.players[player_id].treasures.find(card => (
                  card.instance_id === option.treasure_instance_id
                ))
                : game.players[player_id].field_card_slots[option.field_index]),
              is_face_down: false
            },
            card_id: option.card_id,
            card_name: option.card_name,
            source_card_id: option.source_card_id,
            source_card_name: option.source_card_name,
            ...(continuation.timing === 'DAMAGE' && {
              damage_amount: option.damage_amount,
              damage_kind: option.damage_kind,
              damage_source_id: option.damage_source_id
            }),
            disabled: option.disabled
          }));
        view.pending_interaction.selection = selection;
        view.pending_interaction.pass_option = pass_option;
        view.pending_interaction.counter_timing = continuation.timing;
      } else {
        const search_view = get_deck_search_view(
          game,
          player_id,
          continuation,
          options,
          selection
        );
        if (search_view) {
          Object.assign(view.pending_interaction, search_view);
        } else {
          view.pending_interaction.options = options.map(({ id, label, icon, disabled }) => {
            const option_icon = icon
              ?? (view.pending_interaction.presentation === 'ALIGNMENT_CHOICE'
                ? `/images/icons/${id.toLowerCase()}.png`
                : undefined);
            return {
              id, label: label.charAt(0).toUpperCase() + label.slice(1),
              ...(option_icon === undefined ? {} : { icon: option_icon }),
              ...(disabled === undefined ? {} : { disabled })
            };
          });
          view.pending_interaction.selection = selection;
        }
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
