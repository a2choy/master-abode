const test = require('node:test');
const assert = require('node:assert/strict');
const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { create_player_state_view } = require('../state-view');
const { handle_deck_building_action } = require('../phases/deck-building-phase');
const {
  battle_order_selection_phase,
  handle_battle_order_action
} = require('../phases/battle-order-phase');
const { fill_abode, abode_discard, draw_at_battle_turn_start, handle_battle_action, count_alignment } = require('../phases/battle-phase');
const { discard_tech, mill_cards, draw_from_heart, search_heart } = require('../decks');

test('submitting both Hearts initializes the battle board and first turn', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.DECK_BUILDING;
  for (const player_id of ['p1', 'p2']) {
    const heart = card_database.techs.slice(0, GAME_RULES.MIN_MONSTER_HEART_SIZE)
      .map((card, index) => ({ ...card, instance_id: `${player_id}-${index}` }));
    const result = handle_deck_building_action(game, player_id, 'SUBMIT_DECK', {
      heart,
      sideboard: [{ ...card_database.techs[GAME_RULES.MIN_MONSTER_HEART_SIZE] }]
    });
    assert.equal(result.success, true);
  }

  assert.equal(game.current_phase, GAME_PHASES.BATTLE_ORDER_SELECTION);
  assert.ok(['p1', 'p2'].includes(game.battle_order_chooser_player_id));
  assert.equal(handle_battle_order_action(
    game,
    game.battle_order_chooser_player_id,
    'CHOOSE_BATTLE_ORDER',
    { go_first: true }
  ).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  const first_player_id = game.active_player_id;
  const second_player_id = first_player_id === 'p1' ? 'p2' : 'p1';
  assert.equal(game.players[first_player_id].hand_cards.length, GAME_RULES.BATTLE_STARTING_DRAW_COUNT);
  assert.equal(
    game.combat_log.some(entry => entry.text === `Player ${game.players[first_player_id].name} drew 2 cards.`),
    true
  );
  assert.equal(game.players[first_player_id].monster_heart_cards.length, GAME_RULES.MIN_MONSTER_HEART_SIZE - GAME_RULES.BATTLE_STARTING_DRAW_COUNT);
  assert.equal(game.players[second_player_id].hand_cards.length, 0);
  assert.equal(game.players[second_player_id].monster_heart_cards.length, GAME_RULES.MIN_MONSTER_HEART_SIZE);
  for (const player of Object.values(game.players)) {
    assert.equal(player.field_card_slots.length, GAME_RULES.FIELD_ZONE_COUNT);
    assert.equal(new Set([...player.monster_heart_cards, ...player.hand_cards].map(card => card.instance_id)).size, GAME_RULES.MIN_MONSTER_HEART_SIZE);
    assert.ok([...player.monster_heart_cards, ...player.hand_cards].every(card => card.owner_id === player.player_id));
    assert.equal(player.sideboard_cards[0].owner_id, player.player_id);
  }
  assert.equal(game.center_abode_slots.length, GAME_RULES.CENTER_ABODE_COUNT);
  assert.ok(game.center_abode_slots.every(slot => card_database.abodes.includes(slot.base_alignment)));
  assert.equal(game.abode_deck.length, card_database.abodes.length * GAME_RULES.ABODE_CARD_COPY_LIMIT - GAME_RULES.CENTER_ABODE_COUNT);

  const opponent_view = create_player_state_view(game, 'p2').game;
  assert.equal(opponent_view.players.p1.monster_heart_cards.length, game.players.p1.monster_heart_cards.length);
  assert.equal(opponent_view.players.p1.reliquary_cards.length, game.players.p1.reliquary_cards.length);
  assert.deepEqual(opponent_view.center_abode_slots, game.center_abode_slots);
});

test('Battle roll-off rerolls ties and lets the winner choose second', t => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE_ORDER_SELECTION;
  for (const player_id of ['p1', 'p2']) {
    game.players[player_id].selected_monster = structuredClone(card_database.monsters[0]);
    game.players[player_id].monster_heart_cards = card_database.techs
      .slice(0, GAME_RULES.MIN_MONSTER_HEART_SIZE)
      .map((card, index) => ({
        ...structuredClone(card),
        instance_id: `${player_id}-rolloff-${index}`,
        owner_id: player_id
      }));
  }
  const values = [0.5, 0.5, 0.1, 0.9];
  let calls = 0;
  t.mock.method(Math, 'random', () => values[calls++] ?? 0);

  battle_order_selection_phase(game);

  assert.equal(game.battle_order_chooser_player_id, 'p2');
  assert.deepEqual(game.battle_order_rolls.map(roll => [roll.p1, roll.p2]), [
    [11, 11], [3, 19]
  ]);
  const roll_off_logs = game.combat_log.filter(entry => entry.action === 'BATTLE_ROLL_OFF');
  assert.equal(roll_off_logs.length, 2);
  assert.match(roll_off_logs[0].text, /Tie; rerolling/);
  assert.match(roll_off_logs[1].text, /chooses turn order/);
  assert.equal(handle_battle_order_action(
    game, 'p1', 'CHOOSE_BATTLE_ORDER', { go_first: true }
  ).error_code, 'INVALID_BATTLE_ORDER_PLAYER');
  assert.equal(handle_battle_order_action(
    game, 'p2', 'CHOOSE_BATTLE_ORDER', { go_first: false }
  ).success, true);
  assert.equal(game.active_player_id, 'p1');
});

test('fill_abode preserves occupied slots and reshuffles discarded Abodes when needed', () => {
  const game = create_game();
  const existing = { base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: [] };
  game.center_abode_slots = [existing, null, null, null, null];
  game.abode_deck = ['FIRE'];
  game.abode_discard_pile = ['FOREST', 'METAL', 'SUN'];

  fill_abode(game);
  assert.equal(game.center_abode_slots[0], existing);
  assert.equal(game.center_abode_slots[1].base_alignment, 'FIRE');
  assert.deepEqual(new Set(game.center_abode_slots.slice(2).map(slot => slot.base_alignment)), new Set(['FOREST', 'METAL', 'SUN']));
  assert.equal(game.abode_discard_pile.length, 0);
  game.center_abode_slots[1] = null;
  assert.throws(() => fill_abode(game), /Not enough Abodes/);
});

