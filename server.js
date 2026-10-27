const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const GAME_RULES = require('./constants');
const cardDB = require('./cards');
const engine = require('./engine');
const raising = require('./raising');
const { handleGMOverride } = require('./gm');

const app = express();
app.use(cors());

app.get('/', (req, res) => {
  res.send('Monster Abode Backend is alive!');
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*", methods: ["GET", "POST"] } });

const rooms = {};



function initializeGame() {
  const state = {
    phase: "MONSTER_SELECTION",
    activePlayer: null,
    combatLog: [{ text: "Game Started. Select your Monster.", pId: null, important: true }],
    monsterDeck: engine.create_card_deck(cardDB.monsters, GAME_RULES.DECK_CARD_COPY_LIMIT),
    allMonsters: cardDB.monsters,
    players: { p1: createBasePlayer('p1'), p2: createBasePlayer('p2') }
  };
  state.players.p1.monsterOptions = state.monsterDeck.splice(0, GAME_RULES.RAISING_INITIAL_MONSTERS_DEALT);
  state.players.p2.monsterOptions = state.monsterDeck.splice(0, GAME_RULES.RAISING_INITIAL_MONSTERS_DEALT);
  return state;
}

function createBasePlayer(id) {
  return {
    id, ready: false, monster: null, stats: null, gold: GAME_RULES.RAISING_STARTING_GOLD, xp: 0,
    draftPool: [], sideboard: [], inventory: [], hand: [], fieldZones: [null, null, null], monsterHeart: [], reliquary: [],
    monsterOptions: [], flags: {}, pendingWork: null
  };
}

function initializeBattleBoard(state) {
  state.phase = "BATTLE";
  state.turnNumber = 1;
  state.activePlayer = 'p1';
  state.centerAbodes = engine.shuffle_array(cardDB.abodes).slice(0, GAME_RULES.CENTER_ABODE_COUNT).map(el => ({ baseElement: el, geomancyOnTop: null }));
  
  ['p1', 'p2'].forEach(pId => {
    const p = state.players[pId];
    p.monsterHeart = engine.shuffle_array(p.monsterHeart);
    for (let i = 0; i < GAME_RULES.BATTLE_STARTING_DRAW_COUNT; i++) {
      engine.draw_card(state, p);
    }
  });
  state.combatLog.push({ text: "Battle Initialized. Monsters immune to damage on Turn 1.", pId: null, important: true });
}

io.on('connection', (socket) => {
  socket.on('join_room', ({ roomCode, role }) => {
    socket.join(roomCode);
    if (!rooms[roomCode]) rooms[roomCode] = initializeGame();
    socket.emit('game_state_update', rooms[roomCode]);
  });

  socket.on('player_action', ({ roomCode, role, action, payload }) => {
    const state = rooms[roomCode];
    if (!state) return;
    const player = state.players[role];

    if (action === 'GM_ACTION') {
      handleGMOverride(state, payload);
      io.to(roomCode).emit('game_state_update', state);
      return;
    }

    if (state.phase === "MONSTER_SELECTION" && action === 'SELECT_MONSTER') {
      player.monster = player.monsterOptions[payload.index];
      player.stats = JSON.parse(JSON.stringify(player.monster.baseStats));
      player.ready = true;
      state.combatLog.push({ text: `Player ${role} selected ${player.monster.name}.`, pId: role });
      if (state.players.p1.ready && state.players.p2.ready) {
        state.players.p1.ready = false; state.players.p2.ready = false;
        raising.startRaisingPhase(state);
      }
    }

    if (state.phase === "RAISING" && state.activePlayer === role) {
      if (action === 'WORK') raising.performWork(state, role);
      if (action === 'DISTRIBUTE_WORK') raising.distributeWork(state, role, payload.gold, payload.xp);
      if (action === 'REST') raising.performRest(state, role);
      if (action === 'DRAFT_RIVER') raising.draftRiver(state, role, payload.index);
      
      if (action === 'LEVEL_UP') raising.levelUpStat(state, role, payload.stat);
      if (action === 'TRANSMUTE_ALIGN') raising.transmuteAlignment(state, role, payload.element);
      if (action === 'DRAFT_DISCARD') raising.draftDiscard(state, role, payload.index);
      if (action === 'TRANSMUTE_MONSTER') raising.transmuteMonster(state, role, payload.monsterId);
    }

    if (state.phase === "DECK_BUILDING" && action === 'SUBMIT_DECK') {
      player.monsterHeart = payload.heart;
      player.sideboard = payload.sideboard;
      player.draftPool = [];
      player.ready = true;
      state.combatLog.push({ text: `Player ${role} locked in their Monster Heart.`, pId: role });
      if (state.players.p1.ready && state.players.p2.ready) {
        initializeBattleBoard(state);
      }
    }

    if (state.phase === "BATTLE" && state.activePlayer === role) {
      if (action === 'DRAW_CARD') engine.draw_card(state, player);
      if (action === 'PLAY_CARD') {
        const card = player.hand[payload.cardIndex];
        if (card.type === "ATTACK" || card.type === "COUNTER") {
          engine.set_card_face_down(player, payload.cardIndex, payload.zoneIndex);
        } else {
          engine.discard_from_hand(player, payload.cardIndex);
        }
        state.combatLog.push({ text: `Player ${role} played a card.`, pId: role });
      }
      
      if (action === 'END_TURN') {
        while(player.hand.length > 0) engine.discard_from_hand(player, 0);
        state.activePlayer = state.activePlayer === 'p1' ? 'p2' : 'p1';
        state.turnNumber += 1;
        state.combatLog.push({ text: `--- Turn ${state.turnNumber} ---`, pId: null, important: true });
      }
    }

    io.to(roomCode).emit('game_state_update', state);
  });
});

const PORT = process.env.PORT; // || 3001;
server.listen(PORT, () => console.log(`MASTER ABODE Backend running on port ${PORT}`));