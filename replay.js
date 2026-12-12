function create_battle_replay(game) {
  if (game.battle_replay) {
    game.battle_replay_series.push(structuredClone(game.battle_replay));
  }
  const battle_start_state = structuredClone({
    ...game,
    battle_replay: null,
    battle_replay_series: []
  });

  game.battle_replay = {
    battle_number: game.battle_number,
    player_names: {
      p1: game.players.p1.name,
      p2: game.players.p2.name
    },
    battle_start_state,
    events: [],
    turn_snapshots: []
  };
}

function to_snake_case(value) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

function normalize_battle_action_payload(value) {
  if (Array.isArray(value)) {
    return value.map(normalize_battle_action_payload);
  }
  if (!value || typeof value !== 'object') return value;
  const renamed_keys = {
    cardIndex: 'hand_card_index',
    zoneIndex: 'field_zone_index',
    abodeSlot: 'abode_slot_index'
  };
  return Object.fromEntries(
    Object.entries(value).map(([key, nested_value]) => [
      renamed_keys[key] || to_snake_case(key),
      normalize_battle_action_payload(nested_value)
    ])
  );
}

function record_battle_replay_event(game, player_id, request) {
  if (!game.battle_replay) {
    throw new Error('Battle replay must be initialized before recording events.');
  }
  game.battle_replay.events.push({
    event_id: game.battle_replay.events.length + 1,
    player_id,
    action: to_snake_case(request.action),
    payload: normalize_battle_action_payload(request.payload || {})
  });
}

function create_final_monster_export(game, player_id) {
  const player = game.players[player_id];
  if (!player?.selected_monster) {
    throw new Error('The player does not have a selected Monster.');
  }
  const selected_heart_ids = new Set(player.selected_heart_ids);
  const available_cards = [
    ...player.draft_pool_cards,
    ...player.monster_heart_cards,
    ...player.sideboard_cards,
    ...player.hand_cards,
    ...player.reliquary_cards,
    ...player.field_card_slots.filter(Boolean),
    ...player.treasures
  ];
  const card_by_instance_id = new Map(
    available_cards.map(card => [card.instance_id, card])
  );
  const final_locked_heart = player.selected_heart_ids
    .map(instance_id => card_by_instance_id.get(instance_id))
    .filter(Boolean);
  if (final_locked_heart.length !== selected_heart_ids.size) {
    throw new Error('The final locked Heart could not be reconstructed.');
  }
  return {
    player_id,
    player_name: player.name,
    selected_monster: structuredClone(player.selected_monster),
    final_base_stats: structuredClone(player.stats.battle_base),
    final_locked_heart: structuredClone(final_locked_heart)
  };
}

function capture_battle_turn_snapshot(game) {
  if (!game.battle_replay) return;
  const state = structuredClone({
    ...game,
    battle_replay: null
  });
  game.battle_replay.turn_snapshots.push({
    battle_number: game.battle_number,
    turn_number: game.current_battle_turn_number,
    active_player_id: game.active_player_id,
    event_count: game.battle_replay.events.length,
    state
  });
}

function undo_battle_turn(game) {
  const replay = game.battle_replay;
  if (!replay || replay.turn_snapshots.length === 0) {
    return {
      success: false,
      state_changed: false,
      error_code: 'NO_BATTLE_TURN_SNAPSHOT',
      message: 'There is no Battle turn snapshot to restore.'
    };
  }
  const snapshot = replay.turn_snapshots.at(-1);
  const retained_replay = structuredClone(replay);
  retained_replay.events = retained_replay.events.slice(0, snapshot.event_count);
  retained_replay.turn_snapshots = retained_replay.turn_snapshots;
  Object.assign(game, structuredClone(snapshot.state));
  game.battle_replay = retained_replay;
  return {
    success: true,
    state_changed: true,
    turn_number: snapshot.turn_number,
    active_player_id: snapshot.active_player_id
  };
}

function to_camel_case(value) {
  return value.replace(/_([a-z0-9])/g, (_, character) => character.toUpperCase());
}

