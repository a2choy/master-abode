const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');

const makePlayer = (id, name, alignment, stats = {}) => ({
  id,
  monster: { id: name, name, alignment },
  stats: {
    vitality: 20,
    maxVitality: 20,
    power: 5,
    resolve: 3,
    speed: 3,
    mana: 5,
    faith: 2,
    ...stats
  },
  hand: [],
  fieldZones: [null, null, null],
  monsterHeart: [],
  reliquary: [],
  inventory: [],
  flags: {},
  abilityCounters: {},
  dynamicMonsterStatBonuses: { power: 0, resolve: 0, speed: 0 }
});

const makeState = () => ({
  phase: 'BATTLE',
  activePlayer: 'p1',
  turnNumber: 2,
  centerAbodes: [{ baseAlignment: 'FIRE', geomancyOnTop: null, coveredGeomancies: [] }],
  abodeDeck: ['WATER', 'FOREST', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN'],
  combatLog: [],
  players: {
    p1: makePlayer('p1', 'Test', 'FIRE'),
    p2: makePlayer('p2', 'Test', 'FOREST')
  }
});

test('dynamic Monster stats and shared Alignment presence use exposed field cards', () => {
  const state = makeState();
  const mara = state.players.p1;
  mara.monster = { id: 'M003', name: 'Mara', alignment: 'FIRE' };
  mara.stats.faith = 2;
  mara.stats.speed = 1;
  state.players.p2.stats.faith = 7;
  engine.update_dynamic_monster_stats(state);
  assert.equal(engine.get_stat(mara, 'speed'), 6);
  assert.equal(engine.get_absolute_stat_gap(mara, state.players.p2, 'faith'), 5);
  engine.increase_speed(mara, 2);
  assert.equal(engine.spend_faith(state.players.p2, 2, state), true);
  assert.equal(engine.get_stat(mara, 'speed'), 6);
  engine.update_dynamic_monster_stats(state);
  assert.equal(mara.stats.speed, 6);

  mara.monster = { id: 'M009', name: 'Garuda', alignment: 'FIRE' };
  state.players.p2.monster = { id: 'M021', name: 'Celestial Maiden', alignment: 'ALL' };
  state.centerAbodes = [
    { baseAlignment: 'STAR', geomancyOnTop: null },
    { baseAlignment: 'FIRE', geomancyOnTop: { alignment: 'MOON' } },
    { baseAlignment: 'SUN', geomancyOnTop: { alignment: 'WATER' } }
  ];
  engine.update_dynamic_monster_stats(state);
  assert.equal(engine.get_stat(mara, 'speed'), 8);

  mara.monster = { id: 'M012', name: 'Sylph', alignment: 'WATER' };
  state.centerAbodes = [
    { baseAlignment: 'WATER', geomancyOnTop: null },
    { baseAlignment: 'WATER', geomancyOnTop: { alignment: 'FIRE' } },
    { baseAlignment: 'FIRE', geomancyOnTop: { alignment: 'WATER' } }
  ];
  engine.update_dynamic_monster_stats(state);
  assert.equal(engine.get_stat(mara, 'power'), 7);
  assert.equal(engine.get_stat(mara, 'resolve'), 5);
  mara.hand = [{ name: 'Fire Geomancy', params: { alignment: 'FIRE' } }];
  engine.play_geomancy(mara, 0, 0, state);
  assert.equal(engine.get_stat(mara, 'power'), 6);
  assert.equal(engine.get_stat(mara, 'resolve'), 4);

  state.players.p2.monster = { id: 'M011', name: 'World Turtle', alignment: 'WATER' };
  assert.equal(engine.count_effective_alignment(state, mara, 'WATER'), 5);
});

test('alignment counters distinguish exposed abodes, the full abode field, and the full field', () => {
  const state = makeState();
  state.centerAbodes = [
    { baseAlignment: 'WATER', geomancyOnTop: null },
    { baseAlignment: 'WATER', geomancyOnTop: { alignment: 'FIRE' } },
    { baseAlignment: 'FOREST', geomancyOnTop: { alignment: 'WATER' } }
  ];
  state.players.p1.monster.alignment = 'WATER';
  state.players.p2.monster = { id: 'M011', name: 'World Turtle', alignment: 'WATER' };
  state.players.p1.fieldZones[0] = { name: 'Crystal Terrarium', chosenAlignment: 'WATER' };

  assert.equal(engine.count_exposed_abode_alignments(state, 'WATER'), 1);
  assert.equal(engine.count_abode_field_alignments(state, 'WATER'), 2);
  assert.equal(engine.count_total_field_alignments(state, 'WATER'), 6);
  assert.equal(engine.count_effective_alignment(state, state.players.p1, 'WATER'), 7);
});

test('Banyan, Armor, Celestial Maiden, and Wisp apply their Vitality and damage rules', () => {
  const state = makeState();
  const banyan = state.players.p1;
  banyan.monster = { id: 'M002', name: 'Banyan', alignment: 'FOREST' };
  banyan.stats.vitality = banyan.stats.maxVitality;
  assert.equal(engine.heal_vitality(banyan, 4, state), 4);
  assert.equal(banyan.stats.vitality, 24);

  const defender = state.players.p2;
  defender.monster = { id: 'M010', name: 'Armor', alignment: 'METAL' };
  assert.equal(engine.deal_damage(state, 'p2', 5, 'SPELL', { sourceId: 'p1' }), 4);
  assert.equal(defender.stats.vitality, 16);

  defender.monster = { id: 'M021', name: 'Celestial Maiden', alignment: 'ALL' };
  assert.equal(engine.deal_damage(state, 'p2', 5, 'ATTACK', { sourceId: 'p1' }), 1);
  assert.equal(defender.stats.vitality, 15);
  assert.equal(engine.deal_damage(state, 'p2', 0, 'ATTACK', { sourceId: 'p1' }), 0);

  banyan.monster = { id: 'M018', name: 'Wisp', alignment: 'FIRE' };
  banyan.stats.vitality = 17;
  banyan.stats.mana = 1;
  engine.initialize_battle_abilities(state);
  assert.equal(banyan.stats.mana, 17);
  engine.gain_mana(banyan, 2, state);
  assert.equal(banyan.stats.vitality, 19);
  assert.equal(banyan.stats.mana, 19);
  engine.spend_mana(banyan, 3, state);
  assert.equal(banyan.stats.vitality, 16);
  assert.equal(banyan.stats.mana, 16);
});

test('resource modifiers and Monster hooks run through shared mutation paths', () => {
  const state = makeState();
  const player = state.players.p1;
  player.gold = 0;
  player.xp = 0;
  player.inventory = [
    { effectType: 'PASSIVE_MODIFIER', params: { target: 'gold_gain', value: 2 } },
    { effectType: 'PASSIVE_MODIFIER', params: { target: 'xp_gain', value: 2 } },
    { effectType: 'PASSIVE_MODIFIER', params: { target: 'attack_damage', value: 1 } }
  ];
  assert.equal(engine.gain_gold(player, 3), 5);
  assert.equal(engine.gain_xp(player, 4), 6);
  assert.equal(engine.deal_damage(state, 'p2', 2, 'ATTACK', { sourceId: 'p1' }), 3);

  player.monster = { id: 'M018', name: 'Wisp', alignment: 'FIRE' };
  player.stats.vitality = 17;
  player.stats.mana = 17;
  engine.spend_mana(player, 3, state);
  assert.equal(player.stats.vitality, 14);
  assert.equal(player.stats.mana, 14);
  engine.gain_mana(player, 2, state);
  assert.equal(player.stats.vitality, 16);
  assert.equal(player.stats.mana, 16);

  state.players.p2.monster = { id: 'M013', name: 'Salamander', alignment: 'FIRE' };
  engine.deal_damage(state, 'p2', 1, 'SPELL', { sourceId: 'p1' });
  assert.equal(state.pendingInteraction.type, 'MONSTER_STAT_CHOICE');
});

test('turn-start effects and shared Alignment presence compose independently', () => {
  const state = makeState();
  const celestial = state.players.p1;
  celestial.monster = { id: 'M021', name: 'Celestial Maiden', alignment: 'ALL' };
  celestial.stats.vitality = 12;
  state.players.p2.stats.vitality = 10;
  assert.equal(engine.start_battle_turn(state, state.players.p2), true);
  assert.equal(celestial.stats.vitality, 13);
  assert.equal(state.players.p2.stats.vitality, 11);

  celestial.monster = { id: 'M011', name: 'World Turtle', alignment: 'ALL' };
  state.players.p2.monster.alignment = 'FIRE';
  assert.equal(engine.count_effective_alignment(state, celestial, 'MOON'), 3);
  assert.equal(engine.count_effective_alignment(state, celestial, 'FOREST'), 3);
});

test('Djinn can replace the normal turn draw with a search and two stat choices', () => {
  const state = makeState();
  const djinn = state.players.p1;
  djinn.monster = { id: 'M008', name: 'Djinn', alignment: 'FIRE' };
  djinn.monsterHeart = Array.from({ length: 5 }, (_, index) => ({ name: `Card ${index}` }));
  engine.initialize_battle_abilities(state);

  assert.equal(engine.start_battle_turn(state, djinn), false);
  assert.equal(state.pendingInteraction.type, 'DJINN_DRAW_CHOICE');
  assert.equal(djinn.hand.length, 0);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { choice: 'WISH' }), true);
  assert.equal(state.pendingInteraction.type, 'DJINN_WISH_CHOICE');
  assert.equal(state.pendingInteraction.cards[2].card, djinn.monsterHeart[2]);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { choice: 'STATS' }), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'power' }), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'power' }), true);
  assert.equal(djinn.stats.power, 7);
  assert.equal(djinn.hand.length, 0);
  assert.equal(djinn.abilityCounters.djinnWishesUsed, 1);
});

