const test = require('node:test');
const assert = require('node:assert/strict');
const cardDB = require('../cards');
const engine = require('../engine');
const random = require('../random');
const raising = require('../raising');

const makePlayer = (id, hand = []) => ({
  id,
  hand,
  fieldZones: [null, null, null],
  monsterHeart: [],
  reliquary: [],
  draftPool: [],
  inventory: [],
  stats: { vitality: 20, maxVitality: 20, power: 5, resolve: 3, speed: 3, mana: 10, faith: 5 },
  flags: {},
  gold: 20,
  xp: 0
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

const getItem = id => JSON.parse(JSON.stringify(cardDB.items.find(item => item.id === id)));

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

test('attack logs include the accuracy roll, hit result, damage taken, and Vitality change', () => {
  const state = makeState();
  state.players.p2.stats.vitality = 12;
  const attack = {
    name: 'Slash',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    params: {
      attack: {
        accuracy: { hitThreshold: 8, critThreshold: 14, attackerSpeedMultiplier: 1 },
        defenseStat: 'resolve',
        onCrit: { damageMultiplier: 2 }
      }
    }
  };
  random.begin_roll_capture('p1', { rolls: [{ raw: 18 }] });
  engine.resolve_card_effect(state, state.players.p1, attack);
  random.finish_roll_capture();

  assert.deepEqual(state.combatLog.map(entry => entry.text), [
    'Player p1 used Slash: d20 rolled 18 + Speed 3 − Speed 3 = 18 (CRIT). Player p2 took 4 attack damage; Vitality 12 → 8.'
  ]);
  assert.equal(state.players.p2.stats.vitality, 8);
});

test('missed attacks log zero damage and unchanged Vitality', () => {
  const state = makeState();
  const attack = {
    name: 'Miss',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 8,
    critThreshold: 14,
    params: {}
  };
  random.begin_roll_capture('p1', { rolls: [{ raw: 2 }] });
  engine.resolve_card_effect(state, state.players.p1, attack);
  random.finish_roll_capture();

  assert.deepEqual(state.combatLog.map(entry => entry.text), [
    'Player p1 used Miss: d20 rolled 2 + Speed 3 − Speed 3 = 2 (MISS). Player p2 took 0 attack damage; Vitality 20 → 20.'
  ]);
  assert.equal(state.players.p2.stats.vitality, 20);
});

test('dice-damage spells log the dice result and Vitality outcome in one entry', () => {
  const state = makeState();
  state.players.p2.stats.vitality = 12;
  const spell = {
    name: 'Mana Needles',
    subType: 'SPELL',
    effectType: 'DEAL_SPELL_DAMAGE',
    params: { dice: '1d4' }
  };
  random.begin_roll_capture('p1', { rolls: [{ raw: 3 }] });
  engine.resolve_card_effect(state, state.players.p1, spell);
  random.finish_roll_capture();

  assert.deepEqual(state.combatLog.map(entry => entry.text), [
    'Player p1 cast Mana Needles: 1d4 rolled 3. Player p2 took 3 spell damage; Vitality 12 → 9.'
  ]);
  assert.equal(state.players.p2.stats.vitality, 9);
});

test('flat spell damage logs the damage actually taken after reduction', () => {
  const state = makeState();
  const target = state.players.p2;
  target.stats.vitality = 2;
  target.monster = { name: 'Armor' };
  const spell = {
    name: 'Flat Damage Spell',
    subType: 'SPELL',
    effectType: 'DEAL_SPELL_DAMAGE',
    params: { flat: 3 }
  };

  engine.resolve_card_effect(state, state.players.p1, spell);

  assert.deepEqual(state.combatLog.map(entry => entry.text), [
    'Player p1 cast Flat Damage Spell. Player p2 took 2 spell damage; Vitality 2 → 0 (knocked out).'
  ]);
  assert.equal(target.stats.vitality, 0);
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

  player.inventory.push(getItem('I009'));
  card.cost = { mana: 3 };
  player.stats.mana = 2;
  assert.equal(engine.get_battle_card_options(state, 'p1', 0).canPayCost, true);
  assert.equal(engine.begin_card_resolution(state, player, card), true);
  assert.equal(player.stats.mana, 1);
});

test('Crystal Orb discounts Spell Mana but not Spell Faith costs', () => {
  const state = makeState();
  const player = state.players.p1;
  player.inventory.push(getItem('I009'));
  player.stats.mana = 1;
  player.stats.faith = 2;
  const spell = {
    id: 'orb-resource-test',
    subType: 'SPELL',
    cost: { mana: 2, faith: 3 },
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 0 }
  };

  assert.equal(engine.can_pay_card_cost(player, spell), false);
  spell.cost.faith = 2;
  assert.equal(engine.can_pay_card_cost(player, spell), true);
  assert.equal(engine.begin_card_resolution(state, player, spell), true);
  assert.equal(player.stats.mana, 0);
  assert.equal(player.stats.faith, 0);
});

test('multiple Crystal Orbs stack but never reduce a Spell Mana cost below zero', () => {
  const state = makeState();
  const player = state.players.p1;
  player.inventory.push(getItem('I009'), getItem('I009'));
  player.stats.mana = 1;
  const spell = {
    id: 'stacked-orb-test',
    subType: 'SPELL',
    cost: { mana: 3 },
    effectType: 'GAIN_RESOURCE',
    params: { type: 'mana', amount: 0 }
  };

  assert.equal(engine.can_pay_card_cost(player, spell), true);
  assert.equal(engine.begin_card_resolution(state, player, spell), true);
  assert.equal(player.stats.mana, 0);
});

test('Votive Figure and Lucky Cat only modify their matching resource gains', () => {
  const player = makePlayer('p1');
  player.inventory.push(getItem('I010'), getItem('I011'));

  assert.equal(engine.gain_xp(player, 5), 7);
  assert.equal(engine.gain_gold(player, 5), 27);
  assert.equal(player.xp, 7);
  assert.equal(player.gold, 27);
});

test('multiple Votive Figures and Lucky Cats stack independently', () => {
  const player = makePlayer('p1');
  player.inventory.push(getItem('I010'), getItem('I010'), getItem('I011'), getItem('I011'));

  assert.equal(engine.gain_xp(player, 0), 4);
  assert.equal(engine.gain_gold(player, 0), 24);
  assert.equal(player.xp, 4);
  assert.equal(player.gold, 24);
});

test('Green Tea heals up to maximum Vitality and consumes itself', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.vitality = 15;
  player.inventory.push(getItem('I001'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(player.stats.vitality, 20);
  assert.equal(player.inventory.length, 0);

  player.inventory.push(getItem('I001'));
  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(player.stats.vitality, 20);
  assert.equal(player.inventory.length, 0);
});

test('Monster Fan discards only selected River cards, refills, and consumes itself', () => {
  const state = makeState();
  const player = state.players.p1;
  state.river = [{ name: 'Keep A' }, { name: 'Discard' }, { name: 'Keep B' }];
  state.riverDeck = Array.from({ length: 8 }, (_, index) => ({ name: `Replacement ${index}` }));
  state.riverDiscard = [];
  player.inventory.push(getItem('I002'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(state.pendingInteraction.type, 'ITEM_MONSTER_FAN');
  assert.equal(state.pendingInteraction.targets[1].card, state.river[1]);
  assert.equal(player.inventory.length, 0);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { indices: [1] }), true);
  assert.deepEqual(state.river.slice(0, 2).map(card => card.name), ['Keep A', 'Keep B']);
  assert.equal(state.river.length, 10);
  assert.equal(state.riverDiscard[0].name, 'Discard');
});

test('Monster Fan consumes itself without opening a choice when the River is empty', () => {
  const state = makeState();
  const player = state.players.p1;
  state.river = [];
  state.riverDiscard = [];
  player.inventory.push(getItem('I002'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(player.inventory.length, 0);
  assert.equal(state.pendingInteraction, undefined);
  assert.match(state.combatLog.at(-1).text, /River was empty/);
});

test('Gourmet Meal grants an extra Raising turn and has no effect outside Raising', () => {
  const state = makeState();
  const player = state.players.p1;
  state.phase = 'RAISING';
  player.inventory.push(getItem('I004'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.deepEqual(player.actionBonuses, [{
    id: 'GOURMET_MEAL',
    action: 'RAISING_TURN',
    remainingUses: 1
  }]);
  assert.equal(player.inventory.length, 0);

  state.phase = 'BATTLE';
  player.inventory.push(getItem('I004'));
  assert.equal(engine.use_item(state, player, 0), true);
  assert.deepEqual(player.actionBonuses, [{
    id: 'GOURMET_MEAL',
    action: 'RAISING_TURN',
    remainingUses: 1
  }]);
  assert.equal(player.inventory.length, 0);
});

test('Gourmet Meals accumulate extra Raising turns', () => {
  const state = makeState();
  const player = state.players.p1;
  state.phase = 'RAISING';
  player.inventory.push(getItem('I004'), getItem('I004'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(engine.use_item(state, player, 0), true);
  assert.deepEqual(player.actionBonuses, [{
    id: 'GOURMET_MEAL',
    action: 'RAISING_TURN',
    remainingUses: 2
  }]);
});

test('Magic Mango permanently increases the chosen stat and consumes itself', () => {
  const state = makeState();
  const player = state.players.p1;
  player.inventory.push(getItem('I005'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(state.pendingInteraction.type, 'ITEM_LEVEL_UP');
  assert.equal(player.inventory.length, 0);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'power' }), true);
  assert.equal(player.stats.power, 6);
});

test('Magic Mango keeps its interaction open for an invalid stat choice', () => {
  const state = makeState();
  const player = state.players.p1;
  player.inventory.push(getItem('I005'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'gold' }), false);
  assert.equal(state.pendingInteraction.type, 'ITEM_LEVEL_UP');
  assert.equal(player.stats.power, 5);
  assert.equal(player.inventory.length, 0);
});

test('Offering Fruit drafts a selected discard card without using the Raising action', () => {
  const state = makeState();
  const player = state.players.p1;
  state.phase = 'RAISING';
  state.river = [];
  state.riverDeck = [];
  state.riverDiscard = [{ name: 'Discard A' }, { name: 'Chosen' }];
  player.inventory.push(getItem('I006'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(state.pendingInteraction.targets[0].card, state.riverDiscard[0]);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { index: 0 }), true);
  assert.equal(player.draftPool[0].name, 'Discard A');
  assert.equal(player.draftPool[0].isPublic, true);
  assert.deepEqual(state.riverDiscard.map(card => card.name), ['Chosen']);
  state.river.push({ name: 'River card' });
  assert.equal(raising.draft_river(state, 'p1', 0), true);
  assert.equal(player.mainActionTaken, true);
});

test('Looking Glass drafts one of the top ten River cards without using the Raising action', () => {
  const state = makeState();
  const player = state.players.p1;
  state.phase = 'RAISING';
  state.river = [];
  state.riverDeck = Array.from({ length: 12 }, (_, index) => ({ name: `Deck ${index}` }));
  player.inventory.push(getItem('I007'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(state.pendingInteraction.targets.length, 10);
  assert.equal(state.pendingInteraction.targets[9].card, state.riverDeck[9]);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { index: 9 }), true);
  assert.equal(player.draftPool[0].name, 'Deck 9');
  assert.equal(player.draftPool[0].isPublic, true);
  assert.equal(state.riverDeck.length, 11);
  state.river.push({ name: 'River card' });
  assert.equal(raising.draft_river(state, 'p1', 0), true);
  assert.equal(player.mainActionTaken, true);
});

test('Offering Fruit and Looking Glass consume themselves when no cards are available', () => {
  const offeringState = makeState();
  const offeringPlayer = offeringState.players.p1;
  offeringState.riverDiscard = [];
  offeringPlayer.inventory.push(getItem('I006'));
  assert.equal(engine.use_item(offeringState, offeringPlayer, 0), true);
  assert.equal(offeringPlayer.inventory.length, 0);
  assert.match(offeringState.combatLog.at(-1).text, /River Discard was empty/);

  const lookingState = makeState();
  const lookingPlayer = lookingState.players.p1;
  lookingState.riverDeck = [];
  lookingPlayer.inventory.push(getItem('I007'));
  assert.equal(engine.use_item(lookingState, lookingPlayer, 0), true);
  assert.equal(lookingPlayer.inventory.length, 0);
  assert.match(lookingState.combatLog.at(-1).text, /River Deck was empty/);
});

test('Slingstone adds damage to Attacks but not Spells', () => {
  const state = makeState();
  state.players.p1.inventory.push(getItem('I012'));

  assert.equal(engine.deal_damage(state, 'p2', 3, 'ATTACK', { sourceId: 'p1' }), 4);
  assert.equal(engine.deal_damage(state, 'p2', 3, 'SPELL', { sourceId: 'p1' }), 3);
  assert.equal(state.players.p2.stats.vitality, 13);
});

test('multiple Slingstones stack and do not affect damage without an Attack source', () => {
  const state = makeState();
  state.players.p1.inventory.push(getItem('I012'), getItem('I012'));

  assert.equal(engine.deal_damage(state, 'p2', 3, 'ATTACK', { sourceId: 'p1' }), 5);
  assert.equal(engine.deal_damage(state, 'p2', 3, 'ATTACK'), 3);
  assert.equal(state.players.p2.stats.vitality, 12);
});

test('Funny Flower heals fully, then lowers the chosen stat and consumes itself', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.vitality = 5;
  player.inventory.push(getItem('I016'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(player.stats.vitality, 20);
  assert.equal(state.pendingInteraction.type, 'ITEM_LEVEL_DOWN');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'power' }), true);
  assert.equal(player.stats.power, 4);
  assert.equal(player.inventory.length, 0);
});

test('Funny Flower rejects an invalid stat choice without consuming another item', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.vitality = 5;
  player.inventory.push(getItem('I016'));

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'gold' }), false);
  assert.equal(player.stats.vitality, 20);
  assert.equal(player.inventory.length, 0);
  assert.equal(state.pendingInteraction.type, 'ITEM_LEVEL_DOWN');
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

test('Ichor waits for the player to choose whether to revive at zero Vitality', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.vitality = 2;
  player.inventory.push({ id: 'I013', name: 'Ichor' });

  assert.equal(engine.lose_vitality(player, 3, state), 2);
  assert.equal(player.stats.vitality, 0);
  assert.equal(state.pendingInteraction.type, 'ICHOR_CHOICE');
  assert.equal(player.inventory.length, 1);

  assert.equal(engine.resolve_pending_interaction(state, 'p1', { useIchor: true }), true);
  assert.equal(player.stats.vitality, 10);
  assert.equal(player.inventory.length, 0);
});

test('Ichor cannot be used while the player is above zero Vitality', () => {
  const state = makeState();
  const player = state.players.p1;
  player.inventory.push({ id: 'I013', name: 'Ichor' });

  assert.equal(engine.lose_vitality(player, 0, state), 0);
  assert.equal(state.pendingInteraction, undefined);
  assert.equal(player.inventory.length, 1);
});

test('declining Ichor leaves the player at zero Vitality and keeps Ichor', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.vitality = 1;
  player.inventory.push({ id: 'I013', name: 'Ichor' });

  engine.lose_vitality(player, 1, state);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { useIchor: false }), true);
  assert.equal(player.stats.vitality, 0);
  assert.equal(player.inventory.length, 1);
});