test('turn-start draw uses a card-set baseline and accepts zero', () => {
  const game = create_game();
  const player = game.players.p1;
  player.monster_heart_cards = [1, 2, 3, 4].map(id => ({ id }));
  player.draw_modifiers.push({
    target: 'TURN_START_DRAW',
    operation: 'SET_BASELINE',
    value: 0,
    remaining_uses: 1
  });
  assert.equal(draw_at_battle_turn_start(game, 'p1').length, 0);
  assert.deepEqual(player.draw_modifiers, []);
  player.draw_modifiers.push({ target: 'TURN_START_DRAW', operation: 'SET_BASELINE', value: 3, remaining_uses: 1 });
  assert.equal(draw_at_battle_turn_start(game, 'p1').length, 3);
  player.draw_modifiers.push({ target: 'TURN_START_DRAW', operation: 'SET_BASELINE', value: -1, remaining_uses: 1 });
  assert.throws(() => draw_at_battle_turn_start(game, 'p1'), /non-negative integer/);
});

test('turn-start draw honors a face-up draw baseline card', () => {
  const game = create_game();
  const player = game.players.p1;
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.players.p1.stats.current.vitality = 10;
  game.players.p2.stats.current.vitality = 10;
  player.monster_heart_cards = [1, 2, 3, 4].map(id => ({ id }));
  player.hand_cards.push({
    ...card_database.techs.find(card => card.effect_type === 'TURN_START_DRAW_BASELINE'),
    instance_id: 'latte', owner_id: 'p1'
  });

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(draw_at_battle_turn_start(game, 'p1').length, 3);
});

test('declared cards open a hidden Counter response window before resolving', t => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  for (const player of Object.values(game.players)) {
    player.stats.current.vitality = 20;
    player.stats.current.maximum_vitality = 20;
  }
  game.players.p1.stats.current.mana = 5;
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T026')),
    instance_id: 'declared-spell',
    owner_id: 'p1'
  });
  game.players.p2.field_card_slots[0] = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T001')),
    instance_id: 'hidden-pure-field',
    owner_id: 'p2',
    is_face_down: true
  };
  t.mock.method(Math, 'random', () => 0.5);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0,
    zoneIndex: 0,
    faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_RESPONSE');
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['PASS']);

  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'PASS'
  }).success, true);
  assert.equal(game.pending_interaction.continuation.timing, 'DAMAGE');
  assert.deepEqual(
    game.pending_interaction.options.map(option => option.id),
    ['COUNTER:0', 'PASS']
  );
  const counter_view = create_player_state_view(game, 'p2').game.pending_interaction;
  assert.equal(counter_view.presentation, 'COUNTER_CARDS');
  assert.deepEqual(counter_view.options.map(option => ({
    id: option.id,
    name: option.card.name,
    face_down: option.card.is_face_down
  })), [{ id: 'COUNTER:0', name: 'Pure Field', face_down: false }]);
  assert.equal(counter_view.pass_option.id, 'PASS');
});

test('Spell declarations hide Attack-only Counters and only offer Pass', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  game.players.p1.stats.current.mana = 5;
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T026')),
    instance_id: 'countered-spell',
    owner_id: 'p1'
  });

  test('Horangi Attack declaration view uses an immediate Hunting Eyes choice', () => {
    const game = create_game();
    game.current_phase = GAME_PHASES.BATTLE;
    game.active_player_id = 'p1';
    game.current_battle_turn_number = 2;
    game.players.p1.selected_monster = structuredClone(
      card_database.monsters.find(monster => monster.id === 'M007')
    );
    game.players.p2.selected_monster = structuredClone(card_database.monsters[0]);
    for (const player of Object.values(game.players)) {
      player.stats.current.vitality = 20;
      player.stats.current.maximum_vitality = 20;
    }
    game.players.p2.field_card_slots[0] = {
      ...structuredClone(card_database.techs.find(card => card.id === 'T003')),
      instance_id: 'horangi-target',
      owner_id: 'p2'
    };
    game.players.p1.hand_cards.push({
      ...structuredClone(card_database.techs.find(card => card.id === 'T049')),
      instance_id: 'horangi-raptor',
      owner_id: 'p1'
    });

    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0,
      zoneIndex: 0,
      faceUp: true
    }).success, true);
    const view = create_player_state_view(game, 'p1').game.pending_interaction;
    assert.equal(view.title, 'Hunting Eyes');
    assert.equal(view.presentation, 'BOARD_TARGETS');
    assert.deepEqual(view.options.map(option => option.id), ['SKIP', 'FIELD:p2:0']);
  });
  game.players.p2.field_card_slots[0] = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T053')),
    instance_id: 'hidden-counter-attack',
    owner_id: 'p2',
    is_face_down: true
  };

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0,
    zoneIndex: 0,
    faceUp: true
  }).success, true);
  const opponent_view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.deepEqual(opponent_view.options, undefined);
  assert.deepEqual(
    game.pending_interaction.options.map(option => [option.id, option.card_id]),
    [['PASS', undefined]]
  );
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'PASS'
  }).success, true);
  assert.equal(game.pending_interaction.continuation.timing, 'DAMAGE');
});

test('draws log the actual count without exposing drawn cards', () => {
  const game = create_game();
  const player = game.players.p1;
  player.name = 'Alex';
  player.monster_heart_cards = [{ ...card_database.techs[0] }];

  assert.equal(draw_from_heart(game, 'p1', 2).length, 1);
  assert.deepEqual(game.combat_log, [{
    player_id: 'p1',
    pId: 'p1',
    action: 'DRAW',
    payload: {},
    result: { count: 1 },
    text: 'Player Alex drew 1 card.'
  }]);
  assert.deepEqual(create_player_state_view(game, 'p2').game.combat_log, game.combat_log);
  assert.equal(draw_from_heart(game, 'p1', 1).length, 0);
  assert.equal(game.combat_log[1].text, 'Player Alex drew 0 cards.');
});

