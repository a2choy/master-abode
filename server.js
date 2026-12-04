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
const { handle_battle_results_action } = require('./phases/battle-results-phase');
const GAME_RULES = require('./constants');
const {
  secret_monster_selection_phase,
  handle_secret_monster_selection_action
} = require('./test-mode/monster-selection-phase');
const { handle_secret_raising_action } = require('./test-mode/raising-phase');
const { begin_roll_session, end_roll_session, MulliganPrompt, random_value } = require('./dice-helper');

const default_room_code = 'room code';
const rooms = new Map();
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.get('/', (request, response) => {
  response.send('Monster Abode Backend is alive!');
});

function get_or_create_room(room_code) {
  let room = rooms.get(room_code);

  if (!room) {
    room = {
      game: null,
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

  room.game = create_game();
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

  const has_cube = Object.values(game.players).some(player => (
    player.inventory_items.some(item => item.effect_type === 'REROLL_DICE')
  ));
  if (has_cube && (!game.pending_interaction || game.pending_interaction.type !== 'DRAFT_DISCARD')) {
    const snapshot = JSON.parse(JSON.stringify(game));
    return execute_roll_action(game, snapshot, player_id, request, is_secret, [], []);
  }
  return dispatch_action(game, player_id, request, is_secret);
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
    return handle_battle_results_action(game, player_id, action, payload);
  }

  return {
    success: false,
    state_changed: false,
    error_code: 'UNSUPPORTED_GAME_PHASE',
    message: `No action handler exists for ${game.current_phase}.`
  };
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
