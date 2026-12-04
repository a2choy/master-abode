const test = require('node:test');
const assert = require('node:assert/strict');
const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { handle_battle_action } = require('../phases/battle-phase');
const { create_player_state_view } = require('../state-view');

function card(id) {
  return structuredClone(card_database.techs.find(entry => entry.id === id));
}

function battle_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p1';
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    player.selected_monster = structuredClone(card_database.monsters[0]);
    player.stats.current.vitality = 40;
    player.stats.current.maximum_vitality = 40;
    player.stats.current.mana = 20;
    player.stats.current.faith = 20;
    player.stats.current.power = 8;
    player.stats.current.resolve = 3;
  }
  return game;
}

function add_hand(game, player_id, card_id, instance_id = card_id) {
  const tech = card(card_id);
  tech.owner_id = player_id;
  tech.instance_id = instance_id;
  game.players[player_id].hand_cards.push(tech);
  return tech;
}

function set_counter(game, player_id, card_id, index = 0) {
  const counter = card(card_id);
  counter.owner_id = player_id;
  counter.instance_id = `${card_id}-counter`;
  counter.is_face_down = true;
  game.players[player_id].field_card_slots[index] = counter;
  return counter;
}

function choose(game, choice) {
  const player_id = game.pending_interaction.player_id;
  const result = handle_battle_action(game, player_id, 'RESOLVE_INTERACTION', { choice });
  assert.equal(result.success, true);
  return game;
}

test('damage Counters do not open a response window for zero damage', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T001');
  add_hand(game, 'p1', 'T002');
  game.players.p2.bonuses.attack_damage.push({
    id: 'incoming-reduction',
    amount: -5,
    direction: 'INCOMING',
    minimum_damage: 1,
    remaining_uses: null
  });
  t.mock.method(Math, 'random', () => 0.4);

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  choose(game, 'PASS');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.stats.current.vitality, 40);
  assert.equal(game.players.p2.field_card_slots[0].id, 'T001');
});

test('damage Counter continuation reuses the calculated bonus damage', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T001');
  add_hand(game, 'p1', 'T002');
  game.players.p1.bonuses.attack_damage.push({
    id: 'temporary',
    amount: 3,
    remaining_uses: 1
  });
  t.mock.method(Math, 'random', () => 0.4);

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  choose(game, 'PASS');
  assert.equal(game.pending_interaction.continuation.timing, 'DAMAGE');
  choose(game, 'PASS');

  assert.equal(game.players.p2.stats.current.vitality, 32);
  assert.equal(game.players.p1.bonuses.attack_damage.length, 0);
});

test('Pure Field changes pending damage to zero and completes the Attack', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T001');
  add_hand(game, 'p1', 'T002');
  t.mock.method(Math, 'random', () => 0.7);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  choose(game, 'PASS');
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_RESPONSE');
  choose(game, 'COUNTER:0');

  assert.equal(game.players.p2.stats.current.vitality, 40);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T001');
  assert.equal(game.pending_interaction, null);
  assert.equal(game.combat_log.some(entry => /dealt 0 Attack damage/.test(entry.text)), true);
});

test('Pure Field negates only one Thunder Storm damage instance', t => {
  const game = battle_game();
  game.players.p1.selected_monster.alignment = 'WATER';
  game.players.p2.selected_monster.alignment = 'MOUNTAIN';
  game.center_abode_slots[0] = {
    base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: []
  };
  game.center_abode_slots[1] = {
    base_alignment: 'METAL', geomancy_on_top: null, covered_geomancies: []
  };
  set_counter(game, 'p2', 'T001');
  add_hand(game, 'p1', 'T047', 'thunder-storm');
  t.mock.method(Math, 'random', () => 0.75);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: true
  }).success, true);
  choose(game, 'PASS');
  assert.equal(game.pending_interaction.continuation.timing, 'DAMAGE');
  choose(game, 'COUNTER:0');

  while (game.pending_interaction?.continuation?.type === 'COUNTER_RESPONSE') {
    assert.equal(game.pending_interaction.continuation.timing, 'DAMAGE');
    choose(game, 'PASS');
  }

  assert.equal(game.players.p2.stats.current.vitality, 34);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.reliquary_cards.some(card => card.id === 'T001'), true);
});

test('Nazaar redirects Spell damage to the caster and completes the Spell', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T012');
  add_hand(game, 'p1', 'T026');
  t.mock.method(Math, 'random', () => 0.5);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  choose(game, 'PASS');
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_RESPONSE');
  choose(game, 'COUNTER:0');

  assert.equal(game.players.p1.stats.current.vitality, 37);
  assert.equal(game.players.p2.stats.current.vitality, 40);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T012');
});