test('deck-out logs the actual Vitality loss and the draw', () => {
  const game = create_game();
  const player = game.players.p1;
  player.name = 'Alex';
  player.stats.current.vitality = 5;
  player.reliquary_cards = [{ ...card_database.techs[0] }, { ...card_database.techs[1] }];

  assert.equal(draw_from_heart(game, 'p1', 2).length, 2);
  assert.equal(player.stats.current.vitality, 4);
  assert.deepEqual(game.combat_log, [
    {
      player_id: 'p1',
      pId: 'p1',
      action: 'DECKOUT_RESHUFFLE',
      payload: {},
      result: { vitality_lost: 1 },
      text: 'Player Alex shuffled their Reliquary into their Heart and lost 1 Vitality.'
    },
    {
      player_id: 'p1',
      pId: 'p1',
      action: 'DRAW',
      payload: {},
      result: { count: 2 },
      text: 'Player Alex drew 2 cards.'
    }
  ]);
});

test('setting a Tech card moves it without paying and hides it only from the opponent', () => {
  for (const player_id of ['p1', 'p2']) {
    const game = create_game();
    game.current_phase = GAME_PHASES.BATTLE;
    game.active_player_id = player_id;
    const player = game.players[player_id];
    player.hand_cards = [{ ...card_database.techs.find(card => card.id === 'T027'), instance_id: 'test-card' }];
    player.stats.current.mana = 0;
    const options = create_player_state_view(game, player_id).game.battleCardOptions[0];
    assert.deepEqual(options.fieldSlots, [0, 1, 2]);
    assert.equal(options.canPlay, false);
    const result = handle_battle_action(game, player_id, 'PLACE_CARD', { cardIndex: 0, zoneIndex: 1, faceUp: false });
    assert.equal(result.success, true);
    assert.equal(player.hand_cards.length, 0);
    assert.equal(player.stats.current.mana, 0);
    assert.equal(player.field_card_slots[1].id, 'T027');
    assert.equal(player.field_card_slots[1].is_face_down, true);
    assert.equal(create_player_state_view(game, player_id).game.players[player_id].field_card_slots[1].id, 'T027');
    const opponent_id = player_id === 'p1' ? 'p2' : 'p1';
    assert.deepEqual(create_player_state_view(game, opponent_id).game.players[player_id].field_card_slots[1], { is_face_down: true });
    const opponent_log = create_player_state_view(game, opponent_id).game.combat_log;
    assert.equal(opponent_log.at(-1).action, 'SET_CARD');
    assert.doesNotMatch(opponent_log.at(-1).text, /T027|Alchemical/);
  }
});

test('Crystal Terrarium selects an Alignment and becomes an active Treasure', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  const terrarium = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T034')),
    instance_id: 'terrarium',
    owner_id: 'p1'
  };
  game.players.p1.hand_cards.push(terrarium);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p1.treasures.length, 0);
  const view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(view.title, 'Select Alignment');
  assert.equal(view.presentation, undefined);
  assert.deepEqual(view.options.map(option => option.id), GAME_RULES.ALIGNMENTS);

  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'STAR'
  }).success, true);
  assert.equal(game.players.p1.treasures[0].chosen_alignment, 'STAR');
  assert.equal(game.players.p1.treasures[0].is_face_down, false);
  assert.equal(count_alignment(game, ['STAR']), 1);

  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_FIELD_CARD', {
    zoneIndex: 0
  }).success, true);
  assert.equal(game.players.p1.treasures.length, 0);
  assert.equal(count_alignment(game, ['STAR']), 0);
});

test('set Crystal Terrarium stays inactive until activated and chooses then', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  game.players.p1.field_card_slots[0] = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T034')),
    instance_id: 'set-terrarium',
    owner_id: 'p1',
    is_face_down: true,
    set_on_turn_number: 1
  };

  assert.equal(game.players.p1.treasures.length, 0);
  assert.equal(count_alignment(game, ['STAR']), 0);
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', {
    zoneIndex: 0
  }).success, true);
  assert.equal(create_player_state_view(game, 'p1').game.pending_interaction.title, 'Select Alignment');
});

test('Crystal Terrarium Water activation gives Ayuyu two Level Ups', () => {
  for (const from_hand of [true, false]) {
    const game = create_game();
    game.current_phase = GAME_PHASES.BATTLE;
    game.active_player_id = 'p1';
    game.current_battle_turn_number = 2;
    game.players.p1.selected_monster = structuredClone(
      card_database.monsters.find(monster => monster.id === 'M006')
    );
    game.players.p2.selected_monster = structuredClone(card_database.monsters[0]);
    for (const player of Object.values(game.players)) {
      player.stats.current.vitality = 20;
      player.stats.current.maximum_vitality = 20;
    }
    const terrarium = {
      ...structuredClone(card_database.techs.find(card => card.id === 'T034')),
      instance_id: `ayuyu-terrarium-${from_hand}`,
      owner_id: 'p1'
    };
    if (from_hand) {
      game.players.p1.hand_cards.push(terrarium);
      assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
        cardIndex: 0, zoneIndex: 0, faceUp: true
      }).success, true);
    } else {
      game.players.p1.field_card_slots[0] = {
        ...terrarium, is_face_down: true, set_on_turn_number: 1
      };
      assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', {
        zoneIndex: 0
      }).success, true);
    }

    assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
      choice: 'WATER'
    }).success, true);
    assert.equal(game.pending_interaction.continuation.type, 'MONSTER_STAT_CHOICE');
    assert.equal(game.pending_interaction.continuation.remaining, 2);
    assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
      choice: 'power'
    }).success, true);
    assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
      choice: 'resolve'
    }).success, true);
    assert.equal(game.pending_interaction, null);
    const terrarium_after = game.players.p1.treasures.find(
      card => card.instance_id === `ayuyu-terrarium-${from_hand}`
    );
    assert.equal(terrarium_after.chosen_alignment, 'WATER');
    assert.equal(game.players.p1.field_card_slots[0], terrarium_after);
  }
});

