const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');

const makePlayer = (id, hand = []) => ({
  id,
  hand,
  fieldZones: [null, null, null],
  monsterHeart: [],
  reliquary: [],
  inventory: [],
  stats: { vitality: 20, maxVitality: 20, power: 5, resolve: 3, speed: 3, mana: 10, faith: 5 },
  flags: {}
});

const makeState = () => ({
  phase: 'BATTLE',
  activePlayer: 'p1',
  turnNumber: 2,
  centerAbodes: [{ baseElement: 'FIRE', geomancyOnTop: null }],
  combatLog: [],
  players: {
    p1: makePlayer('p1'),
    p2: makePlayer('p2')
  }
});

test('only empty field zones are legal, and a card can be set face up or down', () => {
  const card = { id: 'T019', subType: 'INSTANT', effectType: 'GAIN_RESOURCE', params: { type: 'mana', amount: 1 } };
  const state = makeState();
  state.players.p1.hand.push(card);

  assert.deepEqual(engine.get_battle_card_options(state, 'p1', 0).fieldSlots, [0, 1, 2]);
  assert.equal(engine.place_card_on_field(state, state.players.p1, 0, 1, false), true);
  assert.equal(state.players.p1.fieldZones[1].isFaceDown, true);

  state.players.p1.hand.push({ id: 'T018', subType: 'INSTANT' });
  state.players.p1.fieldZones[0] = { id: 'placed-a' };
  state.players.p1.fieldZones[2] = { id: 'placed-b' };
  assert.deepEqual(engine.get_battle_card_options(state, 'p1', 0).fieldSlots, []);
  assert.equal(engine.place_card_on_field(state, state.players.p1, 0, 0, true), false);
  assert.equal(state.players.p1.hand.length, 1);
});

test('a set Tech becomes activatable on its owner’s next turn', () => {
  const state = makeState();
  state.turnNumber = 1;
  state.players.p1.hand.push({
    id: 'T019',
    subType: 'INSTANT',
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 2 }
  });
  assert.equal(engine.place_card_on_field(state, state.players.p1, 0, 0, false), true);
  assert.equal(engine.can_activate_field_card(state, 'p1', 0), false);

  state.activePlayer = 'p2';
  state.turnNumber = 2;
  assert.equal(engine.can_activate_field_card(state, 'p1', 0), false);
  state.activePlayer = 'p1';
  state.turnNumber = 3;
  assert.equal(engine.can_activate_field_card(state, 'p1', 0), true);
  assert.equal(engine.activate_field_card(state, 'p1', 0), true);
  assert.equal(state.players.p1.stats.mana, 12);
  assert.equal(state.players.p1.fieldZones[0], null);
  assert.equal(state.players.p1.reliquary.length, 1);
});

test('field and hand discards move only the selected owned card to the Reliquary', () => {
  const state = makeState();
  const fieldCard = { id: 'field-card' };
  const handCard = { id: 'hand-card' };
  state.players.p1.fieldZones[1] = fieldCard;
  state.players.p1.hand.push(handCard);

  assert.equal(engine.discard_from_field(state.players.p1, 1), true);
  assert.equal(engine.discard_from_hand(state.players.p1, 0), true);
  assert.equal(engine.discard_from_field(state.players.p1, 1), false);
  assert.equal(engine.discard_from_hand(state.players.p1, 0), false);
  assert.deepEqual(state.players.p1.reliquary, [fieldCard, handCard]);
});