test('Automobile stops a multi-card draw when Mana reaches its limit', () => {
  const state = makeState();
  const automobile = state.players.p1;
  automobile.monster = { id: 'M020', name: 'Automobile', alignment: 'METAL' };
  automobile.stats.mana = 6;
  automobile.monsterHeart = [{ name: 'First' }, { name: 'Second' }, { name: 'Third' }];

  assert.equal(engine.draw_cards(state, automobile, 3), 1);
  assert.equal(automobile.hand.length, 1);
  assert.equal(automobile.stats.mana, 0);
  assert.equal(automobile.stats.vitality, 13);
  assert.equal(state.forceEndTurn, true);
});

test('Mahoraga deals its first-Spell damage before the spell can be interrupted', () => {
  const state = makeState();
  const mahoraga = state.players.p1;
  mahoraga.monster = { id: 'M004', name: 'Mahoraga', alignment: 'MOUNTAIN' };
  state.players.p2.fieldZones[0] = {
    name: 'Field Interrupt',
    canInterrupt: true,
    isFaceDown: false
  };
  engine.initialize_battle_abilities(state);
  const spell = { name: 'Utility Spell', subType: 'SPELL', effectType: 'HEAL', params: { flat: 1 } };

  engine.begin_card_resolution(state, mahoraga, spell);
  assert.equal(state.players.p2.stats.vitality, 19);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  engine.resolve_reaction(state, 'p2', null);
  assert.equal(state.players.p1.stats.vitality, 20);
  engine.begin_card_resolution(state, mahoraga, spell);
  assert.equal(state.players.p2.stats.vitality, 19);
});