test('placement rejects invalid actions and unimplemented play without changing state', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.players.p1.hand_cards = [{ ...card_database.techs[0] }];
  const request = { cardIndex: 0, zoneIndex: 0, faceUp: false };
  assert.equal(handle_battle_action(game, 'p2', 'PLACE_CARD', request).error_code, 'INVALID_ACTIVE_PLAYER');
  game.pending_interaction = { type: 'REACTION', player_id: 'p2' };
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', request).error_code, 'PENDING_INTERACTION');
  assert.deepEqual(create_player_state_view(game, 'p1').game.battleCardOptions[0].fieldSlots, []);
  game.pending_interaction = null;
  for (const invalid of [
    { ...request, cardIndex: -1 },
    { ...request, zoneIndex: 3 },
    { ...request, zoneIndex: 0.5 },
    { ...request, faceUp: 'false' }
  ]) {
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', invalid).success, false);
  }
  const before = structuredClone(game.players.p1);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', { ...request, faceUp: true }).error_code, 'BATTLE_CARD_PLAY_NOT_IMPLEMENTED');
  assert.deepEqual(game.players.p1, before);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', request).success, true);
  game.players.p1.hand_cards.push({ ...card_database.techs[1] });
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', request).error_code, 'INVALID_FIELD_SLOT');
  assert.equal(game.players.p1.hand_cards.length, 1);
});

test('Geomancies stack on an Abode without replacing it or using a field slot', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.players.p1.stats.current.vitality = 10;
  game.players.p2.stats.current.vitality = 10;
  game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
  game.players.p1.hand_cards = [{ ...card_database.techs.find(card => card.id === 'T057'), instance_id: 'first' }];
  game.players.p1.field_card_slots.fill({ id: 'occupied' });
  let options = create_player_state_view(game, 'p1').game.battleCardOptions[0];
  assert.deepEqual(options.abodeSlots, [0]);
  assert.deepEqual(options.fieldSlots, []);
  assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', { cardIndex: 0, abodeSlot: 0 }).success, true);
  const abode = game.center_abode_slots[0];
  assert.equal(abode.base_alignment, 'FIRE');
  assert.equal(abode.geomancy_on_top.instance_id, 'first');
  assert.equal(abode.geomancy_on_top.controller_id, 'p1');
  assert.equal(game.players.p1.hand_cards.length, 0);
  assert.deepEqual(game.combat_log[0], {
    player_id: 'p1',
    pId: 'p1',
    action: 'PLAY_CARD',
    payload: {},
    result: { card_id: 'T057', area: 'ABODE' },
    text: `Player ${game.players.p1.name} played Geomancy of Water.`
  });

  game.active_player_id = 'p2';
  game.players.p2.hand_cards = [{ ...card_database.techs.find(card => card.id === 'T058'), instance_id: 'second' }];
  options = create_player_state_view(game, 'p2').game.battleCardOptions[0];
  assert.deepEqual(options.abodeSlots, [0]);
  assert.equal(handle_battle_action(game, 'p2', 'PLAY_GEOMANCY', { cardIndex: 0, abodeSlot: 0 }).success, true);
  assert.equal(abode.base_alignment, 'FIRE');
  assert.equal(abode.geomancy_on_top.instance_id, 'second');
  assert.equal(abode.geomancy_on_top.controller_id, 'p2');
  assert.equal(abode.covered_geomancies[0].instance_id, 'first');
  assert.equal(abode.covered_geomancies[0].controller_id, 'p1');
  assert.equal(create_player_state_view(game, 'p1').game.center_abode_slots[0].geomancy_on_top.instance_id, 'second');
});

test('Geomancy placement rejects invalid requests without moving cards', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.center_abode_slots[0] = { base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: [] };
  game.players.p1.hand_cards = [
    { ...card_database.techs.find(card => card.id === 'T057') },
    { ...card_database.techs.find(card => card.sub_type === 'ATTACK') }
  ];
  const before = structuredClone(game);
  for (const [player_id, request] of [
    ['p2', { cardIndex: 0, abodeSlot: 0 }],
    ['p1', { cardIndex: 1, abodeSlot: 0 }],
    ['p1', { cardIndex: -1, abodeSlot: 0 }],
    ['p1', { cardIndex: 0, abodeSlot: 1 }],
    ['p1', { cardIndex: 0, abodeSlot: 5 }],
    ['p1', { cardIndex: 0, abodeSlot: 0.5 }]
  ]) {
    assert.equal(handle_battle_action(game, player_id, 'PLAY_GEOMANCY', request).success, false);
    assert.deepEqual(game, before);
  }
  game.pending_interaction = { type: 'REACTION', player_id: 'p2' };
  assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', { cardIndex: 0, abodeSlot: 0 }).error_code, 'PENDING_INTERACTION');
  assert.deepEqual(create_player_state_view(game, 'p1').game.battleCardOptions[0].abodeSlots, []);
  game.pending_interaction = null;
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 0, faceUp: false }).success, true);
  assert.equal(game.players.p1.field_card_slots[0].is_face_down, true);
});

