const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const {
  server,
  rooms,
  emitRoomState,
  playerStateView,
  initializeGame
} = require('../server');
const { io: connectClient } = require('socket.io-client');
const GAME_RULES = require('../constants');
const cardDB = require('../cards');
const { shuffle_array } = require('../decks');

let serverUrl;

test('face-down card-back shuffling produces different first images across 20 shuffles', () => {
  const faceDownCardBackImages = [
    '/images/facedown/cardback_map_1.webp',
    '/images/facedown/cardback_map_2.webp',
    '/images/facedown/cardback_map_3.webp',
    '/images/facedown/cardback_map_4.webp'
  ];
  const firstImages = Array.from({ length: 20 }, () => (
    shuffle_array(faceDownCardBackImages)[0]
  ));

  assert.ok(new Set(firstImages).size > 1);
});

test('players receive distinct randomized face-down card-back images', () => {
  const validImages = new Set([
    '/images/facedown/cardback_map_1.webp',
    '/images/facedown/cardback_map_2.webp',
    '/images/facedown/cardback_map_3.webp',
    '/images/facedown/cardback_map_4.webp'
  ]);
  const state = initializeGame();

  assert.ok(validImages.has(state.players.p1.faceDownCardBackImage));
  assert.ok(validImages.has(state.players.p2.faceDownCardBackImage));
  assert.notEqual(state.players.p1.faceDownCardBackImage, state.players.p2.faceDownCardBackImage);
});

test('players can change their face-down card-back color', async t => {
  const roomCode = `card-back-selection-${Date.now()}`;
  const { client: p1Client } = await connectPlayer(roomCode, 'p1');
  t.after(() => p1Client.disconnect());

  const response = await sendAction(p1Client, {
    roomCode,
    role: 'p1',
    action: 'SET_CARD_BACK',
    payload: { color: 'FACEDOWN_PURPLE' }
  });

  assert.deepEqual(response, { success: true });
  assert.equal(rooms[roomCode].players.p1.faceDownCardBackImage, '/images/facedown/cardback_map_3.webp');
});

test.before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  serverUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
});

const connectPlayer = async (roomCode, role) => {
  const client = connectClient(serverUrl, { transports: ['websocket'], reconnection: false });
  await once(client, 'connect');
  const stateReady = once(client, 'game_state_update');
  client.emit('join_room', { roomCode, role });
  const [state] = await stateReady;
  return { client, state };
};

const sendAction = (client, request) => new Promise(resolve => {
  client.emit('player_action', request, resolve);
});

const setOfferedMonsterForTest = (game, playerId, monsterId) => {
  const monster = game.allMonsters.find(candidate => candidate.id === monsterId);
  assert.ok(monster, `Expected Monster ${monsterId} in the game data`);
  game.players[playerId].monsterOptions[0] = JSON.parse(JSON.stringify(monster));
};

test('Monster selection deals unique options and prevents duplicate selections across 20 games', () => {
  assert.equal(GAME_RULES.MONSTER_CARD_COPY_LIMIT, 1);
  for (let run = 0; run < 20; run += 1) {
    const game = initializeGame();
    const dealtMonsters = [
      ...game.players.p1.monsterOptions,
      ...game.players.p2.monsterOptions
    ];
    const dealtIds = dealtMonsters.map(monster => monster.id);

    assert.equal(game.monsterDeck.length, cardDB.monsters.length - (
      2 * GAME_RULES.RAISING_INITIAL_MONSTERS_DEALT
    ));
    assert.equal(
      new Set(dealtIds).size,
      dealtIds.length,
      `Duplicate Monster option dealt on run ${run + 1}`
    );
    assert.equal(
      new Set(game.monsterDeck.map(monster => monster.id)).size,
      game.monsterDeck.length,
      `Duplicate Monster remains in deck on run ${run + 1}`
    );
    assert.equal(
      new Set([...dealtIds, ...game.monsterDeck.map(monster => monster.id)]).size,
      cardDB.monsters.length,
      `Monster deck is missing or duplicating an identity on run ${run + 1}`
    );

    const p1Choice = game.players.p1.monsterOptions[
      Math.floor(Math.random() * game.players.p1.monsterOptions.length)
    ];
    const p2Choice = game.players.p2.monsterOptions[
      Math.floor(Math.random() * game.players.p2.monsterOptions.length)
    ];
    game.players.p1.monster = p1Choice;
    game.players.p2.monster = p2Choice;
    assert.notEqual(
      game.players.p1.monster.id,
      game.players.p2.monster.id,
      `Duplicate Monster selected on run ${run + 1}`
    );
  }
});