test('Deva Terraform creates a Water presence and triggers Ayuyu', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M005', name: 'Deva', alignment: 'METAL' };
  state.players.p2.monster = {
    id: 'M006',
    name: 'Ayuyu',
    alignment: 'WATER',
    triggers: [{ event: 'ALIGNMENT_CREATED', alignment: 'WATER', effect: 'STAT_CHOICE', amount: 1 }]
  };

  assert.equal(engine.activate_monster_ability(state, 'p1', { ability: 'TERRAFORM' }), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { abodeSlot: 0, alignment: 'WATER' }), true);
  assert.equal(state.players.p1.stats.faith, 0);
  assert.equal(state.centerAbodes[0].baseAlignment, 'WATER');
  assert.equal(state.pendingInteraction.type, 'MONSTER_STAT_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'resolve' }), true);
  assert.equal(state.players.p2.stats.resolve, 4);
});

test('alignment-created triggers are data-driven across Sleyeme and Abode changes', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M001', name: 'Sleyeme', alignment: 'FIRE' };
  state.players.p2.monster = {
    id: 'M006',
    name: 'Ayuyu',
    alignment: 'FOREST',
    triggers: [{ event: 'ALIGNMENT_CREATED', alignment: 'WATER', effect: 'STAT_CHOICE', amount: 1 }]
  };

  assert.equal(engine.activate_monster_ability(state, 'p1', {
    ability: 'CHANGE_ALIGNMENT',
    alignment: 'WATER'
  }), true);
  assert.equal(state.pendingInteraction.type, 'MONSTER_STAT_CHOICE');
  assert.equal(state.pendingInteraction.remaining, 1);
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'power' }), true);
  assert.equal(state.players.p2.stats.power, 6);

  assert.equal(engine.set_abode_alignment(state, 0, 'WATER'), true);
  assert.equal(state.pendingInteraction.type, 'MONSTER_STAT_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'resolve' }), true);
  assert.equal(state.players.p2.stats.resolve, 4);
});

