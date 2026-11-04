// HTTP and Socket.IO server that owns game rooms and routes player actions.
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const GAME_RULES = require('./constants');
const cardDB = require('./cards');
const random = require('./random');
const decks = require('./decks');
const engine = require('./engine');
const raising = require('./raising');
const {
  MULLIGAN_ITEM_ID,
  get_mulligan_rolls,
  get_mulligan_eligible_player,
  create_mulligan_interaction,
  is_valid_mulligan_roll
} = require('./mulligan');
const { handleGMOverride } = require('./gm');
const {
  initialize_battle_board,
  begin_battle_order_roll_off,
  finish_battle,
  advance_battle_turn,
  handle_battle_action
} = require('./battle');
const { handleTestModeAction, canResetGame } = require('./testMode');
const { push_log } = require('./logs');

const DEFAULT_ROOM_CODE = 'room code';
const FACE_DOWN_CARD_BACK_IMAGES = [
  '/images/facedown/cardback_map_1.webp',
  '/images/facedown/cardback_map_2.webp',
  '/images/facedown/cardback_map_3.webp',
  '/images/facedown/cardback_map_4.webp'
];
const FACE_DOWN_CARD_BACK_OPTIONS = {
  FACEDOWN_TEAL: FACE_DOWN_CARD_BACK_IMAGES[0],
  FACEDOWN_PINK: FACE_DOWN_CARD_BACK_IMAGES[1],
  FACEDOWN_PURPLE: FACE_DOWN_CARD_BACK_IMAGES[2],
  FACEDOWN_LIGHT_GREEN: FACE_DOWN_CARD_BACK_IMAGES[3]
};
const raisingMainActions = new Set(['WORK', 'REST', 'DRAFT_RIVER', 'DRAFT_DISCARD']);

const app = express();
app.use(cors());