test('test room exposes private state and supports turn-aware card injection and Abode editing', async t => {
  const { client } = await connectPlayer('test', 'p1');
  t.after(() => client.disconnect());

  const game = rooms.test;
  assert.equal(game.testMode, true);
  game.players.p2.hand = [{ id: 'hidden-hand-card', name: 'Test card' }];
  game.players.p2.monsterHeart = [{ id: 'heart-card', name: 'Heart card' }];
  game.players.p2.reliquary = [{ id: 'discard-card', name: 'Discard card' }];
  game.players.p2.stats = { vitality: 20, mana: 99, faith: 99 };
  game.centerAbodes = [{ baseElement: 'FIRE', geomancyOnTop: null, coveredGeomancies: [] }];
  game.phase = 'BATTLE';
  game.activePlayer = 'p2';

  const view = playerStateView(game, 'p1');
  assert.deepEqual(view.players.p2.hand, game.players.p2.hand);
  assert.deepEqual(view.players.p2.monsterHeart, game.players.p2.monsterHeart);
  assert.deepEqual(view.players.p2.reliquary, game.players.p2.reliquary);
  assert.ok(view.monsterDeck.length > 0);
  assert.ok(view.testCardCatalog.length > 0);

  const card = view.testCardCatalog.find(candidate => ['ATTACK', 'SPELL', 'INSTANT', 'TREASURE', 'GEOMANCY'].includes(candidate.subType));
  assert.ok(card);
  const addCard = await sendAction(client, {
    roomCode: 'test',
    role: 'p2',
    action: 'TEST_ADD_CARD',
    payload: { cardId: card.id }
  });
  assert.equal(addCard.success, true);
  assert.equal(game.players.p2.hand.at(-1).id, card.id);
  assert.equal(playerStateView(game, 'p1').battleCardOptions.length, game.players.p2.hand.length);

  const outOfTurnAdd = await sendAction(client, {
    roomCode: 'test',
    role: 'p1',
    action: 'TEST_ADD_CARD',
    payload: { cardId: card.id }
  });
  assert.equal(outOfTurnAdd.success, false);

  const setAbode = await sendAction(client, {
    roomCode: 'test',
    role: 'p1',
    action: 'TEST_SET_ABODE',
    payload: { abodeSlot: 0, element: 'WATER' }
  });
  assert.equal(setAbode.success, true);
  assert.equal(game.centerAbodes[0].baseElement, 'WATER');

  game.itemDeck = [{ id: 'test-item', name: 'Test item', type: 'Consumable' }];
  game.itemDiscard = [];
  const addItem = await sendAction(client, {
    roomCode: 'test',
    role: 'p2',
    action: 'TEST_MOVE_ITEM',
    payload: { sourcePath: 'itemDeck', sourceIndex: 0, targetPath: 'players.p2.inventory' }
  });
  assert.equal(addItem.success, true);
  assert.equal(game.players.p2.inventory.at(-1).id, 'test-item');

  const removeItem = await sendAction(client, {
    roomCode: 'test',
    role: 'p2',
    action: 'TEST_MOVE_ITEM',
    payload: { sourcePath: 'players.p2.inventory', sourceIndex: 0, targetPath: 'itemDiscard' }
  });
  assert.equal(removeItem.success, true);
  assert.equal(game.itemDiscard.at(-1).id, 'test-item');

  const setStat = await sendAction(client, {
    roomCode: 'test',
    role: 'p2',
    action: 'TEST_SET_STAT',
    payload: { overrideType: 'SET_STAT', targetPlayerId: 'p1', stat: 'gold', value: 17 }
  });
  assert.equal(setStat.success, true);
  assert.equal(game.players.p1.gold, 17);

  game.phase = 'RAISING';
  game.players.p1.monster = game.allMonsters.find(monster => monster.id === 'M001');
  game.players.p2.monster = game.allMonsters.find(monster => monster.id === 'M002');
  game.players.p1.stats = JSON.parse(JSON.stringify(game.players.p1.monster.stats));
  game.players.p2.stats = JSON.parse(JSON.stringify(game.players.p2.monster.stats));
  game.players.p1.draftPool = [{ id: 'draft-p1', instanceId: 'draft-p1', isPublic: false }];
  game.players.p2.draftPool = [{ id: 'draft-p2', instanceId: 'draft-p2', isPublic: false }];
  const startTestBattle = await sendAction(client, {
    roomCode: 'test',
    role: 'p2',
    action: 'TEST_START_BATTLE'
  });
  assert.equal(startTestBattle.success, true);
  assert.equal(game.phase, 'DECK_BUILDING');
  assert.equal(game.players.p1.draftPool.length, 1);
  assert.equal(game.players.p2.draftPool.length, 1);
});