test('all Alignment Geomancies can be played from Hand or activated from the Field', () => {
  for (const [id, alignment] of [
    ['T057', 'WATER'], ['T058', 'FOREST'], ['T059', 'FIRE'], ['T060', 'MOUNTAIN'],
    ['T061', 'METAL'], ['T062', 'STAR'], ['T063', 'MOON'], ['T064', 'SUN']
  ]) {
    for (const player_id of ['p1', 'p2']) {
      for (const from_hand of [true, false]) {
        const game = create_game();
        game.current_phase = GAME_PHASES.BATTLE;
        game.current_battle_turn_number = 1;
        game.active_player_id = player_id;
        for (const player of Object.values(game.players)) {
          player.selected_monster = structuredClone(card_database.monsters[0]);
          player.stats.current.vitality = 10;
        }
        const player = game.players[player_id];
        const opponent_id = player_id === 'p1' ? 'p2' : 'p1';
        player.name = 'Alex';
        game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
        player.hand_cards.push({
          ...structuredClone(card_database.techs.find(card => card.id === id)),
          owner_id: player_id,
          instance_id: `${id}-${player_id}`
        });
        const options = create_player_state_view(game, player_id).game.battleCardOptions[0];
        assert.equal(options.canPlay, true, id);
        assert.deepEqual(options.fieldSlots, [0, 1, 2]);
        assert.deepEqual(options.abodeSlots, [0]);

        if (from_hand) {
          assert.equal(handle_battle_action(game, player_id, 'PLACE_CARD', {
            cardIndex: 0, zoneIndex: 1, faceUp: true
          }).success, true, id);
        } else {
          assert.equal(handle_battle_action(game, player_id, 'PLACE_CARD', {
            cardIndex: 0, zoneIndex: 1, faceUp: false
          }).success, true, id);
          assert.equal(player.selected_monster.alignment, 'WATER');
          assert.deepEqual(create_player_state_view(game, opponent_id).game.players[player_id].field_card_slots[1], { is_face_down: true });
          assert.deepEqual(create_player_state_view(game, player_id).game.activatableFieldSlots, [1]);
          assert.equal(handle_battle_action(game, player_id, 'ACTIVATE_FIELD_CARD', { zoneIndex: 1 }).success, true, id);
        }

        assert.equal(player.selected_monster.alignment, alignment, id);
        assert.equal(game.players[opponent_id].selected_monster.alignment, 'WATER');
        assert.equal(card_database.monsters[0].alignment, 'WATER');
        assert.equal(count_alignment(game, [alignment]),
          1 + (alignment === 'WATER' ? 1 : 0) + (alignment === 'FIRE' ? 1 : 0));
        assert.equal(player.hand_cards.length, 0);
        assert.equal(player.field_card_slots[1], null);
        assert.equal(player.reliquary_cards[0].instance_id, `${id}-${player_id}`);
        assert.equal(player.reliquary_cards[0].is_face_down, true);
        assert.deepEqual(game.center_abode_slots[0], {
          base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: []
        });
        assert.equal(create_player_state_view(game, opponent_id).game.combat_log.at(-1).text,
          `Player Alex played Geomancy of ${alignment[0]}${alignment.slice(1).toLowerCase()} and set their Monster's Alignment to ${alignment}.`);
      }
    }
  }
});

test('Alignment Geomancy play rejects invalid data before changing state', () => {
  for (const invalid of ['owner', 'alignment', 'monster', 'cost']) {
    const game = create_game();
    game.current_phase = GAME_PHASES.BATTLE;
    game.current_battle_turn_number = 2;
    game.active_player_id = 'p1';
    const player = game.players.p1;
    player.selected_monster = structuredClone(card_database.monsters[0]);
    player.hand_cards.push({ ...structuredClone(card_database.techs.find(card => card.id === 'T058')), owner_id: 'p1' });
    if (invalid === 'owner') player.hand_cards[0].owner_id = null;
    if (invalid === 'alignment') player.hand_cards[0].params.alignment = 'INVALID';
    if (invalid === 'monster') player.selected_monster = null;
    if (invalid === 'cost') player.hand_cards[0].cost = { mana: 1 };
    const before = structuredClone(game);
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 0, faceUp: true });
    assert.equal(result.success, false, invalid);
    assert.deepEqual(game, before, invalid);
  }
});

test('a played Alignment Geomancy goes to its owner, not its controller', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p1';
  for (const player of Object.values(game.players)) {
    player.selected_monster = structuredClone(card_database.monsters[0]);
    player.stats.current.vitality = 10;
  }
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T058')),
    owner_id: 'p2',
    instance_id: 'borrowed-geomancy'
  });
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p1.selected_monster.alignment, 'FOREST');
  assert.equal(game.players.p2.selected_monster.alignment, 'WATER');
  assert.equal(game.players.p1.reliquary_cards.length, 0);
  assert.equal(game.players.p2.reliquary_cards[0].instance_id, 'borrowed-geomancy');
});

test('Spiral Storm and Sanctuary retain Abode placement but cannot activate as Alignment Geomancies', () => {
  for (const id of ['T036', 'T037']) {
    const game = create_game();
    game.current_phase = GAME_PHASES.BATTLE;
    game.current_battle_turn_number = 2;
    game.active_player_id = 'p1';
    for (const player of Object.values(game.players)) player.stats.current.vitality = 10;
    game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
    game.players.p1.hand_cards.push({ ...structuredClone(card_database.techs.find(card => card.id === id)), owner_id: 'p1' });
    const options = create_player_state_view(game, 'p1').game.battleCardOptions[0];
    assert.equal(options.canPlay, false);
    assert.deepEqual(options.abodeSlots, [0]);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).error_code, 'BATTLE_CARD_PLAY_NOT_IMPLEMENTED');
    assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', { cardIndex: 0, abodeSlot: 0 }).success, true);
    assert.equal(game.center_abode_slots[0].geomancy_on_top.id, id);
  }
});

test('ending each turn discards the hand and draws for the next player', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 1;
  game.active_player_id = 'p1';
  const tech = card_database.techs[0];
  game.players.p1.hand_cards = ['a', 'b'].map(instance_id => ({ ...tech, owner_id: 'p1', instance_id }));
  game.players.p1.reliquary_cards = [{ ...tech, owner_id: 'p1', instance_id: 'old' }];
  game.players.p1.field_card_slots[0] = { id: 'set', is_face_down: true };
  game.players.p1.monster_heart_cards = ['p1-1', 'p1-2'].map(instance_id => ({ ...tech, owner_id: 'p1', instance_id }));
  game.players.p2.monster_heart_cards = ['p2-1', 'p2-2', 'p2-3'].map(instance_id => ({ ...tech, owner_id: 'p2', instance_id }));

  assert.equal(handle_battle_action(game, 'p1', 'END_TURN').success, true);
  assert.deepEqual(game.players.p1.hand_cards, []);
  assert.deepEqual(game.players.p1.reliquary_cards.map(card => card.instance_id), ['old', 'a', 'b']);
  assert.equal(game.players.p1.field_card_slots[0].id, 'set');
  assert.equal(game.active_player_id, 'p2');
  assert.equal(game.current_battle_turn_number, 2);
  assert.deepEqual(game.players.p2.hand_cards.map(card => card.instance_id), ['p2-3', 'p2-2']);
  assert.equal(game.combat_log.at(-1).text, `Player ${game.players.p2.name} drew 2 cards.`);

  assert.equal(handle_battle_action(game, 'p2', 'END_TURN').success, true);
  assert.equal(game.active_player_id, 'p1');
  assert.equal(game.current_battle_turn_number, 3);
  assert.equal(game.players.p2.reliquary_cards.length, 2);
  assert.equal(game.players.p1.hand_cards.length, 2);
});