app.get('/', (req, res) => {
  res.send('Monster Abode Backend is alive!');
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*", methods: ["GET", "POST"] } });

const rooms = {};
const roomPlayers = new Map();
const turnStartSnapshots = new Map();
const diceReplaySnapshots = new Map();

function captureTurnStart(roomCode, state) {
  turnStartSnapshots.set(roomCode, JSON.parse(JSON.stringify(state)));
}

function undoTurn(roomCode) {
  const snapshot = turnStartSnapshots.get(roomCode);
  if (!snapshot) return null;

  rooms[roomCode] = JSON.parse(JSON.stringify(snapshot));
  return rooms[roomCode];
}

function detachSocketFromRoom(socket) {
  const { roomCode, role } = socket.data;
  if (!roomCode || !role) return;

  const presence = roomPlayers.get(roomCode);
  presence?.[role].delete(socket.id);
  delete socket.data.roomCode;
  delete socket.data.role;

  if (presence && presence.p1.size === 0 && presence.p2.size === 0) {
    delete rooms[roomCode];
    roomPlayers.delete(roomCode);
    turnStartSnapshots.delete(roomCode);
    diceReplaySnapshots.delete(roomCode);
    console.log(`Deleted room ${roomCode} after both players disconnected.`);
  }
}


function initializeGame(testMode = false) {
  const faceDownCardBackImages = decks.shuffle_array(FACE_DOWN_CARD_BACK_IMAGES);
  const players = { p1: createBasePlayer('p1'), p2: createBasePlayer('p2') };
  players.p1.faceDownCardBackImage = faceDownCardBackImages[0];
  players.p2.faceDownCardBackImage = faceDownCardBackImages[1];
  const state = {
    phase: "MONSTER_SELECTION",
    testMode,
    activePlayer: null,
    combatLog: [{ text: "Game Started. Select your Monster.", pId: null, important: true }],
    monsterDeck: decks.create_card_deck(cardDB.monsters, GAME_RULES.MONSTER_CARD_COPY_LIMIT),
    allMonsters: cardDB.monsters,
    minMonsterHeartSize: GAME_RULES.MIN_MONSTER_HEART_SIZE,
    maxInventoryItems: GAME_RULES.MAX_INVENTORY_ITEMS,
    matchWins: { p1: 0, p2: 0 },
    matchWinTarget: GAME_RULES.MATCH_ROUNDS_TO_WIN,
    battleNumber: 0,
    freeplay: false,
    pendingInteractionStack: [],
    players
  };
  state.players.p1.monsterOptions = state.monsterDeck.splice(0, GAME_RULES.RAISING_INITIAL_MONSTERS_DEALT);
  state.players.p2.monsterOptions = state.monsterDeck.splice(0, GAME_RULES.RAISING_INITIAL_MONSTERS_DEALT);
  return state;
}

function playerStateView(state, playerId) {
  const view = JSON.parse(JSON.stringify(state));
  const testMode = Boolean(state.testMode);
  const opponentId = playerId === 'p1' ? 'p2' : 'p1';
  const opponent = view.players[opponentId];
  const hideCards = cards => cards.map(() => ({ hidden: true }));
  if (!testMode) {
    opponent.hand = hideCards(opponent.hand);
    opponent.monsterHeart = hideCards(opponent.monsterHeart);
    opponent.reliquary = hideCards(opponent.reliquary);
    opponent.sideboard = hideCards(opponent.sideboard);
    opponent.monsterOptions = hideCards(opponent.monsterOptions);
    opponent.selectedHeartIds = [];
    opponent.bonusHeartCardId = null;
    opponent.draftPool = opponent.draftPool.map(card => card.isPublic ? card : { isPublic: false });
    opponent.inventory = hideCards(opponent.inventory);
    opponent.fieldZones = opponent.fieldZones.map(card => card?.isFaceDown ? { isFaceDown: true } : card);
    const canDraftFromRiverDeck = state.phase === 'FREEPLAY_DRAFT'
      || (state.phase === 'DECK_BUILDING'
        && state.deckBuildingMode === 'INTER_BATTLE'
        && state.battleOrderChooser === playerId);
    ['monsterDeck', 'itemDeck', 'abodeDeck'].forEach(key => {
      if (Array.isArray(view[key])) view[key] = [];
    });
    if (!canDraftFromRiverDeck && Array.isArray(view.riverDeck)) view.riverDeck = [];
    if (view.pendingInteraction && view.pendingInteraction.playerId !== playerId) {
      view.pendingInteraction = {
        type: view.pendingInteraction.type,
        playerId: view.pendingInteraction.playerId,
        event: view.pendingInteraction.event
      };
    }
  }
  view.testCardCatalog = testMode ? cardDB.techs : [];
  view.pendingInteractionStack = [];
  const actionPlayerId = testMode
    ? (state.pendingInteraction?.playerId || state.activePlayer || playerId)
    : playerId;
  view.battleCardOptions = state.phase === 'BATTLE'
    ? state.players[actionPlayerId].hand.map((_, index) => engine.get_battle_card_options(state, actionPlayerId, index))
    : [];
  view.activatableFieldSlots = state.phase === 'BATTLE'
    ? state.players[actionPlayerId].fieldZones.flatMap((_, index) => (
      engine.can_activate_field_card(state, actionPlayerId, index) ? [index] : []
    ))
    : [];
  if (state.phase === 'BATTLE') {
    ['p1', 'p2'].forEach(playerId => {
      view.players[playerId].effectiveStats = engine.get_effective_stats(state, playerId);
    });
  }
  return view;
}

function emitRoomState(roomCode) {
  const presence = roomPlayers.get(roomCode);
  if (!presence || !rooms[roomCode]) return;
  ['p1', 'p2'].forEach(playerId => {
    const view = playerStateView(rooms[roomCode], playerId);
    presence[playerId].forEach(socketId => {
      io.sockets.sockets.get(socketId)?.emit('game_state_update', view);
    });
  });
}

function getValidatedDeckSubmission(player, payload, minimumSize) {
  if (!Array.isArray(payload.heart) || !Array.isArray(payload.sideboard)) return null;
  if (payload.heart.length < minimumSize
      || payload.heart.length + payload.sideboard.length !== player.draftPool.length) return null;
  const draftById = new Map(player.draftPool.map(card => [card.instanceId, card]));
  if (draftById.size !== player.draftPool.length) return null;
  const selectedIds = [...payload.heart, ...payload.sideboard].map(card => card?.instanceId);
  if (selectedIds.some(id => typeof id !== 'string')
      || new Set(selectedIds).size !== selectedIds.length
      || selectedIds.some(id => !draftById.has(id))) return null;
  return {
    heart: payload.heart.map(card => JSON.parse(JSON.stringify(draftById.get(card.instanceId)))),
    sideboard: payload.sideboard.map(card => JSON.parse(JSON.stringify(draftById.get(card.instanceId))))
  };
}

function createBasePlayer(id) {
  return {
    id,
    faceDownCardBackImage: null,
    mulliganAvailable: false,
    ready: false,
    monster: null,
    stats: null,
    battleBaseStats: null,
    dynamicMonsterStatBonuses: { power: 0, resolve: 0, speed: 0 },
    gold: GAME_RULES.RAISING_STARTING_GOLD,
    xp: 0,
    mainActionTaken: false,
    draftedThisTurn: false,
    selectedHeartIds: [],
    bonusHeartCardId: null,
    draftPool: [],
    sideboard: [],
    inventory: [],
    hand: [],
    fieldZones: Array(GAME_RULES.FIELD_ZONE_COUNT).fill(null),
    monsterHeart: [],
    reliquary: [],
    monsterOptions: [],
    // Temporary stat offsets keyed by stat name; currently used for Power and Speed during card calculations.
    tempStats: {},
    abilityCounters: {
      djinnWishesUsed: 0,
      moaiActivations: 0,
      moaiLastUsedTurn: null,
      mahoragaSpellTurn: null
    },
    effectiveStats: null,
    rollBonuses: [],
    drawModifiers: [],
    actionBonuses: [],
    tempStatModifiers: [],
    flags: {
    },
    pendingWork: null
  };
}

function takeDraftableCard(state, source, index) {
  const sourceCards = {
    river: state.river,
    riverDeck: state.riverDeck,
    riverDiscard: state.riverDiscard
  }[source];
  if (!Array.isArray(sourceCards) || !Number.isInteger(index) || !sourceCards[index]) return null;
  const card = sourceCards.splice(index, 1)[0];
  card.isPublic = true;
  if (source === 'river') raising.fill_river(state);
  return card;
}

function getTechCardsInState(state) {
  const cards = [
    ...(state.riverDeck || []),
    ...(state.river || []),
    ...(state.riverDiscard || [])
  ];
  ['p1', 'p2'].forEach(playerId => {
    const player = state.players[playerId];
    cards.push(
      ...(player.draftPool || []),
      ...(player.sideboard || []),
      ...(player.hand || []),
      ...(player.fieldZones || []),
      ...(player.monsterHeart || []),
      ...(player.reliquary || [])
    );
  });
  return cards.filter(card => card?.id && cardDB.techs.some(tech => tech.id === card.id));
}

function canAddTechCard(state, card) {
  if (!card?.id || !cardDB.techs.some(tech => tech.id === card.id)) return true;
  const copies = getTechCardsInState(state).filter(existing => existing.id === card.id).length;
  return copies < GAME_RULES.DECK_CARD_COPY_LIMIT;
}

io.on('connection', (socket) => {
  socket.on('join_room', (request = {}) => {
    const { roomCode: requestedRoomCode, role } = request;
    const roomCode = typeof requestedRoomCode === 'string'
      ? requestedRoomCode.trim() || DEFAULT_ROOM_CODE
      : DEFAULT_ROOM_CODE;
    if (!['p1', 'p2'].includes(role)) {
      socket.emit('join_error', { message: 'Choose Player 1 or Player 2.' });
      return;
    }
    if (socket.data.roomCode !== roomCode || socket.data.role !== role) {
      const previousRoom = socket.data.roomCode;
      detachSocketFromRoom(socket);
      if (previousRoom && previousRoom !== roomCode) socket.leave(previousRoom);
    }

    let presence = roomPlayers.get(roomCode);
    if (!presence) {
      presence = { p1: new Set(), p2: new Set() };
      roomPlayers.set(roomCode, presence);
    }
    if (roomCode !== 'test' && presence[role].size > 0 && !presence[role].has(socket.id)) {
      socket.emit('join_error', { message: `Player ${role.slice(1)} is already connected to this room.` });
      return;
    }
    presence[role].add(socket.id);
    socket.data.roomCode = roomCode;
    socket.data.role = role;
    socket.join(roomCode);
    if (!rooms[roomCode]) rooms[roomCode] = initializeGame(roomCode === 'test');
    socket.emit('game_state_update', playerStateView(rooms[roomCode], role));
  });

  socket.on('disconnect', () => {
    detachSocketFromRoom(socket);
  });

  const processPlayerAction = (request, acknowledge, rollReplay = null) => {
    const reject = message => {
      if (typeof acknowledge === 'function') acknowledge({ success: false, message });
    };
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      reject('Action request must be an object.');
      return;
    }
    const { roomCode, role, action, payload = {} } = request;
    const isTestRoom = socket.data.roomCode === 'test' && rooms.test?.testMode === true;
    if (typeof roomCode !== 'string'
        || roomCode !== socket.data.roomCode
        || (!isTestRoom && role !== socket.data.role)
        || !['p1', 'p2'].includes(role)) {
      reject('This socket is not authorized to act as that player in this room.');
      return;
    }
    if (typeof action !== 'string' || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
      reject('Action name or payload is invalid.');
      return;
    }
    const state = rooms[socket.data.roomCode];
    if (!state) {
      reject('Game room was not found.');
      return;
    }
    if (state.testMode && action === 'SKIP_RAISING') {
      reject('The Raising phase cannot be skipped in test mode.');
      return;
    }
    const player = state.players[role];

    if (action === 'SET_CARD_BACK') {
      const cardBackImage = FACE_DOWN_CARD_BACK_OPTIONS[payload.color];
      if (!cardBackImage || !GAME_RULES.COLORS[payload.color]) {
        reject('That face-down card color is not available.');
        return;
      }
      player.faceDownCardBackImage = cardBackImage;
      emitRoomState(roomCode);
      if (typeof acknowledge === 'function') acknowledge({ success: true });
      return;
    }

    if (handleTestModeAction({
      state,
      roomCode,
      role,
      action,
      payload,
      acknowledge,
      emitRoomState,
      canAddCard: card => canAddTechCard(state, card)
    })) return;

    if (action === 'GM_ACTION') {
      if (process.env.ENABLE_GM_ACTIONS !== 'true') {
        reject('GM actions are disabled on this server.');
        return;
      }
      if (role !== 'p1') {
        reject('Only Player 1 can use GM actions.');
        return;
      }
      if (!handleGMOverride(state, payload)) {
        reject('The GM action or its target is invalid.');
        return;
      }
      emitRoomState(roomCode);
      if (typeof acknowledge === 'function') acknowledge({ success: true });
      return;
    }

    if (action === 'RESET_GAME') {
      if (!canResetGame(state, role)) {
        reject('Only the match winner can start the next game.');
        return;
      }
      rooms[roomCode] = initializeGame(state.testMode);
      turnStartSnapshots.delete(roomCode);
      diceReplaySnapshots.delete(roomCode);
      emitRoomState(roomCode);
      if (typeof acknowledge === 'function') acknowledge({ success: true });
      return;
    }

    if (action === 'MULLIGAN_RESPONSE') {
      const replay = diceReplaySnapshots.get(roomCode);
      const interaction = state.pendingInteraction;
      if (interaction?.type !== 'MULLIGAN_ROLL' || interaction.playerId !== role || !replay) {
        reject('There is no Mulligan Cube prompt for this player.');
        return;
      }

      const rerollIndex = payload.rollIndex;
      if (!is_valid_mulligan_roll(interaction, rerollIndex)) {
        reject('Choose one of the dice shown in the Mulligan prompt, or keep the roll.');
        return;
      }

      const restoredState = JSON.parse(JSON.stringify(replay.snapshot));
      const skipPromptPlayerIds = [...(replay.skipPromptPlayerIds || [])];
      const replayRequest = JSON.parse(JSON.stringify(replay.request));
      if (rerollIndex === null) {
        skipPromptPlayerIds.push(role);
      } else {
        const owner = restoredState.players[role];
        const cubeIndex = owner.inventory.findIndex(item => item.id === MULLIGAN_ITEM_ID);
        if (cubeIndex === -1) {
          reject('This player no longer has a Mulligan Cube.');
          return;
        }
        owner.inventory.splice(cubeIndex, 1);
        if (replayRequest.action === 'USE_ITEM' && replayRequest.payload.index > cubeIndex) {
          replayRequest.payload.index -= 1;
        }
      }

      rooms[roomCode] = restoredState;
      diceReplaySnapshots.delete(roomCode);
      processPlayerAction(replayRequest, null, {
        rolls: replay.rolls,
        rerollIndex,
        skipPromptPlayerIds
      });
      if (typeof acknowledge === 'function') acknowledge({ success: true });
      return;
    }

    const preActionSnapshot = JSON.parse(JSON.stringify(state));
    random.begin_roll_capture(role, rollReplay);
    const emitActionState = () => {
      const rolls = random.finish_roll_capture();
      if (rolls.length > 0) {
        const responderId = get_mulligan_eligible_player(
          state,
          rolls,
          rollReplay?.skipPromptPlayerIds || []
        );
        if (responderId) {
          const replaySnapshot = JSON.parse(JSON.stringify(preActionSnapshot));
          state.players[responderId].mulliganAvailable = true;
          diceReplaySnapshots.set(roomCode, {
            snapshot: replaySnapshot,
            request,
            rolls,
            skipPromptPlayerIds: rollReplay?.skipPromptPlayerIds || []
          });
          emitRoomState(roomCode);
          return;
        }
      }
      emitRoomState(roomCode);
    };

    if (action === 'USE_ITEM') {
      if (!['RAISING', 'BATTLE'].includes(state.phase) || state.pendingInteraction) {
        reject('Items can only be used during raising or battle when no interaction is resolving.');
        return;
      }
      if (state.phase === 'RAISING' && player.pendingWork) {
        reject('Distribute the pending Work reward before using an item.');
        return;
      }
      if (!Number.isInteger(payload.index) || !player.inventory[payload.index]) {
        reject('Choose an item currently in your inventory.');
        return;
      }
      if (player.inventory[payload.index].id === MULLIGAN_ITEM_ID) {
        const replay = diceReplaySnapshots.get(roomCode);
        const rolls = replay ? get_mulligan_rolls(replay.rolls, role) : [];
        if (!replay || rolls.length === 0 || !player.mulliganAvailable) {
          random.finish_roll_capture();
          reject('Mulligan Cube can only be used after you roll a die.');
          emitRoomState(roomCode);
          return;
        }
        player.mulliganAvailable = false;
        state.pendingInteraction = create_mulligan_interaction(role, replay.rolls);
        random.finish_roll_capture();
        emitRoomState(roomCode);
        if (typeof acknowledge === 'function') acknowledge({ success: true });
        return;
      }
      if (!engine.use_item(state, player, payload.index)) {
        random.finish_roll_capture();
        reject('That item cannot be used in the current game state.');
        emitRoomState(roomCode);
        return;
      }
      finish_battle(state);
      emitActionState();
      if (typeof acknowledge === 'function') acknowledge({ success: true });
      return;
    }

    if (action === 'UNDO_TURN') {
      random.finish_roll_capture();
      if (!['p1', 'p2'].includes(role)) {
        reject('A player role is required to undo the turn.');
        return;
      }
      if (!['RAISING', 'BATTLE'].includes(state.phase)) {
        reject('Undo is only available during raising or battle turns.');
        return;
      }
      const restoredState = undoTurn(roomCode);
      if (!restoredState) {
        reject('No turn-start snapshot is available.');
        return;
      }
      diceReplaySnapshots.delete(roomCode);
      emitRoomState(roomCode);
      if (typeof acknowledge === 'function') acknowledge({ success: true });
      return;
    }

    if (state.pendingInteraction) {
      let accepted = false;
      if (action === 'REACTION_RESPONSE') {
        if (payload.counterIndex !== null && !Number.isInteger(payload.counterIndex)) {
          reject('Choose an offered response or pass.');
          return;
        }
        accepted = engine.resolve_reaction(state, role, payload.counterIndex);
      } else if (action === 'RESOLVE_INTERACTION') {
        accepted = engine.resolve_pending_interaction(state, role, payload);
      } else if (action === 'PLAY_INTERRUPT_CARD' && GAME_RULES.ENABLE_OPPONENT_INTERRUPT_PLAYS) {
        accepted = engine.play_interrupt_card(state, role, payload.cardIndex);
      } else if (action === 'ACTIVATE_MONSTER_ABILITY') {
        accepted = engine.activate_moai_from_reaction(state, role);
      }
      if (!accepted) {
        reject(action === 'PLAY_INTERRUPT_CARD'
          ? 'That card cannot be played as an interrupt.'
          : 'This response is not valid for the pending interaction.');
        return;
      }
      finish_battle(state);
      emitActionState();
      if (typeof acknowledge === 'function') acknowledge({ success: true });
      return;
    }

    const allowedActions = {
      MONSTER_SELECTION: ['SELECT_MONSTER'],
      RAISING: ['WORK', 'DISTRIBUTE_WORK', 'REST', 'DRAFT_RIVER', 'BUY_ITEM', 'LEVEL_UP', 'TRANSMUTE_ALIGN', 'DRAFT_DISCARD', 'TRANSMUTE_MONSTER', 'SKIP_RAISING', 'END_TURN'],
      DECK_BUILDING: ['SUBMIT_DECK', 'DRAFT_BONUS_CARD', 'CHOOSE_BATTLE_ORDER'],
      BATTLE_ORDER_SELECTION: ['CHOOSE_BATTLE_ORDER'],
      FREEPLAY_DRAFT: ['DRAFT_FREEPLAY_CARD', 'END_TURN', 'FINISH_FREEPLAY_DRAFT'],
      MATCH_COMPLETE: ['CONTINUE_FREEPLAY', 'RESET_GAME'],
      BATTLE: ['DRAW_CARD', 'PLAY_CARD', 'PLACE_CARD', 'ACTIVATE_FIELD_CARD', 'DISCARD_FIELD_CARD', 'DISCARD_HAND_CARD', 'PLAY_GEOMANCY', 'DISCARD_GEOMANCY', 'ACTIVATE_MONSTER_ABILITY', 'END_TURN']
    };
    if (!allowedActions[state.phase]?.includes(action)) {
      reject(`Action ${action} is not available during ${state.phase}.`);
      return;
    }
    if (['RAISING', 'BATTLE'].includes(state.phase) && state.activePlayer !== role) {
      reject('It is not this player’s turn.');
      return;
    }
    if (state.phase === 'RAISING' && raisingMainActions.has(action) && player.mainActionTaken) {
      reject('You have already taken your main Raising action this turn.');
      return;
    }
    if (state.phase === 'MONSTER_SELECTION' && player.ready) {
      reject('This player has already selected a monster.');
      return;
    }
    if (state.phase === 'DECK_BUILDING' && player.ready) {
      reject('This player has already submitted a Monster Heart.');
      return;
    }
    if (state.phase === 'BATTLE_ORDER_SELECTION' && state.battleOrderChooser !== role) {
      reject('Only the player who won the roll-off may choose who goes first.');
      return;
    }
    if (state.phase === 'DECK_BUILDING'
        && state.deckBuildingMode === 'INTER_BATTLE'
        && action === 'DRAFT_BONUS_CARD'
        && (state.bonusDraftPlayer !== role || state.bonusDraftComplete)) {
      reject('Only the Battle loser may draft one bonus card, and that choice has already been used.');
      return;
    }
    if (action === 'DRAFT_BONUS_CARD' && state.deckBuildingMode !== 'INTER_BATTLE') {
      reject('A bonus card can only be drafted between Battle phases.');
      return;
    }
    if (state.phase === 'DECK_BUILDING'
        && state.deckBuildingMode === 'INTER_BATTLE'
        && action === 'CHOOSE_BATTLE_ORDER'
        && (state.battleOrderChooser !== role || state.battleOrderChoiceComplete)) {
      reject('Only the Battle loser may choose turn order, and that choice has already been made.');
      return;
    }
    if (state.phase === 'DECK_BUILDING'
        && state.deckBuildingMode === 'INTER_BATTLE'
        && action === 'SUBMIT_DECK'
        && (!state.bonusDraftComplete || !state.battleOrderChoiceComplete)) {
      reject('The Battle loser must draft a bonus card and choose turn order before either deck is submitted.');
      return;
    }
    if (state.phase === 'FREEPLAY_DRAFT'
        && state.activePlayer !== role) {
      reject('It is not this player’s freeplay drafting turn.');
      return;
    }
    if (state.phase === 'FREEPLAY_DRAFT'
        && action === 'FINISH_FREEPLAY_DRAFT'
        && role !== state.matchWinner) {
      reject('Only the match winner can finish freeplay drafting.');
      return;
    }
    if (state.phase === 'MATCH_COMPLETE'
        && role !== state.matchWinner) {
      reject('Only the match winner can choose what happens next.');
      return;
    }
    const deckSubmission = action === 'SUBMIT_DECK'
      ? getValidatedDeckSubmission(player, payload, state.minMonsterHeartSize)
      : null;
    if (action === 'SUBMIT_DECK' && !deckSubmission) {
      reject('The Monster Heart must meet the minimum size and use each selected draft card exactly once.');
      return;
    }
    if (action === 'SUBMIT_DECK'
        && state.deckBuildingMode === 'INTER_BATTLE'
        && role === state.bonusDraftPlayer
        && !deckSubmission.heart.some(card => card.instanceId === player.bonusHeartCardId)) {
      reject('Include your Battle-loser bonus card in your next Monster Heart.');
      return;
    }
    if (action === 'SELECT_MONSTER'
        && (!Number.isInteger(payload.index) || !player.monsterOptions[payload.index])) {
      reject('Choose one of the monsters offered to this player.');
      return;
    }
    if (action === 'SELECT_MONSTER') {
      const selectedMonster = player.monsterOptions[payload.index];
      const opponentId = role === 'p1' ? 'p2' : 'p1';
      if (state.players[opponentId].monster?.id === selectedMonster.id) {
        reject('That Monster has already been selected by the other player.');
        return;
      }
    }
    if (state.phase === 'RAISING' && player.pendingWork && action !== 'DISTRIBUTE_WORK') {
      reject('Distribute the pending Work reward before taking another action.');
      return;
    }
    if (action === 'DISTRIBUTE_WORK' && !player.pendingWork) {
      reject('There is no Work reward awaiting distribution.');
      return;
    }

    let accepted = true;
    const phaseBeforeAction = state.phase;

    if (state.phase === "MONSTER_SELECTION" && action === 'SELECT_MONSTER') {
      player.monster = player.monsterOptions[payload.index];
      player.stats = JSON.parse(JSON.stringify(player.monster.stats));
      player.ready = true;
      push_log(state, 'monsterSelected', { playerId: role, monsterName: player.monster.name }, role);
      if (state.players.p1.ready && state.players.p2.ready) {
        state.players.p1.ready = false; state.players.p2.ready = false;
        raising.start_raising_phase(state);
        captureTurnStart(roomCode, state);
      }
    }

    if (state.phase === "RAISING") {
      if (action === 'WORK') {
        raising.perform_work(state, role);
        accepted = Boolean(player.pendingWork);
      }
      if (action === 'DISTRIBUTE_WORK') accepted = raising.distribute_work(state, role, payload.gold, payload.xp);
      if (action === 'REST') {
        raising.perform_rest(state, role);
        accepted = true;
      }
      if (action === 'DRAFT_RIVER') accepted = raising.draft_river(state, role, payload.index);
      if (action === 'BUY_ITEM') accepted = raising.buy_item(state, role, payload.index);
      if (action === 'LEVEL_UP') accepted = raising.level_up_stat(state, role, payload.stat);
      if (action === 'TRANSMUTE_ALIGN') accepted = raising.transmute_alignment(state, role, payload.element);
      if (action === 'DRAFT_DISCARD') accepted = raising.draft_discard(state, role, payload.index);
      if (action === 'TRANSMUTE_MONSTER') accepted = raising.transmute_monster(state, role, payload.monsterId);
    }

    if (state.phase === 'RAISING' && action === 'SKIP_RAISING') {
      raising.skip_raising_phase(state);
      turnStartSnapshots.delete(roomCode);
    }

    if (action === 'END_TURN') {
      if (state.phase === 'RAISING') {
        raising.advance_raising_turn(state);
        if (state.phase === 'RAISING') captureTurnStart(roomCode, state);
        else turnStartSnapshots.delete(roomCode);
      } else if (state.phase === 'BATTLE') {
        advance_battle_turn(state);
        captureTurnStart(roomCode, state);
      } else if (state.phase === 'FREEPLAY_DRAFT') {
        state.players[role].draftedThisTurn = false;
        state.activePlayer = role === 'p1' ? 'p2' : 'p1';
        push_log(state, 'freeplayTurnEnded', { playerId: role }, role);
      }
    }

    if (state.phase === "DECK_BUILDING" && action === 'SUBMIT_DECK') {
      player.monsterHeart = deckSubmission.heart;
      player.sideboard = deckSubmission.sideboard;
      player.selectedHeartIds = deckSubmission.heart.map(card => card.instanceId);
      player.ready = true;
      push_log(state, 'heartLocked', { playerId: role }, role);
      if (state.players.p1.ready && state.players.p2.ready) {
        if (state.battleNumber === 0) {
          begin_battle_order_roll_off(state);
        } else {
          initialize_battle_board(state);
          captureTurnStart(roomCode, state);
        }
      }
    }

    if (state.phase === 'DECK_BUILDING' && action === 'DRAFT_BONUS_CARD') {
      const card = takeDraftableCard(state, payload.source, payload.index);
      if (!card) {
        accepted = false;
      } else {
        player.draftPool.push(card);
        player.bonusHeartCardId = card.instanceId;
        state.bonusDraftComplete = true;
        push_log(state, 'bonusCardDrafted', { playerId: role, cardName: card.name }, role, true);
      }
    }

    if ((state.phase === 'DECK_BUILDING' || state.phase === 'BATTLE_ORDER_SELECTION')
        && action === 'CHOOSE_BATTLE_ORDER') {
      if (typeof payload.goFirst !== 'boolean') {
        accepted = false;
      } else if (state.phase === 'BATTLE_ORDER_SELECTION') {
        if (state.battleOrderChooser !== role) accepted = false;
        else {
          const otherPlayer = role === 'p1' ? 'p2' : 'p1';
          state.nextBattleFirstPlayer = payload.goFirst ? role : otherPlayer;
          state.battleOrderChoiceComplete = true;
          initialize_battle_board(state);
          captureTurnStart(roomCode, state);
        }
      } else if (state.battleOrderChooser !== role || state.battleOrderChoiceComplete) {
        accepted = false;
      } else {
        const otherPlayer = role === 'p1' ? 'p2' : 'p1';
        state.nextBattleFirstPlayer = payload.goFirst ? role : otherPlayer;
        state.battleOrderChoiceComplete = true;
        push_log(state, 'nextBattleOrderChosen', {
          playerId: role,
          firstPlayer: state.nextBattleFirstPlayer
        }, role);
      }
    }

    if (state.phase === 'FREEPLAY_DRAFT' && action === 'DRAFT_FREEPLAY_CARD') {
      if (player.draftedThisTurn) {
        accepted = false;
      } else {
        const card = takeDraftableCard(state, payload.source, payload.index);
        if (!card) {
          accepted = false;
        } else {
          player.draftPool.push(card);
          player.draftedThisTurn = true;
          push_log(state, 'freeplayCardDrafted', { playerId: role, cardName: card.name }, role);
        }
      }
    }

    if (state.phase === 'FREEPLAY_DRAFT' && action === 'FINISH_FREEPLAY_DRAFT') {
      if (role !== state.matchWinner || state.activePlayer !== role) {
        accepted = false;
      } else {
        state.phase = 'DECK_BUILDING';
        state.deckBuildingMode = 'FREEPLAY';
        state.activePlayer = null;
        state.nextBattleFirstPlayer = role;
        state.players.p1.ready = false;
        state.players.p2.ready = false;
        push_log(state, 'freeplayFinished', { playerId: role }, role, true);
      }
    }

    if (state.phase === 'MATCH_COMPLETE' && action === 'CONTINUE_FREEPLAY') {
      if (role !== state.matchWinner) {
        accepted = false;
      } else {
        state.freeplay = true;
        state.phase = 'FREEPLAY_DRAFT';
        state.activePlayer = role;
        state.players.p1.ready = false;
        state.players.p2.ready = false;
        state.players.p1.draftedThisTurn = false;
        state.players.p2.draftedThisTurn = false;
        push_log(state, 'freeplayContinued', {
          playerId: role,
          p1Wins: state.matchWins.p1,
          p2Wins: state.matchWins.p2
        }, role, true);
      }
    }

    if (state.phase === "BATTLE") {
      accepted = handle_battle_action(state, player, role, action, payload);
    }

    if (!accepted) {
      random.finish_roll_capture();
      reject('That action is not legal with the current game state.');
      emitRoomState(roomCode);
      return;
    }
    if (phaseBeforeAction === 'RAISING' && state.phase === 'DECK_BUILDING') {
      ['p1', 'p2'].forEach(playerId => {
        const raisingPlayer = state.players[playerId];
        raisingPlayer.battleBaseStats = JSON.parse(JSON.stringify(raisingPlayer.stats));
      });
    }
    finish_battle(state);
    emitActionState();
    if (typeof acknowledge === 'function') acknowledge({ success: true });
  };

  socket.on('player_action', (request, acknowledge) => processPlayerAction(request, acknowledge));
});

const PORT = process.env.PORT || 3001;
if (require.main === module) {
  server.listen(PORT, () => console.log(`MASTER ABODE Backend running on port ${PORT}`));
}

module.exports = {
  app,
  server,
  io,
  rooms,
  roomPlayers,
  initializeGame,
  emitRoomState,
  playerStateView,
  getTechCardsInState,
  canAddTechCard
};