test('server rejects spoofed player roles and prevents a fourth field card', async t => {
  const roomCode = `battle-validation-${Date.now()}`;
  const { client, state } = await connectPlayer(roomCode, 'p1');
  t.after(() => client.disconnect());

  const game = rooms[roomCode];
  game.phase = 'BATTLE';
  game.activePlayer = 'p1';
  game.turnNumber = 2;
  game.players.p1.stats = { vitality: 20, maxVitality: 20, power: 5, resolve: 3, speed: 3, mana: 10, faith: 5 };
  game.players.p1.hand = [{ id: 'T019', subType: 'INSTANT' }];
  game.players.p1.fieldZones = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];

  const spoofed = await sendAction(client, {
    roomCode,
    role: 'p2',
    action: 'PLACE_CARD',
    payload: { cardIndex: 0, zoneIndex: 0, faceUp: false }
  });
  assert.equal(spoofed.success, false);
  assert.equal(game.players.p1.hand.length, 1);

  const overfill = await sendAction(client, {
    roomCode,
    role: 'p1',
    action: 'PLACE_CARD',
    payload: { cardIndex: 0, zoneIndex: 0, faceUp: true }
  });
  assert.equal(overfill.success, false);
  assert.equal(game.players.p1.hand.length, 1);

  game.players.p1.fieldZones = [null, null, null];
  game.players.p1.stats.mana = 0;
  game.players.p1.hand = [{
    id: 'T026',
    subType: 'SPELL',
    effectType: 'DEAL_SPELL_DAMAGE',
    cost: { mana: 1 },
    params: { flat: 2 }
  }];
  const unaffordable = await sendAction(client, {
    roomCode,
    role: 'p1',
    action: 'PLAY_CARD',
    payload: { cardIndex: 0 }
  });
  assert.equal(unaffordable.success, false);
  assert.equal(game.players.p1.hand.length, 1);
  assert.equal(game.players.p1.stats.mana, 0);
});

