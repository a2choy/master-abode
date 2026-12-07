const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');

const { create_game, deal_monster_selection_options, GAME_PHASES, validate_game_shape } = require('./game-state');
const {
  create_waiting_state_view,
  create_player_state_view
} = require('./state-view');
const {
  monster_selection_phase,
  handle_monster_selection_action
} = require('./phases/monster-selection-phase');
const { handle_raising_action } = require('./phases/raising-phase');
const { MonsterFanRefillError } = require('./phases/items');
const { handle_deck_building_action } = require('./phases/deck-building-phase');
const { handle_battle_order_action } = require('./phases/battle-order-phase');
const { handle_battle_action } = require('./phases/battle-phase');
const { handle_post_game_action } = require('./post-game');
const GAME_RULES = require('./constants');
const {
  secret_monster_selection_phase,
  handle_secret_monster_selection_action
} = require('./test-mode/monster-selection-phase');
const { handle_secret_raising_action } = require('./test-mode/raising-phase');
const {
  begin_roll_session,
  end_roll_session,
  MulliganPrompt,
  random_value,
  set_active_random_game
} = require('./dice-helper');
const {
  record_battle_replay_event,
  create_battle_replay_session,
  seek_battle_replay,
  undo_battle_turn,
  create_final_monster_export,
  create_series_replay,
  get_battle_replay_event_count
} = require('./replay');
const {
  get_default_game_options,
  validate_game_options
} = require('./game-options');

const default_room_code = 'room code';
const rooms = new Map();
const replay_sessions = new Map();
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.get('/', (request, response) => {
  response.send('Monster Abode Backend is alive!');
});
app.get('/game-options', (request, response) => {
  response.json(get_default_game_options());
});

function get_or_create_room(room_code) {
  let room = rooms.get(room_code);

  if (!room) {
    room = {
      game: null,
      game_options: get_default_game_options(),
      game_options_locked: false,
      is_secret: GAME_RULES.SECRET_LEVEL_ENABLED && room_code === GAME_RULES.SECRET_LEVEL,
      connected_player_sockets: { p1: new Set(), p2: new Set() },
      player_names: { p1: null, p2: null }
    };
    rooms.set(room_code, room);
  }

  return room;
}

function start_game_when_both_players_are_connected(room) {
  const both_players_are_connected = room.connected_player_sockets.p1.size > 0
    && room.connected_player_sockets.p2.size > 0;

  if (!both_players_are_connected || room.game) return;

  room.game = create_game(room.game_options);
  room.game.players.p1.name = room.player_names.p1;
  room.game.players.p2.name = room.player_names.p2;
  if (room.is_secret) {
    secret_monster_selection_phase(room.game);
  } else {
    deal_monster_selection_options(room.game);
    monster_selection_phase(room.game);
  }
}

function join_room(socket, request = {}) {
  const room_code = normalize_room_code(request.room_code || request.roomCode);
  const player_id = request.player_id || request.role;

  if (!['p1', 'p2'].includes(player_id)) {
    socket.emit('join_error', { message: 'Choose Player 1 or Player 2.' });
    return;
  }

  const room = get_or_create_room(room_code);
  if (room.game && player_id === 'p1') {
    socket.emit('join_error', {
      message: 'Game options are locked after the game starts.'
    });
    return;
  }
  if (player_id === 'p1' && request.game_options != null
      && !room.game_options_locked) {
    const options_result = validate_game_options(request.game_options);
    if (!options_result.success) {
      socket.emit('join_error', { message: options_result.message });
      return;
    }
    room.game_options = options_result.options;
    room.game_options_locked = true;
  } else if (player_id === 'p1' && request.game_options == null
      && !room.game_options_locked) {
    room.game_options = get_default_game_options();
    room.game_options_locked = true;
  } else if (player_id === 'p2' && !room.game_options_locked) {
    room.game_options = get_default_game_options();
    room.game_options_locked = true;
  }
  const player_sockets = room.connected_player_sockets[player_id];

  if (player_sockets.size > 0 && !player_sockets.has(socket.id)) {
    socket.emit('join_error', {
      message: `Player ${player_id.slice(1)} is already connected to this room.`
    });
    return;
  }

  const player_name_result = choose_player_name(room, player_id, request.player_name);
  if (!player_name_result.success) {
    socket.emit('join_error', { message: player_name_result.message });
    return;
  }
  const player_name = player_name_result.name;
  room.player_names[player_id] = player_name;
  player_sockets.add(socket.id);
  socket.data.room_code = room_code;
  socket.data.player_id = player_id;
  socket.data.player_name = player_name;
  socket.join(room_code);

  if (room.game?.players?.[player_id]) {
    room.game.players[player_id].name = player_name;
  }

  start_game_when_both_players_are_connected(room);
  if (room.game?.players?.[player_id]) {
    room.game.players[player_id].name = player_name;
  }
  send_state_to_socket(socket, room);
  broadcast_room_state(room_code);
}