test('an unrelated face-down card creates a pass-only Attack or Instant response window', () => {
  const state = makeState();
  state.players.p1.hand.push({
    id: 'T002',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 20,
    params: {}
  });
  state.players.p2.fieldZones[2] = { id: 'set-non-counter', isFaceDown: true };

  assert.equal(engine.begin_card_resolution(state, state.players.p1, state.players.p1.hand[0]), true);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.equal(state.pendingInteraction.playerId, 'p2');
  assert.equal(state.pendingInteraction.passOnly, true);
  assert.deepEqual(state.pendingInteraction.counters, []);

  assert.equal(engine.resolve_reaction(state, 'p2', null), true);
  assert.equal(state.pendingInteraction, null);
  state.players.p1.hand.push({ id: 'T019', subType: 'INSTANT', effectType: 'HEAL', params: { flat: 1 } });
  engine.begin_card_resolution(state, state.players.p1, state.players.p1.hand[1]);
  assert.equal(state.pendingInteraction.event, 'INSTANT');
  assert.equal(state.pendingInteraction.passOnly, true);
});

test('a matching face-down Counter is offered as a response instead of a pass-only window', () => {
  const state = makeState();
  state.players.p1.hand.push({
    id: 'T002',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 20,
    params: {}
  });
  state.players.p2.fieldZones[0] = {
    id: 'T010',
    name: 'Bomb Trap',
    subType: 'COUNTER',
    handlerName: 'handle_bomb_trap',
    isFaceDown: true
  };

  engine.begin_card_resolution(state, state.players.p1, state.players.p1.hand[0]);
  assert.equal(state.pendingInteraction.passOnly, false);
  assert.deepEqual(state.pendingInteraction.counters.map(counter => counter.index), [0]);
});

test('a face-up interrupt-capable field card is offered and can resolve in the response window', () => {
  const state = makeState();
  state.players.p1.hand.push({
    id: 'T002',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 30,
    params: {}
  });
  state.players.p2.fieldZones[1] = {
    id: 'test-interrupt',
    name: 'Field Interrupt',
    subType: 'INSTANT',
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 1 },
    canInterrupt: true,
    isFaceDown: false
  };

  engine.begin_card_resolution(state, state.players.p1, state.players.p1.hand[0]);
  assert.deepEqual(state.pendingInteraction.fieldInterrupts.map(card => card.index), [1]);
  assert.equal(engine.resolve_reaction(state, 'p2', 1), true);
  assert.equal(state.players.p2.stats.mana, 11);
  assert.equal(state.players.p2.fieldZones[1], null);
  assert.equal(state.players.p2.reliquary.length, 1);
  assert.deepEqual(state.pendingInteraction.fieldInterrupts, []);
});

test('Attack effects automatically apply damage to the opponent', () => {
  const state = makeState();
  const attack = {
    id: 'T002',
    name: 'Slash',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 30,
    params: {}
  };

  engine.resolve_card_effect(state, state.players.p1, attack);
  assert.equal(state.players.p2.stats.vitality, 18);
  assert.equal(state.players.p1.stats.vitality, 20);
});

test('card costs check available mana, faith, and vitality before resolving', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.mana = 2;
  player.stats.faith = 0;
  player.stats.vitality = 2;
  const card = {
    id: 'resource-cost-card',
    name: 'Resource Test',
    subType: 'SPELL',
    cost: { mana: 3, faith: 1, vitality: 3 },
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 1 }
  };
  player.hand.push(card);

  const options = engine.get_battle_card_options(state, 'p1', 0);
  assert.equal(options.canPayCost, false);
  assert.equal(options.canPlay, false);
  assert.equal(engine.begin_card_resolution(state, player, card), false);
  assert.equal(player.stats.mana, 2);
  assert.equal(player.stats.faith, 0);
  assert.equal(player.stats.vitality, 2);

  player.inventory.push({ id: 'I009', name: 'Crystal Orb' });
  card.cost = { mana: 3 };
  player.stats.mana = 2;
  assert.equal(engine.get_battle_card_options(state, 'p1', 0).canPayCost, true);
  assert.equal(engine.begin_card_resolution(state, player, card), true);
  assert.equal(player.stats.mana, 1);
});