test('player views hide the opponent’s cards but preserve public counts', async t => {
  const roomCode = `battle-privacy-${Date.now()}`;
  const p1 = await connectPlayer(roomCode, 'p1');
  const p2 = await connectPlayer(roomCode, 'p2');
  t.after(() => {
    p1.client.disconnect();
    p2.client.disconnect();
  });

  const game = rooms[roomCode];
  game.phase = 'BATTLE';
  game.activePlayer = 'p1';
  game.turnNumber = 2;
  game.players.p1.hand = [{ id: 'own-hand-card', name: 'Own Card' }];
  game.players.p2.hand = [{ id: 'secret-hand-card', name: 'Secret Card' }];
  game.players.p2.monsterHeart = [{ id: 'secret-deck-card' }];
  game.players.p2.selectedHeartIds = ['secret-selected-card'];
  game.players.p2.bonusHeartCardId = 'secret-bonus-card';
  game.players.p2.fieldZones[0] = { id: 'secret-set-card', name: 'Secret Set Card', isFaceDown: true };
  game.riverDeck = [{ id: 'draftable-deck-card' }];

  const p1Update = once(p1.client, 'game_state_update');
  const p2Update = once(p2.client, 'game_state_update');
  emitRoomState(roomCode);
  const [[p1View], [p2View]] = await Promise.all([p1Update, p2Update]);

  assert.equal(p1View.players.p1.hand[0].name, 'Own Card');
  assert.equal(p1View.players.p2.hand.length, 1);
  assert.equal(p1View.players.p2.hand[0].name, undefined);
  assert.equal(p1View.players.p2.monsterHeart.length, 1);
  assert.deepEqual(p1View.players.p2.fieldZones[0], { isFaceDown: true });
  assert.deepEqual(p1View.players.p2.selectedHeartIds, []);
  assert.equal(p1View.players.p2.bonusHeartCardId, null);
  assert.deepEqual(p1View.riverDeck, []);
  assert.equal(p2View.players.p1.hand[0].name, undefined);

  game.phase = 'FREEPLAY_DRAFT';
  assert.equal(playerStateView(game, 'p1').riverDeck[0].id, 'draftable-deck-card');
  game.phase = 'DECK_BUILDING';
  game.deckBuildingMode = 'INTER_BATTLE';
  game.battleOrderChooser = 'p2';
  assert.equal(playerStateView(game, 'p2').riverDeck[0].id, 'draftable-deck-card');
  assert.deepEqual(playerStateView(game, 'p1').riverDeck, []);
});

test('a player may place face down, activate later, discard a field card, and discard hand cards', async t => {
  const roomCode = `battle-actions-${Date.now()}`;
  const { client } = await connectPlayer(roomCode, 'p1');
  t.after(() => client.disconnect());

  const game = rooms[roomCode];
  game.phase = 'BATTLE';
  game.activePlayer = 'p1';
  game.turnNumber = 2;
  game.players.p1.stats = { vitality: 20, maxVitality: 20, power: 5, resolve: 3, speed: 3, mana: 10, faith: 5 };
  game.players.p1.hand = [{
    id: 'T019',
    name: 'Wind Chimes',
    subType: 'INSTANT',
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 2 }
  }];
  const placed = await sendAction(client, {
    roomCode,
    role: 'p1',
    action: 'PLACE_CARD',
    payload: { cardIndex: 0, zoneIndex: 0, faceUp: false }
  });
  assert.equal(placed.success, true);
  assert.equal(game.players.p1.fieldZones[0].isFaceDown, true);

  game.turnNumber = 4;
  const activated = await sendAction(client, {
    roomCode,
    role: 'p1',
    action: 'ACTIVATE_FIELD_CARD',
    payload: { zoneIndex: 0 }
  });
  assert.equal(activated.success, true);
  assert.equal(game.players.p1.stats.mana, 12);
  assert.equal(game.players.p1.fieldZones[0], null);

  game.players.p1.fieldZones[1] = { id: 'face-up-field-card', name: 'Treasure', isFaceDown: false };
  const discardedField = await sendAction(client, {
    roomCode,
    role: 'p1',
    action: 'DISCARD_FIELD_CARD',
    payload: { zoneIndex: 1 }
  });
  assert.equal(discardedField.success, true);
  assert.equal(game.players.p1.reliquary.at(-1).name, 'Treasure');

  game.players.p1.hand = [{ id: 'hand-card' }];
  const discardedHand = await sendAction(client, {
    roomCode,
    role: 'p1',
    action: 'DISCARD_HAND_CARD',
    payload: { cardIndex: 0 }
  });
  assert.equal(discardedHand.success, true);
  assert.equal(game.players.p1.hand.length, 0);
});