function choose_player_name(room, player_id, incoming_name) {
  const requested_name = typeof incoming_name === 'string' ? incoming_name.trim() : '';
  const opponent_id = player_id === 'p1' ? 'p2' : 'p1';
  const opponent_name = room.player_names[opponent_id];

  if (requested_name) {
    if (names_match(requested_name, opponent_name)) {
      return {
        success: false,
        message: `The name "${opponent_name}" is already in use. Choose a different name.`
      };
    }
    return { success: true, name: requested_name };
  }

  const available_names = GAME_RULES.DEFAULT_PLAYER_NAMES.filter(name => (
    !names_match(name, opponent_name)
  ));
  if (available_names.length === 0) throw new Error('No default player names are available.');

  return {
    success: true,
    name: available_names[Math.floor(random_value() * available_names.length)]
  };
}

function names_match(first_name, second_name) {
  return typeof first_name === 'string' && typeof second_name === 'string'
    && first_name.toLocaleLowerCase() === second_name.toLocaleLowerCase();
}

function handle_player_action(socket, request, acknowledge) {
  const acknowledge_action = typeof acknowledge === 'function' ? acknowledge : () => {};
  const room = rooms.get(socket.data.room_code);

  if (!room?.game) {
    acknowledge_action({
      success: false,
      error_code: 'WAITING_FOR_OTHER_PLAYER',
      message: 'The game is waiting for the other player to connect.'
    });
    return;
  }

  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    acknowledge_action({ success: false, message: 'Invalid action request.' });
    return;
  }

  let result;
  const phase_before = room.game.current_phase;
  if (phase_before === GAME_PHASES.BATTLE && request.action === 'UNDO_TURN') {
    result = undo_battle_turn(room.game);
    acknowledge_action(result);
    if (result.success && result.state_changed) {
      broadcast_room_state(socket.data.room_code);
    }
    return;
  }
  try {
    result = route_action(room.game, socket.data.player_id, request, room.is_secret);
  } catch (error) {
    if (typeof MonsterFanRefillError === 'function'
        && error instanceof MonsterFanRefillError) {
      acknowledge_action({ success: false, state_changed: false, error_code: 'RIVER_REFILL_FAILED', message: error.message });
      return;
    }
    throw error;
  }
  acknowledge_action(result);

  if (result.success && result.state_changed) {
    if (phase_before === GAME_PHASES.BATTLE) {
      record_battle_replay_event(
        room.game,
        socket.data.player_id,
        request
      );
    }
    broadcast_room_state(socket.data.room_code);
  }
}

function route_action(game, player_id, request, is_secret = false) {
  if (!validate_game_shape(game)) {
    return {
      success: false,
      state_changed: false,
      error_code: 'INVALID_GAME_STATE',
      message: 'The game state is invalid.'
    };
  }

  if (game.pending_interaction && game.pending_interaction.type === 'MULLIGAN_CHOICE') {
    const interaction = game.pending_interaction;
    if (request.action !== 'RESOLVE_MULLIGAN') {
      return { success: false, state_changed: false, error_code: 'PENDING_INTERACTION', message: 'Resolve the pending interaction first.' };
    }
    if (player_id !== interaction.player_id) {
      return { success: false, state_changed: false, error_code: 'INVALID_PLAYER', message: 'Only the rolling player can make this choice.' };
    }
    if (!request.payload || !['YES', 'NO'].includes(request.payload.choice)) {
      return { success: false, state_changed: false, error_code: 'INVALID_CHOICE', message: 'Choose Yes or No.' };
    }
    const replay = interaction.replay;
    return execute_roll_action(game, replay.snapshot, replay.player_id, replay.request, replay.is_secret,
      replay.random_values, [...replay.choices, request.payload.choice]);
  }

  set_active_random_game(game);
  try {
    const has_cube = Object.values(game.players).some(player => (
      player.inventory_items.some(item => item.effect_type === 'REROLL_DICE')
    ));
    if (has_cube && (!game.pending_interaction || game.pending_interaction.type !== 'DRAFT_DISCARD')) {
      const snapshot = JSON.parse(JSON.stringify(game));
      return execute_roll_action(game, snapshot, player_id, request, is_secret, [], []);
    }
    return dispatch_action(game, player_id, request, is_secret);
  } finally {
    set_active_random_game(null);
  }
}