test('end turn rejects inactive players, pending interactions, and invalid draw counts without mutation', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 1;
  game.active_player_id = 'p1';
  game.players.p1.hand_cards = [{ id: 'a' }];
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p2', 'END_TURN').error_code, 'INVALID_ACTIVE_PLAYER');
  assert.deepEqual(game, before);
  game.pending_interaction = { type: 'REACTION', player_id: 'p2' };
  assert.equal(handle_battle_action(game, 'p1', 'END_TURN').error_code, 'PENDING_INTERACTION');
  game.pending_interaction = null;
  game.players.p2.draw_modifiers.push({ target: 'TURN_START_DRAW', operation: 'SET_BASELINE', value: -1, remaining_uses: 1 });
  const before_invalid_draw = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'END_TURN').error_code, 'INVALID_BATTLE_DRAW_COUNT');
  assert.deepEqual(game, before_invalid_draw);
  game.players.p2.draw_modifiers = [];
});

test('hand and field discard actions move owned Techs to the Reliquary face down', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  const player = game.players.p1;
  const tech = card_database.techs.find(card => card.id === 'T027');
  player.hand_cards = [{ ...tech, owner_id: 'p1', instance_id: 'hand' }];
  player.field_card_slots[1] = { ...tech, owner_id: 'p1', instance_id: 'field', is_face_down: true };

  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_HAND_CARD', { cardIndex: 0 }).success, true);
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_FIELD_CARD', { zoneIndex: 1 }).success, true);
  assert.deepEqual(player.hand_cards, []);
  assert.equal(player.field_card_slots[1], null);
  assert.deepEqual(player.reliquary_cards.map(card => card.instance_id), ['hand', 'field']);
  assert.ok(player.reliquary_cards.every(card => card.is_face_down));
  assert.equal(create_player_state_view(game, 'p1').game.players.p1.reliquary_cards[1].id, tech.id);
  assert.deepEqual(create_player_state_view(game, 'p2').game.players.p1.reliquary_cards, [{ hidden: true }, { hidden: true }]);

  draw_from_heart(game, 'p1', 1);
  assert.equal(player.hand_cards[0].is_face_down, false);
  search_heart(player, 1).resolve([0]);
  assert.equal(player.hand_cards[1].is_face_down, false);
});

test('Sanctuary adds Resolve for both Monsters and removes it when covered or discarded', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  for (const player of Object.values(game.players)) {
    player.stats.current.vitality = 20;
    player.stats.current.maximum_vitality = 20;
  }
  game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
  const sanctuary = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T037')),
    instance_id: 'sanctuary',
    owner_id: 'p1'
  };
  game.players.p1.hand_cards.push(sanctuary);
  const starting_resolve = {
    p1: game.players.p1.stats.current.resolve,
    p2: game.players.p2.stats.current.resolve
  };

  assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', {
    cardIndex: 0, abodeSlot: 0
  }).success, true);
  for (const player_id of ['p1', 'p2']) {
    assert.equal(game.players[player_id].bonuses.stats.resolve.at(-1).amount, 3);
    assert.equal(game.players[player_id].bonuses.stats.resolve.at(-1).materialized, true);
    assert.equal(
      game.players[player_id].stats.current.resolve,
      starting_resolve[player_id] + 3
    );
  }
  assert.equal(
    game.combat_log.at(-2).text,
    'Sanctuary is exposed: both Monsters gained 3 Resolve.'
  );

  const cover = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T058')),
    instance_id: 'cover',
    owner_id: 'p2'
  };
  game.players.p2.hand_cards.push(cover);
  game.active_player_id = 'p2';
  assert.equal(handle_battle_action(game, 'p2', 'PLAY_GEOMANCY', {
    cardIndex: 0, abodeSlot: 0
  }).success, true);
  for (const player_id of ['p1', 'p2']) {
    assert.equal(game.players[player_id].bonuses.stats.resolve.length, 0);
    assert.equal(
      game.players[player_id].stats.current.resolve,
      starting_resolve[player_id]
    );
  }
  assert.equal(
    game.combat_log.at(-2).text,
    'Sanctuary is no longer exposed: both Monsters lost 3 Resolve.'
  );

  assert.equal(discard_tech(game, { zone: 'GEOMANCY', index: 0 }).success, true);
  for (const player_id of ['p1', 'p2']) {
    assert.equal(game.players[player_id].bonuses.stats.resolve.at(-1).amount, 3);
    assert.equal(
      game.players[player_id].stats.current.resolve,
      starting_resolve[player_id] + 3
    );
  }
  assert.equal(
    game.combat_log.at(-1).text,
    'Sanctuary is exposed: both Monsters gained 3 Resolve.'
  );
});

test('multiple Sanctuaries materialize and remove one Resolve bonus through the shared mutator', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  for (const player of Object.values(game.players)) {
    player.stats.current.vitality = 20;
    player.stats.current.maximum_vitality = 20;
  }
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    geomancy_on_top: null,
    covered_geomancies: []
  };
  game.center_abode_slots[1] = {
    base_alignment: 'WATER',
    geomancy_on_top: null,
    covered_geomancies: []
  };
  const starting_resolve = Object.fromEntries(
    Object.entries(game.players).map(([player_id, player]) => (
      [player_id, player.stats.current.resolve]
    ))
  );
  for (const [index, instance_id] of ['sanctuary-1', 'sanctuary-2'].entries()) {
    game.players.p1.hand_cards.push({
      ...structuredClone(card_database.techs.find(card => card.id === 'T037')),
      instance_id,
      owner_id: 'p1'
    });
    assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', {
      cardIndex: game.players.p1.hand_cards.length - 1,
      abodeSlot: index
    }).success, true);
  }
  for (const player_id of ['p1', 'p2']) {
    assert.equal(
      game.players[player_id].stats.current.resolve,
      starting_resolve[player_id] + 6
    );
  }

  assert.equal(discard_tech(game, { zone: 'GEOMANCY', index: 0 }).success, true);
  for (const player_id of ['p1', 'p2']) {
    assert.equal(
      game.players[player_id].stats.current.resolve,
      starting_resolve[player_id] + 3
    );
    assert.equal(
      game.players[player_id].bonuses.stats.resolve
        .filter(bonus => bonus.source === 'SANCTUARY').length,
      1
    );
  }
});