test('Horangi discards before an opponent response and Laddy can prevent an effect discard', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M007', name: 'Horangi', alignment: 'FOREST' };
  state.players.p2.monster = { id: 'M019', name: 'Laddy', alignment: 'MOUNTAIN' };
  state.players.p2.fieldZones[0] = { name: 'Protected card' };
  const attack = {
    name: 'Declared Attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 100,
    params: {}
  };

  assert.equal(engine.begin_card_resolution(state, state.players.p1, attack), true);
  assert.equal(state.pendingInteraction.type, 'HORANGI_DISCARD_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 }), true);
  assert.equal(state.pendingInteraction.type, 'LADDY_DISCARD_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { prevent: true }), true);
  assert.equal(state.players.p2.fieldZones[0].name, 'Protected card');
  assert.equal(state.players.p2.stats.vitality, 16);
});

test('Mimic can search and set at Battle Start, and Mo’ai can discard then set', () => {
  const state = makeState();
  const mimic = state.players.p1;
  mimic.monster = { id: 'M015', name: 'Mimic', alignment: 'METAL' };
  mimic.monsterHeart = Array.from({ length: 8 }, (_, index) => ({ name: `Heart ${index}` }));
  state.players.p2.monster = { id: 'M014', name: "Mo'ai", alignment: 'MOUNTAIN' };
  state.players.p2.fieldZones[0] = { name: 'Moai field card' };
  state.players.p2.reliquary = [{ name: 'Reliquary card' }];
  engine.initialize_battle_abilities(state);

  assert.equal(state.pendingInteraction.type, 'MIMIC_BATTLE_START');
  assert.equal(state.pendingInteraction.cards[2].card, mimic.monsterHeart[2]);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { cardIndex: 2, fieldSlot: 1 }), true);
  assert.equal(mimic.fieldZones[1].name, 'Heart 2');
  assert.equal(mimic.fieldZones[1].isFaceDown, true);

  state.activePlayer = 'p2';
  assert.equal(engine.activate_monster_ability(state, 'p2', { ability: 'MOAI' }), true);
  assert.equal(state.pendingInteraction.type, 'MOAI_DISCARD_CHOICE');
  const moaiFieldTarget = state.pendingInteraction.targets.findIndex(target => target.name === 'Moai field card');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { targetIndex: moaiFieldTarget }), true);
  assert.equal(state.pendingInteraction.type, 'MOAI_SET_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { cardIndex: 0, fieldSlot: 1 }), true);
  assert.equal(state.players.p2.fieldZones[1].name, 'Reliquary card');
  assert.equal(state.players.p2.fieldZones[1].isFaceDown, true);
  assert.equal(state.players.p2.abilityCounters.moaiActivations, 1);
});