function execute_roll_action(game, snapshot, player_id, request, is_secret, random_values, choices) {
  const candidate = JSON.parse(JSON.stringify(snapshot));
  const session = begin_roll_session(candidate, [...random_values], choices);
  let result;
  let prompt;
  try {
    result = dispatch_action(candidate, player_id, request, is_secret);
  } catch (error) {
    if (!(error instanceof MulliganPrompt)) throw error;
    prompt = error;
  } finally {
    end_roll_session();
  }
  if (prompt) {
    candidate.pending_interaction = {
      type: 'MULLIGAN_CHOICE', player_id: prompt.player_id, roll: prompt.roll,
      replay: { snapshot, player_id, request, is_secret, random_values: session.random_values, choices }
    };
    Object.assign(game, candidate);
    return { success: true, state_changed: true };
  }
  if (session.choice_index !== choices.length || session.random_index !== session.random_values.length) {
    throw new Error('Mulligan Cube replay did not consume the recorded choices and random values.');
  }
  if (result.success && result.state_changed) Object.assign(game, candidate);
  return result;
}

function dispatch_action(game, player_id, request, is_secret) {
  const action = request.action;
  const payload = request.payload || {};

  if (action === 'SET_CARD_BACK') {
    const card_back_images = {
      FACEDOWN_TEAL: '/images/facedown/cardback_map_1.webp',
      FACEDOWN_PINK: '/images/facedown/cardback_map_2.webp',
      FACEDOWN_PURPLE: '/images/facedown/cardback_map_3.webp',
      FACEDOWN_LIGHT_GREEN: '/images/facedown/cardback_map_4.webp'
    };
    const image = card_back_images[payload.color];
    if (!image) {
      return {
        success: false,
        state_changed: false,
        error_code: 'INVALID_CARD_BACK',
        message: 'Select a valid face-down card back.'
      };
    }
    game.players[player_id].face_down_card_back_image = image;
    return { success: true, state_changed: true };
  }

  if (game.current_phase === GAME_PHASES.MONSTER_SELECTION) {
    if (is_secret) return handle_secret_monster_selection_action(game, player_id, action, payload);
    return handle_monster_selection_action(game, player_id, action, payload);
  }
  if (game.current_phase === GAME_PHASES.RAISING) {
    if (is_secret) return handle_secret_raising_action(game, player_id, action, payload);
    return handle_raising_action(game, player_id, action, payload);
  }
  if (game.current_phase === GAME_PHASES.DECK_BUILDING) {
    return handle_deck_building_action(game, player_id, action, payload);
  }
  if (game.current_phase === GAME_PHASES.BATTLE_ORDER_SELECTION) {
    return handle_battle_order_action(game, player_id, action, payload);
  }
  if (game.current_phase === GAME_PHASES.BATTLE) {
    return handle_battle_action(game, player_id, action, payload);
  }
  if (game.current_phase === GAME_PHASES.BATTLE_RESULTS) {
    return handle_post_game_action(game, player_id, action);
  }

  return {
    success: false,
    state_changed: false,
    error_code: 'UNSUPPORTED_GAME_PHASE',
    message: `No action handler exists for ${game.current_phase}.`
  };
}

function send_replay_state(socket, session) {
  socket.emit('replay_state_update', {
    game: create_player_state_view(session.game, 'p1').game,
    position: session.position,
    event_count: get_battle_replay_event_count(session.replay)
  });
}

function handle_load_replay(socket, replay_file, acknowledge) {
    const acknowledge_action = typeof acknowledge === 'function' ? acknowledge : () => {};
    try {
      const session = create_battle_replay_session(replay_file);
      replay_sessions.set(socket.id, session);
      socket.data.player_id = 'p1';
      send_replay_state(socket, session);
      acknowledge_action({
        success: true,
        position: session.position,
        event_count: get_battle_replay_event_count(session.replay)
      });
    } catch (error) {
      acknowledge_action({ success: false, message: error.message });
    }
}