test('Spiral Storm damages the opponent of its controller at end turn', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  for (const player_id of ['p1', 'p2']) {
    game.players[player_id].selected_monster = structuredClone(card_database.monsters[0]);
    game.players[player_id].stats.current.vitality = 20;
    game.players[player_id].stats.current.maximum_vitality = 20;
  }
  game.players.p1.treasures.push({ ...structuredClone(card_database.techs.find(card => card.id === 'T033')) });
  game.players.p2.treasures.push({ ...structuredClone(card_database.techs.find(card => card.id === 'T034')) });
  game.players.p2.treasures[0].chosen_alignment = 'WATER';
  game.center_abode_slots[0] = {
    base_alignment: 'STAR',
    geomancy_on_top: {
      ...structuredClone(card_database.techs.find(card => card.id === 'T036')),
      owner_id: 'p2',
      controller_id: 'p2',
      instance_id: 'storm'
    },
    covered_geomancies: []
  };

  const result = handle_battle_action(game, 'p1', 'END_TURN');
  assert.equal(result.success, true);
  assert.equal(game.players.p1.stats.current.vitality, 18);
  assert.equal(game.active_player_id, 'p2');
  assert.equal(game.current_battle_turn_number, 3);
  assert.equal(game.combat_log.some(entry => entry.action === 'SPIRAL_STORM_DAMAGE'), true);
});

test('Spiral Storm resumes end-turn transition after a Counter response', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  for (const player_id of ['p1', 'p2']) {
    game.players[player_id].selected_monster = structuredClone(card_database.monsters[0]);
    game.players[player_id].stats.current.vitality = 20;
    game.players[player_id].stats.current.maximum_vitality = 20;
  }
  game.players.p1.field_card_slots[0] = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T001')),
    owner_id: 'p1',
    instance_id: 'pure-field',
    is_face_down: true
  };
  game.players.p2.treasures.push({ ...structuredClone(card_database.techs.find(card => card.id === 'T033')) });
  game.center_abode_slots[0] = {
    base_alignment: 'STAR',
    geomancy_on_top: {
      ...structuredClone(card_database.techs.find(card => card.id === 'T036')),
      owner_id: 'p2',
      controller_id: 'p2',
      instance_id: 'pending-storm'
    },
    covered_geomancies: []
  };

  assert.equal(handle_battle_action(game, 'p1', 'END_TURN').success, true);
  assert.equal(game.active_player_id, 'p1');
  assert.equal(game.current_battle_turn_number, 2);
  assert.equal(game.pending_interaction.continuation.timing, 'DAMAGE');
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'COUNTER:0'
  }).success, true);
  assert.equal(game.players.p1.stats.current.vitality, 20);
  assert.equal(game.active_player_id, 'p2');
  assert.equal(game.current_battle_turn_number, 3);
});

test('multiple Spiral Storms deal separate Treasure-scaled damage events', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.current_battle_turn_number = 2;
  for (const player_id of ['p1', 'p2']) {
    game.players[player_id].selected_monster = structuredClone(card_database.monsters[0]);
    game.players[player_id].stats.current.vitality = 20;
    game.players[player_id].stats.current.maximum_vitality = 20;
  }
  game.players.p1.treasures.push({ id: 'T033', instance_id: 'latte' });
  game.players.p2.treasures.push({ id: 'T034', instance_id: 'terrarium' });
  const storm = instance_id => ({
    ...structuredClone(card_database.techs.find(card => card.id === 'T036')),
    owner_id: 'p2',
    controller_id: 'p2',
    instance_id
  });
  game.center_abode_slots[0] = {
    base_alignment: 'STAR',
    geomancy_on_top: storm('storm-1'),
    covered_geomancies: []
  };
  game.center_abode_slots[1] = {
    base_alignment: 'MOON',
    geomancy_on_top: storm('storm-2'),
    covered_geomancies: []
  };

  assert.equal(handle_battle_action(game, 'p1', 'END_TURN').success, true);
  assert.equal(game.players.p1.stats.current.vitality, 16);
  assert.equal(game.combat_log.filter(entry => entry.action === 'SPIRAL_STORM_DAMAGE').length, 2);
});

test('discard rejects invalid targets without mutation', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  const tech = card_database.techs.find(card => card.id === 'T027');
  game.players.p1.hand_cards = [{ ...tech, owner_id: 'p2' }, { ...card_database.monsters[0], owner_id: 'p1' }, { ...tech }];
  game.players.p1.field_card_slots[0] = { ...card_database.techs.find(card => card.id === 'T035'), owner_id: 'p1' };
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    covered_geomancies: [],
    geomancy_on_top: { ...card_database.techs.find(card => card.id === 'T057'), owner_id: 'p1' }
  };
  const before = structuredClone(game);
  for (const [action, payload, error_code] of [
    ['DISCARD_HAND_CARD', { cardIndex: -1 }, 'INVALID_CARD'],
    ['DISCARD_HAND_CARD', { cardIndex: 0 }, 'INVALID_CARD_OWNER'],
    ['DISCARD_HAND_CARD', { cardIndex: 1 }, 'INVALID_CARD'],
    ['DISCARD_HAND_CARD', { cardIndex: 2 }, 'INVALID_CARD_OWNER'],
    ['DISCARD_FIELD_CARD', { zoneIndex: 1 }, 'INVALID_CARD']
  ]) {
    assert.equal(handle_battle_action(game, 'p1', action, payload).error_code, error_code);
    assert.deepEqual(game, before);
  }
  assert.equal(handle_battle_action(game, 'p2', 'DISCARD_FIELD_CARD', { zoneIndex: 0 }).error_code, 'INVALID_ACTIVE_PLAYER');
  game.pending_interaction = { type: 'REACTION' };
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_HAND_CARD', { cardIndex: 0 }).error_code, 'PENDING_INTERACTION');
});