test('Raising permits only one main action while preserving bonus actions', async t => {
  const roomCode = `raising-main-action-${Date.now()}`;
  const { client } = await connectPlayer(roomCode, 'p1');
  t.after(() => client.disconnect());

  const game = rooms[roomCode];
  game.phase = 'RAISING';
  game.activePlayer = 'p1';
  game.players.p1.stats = { vitality: 10, maxVitality: 10, power: 3, resolve: 3, speed: 1, mana: 1, faith: 1 };
  game.players.p1.xp = 10;

  const rested = await sendAction(client, { roomCode, role: 'p1', action: 'REST' });
  assert.equal(rested.success, true);
  assert.equal(game.players.p1.mainActionTaken, true);

  const secondMainAction = await sendAction(client, { roomCode, role: 'p1', action: 'WORK' });
  assert.equal(secondMainAction.success, false);

  const bonusAction = await sendAction(client, {
    roomCode,
    role: 'p1',
    action: 'LEVEL_UP',
    payload: { stat: 'power' }
  });
  assert.equal(bonusAction.success, true);

  game.players.p2.mainActionTaken = true;
  const endedTurn = await sendAction(client, { roomCode, role: 'p1', action: 'END_TURN' });
  assert.equal(endedTurn.success, true);
  assert.equal(game.activePlayer, 'p2');
  assert.equal(game.players.p2.mainActionTaken, false);
});

test('discarding a played Geomancy restores the card underneath it', async t => {
  const roomCode = `geomancy-discard-${Date.now()}`;
  const { client } = await connectPlayer(roomCode, 'p1');
  t.after(() => client.disconnect());

  const game = rooms[roomCode];
  game.phase = 'BATTLE';
  game.activePlayer = 'p1';
  game.turnNumber = 2;
  const covered = { id: 'covered', name: 'Covered Geomancy', controllerId: 'p2' };
  const top = { id: 'top', name: 'Top Geomancy', controllerId: 'p1' };
  game.centerAbodes = [{
    baseElement: 'FIRE',
    geomancyOnTop: top,
    coveredGeomancies: [covered]
  }];

  const discarded = await sendAction(client, {
    roomCode,
    role: 'p1',
    action: 'DISCARD_GEOMANCY',
    payload: { abodeSlot: 0 }
  });

  assert.equal(discarded.success, true);
  assert.equal(game.centerAbodes[0].geomancyOnTop, covered);
  assert.deepEqual(game.players.p1.reliquary, [top]);
});

test('a player cannot claim an occupied role in a room', async t => {
  const roomCode = `battle-role-${Date.now()}`;
  const first = await connectPlayer(roomCode, 'p1');
  t.after(() => first.client.disconnect());

  const second = connectClient(serverUrl, { transports: ['websocket'], reconnection: false });
  t.after(() => second.disconnect());
  await once(second, 'connect');
  const rejected = once(second, 'join_error');
  second.emit('join_room', { roomCode, role: 'p1' });
  const [response] = await rejected;
  assert.match(response.message, /already connected/i);
});

test('ending a Battle turn sends the remaining hand to the Reliquary', async t => {
  const roomCode = `battle-end-turn-${Date.now()}`;
  const { client } = await connectPlayer(roomCode, 'p1');
  t.after(() => client.disconnect());

  const game = rooms[roomCode];
  game.phase = 'BATTLE';
  game.activePlayer = 'p1';
  game.turnNumber = 2;
  game.players.p1.hand = [{ id: 'unplayed-card', name: 'Unplayed Card' }];
  const result = await sendAction(client, { roomCode, role: 'p1', action: 'END_TURN' });

  assert.equal(result.success, true);
  assert.deepEqual(game.players.p1.hand, []);
  assert.equal(game.players.p1.reliquary[0].name, 'Unplayed Card');
  assert.equal(game.activePlayer, 'p2');
});