function handle_seek_replay(socket, target_position, acknowledge) {
    const acknowledge_action = typeof acknowledge === 'function' ? acknowledge : () => {};
    const session = replay_sessions.get(socket.id);
    if (!session) {
      acknowledge_action({ success: false, message: 'Load a replay file first.' });
      return;
    }
    try {
      seek_battle_replay(session, target_position, (game, player_id, request) => (
        route_action(game, player_id, request, false)
      ));
      send_replay_state(socket, session);
      acknowledge_action({
        success: true,
        position: session.position,
        event_count: get_battle_replay_event_count(session.replay)
      });
    } catch (error) {
      acknowledge_action({ success: false, message: error.message });
    }
}

function handle_download_replay(socket, acknowledge) {
    const acknowledge_action = typeof acknowledge === 'function' ? acknowledge : () => {};
    const room = rooms.get(socket.data.room_code);
    if (!room?.game?.battle_replay) {
      acknowledge_action({ success: false, message: 'No Battle replay is available.' });
      return;
    }
    acknowledge_action({
      success: true,
      replay: create_series_replay(room.game)
    });
}

function handle_download_monster(socket, acknowledge) {
    const acknowledge_action = typeof acknowledge === 'function' ? acknowledge : () => {};
    const room = rooms.get(socket.data.room_code);
    if (!room?.game || room.game.current_phase !== GAME_PHASES.BATTLE_RESULTS) {
      acknowledge_action({
        success: false,
        message: 'Monster download is only available after a Battle.'
      });
      return;
    }
    try {
      acknowledge_action({
        success: true,
        monster_export: create_final_monster_export(
          room.game,
          socket.data.player_id
        )
      });
    } catch (error) {
      acknowledge_action({ success: false, message: error.message });
    }
}

function send_state_to_socket(socket, room) {
  if (!room.game) {
    socket.emit('game_state_update', create_waiting_state_view(socket.data.player_id));
    return;
  }
  socket.emit(
    'game_state_update',
    { ...create_player_state_view(room.game, socket.data.player_id), is_secret: room.is_secret }
  );
}

function broadcast_room_state(room_code) {
  const room = rooms.get(room_code);
  if (!room) return;

  for (const player_id of ['p1', 'p2']) {
    const state_view = room.game
      ? { ...create_player_state_view(room.game, player_id), is_secret: room.is_secret }
      : create_waiting_state_view(player_id);

    for (const socket_id of room.connected_player_sockets[player_id]) {
      io.sockets.sockets.get(socket_id)?.emit('game_state_update', state_view);
    }
  }
}

function handle_disconnect(socket) {
  replay_sessions.delete(socket.id);
  const room = rooms.get(socket.data.room_code);
  const player_id = socket.data.player_id;
  if (!room?.connected_player_sockets[player_id]) return;

  room.connected_player_sockets[player_id].delete(socket.id);
  if (room.connected_player_sockets.p1.size === 0
      && room.connected_player_sockets.p2.size === 0) {
    rooms.delete(socket.data.room_code);
  }
}

function normalize_room_code(requested_room_code) {
  if (typeof requested_room_code !== 'string') return default_room_code;
  return requested_room_code.trim() || default_room_code;
}

io.on('connection', socket => {
  socket.on('join_room', request => join_room(socket, request));
  socket.on('player_action', (request, acknowledge) => (
    handle_player_action(socket, request, acknowledge)
  ));
  socket.on('load_replay', (replay_file, acknowledge) => (
    handle_load_replay(socket, replay_file, acknowledge)
  ));
  socket.on('seek_replay', (target_position, acknowledge) => (
    handle_seek_replay(socket, target_position, acknowledge)
  ));
  socket.on('download_replay', acknowledge => (
    handle_download_replay(socket, acknowledge)
  ));
  socket.on('download_monster', acknowledge => (
    handle_download_monster(socket, acknowledge)
  ));
  socket.on('disconnect', () => handle_disconnect(socket));
});

const port = process.env.PORT || 3001;
if (require.main === module) {
  server.listen(port, () => {
    console.log(`MASTER ABODE Backend running on port ${port}`);
  });
}

module.exports = {
  app,
  server,
  io,
  rooms,
  get_or_create_room,
  choose_player_name,
  route_action
};