test('Seafood Meal grants its next-roll bonus when already at maximum Vitality', () => {
  const state = makeState();
  const player = state.players.p1;
  player.inventory.push({ id: 'I003', name: 'Seafood Meal', type: 'Consumable' });

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(player.stats.vitality, player.stats.maxVitality);
  assert.deepEqual(player.rollBonuses, [{
    id: 'SEAFOOD_MEAL',
    amount: 3,
    remainingUses: 1
  }]);
  assert.equal(player.inventory.length, 0);
});

test('Seafood Meal grants its next-roll bonus when it heals the player to maximum Vitality', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.vitality = player.stats.maxVitality - 1;
  player.inventory.push({ id: 'I003', name: 'Seafood Meal', type: 'Consumable' });

  assert.equal(engine.use_item(state, player, 0), true);
  assert.equal(player.stats.vitality, player.stats.maxVitality);
  assert.deepEqual(player.rollBonuses, [{
    id: 'SEAFOOD_MEAL',
    amount: 3,
    remainingUses: 1
  }]);
});

test('Seafood Meal adds +3 to each Work die for +6 total', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.vitality = player.stats.maxVitality - 1;
  player.inventory.push({ id: 'I003', name: 'Seafood Meal', type: 'Consumable' });

  assert.equal(engine.use_item(state, player, 0), true);
  state.phase = 'RAISING';
  random.begin_roll_capture(player.id);
  assert.equal(raising.perform_work(state, player.id), true);
  const rolls = random.finish_roll_capture();

  assert.deepEqual(rolls.slice(0, 2).map(roll => roll.bonus), [3, 3]);
  assert.equal(rolls[2].value, rolls[2].raw);
  assert.equal(
    player.pendingWork.totalReward,
    rolls[0].raw + rolls[1].raw + 6 + player.pendingWork.hpBonus * 2
  );
});

test('Seafood Meal does not grant its next-roll bonus if Vitality remains below maximum', () => {
  const state = makeState();
  const player = state.players.p1;
  player.stats.vitality = 1;
  player.inventory.push({ id: 'I003', name: 'Seafood Meal', type: 'Consumable' });

  assert.equal(engine.use_item(state, player, 0), true);
  assert.ok(player.stats.vitality < player.stats.maxVitality);
  assert.deepEqual(player.rollBonuses, []);
});

test('Mulligan Cube is reserved for the server roll-response flow', () => {
  const state = makeState();
  const player = state.players.p1;
  player.inventory.push(getItem('I014'));

  assert.equal(engine.use_item(state, player, 0), false);
  assert.equal(player.inventory.length, 1);
  assert.equal(state.pendingInteraction, undefined);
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