test('multi-resource card costs pay each listed resource without allowing negative resources', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.mana = 1;
  player.stats.faith = 1;
  player.stats.vitality = 1;
  const card = {
    id: 'multi-cost-card',
    name: 'Multi Cost Test',
    subType: 'SPELL',
    cost: { multi: ['mana', 'faith', 'vitality'] },
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 1 }
  };

  assert.equal(engine.begin_card_resolution(state, player, card), true);
  assert.deepEqual(
    { mana: player.stats.mana, faith: player.stats.faith, vitality: player.stats.vitality },
    { mana: 1, faith: 0, vitality: 0 }
  );
  assert.equal(engine.spend_mana(player, 2), false);
  assert.equal(engine.spend_faith(player, 1), false);
  assert.equal(player.stats.mana, 1);
  assert.equal(player.stats.faith, 0);
});

test('all damage is prevented during Battle turn one', () => {
  const state = makeState();
  state.turnNumber = 1;
  state.players.p1.hand.push({
    id: 'turn-one-attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 20,
    params: {}
  });

  assert.equal(engine.deal_damage(state, 'p2', 4, 'SPELL', { sourceId: 'p1' }), 0);
  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(engine.get_battle_card_options(state, 'p1', 0).canPlay, true);

  state.turnNumber = 2;
  assert.equal(engine.deal_damage(state, 'p2', 4, 'SPELL', { sourceId: 'p1' }), 4);
  assert.equal(state.players.p2.stats.vitality, 16);
});

test('only Treasures can be placed face up, and both allowed field states can activate for their owner', () => {
  const state = makeState();
  const player = state.players.p1;
  const instant = {
    id: 'set-instant',
    subType: 'INSTANT',
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 2 }
  };
  player.hand.push(instant);

  assert.equal(engine.place_card_on_field(state, player, 0, 0, true), false);
  assert.equal(engine.place_card_on_field(state, player, 0, 0, false), true);
  assert.equal(engine.can_activate_field_card(state, 'p1', 0), false);

  state.turnNumber = 4;
  assert.equal(engine.can_activate_field_card(state, 'p1', 0), true);
  assert.equal(engine.activate_field_card(state, 'p1', 0), true);
  assert.equal(player.stats.mana, 12);

  player.hand.push({
    id: 'treasure',
    name: 'Test Treasure',
    subType: 'TREASURE',
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 1 }
  });
  assert.equal(engine.place_card_on_field(state, player, 0, 1, true), true);
  assert.equal(engine.can_activate_field_card(state, 'p1', 1), true);
  assert.equal(engine.activate_field_card(state, 'p1', 1), true);
  assert.equal(player.stats.mana, 13);
  assert.equal(player.fieldZones[1].isFaceDown, false);
  assert.equal(player.fieldZones[1].name, 'Test Treasure');
  assert.equal(engine.can_activate_field_card(state, 'p1', 1), false);
});

test('covering a Geomancy preserves it and discarding the top restores the covered card', () => {
  const state = makeState();
  const covered = {
    id: 'covered-geomancy',
    name: 'Covered Geomancy',
    element: 'WATER',
    controllerId: 'p2'
  };
  state.centerAbodes[0].geomancyOnTop = covered;
  state.centerAbodes[0].coveredGeomancies = [];
  state.players.p1.hand.push({
    id: 'new-geomancy',
    name: 'New Geomancy',
    subType: 'GEOMANCY',
    params: { element: 'FIRE' }
  });

  engine.play_geomancy(state.players.p1, 0, 0, state);
  const placed = state.centerAbodes[0].geomancyOnTop;
  assert.equal(placed.name, 'New Geomancy');
  assert.deepEqual(state.centerAbodes[0].coveredGeomancies, [covered]);
  assert.deepEqual(state.players.p2.reliquary, []);

  assert.equal(engine.discard_geomancy(state, 'p1', 0), true);
  assert.equal(state.players.p1.reliquary[0], placed);
  assert.equal(state.centerAbodes[0].geomancyOnTop, covered);
});