test('Sea Creature changes Water before attack resolution and Mushroomin triggers on a missed Attack', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M016', name: 'Sea Creature', alignment: 'WATER' };
  const attack = {
    name: 'Tidal Attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 100,
    params: {}
  };
  assert.equal(engine.begin_card_resolution(state, state.players.p1, attack), true);
  assert.equal(state.pendingInteraction.type, 'SEA_CREATURE_TERRAFORM');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { abodeSlot: 0 }), true);
  assert.equal(state.centerAbodes[0].baseAlignment, 'WATER');

  state.players.p1.monster = { id: 'M007', name: 'Horangi', alignment: 'FOREST' };
  state.players.p2.monster = { id: 'M017', name: 'Mushroomin', alignment: 'FOREST' };
  const missedAttack = {
    name: 'Missed Attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 100,
    critThreshold: 200,
    params: {}
  };
  engine.resolve_card_effect(state, state.players.p1, missedAttack);
  assert.equal(state.pendingInteraction.type, 'MUSHROOMIN_TOXIC_SPORES');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { choice: 'DRAW_PENALTY' }), true);
  assert.deepEqual(state.players.p1.drawModifiers, [{
    id: 'MUSHROOMIN_TOXIC_SPORES',
    target: 'TURN_START_DRAW',
    operation: 'SUBTRACT',
    value: 1,
    remainingUses: 1
  }]);
  assert.equal(state.players.p2.stats.vitality, 18);
});

test('Sleyeme can change alignment only during its own turn and rejects invalid alignments', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M001', name: 'Sleyeme', alignment: 'FIRE' };

  assert.equal(engine.activate_monster_ability(state, 'p1', {
    ability: 'CHANGE_ALIGNMENT',
    alignment: 'INVALID'
  }), false);
  assert.equal(state.players.p1.monster.alignment, 'FIRE');

  state.activePlayer = 'p2';
  assert.equal(engine.activate_monster_ability(state, 'p1', {
    ability: 'CHANGE_ALIGNMENT',
    alignment: 'WATER'
  }), false);
  assert.equal(state.players.p1.monster.alignment, 'FIRE');

  state.activePlayer = 'p1';
  assert.equal(engine.activate_monster_ability(state, 'p1', {
    ability: 'CHANGE_ALIGNMENT',
    alignment: 'WATER'
  }), true);
  assert.equal(state.players.p1.monster.alignment, 'WATER');
});

test('Ayuyu receives one stat choice for every newly created matching alignment', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M001', name: 'Sleyeme', alignment: 'FIRE' };
  state.players.p2.monster = {
    id: 'M006',
    name: 'Ayuyu',
    alignment: 'FOREST',
    triggers: [{ event: 'ALIGNMENT_CREATED', alignment: 'WATER', effect: 'STAT_CHOICE', amount: 1 }]
  };

  assert.equal(engine.activate_monster_ability(state, 'p1', {
    ability: 'CHANGE_ALIGNMENT',
    alignment: 'WATER'
  }), true);
  assert.equal(state.pendingInteraction.remaining, 1);
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'power' }), true);

  assert.equal(engine.set_abode_alignment(state, 0, 'WATER'), true);
  assert.equal(state.pendingInteraction.remaining, 1);
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'resolve' }), true);
  assert.equal(state.players.p2.stats.power, 6);
  assert.equal(state.players.p2.stats.resolve, 4);
});

test('Mahoraga triggers again on a new turn but not on a second Spell in the same turn', () => {
  const state = makeState();
  const mahoraga = state.players.p1;
  mahoraga.monster = { id: 'M004', name: 'Mahoraga', alignment: 'MOUNTAIN' };
  engine.initialize_battle_abilities(state);
  const spell = { name: 'Utility Spell', subType: 'SPELL', effectType: 'HEAL', params: { flat: 0 } };

  engine.begin_card_resolution(state, mahoraga, spell);
  assert.equal(state.players.p2.stats.vitality, 19);
  engine.begin_card_resolution(state, mahoraga, spell);
  assert.equal(state.players.p2.stats.vitality, 19);

  state.turnNumber += 1;
  state.pendingInteraction = null;
  engine.begin_card_resolution(state, mahoraga, spell);
  assert.equal(state.players.p2.stats.vitality, 18);
});