function denormalize_battle_action_payload(value) {
  if (Array.isArray(value)) {
    return value.map(denormalize_battle_action_payload);
  }
  if (!value || typeof value !== 'object') return value;
  const renamed_keys = {
    hand_card_index: 'cardIndex',
    field_zone_index: 'zoneIndex',
    abode_slot_index: 'abodeSlot'
  };
  return Object.fromEntries(
    Object.entries(value).map(([key, nested_value]) => [
      renamed_keys[key] || to_camel_case(key),
      denormalize_battle_action_payload(nested_value)
    ])
  );
}

function validate_battle_replay_file(replay_file) {
  const replay = replay_file?.battle_replay ?? replay_file;
  if (!replay || typeof replay !== 'object') {
    throw new Error('Replay file is missing Battle replay data.');
  }
  if (Array.isArray(replay.battles)) {
    if (replay.battles.length === 0
        || replay.battles.some(battle => (
          !battle.battle_start_state
          || !Array.isArray(battle.events)
          || battle.battle_start_state.current_phase !== 'BATTLE'
        ))) {
      throw new Error('Replay file contains an invalid Battle entry.');
    }
    return replay;
  }
  if (!replay.battle_start_state
      || !Array.isArray(replay.events)
      || replay.battle_start_state.current_phase !== 'BATTLE') {
    throw new Error('Replay file does not contain a valid Battle start state.');
  }
  return replay;
}

function create_battle_replay_session(replay_file) {
  const replay = structuredClone(validate_battle_replay_file(replay_file));
  const battles = replay.battles || [replay];
  return {
    replay,
    position: 0,
    game: structuredClone(battles[0].battle_start_state)
  };
}

function seek_battle_replay(session, target_position, dispatch_action) {
  const requested_position = Number(target_position);
  if (!Number.isInteger(requested_position)
      || requested_position < 0
      || requested_position > get_battle_replay_event_count(session.replay)) {
    throw new Error('Replay position is invalid.');
  }

  const battles = session.replay.battles || [session.replay];
  let events_before_battle = 0;
  let selected_battle = battles[0];
  let position_in_battle = requested_position;
  for (const battle of battles) {
    const events_after_battle = events_before_battle + battle.events.length;
    if (requested_position <= events_after_battle) {
      selected_battle = battle;
      position_in_battle = requested_position - events_before_battle;
      break;
    }
    events_before_battle = events_after_battle;
  }
  const game = structuredClone(selected_battle.battle_start_state);
  for (let index = 0; index < position_in_battle; index += 1) {
    const event = selected_battle.events[index];
    const result = dispatch_action(game, event.player_id, {
      action: event.action.toUpperCase(),
      payload: denormalize_battle_action_payload(event.payload)
    });
    if (!result?.success || !result?.state_changed) {
      throw new Error(
        `Replay event ${events_before_battle + index + 1} failed: ${result?.message || 'Unknown error'}.`
      );
    }
  }
  session.game = game;
  session.position = requested_position;
  return session.game;
}

function get_battle_replay_event_count(replay) {
  const battles = replay.battles || [replay];
  return battles.reduce((total, battle) => total + battle.events.length, 0);
}

function create_series_replay(game) {
  const battles = [
    ...game.battle_replay_series,
    ...(game.battle_replay ? [game.battle_replay] : [])
  ].map(battle => {
    const replay_battle = structuredClone(battle);
    replay_battle.turn_snapshots = [];
    replay_battle.battle_start_state.battle_replay = null;
    replay_battle.battle_start_state.battle_replay_series = [];
    return {
      battle_number: replay_battle.battle_number,
      player_names: replay_battle.player_names,
      battle_start_state: replay_battle.battle_start_state,
      events: replay_battle.events
    };
  });
  return {
    replay_version: 2,
    player_names: {
      p1: game.players.p1.name,
      p2: game.players.p2.name
    },
    battles
  };
}

module.exports = {
  create_battle_replay,
  normalize_battle_action_payload,
  denormalize_battle_action_payload,
  record_battle_replay_event,
  create_final_monster_export,
  capture_battle_turn_snapshot,
  undo_battle_turn,
  create_series_replay,
  get_battle_replay_event_count,
  create_battle_replay_session,
  seek_battle_replay
};