test('Bomb Trap rolls against Resolve and cancels a successful declared Attack', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T010');
  add_hand(game, 'p1', 'T002');
  t.mock.method(Math, 'random', () => 0.975);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.continuation.timing, 'CARD_PLAY');
  choose(game, 'COUNTER:0');

  assert.equal(game.players.p1.stats.current.vitality, 23);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T002');
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T010');
  assert.equal(game.combat_log.some(entry => /Bomb Trap/.test(entry.text)), true);
});

test('Bomb Trap failure lets the declared Attack continue', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T010');
  add_hand(game, 'p1', 'T002');
  const rolls = [0, 0.4];
  t.mock.method(Math, 'random', () => rolls.shift());

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  choose(game, 'COUNTER:0');

  assert.equal(game.players.p2.stats.current.vitality, 35);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T002');
});

test('Adrenaline gains a chosen stat equal to final damage after resolution', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T041');
  add_hand(game, 'p1', 'T002');
  t.mock.method(Math, 'random', () => 0.4);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  choose(game, 'PASS');
  choose(game, 'COUNTER:0');
  assert.equal(game.pending_interaction.continuation.step, 'ADRENALINE_STAT');
  choose(game, 'speed');

  assert.equal(game.players.p2.stats.current.vitality, 35);
  assert.equal(game.players.p2.stats.current.speed, 5);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T041');
  assert.equal(game.pending_interaction, null);
});

test('Abjuration Field pays the same cost, negates the Spell, and blocks later Spells this turn', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T054');
  add_hand(game, 'p1', 'T026');

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.continuation.timing, 'CARD_PLAY');
  choose(game, 'COUNTER:0');

  assert.equal(game.players.p1.stats.current.mana, 19);
  assert.equal(game.players.p2.stats.current.mana, 19);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T026');
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T054');
  add_hand(game, 'p1', 'T026', 'second-spell');
  assert.equal(create_player_state_view(game, 'p1').game.battleCardOptions[0].canPlay, false);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: true
  }).error_code, 'SPELL_PLAY_BLOCKED');
});

test('Counter Attack performs its Attack then resumes the original declaration', t => {
  const game = battle_game();
  set_counter(game, 'p2', 'T053');
  const counter_attack = card('T002');
  counter_attack.owner_id = 'p2';
  counter_attack.instance_id = 'heart-counter-attack';
  game.players.p2.monster_heart_cards.push(counter_attack);
  add_hand(game, 'p1', 'T002', 'declared-attack');
  t.mock.method(Math, 'random', () => 0.4);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  choose(game, 'COUNTER:0');
  const view = create_player_state_view(game, 'p2').game.pending_interaction;
  assert.equal(view.presentation, 'CARD_TILES');
  choose(game, 'HEART:0');

  assert.equal(game.players.p1.stats.current.vitality, 35);
  assert.equal(game.players.p2.stats.current.vitality, 35);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T002');
  assert.equal(game.players.p2.reliquary_cards.some(entry => entry.id === 'T053'), true);
  assert.equal(game.players.p2.reliquary_cards.some(entry => entry.id === 'T002'), true);
  assert.equal(game.players.p2.monster_heart_cards.length, 0);
  assert.equal(game.combat_log.some(entry => /Counter Attack/.test(entry.text)), true);
  assert.deepEqual(
    game.combat_log.filter(entry => entry.action === 'PLAY_ATTACK')
      .map(entry => [entry.player_id, entry.result.card_id]),
    [['p1', 'T002']]
  );
  assert.equal(game.combat_log.some(entry => (
    entry.action === 'COUNTER_ATTACK'
    && entry.player_id === 'p2'
    && entry.result.card_id === 'T002'
  )), true);
});

test('Attack-only Counters are absent from Spell card-play responses', () => {
  const game = battle_game();
  set_counter(game, 'p2', 'T010');
  game.players.p2.field_card_slots[1] = card('T053');
  game.players.p2.field_card_slots[1].owner_id = 'p2';
  game.players.p2.field_card_slots[1].instance_id = 'counter-attack';
  game.players.p2.field_card_slots[1].is_face_down = true;
  game.players.p2.monster_heart_cards.push(card('T002'));
  add_hand(game, 'p1', 'T026');

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.deepEqual(
    game.pending_interaction.options.map(option => option.id),
    ['PASS']
  );
  const view = create_player_state_view(game, 'p2').game.pending_interaction;
  assert.deepEqual(view.options, []);
  assert.equal(view.pass_option.id, 'PASS');
});

test('Bait Trap remains implemented as an opponent-caused Field discard trigger', t => {
  const game = battle_game();
  const bait = set_counter(game, 'p2', 'T011');
  bait.is_face_down = false;
  add_hand(game, 'p1', 'T013');
  t.mock.method(Math, 'random', () => 0.5);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  choose(game, 'FIELD:p2:0');

  assert.equal(game.players.p1.stats.current.vitality, 35);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T011');
});