test('Mo’ai cannot activate on consecutive turns or after five Battle activations', () => {
  const state = makeState();
  const moai = state.players.p1;
  moai.monster = { id: 'M014', name: "Mo'ai", alignment: 'MOUNTAIN' };
  moai.reliquary = Array.from({ length: 6 }, (_, index) => ({ name: `Card ${index}` }));
  moai.fieldZones[0] = { name: 'Field card' };

  engine.initialize_battle_abilities(state);
  assert.equal(engine.activate_monster_ability(state, 'p1', { ability: 'MOAI' }), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 }), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { cardIndex: 0, fieldSlot: 0 }), true);
  assert.equal(engine.activate_monster_ability(state, 'p1', { ability: 'MOAI' }), false);

  state.turnNumber += 1;
  assert.equal(engine.activate_monster_ability(state, 'p1', { ability: 'MOAI' }), false);
  state.turnNumber += 1;
  assert.equal(engine.activate_monster_ability(state, 'p1', { ability: 'MOAI' }), true);
  state.pendingInteraction = null;
  moai.abilityCounters.moaiActivations = 5;
  assert.equal(engine.activate_monster_ability(state, 'p1', { ability: 'MOAI' }), false);
});

test('Mushroomin Toxic Spores can deal damage and does not resolve an invalid choice', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M007', name: 'Horangi', alignment: 'FOREST' };
  state.players.p2.monster = { id: 'M017', name: 'Mushroomin', alignment: 'FOREST' };
  const attack = {
    name: 'Targeted Attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 100,
    params: {}
  };

  engine.resolve_card_effect(state, state.players.p1, attack);
  assert.equal(state.pendingInteraction.type, 'MUSHROOMIN_TOXIC_SPORES');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { choice: 'INVALID' }), false);
  assert.equal(state.pendingInteraction.type, 'MUSHROOMIN_TOXIC_SPORES');
  const vitalityBefore = state.players.p1.stats.vitality;
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { choice: 'DAMAGE' }), true);
  assert.ok(state.players.p1.stats.vitality <= vitalityBefore - 1);
  assert.ok(state.players.p1.stats.vitality >= vitalityBefore - 4);
});

test('Laddy cannot prevent an effect discard without 2 Vitality and can decline it', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M007', name: 'Horangi', alignment: 'FOREST' };
  state.players.p2.monster = { id: 'M019', name: 'Laddy', alignment: 'MOUNTAIN' };
  state.players.p2.fieldZones[0] = { name: 'Protected card' };
  state.players.p2.stats.vitality = 1;
  const attack = {
    name: 'Declared Attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 100,
    params: {}
  };

  engine.begin_card_resolution(state, state.players.p1, attack);
  engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 });
  assert.equal(state.pendingInteraction, null);
  assert.equal(state.players.p2.fieldZones[0], null);

  const declineState = makeState();
  declineState.players.p1.monster = { id: 'M007', name: 'Horangi', alignment: 'FOREST' };
  declineState.players.p2.monster = { id: 'M019', name: 'Laddy', alignment: 'MOUNTAIN' };
  declineState.players.p2.fieldZones[0] = { name: 'Discarded card' };
  const declineAttack = { ...attack, name: 'Declined Attack' };
  engine.begin_card_resolution(declineState, declineState.players.p1, declineAttack);
  engine.resolve_pending_interaction(declineState, 'p1', { targetIndex: 0 });
  assert.equal(declineState.pendingInteraction.type, 'LADDY_DISCARD_CHOICE');
  assert.equal(engine.resolve_pending_interaction(declineState, 'p2', { prevent: false }), true);
  assert.equal(declineState.players.p2.fieldZones[0], null);
});