test('actions in one room do not mutate a different room', async t => {
  const firstRoom = `battle-isolation-a-${Date.now()}`;
  const secondRoom = `battle-isolation-b-${Date.now()}`;
  const first = await connectPlayer(firstRoom, 'p1');
  const second = await connectPlayer(secondRoom, 'p1');
  t.after(() => {
    first.client.disconnect();
    second.client.disconnect();
  });

  [rooms[firstRoom], rooms[secondRoom]].forEach(game => {
    game.phase = 'BATTLE';
    game.activePlayer = 'p1';
    game.turnNumber = 2;
    game.players.p1.hand = [{ id: 'card-to-discard' }];
    game.players.p1.stats = { vitality: 20, maxVitality: 20, power: 5, resolve: 3, speed: 3, mana: 10, faith: 5 };
  });

  const result = await sendAction(first.client, {
    roomCode: firstRoom,
    role: 'p1',
    action: 'DISCARD_HAND_CARD',
    payload: { cardIndex: 0 }
  });
  assert.equal(result.success, true);
  assert.equal(rooms[firstRoom].players.p1.hand.length, 0);
  assert.equal(rooms[secondRoom].players.p1.hand.length, 1);
});

test('players can select monsters, validate decks, and choose Battle order after the roll-off', async t => {
  const roomCode = `game-flow-${Date.now()}`;
  const p1 = await connectPlayer(roomCode, 'p1');
  const p2 = await connectPlayer(roomCode, 'p2');
  t.after(() => {
    p1.client.disconnect();
    p2.client.disconnect();
  });

  const optionsByPlayer = {
    p1: rooms[roomCode].players.p1.monsterOptions,
    p2: rooms[roomCode].players.p2.monsterOptions
  };
  const avoidsBattleStartChoice = monster => !['Mimic', 'Djinn'].includes(monster.name);
  ['p1', 'p2'].forEach(role => {
    if (optionsByPlayer[role].some(avoidsBattleStartChoice)) return;
    const otherRole = role === 'p1' ? 'p2' : 'p1';
    const ownIndex = optionsByPlayer[role].findIndex(monster => !avoidsBattleStartChoice(monster));
    const otherIndex = optionsByPlayer[otherRole].findIndex(avoidsBattleStartChoice);
    [optionsByPlayer[role][ownIndex], optionsByPlayer[otherRole][otherIndex]] =
      [optionsByPlayer[otherRole][otherIndex], optionsByPlayer[role][ownIndex]];
  });

  for (const [role, client] of [['p1', p1.client], ['p2', p2.client]]) {
    const monsterIndex = rooms[roomCode].players[role].monsterOptions.findIndex(avoidsBattleStartChoice);
    if (monsterIndex === -1) {
      const safeMonsterId = role === 'p1' ? 'M001' : 'M002';
      setOfferedMonsterForTest(rooms[roomCode], role, safeMonsterId);
    }
    const result = await sendAction(client, {
      roomCode,
      role,
      action: 'SELECT_MONSTER',
      payload: { index: monsterIndex === -1 ? 0 : monsterIndex }
    });
    assert.equal(result.success, true);
  }
  assert.equal(rooms[roomCode].phase, 'RAISING');

  const skip = await sendAction(p1.client, { roomCode, role: 'p1', action: 'SKIP_RAISING' });
  assert.equal(skip.success, true);
  assert.equal(rooms[roomCode].phase, 'DECK_BUILDING');

  const p1Pool = rooms[roomCode].players.p1.draftPool;
  const p2Pool = rooms[roomCode].players.p2.draftPool;
  const invalidDeck = await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'SUBMIT_DECK',
    payload: {
      heart: [{ instanceId: 'not-in-draft-pool' }],
      sideboard: p1Pool.slice(8)
    }
  });
  assert.equal(invalidDeck.success, false);
  assert.equal(rooms[roomCode].players.p1.ready, false);

  const firstSubmission = await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'SUBMIT_DECK',
    payload: { heart: p1Pool.slice(0, 8), sideboard: p1Pool.slice(8) }
  });
  assert.equal(firstSubmission.success, true);
  const rollValues = [0.3, 0.3, 0.8, 0.1];
  const originalRandom = Math.random;
  Math.random = () => rollValues.shift() ?? originalRandom();
  let secondSubmission;
  try {
    secondSubmission = await sendAction(p2.client, {
      roomCode,
      role: 'p2',
      action: 'SUBMIT_DECK',
      payload: { heart: p2Pool.slice(0, 8), sideboard: p2Pool.slice(8) }
    });
  } finally {
    Math.random = originalRandom;
  }
  assert.equal(secondSubmission.success, true);
  assert.equal(rooms[roomCode].phase, 'BATTLE_ORDER_SELECTION');
  assert.equal(rooms[roomCode].battleOrderRolls.length, 2);
  assert.equal(rooms[roomCode].battleOrderRolls[0].p1, rooms[roomCode].battleOrderRolls[0].p2);
  assert.notEqual(rooms[roomCode].battleOrderChooser, null);
  assert.equal(rooms[roomCode].players.p1.draftPool.length, p1Pool.length);
  assert.equal(rooms[roomCode].players.p2.draftPool.length, p2Pool.length);

  const chooser = rooms[roomCode].battleOrderChooser;
  const chooserClient = chooser === 'p1' ? p1.client : p2.client;
  const orderChoice = await sendAction(chooserClient, {
    roomCode,
    role: chooser,
    action: 'CHOOSE_BATTLE_ORDER',
    payload: { goFirst: true }
  });
  assert.equal(orderChoice.success, true);
  assert.equal(rooms[roomCode].phase, 'BATTLE');
  assert.equal(rooms[roomCode].activePlayer, chooser);
  assert.equal(rooms[roomCode].players.p1.hand.length, 2);
  assert.equal(rooms[roomCode].players[chooser === 'p1' ? 'p2' : 'p1'].hand.length, 0);

  assert.equal((await sendAction(chooserClient, {
    roomCode,
    role: chooser,
    action: 'END_TURN'
  })).success, true);
  const secondPlayer = chooser === 'p1' ? 'p2' : 'p1';
  assert.equal(rooms[roomCode].activePlayer, secondPlayer);
  assert.equal(rooms[roomCode].players[secondPlayer].hand.length, 2);
});