test('Geomancy discard sends the exposed Tech to its owner and reveals the next layer', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  const lower = { ...card_database.techs.find(card => card.id === 'T058'), owner_id: 'p2', controller_id: 'p2' };
  const upper = { ...card_database.techs.find(card => card.id === 'T057'), owner_id: 'p1', controller_id: 'p2' };
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    covered_geomancies: [lower],
    geomancy_on_top: upper
  };
  const abode = game.center_abode_slots[0];

  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_GEOMANCY', { abodeSlot: 0 }).success, true);
  assert.equal(game.players.p1.reliquary_cards[0], upper);
  assert.equal(upper.is_face_down, true);
  assert.equal(abode.geomancy_on_top, lower);
  assert.deepEqual(abode.covered_geomancies, []);
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_GEOMANCY', { abodeSlot: 0 }).error_code, 'INVALID_CARD_OWNER');
  assert.deepEqual(game, before);
  game.active_player_id = 'p2';
  assert.equal(handle_battle_action(game, 'p2', 'DISCARD_GEOMANCY', { abodeSlot: 0 }).success, true);
  assert.equal(game.players.p2.reliquary_cards[0], lower);
  assert.equal(abode.geomancy_on_top, null);
  assert.equal(abode.base_alignment, 'FIRE');
});

test('generic Geomancy discard can remove an opponent-owned exposed Tech', () => {
  const game = create_game();
  const card = { ...card_database.techs.find(tech => tech.id === 'T057'), owner_id: 'p2' };
  game.center_abode_slots[0] = { base_alignment: 'WATER', geomancy_on_top: card, covered_geomancies: [] };
  assert.equal(discard_tech(game, { zone: 'GEOMANCY', index: 0 }).success, true);
  assert.equal(game.players.p2.reliquary_cards[0], card);
  assert.equal(game.center_abode_slots[0].geomancy_on_top, null);
});

test('generic discard uses card ownership rather than the field controller', () => {
  const game = create_game();
  const card = { ...card_database.techs.find(tech => tech.id === 'T027'), owner_id: 'p1', controller_id: 'p2' };
  game.players.p2.field_card_slots[0] = card;
  const result = discard_tech(game, { zone: 'FIELD', player_id: 'p2', index: 0 });
  assert.equal(result.success, true);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards[0], card);
  assert.deepEqual(game.players.p2.reliquary_cards, []);
});

test('milling uses Tech discard ownership and validates all cards before moving any', () => {
  const game = create_game();
  const tech = card_database.techs.find(card => card.id === 'T027');
  const heart = game.players.p1.monster_heart_cards;
  heart.push({ ...tech, owner_id: 'p1', instance_id: 'first' }, { ...tech, owner_id: 'p2', instance_id: 'second' });
  assert.deepEqual(mill_cards(game, 'p1', 2).map(card => card.instance_id), ['first', 'second']);
  assert.equal(game.players.p1.reliquary_cards[0].instance_id, 'first');
  assert.equal(game.players.p2.reliquary_cards[0].instance_id, 'second');
  heart.push({ ...tech, owner_id: 'p1' }, { ...card_database.monsters[0], owner_id: 'p1' });
  const before = structuredClone(game);
  assert.throws(() => mill_cards(game, 'p1', 2), /Only Tech cards/);
  assert.deepEqual(game, before);
});

test('ending a turn does not partially discard an invalid hand', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.players.p1.hand_cards = [
    { ...card_database.techs[0], owner_id: 'p1' },
    { ...card_database.monsters[0], owner_id: 'p1' }
  ];
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'END_TURN').error_code, 'INVALID_CARD');
  assert.deepEqual(game, before);
});

test('Abode discard shuffles the returned Abode into the deck before replacement', t => {
  const game = create_game();
  game.center_abode_slots = ['FIRE', 'STAR', 'MOON', 'SUN', 'METAL']
    .map(base_alignment => ({ base_alignment, geomancy_on_top: null, covered_geomancies: [] }));
  game.abode_deck = ['WATER', 'FOREST'];
  t.mock.method(Math, 'random', () => 0);

  assert.equal(abode_discard(game, 0).success, true);
  assert.equal(game.center_abode_slots[0].base_alignment, 'FOREST');
  assert.deepEqual(game.abode_deck, ['FIRE', 'WATER']);
  assert.equal(game.center_abode_slots[1].base_alignment, 'STAR');
});

test('Abode discard rejects covered or invalid slots without mutation', () => {
  const game = create_game();
  game.center_abode_slots[0] = {
    base_alignment: 'WATER',
    geomancy_on_top: { ...card_database.techs.find(card => card.id === 'T057'), owner_id: 'p1' },
    covered_geomancies: []
  };
  const before = structuredClone(game);
  assert.equal(abode_discard(game, 0).error_code, 'ABODE_COVERED');
  assert.equal(abode_discard(game, -1).error_code, 'INVALID_ABODE_SLOT');
  assert.equal(abode_discard(game, 1).error_code, 'INVALID_ABODE_SLOT');
  assert.deepEqual(game, before);
});

test('Abode discard can return the only Abode and rejects an unfillable board', () => {
  const game = create_game();
  game.center_abode_slots = card_database.abodes.slice(0, 5)
    .map(base_alignment => ({ base_alignment, geomancy_on_top: null, covered_geomancies: [] }));
  assert.equal(abode_discard(game, 0).success, true);
  assert.equal(game.center_abode_slots[0].base_alignment, card_database.abodes[0]);
  game.center_abode_slots[1] = null;
  const before = structuredClone(game);
  assert.equal(abode_discard(game, 0).error_code, 'INSUFFICIENT_ABODES');
  assert.deepEqual(game, before);
});