test('Automobile overloads exactly when a draw reaches seven Mana', () => {
  const state = makeState();
  const automobile = state.players.p1;
  automobile.monster = { id: 'M020', name: 'Automobile', alignment: 'METAL' };
  automobile.stats.mana = 5;
  automobile.monsterHeart = [{ name: 'First' }, { name: 'Second' }, { name: 'Third' }];

  assert.equal(engine.draw_cards(state, automobile, 3), 2);
  assert.equal(automobile.hand.length, 2);
  assert.equal(automobile.stats.mana, 0);
  assert.equal(automobile.stats.vitality, 13);
  assert.equal(state.forceEndTurn, true);
});

test('Celestial Maiden does not reduce direct Vitality loss to one damage', () => {
  const state = makeState();
  const celestial = state.players.p2;
  celestial.monster = { id: 'M021', name: 'Celestial Maiden', alignment: 'ALL' };

  assert.equal(engine.lose_vitality(celestial, 5, state), 5);
  assert.equal(celestial.stats.vitality, 15);
});

test('Sleyeme can change alignment repeatedly during the same turn', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M001', name: 'Sleyeme', alignment: 'FIRE' };

  for (const alignment of ['WATER', 'MOON', 'SUN', 'FOREST']) {
    assert.equal(engine.activate_monster_ability(state, 'p1', {
      ability: 'CHANGE_ALIGNMENT',
      alignment
    }), true);
    assert.equal(state.players.p1.monster.alignment, alignment);
  }
});

test('multiple Ayuyu players each receive a stat choice from one Water alignment', () => {
  const state = makeState();
  const ayuyuTrigger = {
    event: 'ALIGNMENT_CREATED',
    alignment: 'WATER',
    effect: 'STAT_CHOICE',
    amount: 1
  };
  state.players.p1.monster = { id: 'M006', name: 'Ayuyu', alignment: 'FOREST', triggers: [ayuyuTrigger] };
  state.players.p2.monster = { id: 'M006', name: 'Ayuyu', alignment: 'FIRE', triggers: [ayuyuTrigger] };

  assert.equal(engine.set_abode_alignment(state, 0, 'WATER'), true);
  assert.equal(state.pendingInteraction.type, 'MONSTER_STAT_CHOICE');
  assert.equal(state.pendingInteraction.playerId, 'p1');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'power' }), true);
  assert.equal(state.pendingInteraction.type, 'MONSTER_STAT_CHOICE');
  assert.equal(state.pendingInteraction.playerId, 'p2');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'resolve' }), true);
  assert.equal(state.players.p1.stats.power, 6);
  assert.equal(state.players.p2.stats.resolve, 4);
});

test('Ayuyu keeps a queued alignment trigger valid if the alignment changes before resolution', () => {
  const state = makeState();
  const ayuyu = state.players.p2;
  ayuyu.monster = {
    id: 'M006',
    name: 'Ayuyu',
    alignment: 'FOREST',
    triggers: [{ event: 'ALIGNMENT_CREATED', alignment: 'WATER', effect: 'STAT_CHOICE', amount: 1 }]
  };

  assert.equal(engine.set_abode_alignment(state, 0, 'WATER'), true);
  state.centerAbodes[0].baseAlignment = 'FIRE';
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'speed' }), true);
  assert.equal(ayuyu.stats.speed, 4);
});

test('Mo’ai can activate from an opponent response window', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M001', name: 'Sleyeme', alignment: 'FIRE' };
  const moai = state.players.p2;
  moai.monster = { id: 'M014', name: "Mo'ai", alignment: 'MOUNTAIN' };
  moai.fieldZones[0] = { name: 'Moai field card' };
  moai.reliquary = [{ name: 'Reliquary card' }];

  const attack = {
    name: 'Response Attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 100,
    critThreshold: 200,
    params: {}
  };
  engine.begin_card_resolution(state, state.players.p1, attack);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.equal(state.pendingInteraction.playerId, 'p2');
  assert.equal(state.pendingInteraction.moaiAvailable, true);
  assert.equal(engine.activate_moai_from_reaction(state, 'p2'), true);
  assert.equal(state.pendingInteraction.type, 'MOAI_DISCARD_CHOICE');
});