test('Battle wins, loser drafting and freeplay can repeat while the match score stays locked', async t => {
  const roomCode = `battle-match-${Date.now()}`;
  const p1 = await connectPlayer(roomCode, 'p1');
  const p2 = await connectPlayer(roomCode, 'p2');
  const clients = { p1: p1.client, p2: p2.client };
  const game = rooms[roomCode];
  t.after(() => {
    p1.client.disconnect();
    p2.client.disconnect();
  });

  for (const [role, client] of Object.entries(clients)) {
    setOfferedMonsterForTest(game, role, role === 'p1' ? 'M001' : 'M002');
    const result = await sendAction(client, {
      roomCode,
      role,
      action: 'SELECT_MONSTER',
      payload: { index: 0 }
    });
    assert.equal(result.success, true);
  }
  await sendAction(p1.client, { roomCode, role: 'p1', action: 'SKIP_RAISING' });

  const submitDeck = async (role) => {
    const player = game.players[role];
    const selectedIds = new Set([
      ...(player.selectedHeartIds.length
        ? player.selectedHeartIds
        : player.draftPool.slice(0, 8).map(card => card.instanceId)),
      ...(player.bonusHeartCardId ? [player.bonusHeartCardId] : [])
    ]);
    const heart = player.draftPool.filter(card => selectedIds.has(card.instanceId));
    const sideboard = player.draftPool.filter(card => !selectedIds.has(card.instanceId));
    return sendAction(clients[role], {
      roomCode,
      role,
      action: 'SUBMIT_DECK',
      payload: { heart, sideboard }
    });
  };

  assert.equal((await submitDeck('p1')).success, true);
  assert.equal((await submitDeck('p2')).success, true);
  const rollOffWinner = game.battleOrderChooser;
  assert.equal((await sendAction(clients[rollOffWinner], {
    roomCode,
    role: rollOffWinner,
    action: 'CHOOSE_BATTLE_ORDER',
    payload: { goFirst: true }
  })).success, true);

  game.players.p2.stats.vitality = 0;
  assert.equal((await sendAction(clients[game.activePlayer], {
    roomCode,
    role: game.activePlayer,
    action: 'END_TURN'
  })).success, true);
  assert.equal(game.phase, 'DECK_BUILDING');
  assert.deepEqual(game.matchWins, { p1: 1, p2: 0 });
  assert.equal(game.bonusDraftPlayer, 'p2');
  assert.equal(game.players.p1.draftPool.length, 10);

  assert.equal((await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'SUBMIT_DECK',
    payload: { heart: game.players.p1.draftPool.slice(0, 8), sideboard: game.players.p1.draftPool.slice(8) }
  })).success, false);
  assert.equal((await sendAction(p2.client, {
    roomCode,
    role: 'p2',
    action: 'DRAFT_BONUS_CARD',
    payload: { source: 'riverDeck', index: 0 }
  })).success, true);
  assert.equal(game.players.p2.draftPool.length, 11);
  assert.equal((await sendAction(p2.client, {
    roomCode,
    role: 'p2',
    action: 'CHOOSE_BATTLE_ORDER',
    payload: { goFirst: false }
  })).success, true);
  assert.equal(game.nextBattleFirstPlayer, 'p1');

  const p2WithoutBonus = game.players.p2.draftPool.filter(card => card.instanceId !== game.players.p2.bonusHeartCardId);
  assert.equal((await sendAction(p2.client, {
    roomCode,
    role: 'p2',
    action: 'SUBMIT_DECK',
    payload: {
      heart: p2WithoutBonus.slice(0, 8),
      sideboard: p2WithoutBonus.slice(8).concat(game.players.p2.draftPool.find(card => card.instanceId === game.players.p2.bonusHeartCardId))
    }
  })).success, false);

  assert.equal((await submitDeck('p1')).success, true);
  assert.equal((await submitDeck('p2')).success, true);
  assert.equal(game.phase, 'BATTLE');
  assert.equal(game.activePlayer, 'p1');
  assert.equal(game.battleNumber, 2);

  game.players.p2.stats.vitality = 0;
  assert.equal((await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'END_TURN'
  })).success, true);
  assert.equal(game.phase, 'MATCH_COMPLETE');
  assert.equal(game.matchWinner, 'p1');
  assert.deepEqual(game.matchWins, { p1: 2, p2: 0 });

  assert.equal((await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'CONTINUE_FREEPLAY'
  })).success, true);
  assert.equal(game.phase, 'FREEPLAY_DRAFT');
  assert.equal(game.activePlayer, 'p1');

  assert.equal((await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'DRAFT_FREEPLAY_CARD',
    payload: { source: 'river', index: 0 }
  })).success, true);
  assert.equal((await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'END_TURN'
  })).success, true);
  assert.equal(game.activePlayer, 'p2');
  assert.equal((await sendAction(p2.client, {
    roomCode,
    role: 'p2',
    action: 'DRAFT_FREEPLAY_CARD',
    payload: { source: 'riverDeck', index: 0 }
  })).success, true);
  assert.equal((await sendAction(p2.client, {
    roomCode,
    role: 'p2',
    action: 'END_TURN'
  })).success, true);

  assert.equal((await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'FINISH_FREEPLAY_DRAFT'
  })).success, true);
  assert.equal(game.phase, 'DECK_BUILDING');
  assert.equal(game.deckBuildingMode, 'FREEPLAY');
  assert.equal((await submitDeck('p1')).success, true);
  assert.equal((await submitDeck('p2')).success, true);
  assert.equal(game.phase, 'BATTLE');
  assert.equal(game.battleNumber, 3);
  assert.equal(game.activePlayer, 'p1');

  game.players.p2.stats.vitality = 0;
  assert.equal((await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'END_TURN'
  })).success, true);
  assert.equal(game.phase, 'FREEPLAY_DRAFT');
  assert.deepEqual(game.matchWins, { p1: 2, p2: 0 });

  assert.equal((await sendAction(p1.client, {
    roomCode,
    role: 'p1',
    action: 'RESET_GAME'
  })).success, true);
  assert.equal(rooms[roomCode].phase, 'MONSTER_SELECTION');
  assert.deepEqual(rooms[roomCode].matchWins, { p1: 0, p2: 0 });
});