test('Mo’ai rejects activation when it has no valid discard or Reliquary target', () => {
  const noDiscardState = makeState();
  noDiscardState.players.p1.monster = { id: 'M014', name: "Mo'ai", alignment: 'MOUNTAIN' };
  noDiscardState.players.p1.reliquary = [{ name: 'Card' }];
  noDiscardState.centerAbodes = [];
  assert.equal(engine.activate_monster_ability(noDiscardState, 'p1', { ability: 'MOAI' }), false);

  const noReliquaryState = makeState();
  noReliquaryState.players.p1.monster = { id: 'M014', name: "Mo'ai", alignment: 'MOUNTAIN' };
  noReliquaryState.centerAbodes = [];
  assert.equal(engine.activate_monster_ability(noReliquaryState, 'p1', { ability: 'MOAI' }), false);
});

test('Sea Creature proceeds without a terraform prompt when no exposed target exists', () => {
  const state = makeState();
  state.centerAbodes = [];
  state.players.p1.monster = { id: 'M016', name: 'Sea Creature', alignment: 'WATER' };
  const attack = {
    name: 'No Target Attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 100,
    critThreshold: 200,
    params: {}
  };

  assert.equal(engine.begin_card_resolution(state, state.players.p1, attack), true);
  assert.notEqual(state.pendingInteraction?.type, 'SEA_CREATURE_TERRAFORM');
});

test('Mushroomin can choose the discard Toxic Spores option before a successful Attack', () => {
  const state = makeState();
  state.players.p1.monster = { id: 'M001', name: 'Sleyeme', alignment: 'FIRE' };
  state.players.p1.fieldZones[0] = { name: 'Attacker field card' };
  state.players.p2.monster = { id: 'M017', name: 'Mushroomin', alignment: 'FOREST' };
  const attack = {
    name: 'Spores Attack',
    subType: 'ATTACK',
    effectType: 'ATTACK',
    hitThreshold: 1,
    critThreshold: 100,
    params: {}
  };

  engine.resolve_card_effect(state, state.players.p1, attack);
  assert.equal(state.pendingInteraction.type, 'MUSHROOMIN_TOXIC_SPORES');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', {
    choice: 'DISCARD',
    targetIndex: 0
  }), true);
  assert.equal(state.players.p1.fieldZones[0], null);
});

test('Automobile reshuffles before drawing and non-draw Mana gain can overload it', () => {
  const state = makeState();
  const automobile = state.players.p1;
  automobile.monster = { id: 'M020', name: 'Automobile', alignment: 'METAL' };
  automobile.stats.mana = 0;
  automobile.monsterHeart = [];
  automobile.reliquary = [{ name: 'Reshuffled card' }];

  assert.equal(engine.draw_cards(state, automobile, 1), 1);
  assert.equal(automobile.hand.length, 1);
  assert.equal(automobile.stats.vitality, 19);
  assert.equal(automobile.stats.mana, 1);

  automobile.stats.mana = 6;
  automobile.stats.vitality = 20;
  state.forceEndTurn = false;
  engine.gain_mana(automobile, 1, state);
  assert.equal(automobile.stats.mana, 0);
  assert.equal(automobile.stats.vitality, 13);
  assert.equal(state.forceEndTurn, true);
});

test('Celestial Maiden turn-start healing is capped at each Monster’s maximum Vitality', () => {
  const state = makeState();
  const celestial = state.players.p1;
  celestial.monster = { id: 'M021', name: 'Celestial Maiden', alignment: 'ALL' };
  celestial.stats.vitality = celestial.stats.maxVitality;
  state.players.p2.stats.vitality = state.players.p2.stats.maxVitality;

  assert.equal(engine.start_battle_turn(state, state.players.p2), true);
  assert.equal(celestial.stats.vitality, celestial.stats.maxVitality);
  assert.equal(state.players.p2.stats.vitality, state.players.p2.stats.maxVitality);
});
