const test = require('node:test');
const assert = require('node:assert/strict');
const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { discard_tech } = require('../decks');
const { create_player_state_view } = require('../state-view');
const { transmute_alignment } = require('../player-statistics');
const {
  recalculate_dynamic_monster_bonuses
} = require('../phases/monster-bonuses');
const {
  handle_battle_action,
  terraform_abode,
  shuffle_geomancy_into_heart,
  abode_discard,
  deal_attack_damage,
  draw_at_battle_turn_start,
  resolve_damage,
  battle_phase
} = require('../phases/battle-phase');

function create_bonus_game(monster_id) {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.active_player_id = 'p1';
  game.players.p1.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === monster_id)
  );
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M001')
  );
  for (const player of Object.values(game.players)) {
    player.stats.current.vitality = 10;
    player.stats.current.maximum_vitality = 10;
    player.stats.battle_base.vitality = 10;
    player.stats.battle_base.maximum_vitality = 10;
  }
  return game;
}

function geomancy(id, instance_id, alignment) {
  return {
    ...structuredClone(card_database.techs.find(card => card.id === id)),
    instance_id,
    owner_id: 'p1',
    controller_id: 'p1',
    params: { alignment },
    is_face_down: false
  };
}

test('Garuda uses the shared full field Alignment count', () => {
  const game = create_bonus_game('M009');
  game.players.p1.stats.current.speed = 2;
  game.players.p2.selected_monster.alignment = 'ALL';
  game.players.p1.treasures.push({
    id: 'T034', effect_type: 'TREASURE_ALIGNMENT_CHOICE', chosen_alignment: 'STAR'
  });
  game.center_abode_slots = [
    { base_alignment: 'MOON', geomancy_on_top: null, covered_geomancies: [] },
    { base_alignment: 'SUN', geomancy_on_top: null, covered_geomancies: [] },
    null,
    null,
    null
  ];

  recalculate_dynamic_monster_bonuses(game);

  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 6);
  assert.equal(game.players.p1.stats.current.speed, 8);
});

test('Garuda recalculates for Monster, Abode, and Geomancy changes', () => {
  const game = create_bonus_game('M009');
  game.center_abode_slots = [
    { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] },
    null, null, null, null
  ];
  game.abode_deck = ['FOREST'];
  recalculate_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 1);

  transmute_alignment(game.players.p2, 'MOON', game);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 2);

  const star_geomancy = geomancy('T062', 'star-top', 'STAR');
  game.players.p1.hand_cards.push(star_geomancy);
  assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', {
    cardIndex: 0,
    abodeSlot: 0
  }).success, true);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 2);

  assert.equal(discard_tech(game, { zone: 'GEOMANCY', index: 0 }).success, true);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 2);

  assert.equal(terraform_abode(game, 0, 'FOREST').success, true);
  assert.equal(game.players.p1.stats.dynamic_bonus.speed, 1);
});

test('Sylph counts only matching top exposed central Abode Alignments', () => {
  const game = create_bonus_game('M012');
  game.players.p1.stats.current.power = 5;
  game.players.p1.stats.current.resolve = 4;
  game.players.p2.selected_monster.alignment = 'FOREST';
  game.center_abode_slots = [
    { base_alignment: 'FOREST', geomancy_on_top: null, covered_geomancies: [] },
    {
      base_alignment: 'FOREST',
      geomancy_on_top: geomancy('T059', 'fire-top', 'FIRE'),
      covered_geomancies: [geomancy('T058', 'forest-covered', 'FOREST')]
    },
    { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] },
    null,
    null
  ];

  recalculate_dynamic_monster_bonuses(game);
  assert.deepEqual(
    {
      power: game.players.p1.stats.dynamic_bonus.power,
      resolve: game.players.p1.stats.dynamic_bonus.resolve
    },
    { power: 1, resolve: 1 }
  );
  assert.equal(game.players.p1.stats.current.power, 6);
  assert.equal(game.players.p1.stats.current.resolve, 5);

  assert.equal(discard_tech(game, { zone: 'GEOMANCY', index: 1 }).success, true);
  assert.equal(game.players.p1.stats.dynamic_bonus.power, 2);
  assert.equal(game.players.p1.stats.current.power, 7);
});

test('Sylph recalculates after Geomancy shuffling and Abode shuffling', () => {
  const game = create_bonus_game('M012');
  game.center_abode_slots = [
    {
      base_alignment: 'FIRE',
      geomancy_on_top: geomancy('T058', 'forest-top', 'FOREST'),
      covered_geomancies: []
    },
    { base_alignment: 'FOREST', geomancy_on_top: null, covered_geomancies: [] },
    null,
    null,
    null
  ];
  game.abode_deck = ['STAR', 'MOON', 'SUN', 'WATER'];
  recalculate_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.dynamic_bonus.power, 2);

  assert.equal(shuffle_geomancy_into_heart(game, 0).success, true);
  assert.equal(game.players.p1.stats.dynamic_bonus.power, 1);

  assert.equal(abode_discard(game, 1).success, true);
  const expected_matching_abodes = game.center_abode_slots.filter(abode => (
    abode !== null
    && (abode.geomancy_on_top === null
      ? abode.base_alignment
      : abode.geomancy_on_top.params.alignment) === 'FOREST'
  )).length;
  assert.equal(game.players.p1.stats.dynamic_bonus.power, expected_matching_abodes);
});

test('Ayuyu gains two chosen Level Ups once per turn when Water is created', () => {
  const game = create_bonus_game('M006');
  game.players.p1.stats.current = {
    ...game.players.p1.selected_monster.stats,
    maximum_vitality: game.players.p1.selected_monster.stats.maximum_vitality
  };
  game.players.p1.stats.battle_base = { ...game.players.p1.stats.current };
  game.center_abode_slots = [
    { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] },
    { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] },
    null,
    null,
    null
  ];
  recalculate_dynamic_monster_bonuses(game);

  const first_water = geomancy('T057', 'first-water', 'WATER');
  game.players.p1.hand_cards.push(first_water);
  const first_result = handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', {
    cardIndex: 0,
    abodeSlot: 0
  });
  assert.equal(first_result.success, true);
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.equal(game.pending_interaction.continuation.type, 'MONSTER_STAT_CHOICE');
  assert.equal(game.pending_interaction.continuation.remaining, 2);

  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'power'
  }).success, true);
  assert.equal(game.pending_interaction.continuation.remaining, 1);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'power'
  }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.power, 9);
  assert.equal(game.players.p1.stats.raising.power, 2);

  const second_water = geomancy('T057', 'second-water', 'WATER');
  game.players.p1.hand_cards.push(second_water);
  assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', {
    cardIndex: 0,
    abodeSlot: 1
  }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.power, 9);

  game.current_battle_turn_number += 1;
  const third_water = geomancy('T057', 'third-water', 'WATER');
  game.center_abode_slots[2] = {
    base_alignment: 'METAL',
    geomancy_on_top: null,
    covered_geomancies: []
  };
  game.players.p2.selected_monster.alignment = 'WATER';
  game.players.p1.hand_cards.push(third_water);
  assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', {
    cardIndex: 0,
    abodeSlot: 2
  }).success, true);
  assert.equal(game.pending_interaction.continuation.type, 'MONSTER_STAT_CHOICE');
});

test('Ayuyu does not trigger on Battle initialization or Water removal', () => {
  const game = create_bonus_game('M006');
  game.center_abode_slots = [
    {
      base_alignment: 'FIRE',
      geomancy_on_top: geomancy('T057', 'water-top', 'WATER'),
      covered_geomancies: []
    },
    null,
    null,
    null,
    null
  ];

  recalculate_dynamic_monster_bonuses(game);
  assert.deepEqual(game.pending_ayuyu_player_ids, []);

  assert.equal(discard_tech(game, { zone: 'GEOMANCY', index: 0 }).success, true);
  assert.deepEqual(game.pending_ayuyu_player_ids, []);
});

test('Ayuyu triggers for Water-to-Water creation but only once per Battle turn', () => {
  const game = create_bonus_game('M006');
  game.center_abode_slots = [
    { base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: [] },
    null,
    null,
    null,
    null
  ];
  game.abode_deck = ['WATER'];
  recalculate_dynamic_monster_bonuses(game);

  assert.equal(terraform_abode(game, 0, 'WATER').success, true);
  assert.deepEqual(game.pending_ayuyu_player_ids, ['p1']);

  transmute_alignment(game.players.p2, 'WATER', game);
  assert.deepEqual(game.pending_ayuyu_player_ids, ['p1']);

  game.pending_ayuyu_player_ids = [];
  game.current_battle_turn_number += 1;
  transmute_alignment(game.players.p1, 'WATER', game);
  assert.deepEqual(game.pending_ayuyu_player_ids, ['p1']);
});

test('Ayuyu triggers when shuffling a Geomancy reveals Water, including Water-to-Water', () => {
  const game = create_bonus_game('M006');
  game.center_abode_slots = [
    {
      base_alignment: 'FIRE',
      geomancy_on_top: geomancy('T057', 'water-top', 'WATER'),
      covered_geomancies: [geomancy('T057', 'water-covered', 'WATER')]
    },
    null,
    null,
    null,
    null
  ];
  recalculate_dynamic_monster_bonuses(game);

  assert.equal(shuffle_geomancy_into_heart(game, 0).success, true);
  assert.deepEqual(game.pending_ayuyu_player_ids, ['p1']);
});

test('Ayuyu finishes its choices before a pending defeat ends the Battle', () => {
  const game = create_bonus_game('M006');
  game.center_abode_slots = [
    { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] },
    null,
    null,
    null,
    null
  ];
  recalculate_dynamic_monster_bonuses(game);
  game.players.p1.hand_cards.push(geomancy('T057', 'lethal-water', 'WATER'));

  assert.equal(handle_battle_action(game, 'p1', 'PLAY_GEOMANCY', {
    cardIndex: 0,
    abodeSlot: 0
  }).success, true);
  game.players.p2.stats.current.vitality = 0;
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'power'
  }).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'power'
  }).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
});

test('Celestial Maiden clamps positive Attack damage to 1 after bonuses and reductions', () => {
  const game = create_bonus_game('M021');
  game.current_battle_turn_number = 2;
  const celestial = game.players.p1;
  const attacker = game.players.p2;
  celestial.stats.current.vitality = 20;
  celestial.bonuses.attack_damage.push({
    id: 'incoming', direction: 'INCOMING', amount: -2,
    minimum_damage: 2, remaining_uses: null
  });

  assert.equal(deal_attack_damage(game, attacker, celestial, 7), 1);
  assert.equal(celestial.stats.current.vitality, 19);
  assert.equal(deal_attack_damage(game, attacker, celestial, 2), 0);
  assert.equal(celestial.stats.current.vitality, 19);

  assert.equal(deal_attack_damage(game, celestial, attacker, 7), 7);
  assert.equal(attacker.stats.current.vitality, 3);
});

test('Celestial Maiden heals both Monsters at initial and later turn starts', () => {
  const game = create_bonus_game('M021');
  for (const player of Object.values(game.players)) {
    player.stats.current.vitality = 5;
    player.stats.current.maximum_vitality = 20;
    player.monster_heart_cards = card_database.techs.slice(0, 4).map((card, index) => ({
      ...structuredClone(card),
      instance_id: `${player.player_id}-${index}`,
      owner_id: player.player_id
    }));
  }
  game.current_battle_turn_number = 1;

  draw_at_battle_turn_start(game, 'p1');
  assert.equal(game.players.p1.stats.current.vitality, 6);
  assert.equal(game.players.p2.stats.current.vitality, 6);

  draw_at_battle_turn_start(game, 'p2');
  assert.equal(game.players.p1.stats.current.vitality, 7);
  assert.equal(game.players.p2.stats.current.vitality, 7);
});

test('Mahoraga deals one separate Spell damage event on the first Spell each turn', t => {
  const game = create_bonus_game('M004');
  game.current_battle_turn_number = 2;
  game.players.p1.stats.current.mana = 5;
  game.players.p1.ability_counters.mahoraga_spell_counter = 1;
  game.players.p2.stats.current.vitality = 20;
  t.mock.method(Math, 'random', () => 0.5);

  for (let index = 0; index < 2; index += 1) {
    const spell = {
      ...structuredClone(card_database.techs.find(card => card.id === 'T026')),
      instance_id: `mahoraga-spell-${index}`,
      owner_id: 'p1'
    };
    game.players.p1.hand_cards.push(spell);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0,
      zoneIndex: 0,
      faceUp: true
    }).success, true);
  }

  assert.equal(game.players.p1.ability_counters.mahoraga_spell_counter, 0);
  assert.equal(game.players.p2.stats.current.vitality, 13);
  assert.equal(game.players.p1.reliquary_cards.length, 2);

  game.players.p1.monster_heart_cards = card_database.techs.slice(0, 2).map((card, index) => ({
    ...structuredClone(card),
    instance_id: `turn-reset-${index}`,
    owner_id: 'p1'
  }));
  draw_at_battle_turn_start(game, 'p1');
  assert.equal(game.players.p1.ability_counters.mahoraga_spell_counter, 1);
});

test('Mahoraga resumes its original Spell after Ichor interrupts the separate damage', t => {
  const game = create_bonus_game('M004');
  game.current_battle_turn_number = 2;
  game.players.p1.stats.current.mana = 5;
  game.players.p1.ability_counters.mahoraga_spell_counter = 1;
  game.players.p2.stats.current.vitality = 1;
  game.players.p2.stats.current.maximum_vitality = 2;
  game.players.p2.inventory_items.push(structuredClone(
    card_database.items.find(item => item.id === 'I013')
  ));
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T026')),
    instance_id: 'interrupted-mahoraga-spell',
    owner_id: 'p1'
  });
  t.mock.method(Math, 'random', () => 0);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0,
    zoneIndex: 0,
    faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.continuation.type, 'ICHOR');
  assert.equal(game.players.p1.field_card_slots[0].id, 'T026');

  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'YES'
  }).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(game.players.p1.draft_pool_cards.at(-1).id, 'T026');
  assert.equal(game.match_wins_by_player_id.p1, 1);
});

test('Djinn replaces its draw with two Heart cards and waits every other own turn', () => {
  const game = create_bonus_game('M008');
  game.players.p1.monster_heart_cards = card_database.techs.slice(0, 5).map((card, index) => ({
    ...structuredClone(card),
    instance_id: `djinn-heart-${index}`,
    owner_id: 'p1'
  }));
  game.players.p1.stats.current.vitality = 20;

  const first_turn_draw = draw_at_battle_turn_start(game, 'p1');
  assert.equal(first_turn_draw.length, 2);
  assert.equal(game.pending_interaction, null);
  game.players.p1.hand_cards = [];
  game.players.p1.monster_heart_cards.unshift(
    ...first_turn_draw
  );

  game.players.p1.monster_heart_cards = game.players.p1.monster_heart_cards.slice(0, 5);
  assert.deepEqual(draw_at_battle_turn_start(game, 'p1'), { pending: true });
  assert.equal(game.pending_interaction.continuation.step, 'DJINN_DRAW');
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'WISH'
  }).success, true);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'SEARCH'
  }).success, true);
  const djinn_view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(djinn_view.title, 'Search your Heart');
  assert.equal(djinn_view.presentation, 'CARD_TILES');
  assert.ok(djinn_view.options.every(option => option.card.image));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: ['HEART:0', 'HEART:1']
  }).success, true);
  assert.equal(game.players.p1.hand_cards.length, 2);
  assert.equal(game.players.p1.monster_heart_cards.length, 3);
  assert.equal(game.players.p1.ability_counters.djinn_wishes_used, 1);
  assert.equal(
    game.combat_log.some(entry => (
      entry.action === 'DJINN_HEART_SEARCH'
      && entry.text === "Player Pici's Djinn used Wish to search two cards from the Heart."
    )),
    true
  );

  game.players.p1.stats.current.vitality = 20;
  draw_at_battle_turn_start(game, 'p1');
  assert.equal(game.players.p1.ability_counters.own_turn_number, 3);
  assert.equal(game.pending_interaction, null);

  draw_at_battle_turn_start(game, 'p1');
  assert.equal(game.players.p1.ability_counters.own_turn_number, 4);
  assert.equal(game.pending_interaction.continuation.step, 'DJINN_DRAW');
});

test('Mo’ai discards only its own Field card and sets a searched Reliquary card face down', () => {
  const game = create_bonus_game('M014');
  game.players.p1.ability_counters.own_turn_number = 1;
  const field_card = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T002')),
    instance_id: 'moai-field',
    owner_id: 'p1'
  };
  const reliquary_card = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T003')),
    instance_id: 'moai-reliquary',
    owner_id: 'p1'
  };
  game.players.p1.field_card_slots[0] = field_card;
  game.players.p1.reliquary_cards.push(reliquary_card);

  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').success, true);
  assert.ok(game.pending_interaction.options.every(option => option.id.startsWith('FIELD:0')));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'FIELD:0'
  }).success, true);
  assert.equal(game.pending_interaction.continuation.step, 'MOAI_RELIQUARY');
  const moai_view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(moai_view.title, 'Search your Reliquary');
  assert.equal(moai_view.presentation, 'CARD_TILES');
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'RELIQUARY:0'
  }).success, true);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'FIELD:1'
  }).success, true);
  assert.equal(game.players.p1.field_card_slots[1].id, 'T003');
  assert.equal(game.players.p1.field_card_slots[1].is_face_down, true);
  assert.equal(game.players.p1.ability_counters.moai_activations, 1);
  assert.equal(game.combat_log.at(-1).action, 'MOAI_DISCARD_SET');

  assert.equal(
    handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').error_code,
    'MOAI_COOLDOWN'
  );
  game.players.p1.ability_counters.own_turn_number = 2;
  assert.equal(
    handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').error_code,
    'MOAI_COOLDOWN'
  );
  game.players.p1.ability_counters.own_turn_number = 3;
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').success, true);
});

test('Mimic searches one Heart card and sets it before the initial Battle draw', () => {
  const game = create_bonus_game('M015');
  game.players.p1.monster_heart_cards = card_database.techs.slice(0, 4).map((card, index) => ({
    ...structuredClone(card),
    instance_id: `mimic-heart-${index}`,
    owner_id: 'p1'
  }));
  game.players.p2.monster_heart_cards = card_database.techs.slice(0, 4).map((card, index) => ({
    ...structuredClone(card),
    instance_id: `opponent-heart-${index}`,
    owner_id: 'p2'
  }));
  game.current_phase = GAME_PHASES.BATTLE;
  battle_phase(game);

  assert.equal(game.pending_interaction.continuation.step, 'MIMIC_HEART');
  const mimic_view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(mimic_view.presentation, 'CARD_TILES');
  assert.equal(game.players.p1.hand_cards.length, 0);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'HEART:2'
  }).success, true);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'FIELD:0'
  }).success, true);
  assert.equal(game.players.p1.field_card_slots[0].is_face_down, true);
  assert.equal(game.players.p1.hand_cards.length, 2);
  assert.equal(game.players.p1.monster_heart_cards.length, 1);
  assert.equal(game.combat_log.some(entry => entry.action === 'MIMIC_SET'), true);
});

test('Horangi discards before accuracy and then resolves the declared Attack', t => {
  const game = create_bonus_game('M007');
  t.mock.method(Math, 'random', () => 0);
  const target = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T003')),
    instance_id: 'horangi-target',
    owner_id: 'p2'
  };
  const attack_card = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T002')),
    instance_id: 'horangi-attack',
    owner_id: 'p1'
  };
  game.players.p2.field_card_slots[0] = target;
  game.players.p1.hand_cards.push(attack_card);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0,
    zoneIndex: 0,
    faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.continuation.step, 'HORANGI_ATTACK');
  assert.equal(
    create_player_state_view(game, 'p1').game.pending_interaction.presentation,
    'BOARD_TARGETS'
  );
  assert.equal(
    game.pending_interaction.options.some(
      option => option.id === `FIELD:p1:0`
    ),
    false
  );
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'FIELD:p2:0'
  }).success, true);
  assert.equal(game.players.p2.reliquary_cards[0].id, 'T003');
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T002');
  assert.equal(game.combat_log.some(entry => entry.action === 'HORANGI_DISCARD'), true);
  assert.equal(game.pending_interaction, null);
});

test('Horangi prompts Laddy and continues the Attack after cancelling a Field discard', t => {
  const game = create_bonus_game('M007');
  t.mock.method(Math, 'random', () => 0);
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M019')
  );
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.players.p2.stats.current.vitality = 20;
  game.players.p2.field_card_slots[0] = {
    ...structuredClone(card_database.techs.find(card => card.id === 'T003')),
    instance_id: 'protected-horangi-target',
    owner_id: 'p2'
  };
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T002')),
    instance_id: 'horangi-cancel-attack',
    owner_id: 'p1'
  });

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0,
    zoneIndex: 0,
    faceUp: true
  }).success, true);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'FIELD:p2:0'
  }).success, true);
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.equal(game.pending_interaction.continuation.step, 'LADDY_DISCARD_RESPONSE');

  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'CANCEL_DISCARD'
  }).success, true);
  assert.equal(game.players.p2.field_card_slots[0].id, 'T003');
  assert.equal(game.players.p2.stats.current.vitality, 18);
  assert.equal(game.players.p2.ability_counters.laddy_monolith_guard_uses, 0);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T002');
  assert.equal(game.pending_interaction, null);
});

test('Horangi uses the shared discard resolver for an exposed Geomancy', t => {
  const game = create_bonus_game('M007');
  t.mock.method(Math, 'random', () => 0);
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M019')
  );
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    geomancy_on_top: {
      ...structuredClone(card_database.techs.find(card => card.id === 'T062')),
      instance_id: 'protected-geomancy',
      owner_id: 'p1',
      controller_id: 'p1',
      params: { alignment: 'STAR' }
    },
    covered_geomancies: []
  };
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T002')),
    instance_id: 'horangi-geomancy-attack',
    owner_id: 'p1'
  });

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'GEOMANCY:0'
  });
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.equal(game.pending_interaction.continuation.step, 'LADDY_DISCARD_RESPONSE');
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'PASS'
  }).success, true);

  assert.equal(game.center_abode_slots[0].geomancy_on_top, null);
  assert.equal(game.players.p1.reliquary_cards.some(card => card.id === 'T062'), true);
  assert.equal(game.players.p1.reliquary_cards.some(card => card.id === 'T002'), true);
  assert.equal(game.pending_interaction, null);
});

test('Sea Creature returns every Geomancy to its owner before Water terraforming', t => {
  const game = create_bonus_game('M016');
  t.mock.method(Math, 'random', () => 0);
  game.abode_deck = ['WATER'];
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    geomancy_on_top: {
      ...structuredClone(card_database.techs.find(card => card.id === 'T062')),
      instance_id: 'sea-top',
      owner_id: 'p2'
    },
    covered_geomancies: [{
      ...structuredClone(card_database.techs.find(card => card.id === 'T058')),
      instance_id: 'sea-lower',
      owner_id: 'p1'
    }]
  };
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T002')),
    instance_id: 'sea-attack',
    owner_id: 'p1'
  });

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0,
    zoneIndex: 0,
    faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.continuation.type, 'CARD_EFFECT');
  assert.equal(
    game.pending_interaction.continuation.context.step,
    'TERRAFORM_TARGET'
  );
  assert.equal(
    create_player_state_view(game, 'p1').game.pending_interaction.presentation,
    'BOARD_TARGETS'
  );
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'ABODE:0'
  }).success, true);
  assert.equal(game.center_abode_slots[0].base_alignment, 'WATER');
  assert.equal(game.center_abode_slots[0].geomancy_on_top, null);
  assert.deepEqual(game.center_abode_slots[0].covered_geomancies, []);
  assert.equal(game.players.p1.reliquary_cards.filter(card => card.id === 'T058').length, 1);
  assert.equal(game.players.p2.reliquary_cards[0].id, 'T062');
  assert.match(
    game.combat_log.find(entry => entry.action === 'SEA_CREATURE_WATER').text,
    /returning 2 Geomancy card\(s\)/
  );
});

test('Sea Creature terraforming bypasses Laddy when it clears Geomancies', t => {
  const game = create_bonus_game('M016');
  t.mock.method(Math, 'random', () => 0);
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M019')
  );
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.players.p2.stats.current.vitality = 20;
  game.abode_deck = ['WATER'];
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    geomancy_on_top: {
      ...structuredClone(card_database.techs.find(card => card.id === 'T062')),
      instance_id: 'laddy-sea-top',
      owner_id: 'p2'
    },
    covered_geomancies: []
  };
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T002')),
    instance_id: 'sea-laddy-attack',
    owner_id: 'p1'
  });

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'ABODE:0'
  });

  assert.equal(game.center_abode_slots[0].base_alignment, 'WATER');
  assert.equal(game.center_abode_slots[0].geomancy_on_top, null);
  assert.equal(game.players.p2.stats.current.vitality, 20);
  assert.equal(game.players.p2.ability_counters.laddy_monolith_guard_uses, 1);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T002');
  assert.equal(game.pending_interaction, null);
});

test('Salamander gains two chosen Level Ups after positive Spell damage only', () => {
  const game = create_bonus_game('M013');
  game.current_battle_turn_number = 2;
  game.players.p1.stats.current = {
    ...game.players.p1.selected_monster.stats,
    maximum_vitality: game.players.p1.selected_monster.stats.maximum_vitality
  };
  game.players.p1.stats.battle_base = { ...game.players.p1.stats.current };

  const damage = resolve_damage(game, 'SPELL', 'p2', 'p1', {
    amount: 2,
    defer_battle_end: false,
    damage_bonuses: []
  });
  assert.deepEqual(damage, { pending: true });
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.equal(game.pending_interaction.continuation.type, 'MONSTER_STAT_CHOICE');
  assert.equal(game.pending_interaction.continuation.remaining, 2);

  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'power'
  }).success, true);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: 'speed'
  }).damage, 2);
  assert.equal(game.players.p1.stats.current.power, 7);
  assert.equal(game.players.p1.stats.current.speed, 2);
  assert.equal(game.players.p1.stats.raising.power, 1);
  assert.equal(game.players.p1.stats.raising.speed, 1);

  const before = structuredClone(game);
  const prevented = resolve_damage(game, 'SPELL', 'p2', 'p1', {
    amount: 0,
    defer_battle_end: false,
    damage_bonuses: []
  });
  assert.equal(prevented, 0);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.raising.power, before.players.p1.stats.raising.power);
  assert.equal(game.players.p1.stats.raising.speed, before.players.p1.stats.raising.speed);
});

test('Salamander pauses and then completes the triggering Spell', t => {
  const game = create_bonus_game('M001');
  game.current_battle_turn_number = 2;
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M013')
  );
  game.players.p2.stats.current = {
    ...game.players.p2.selected_monster.stats,
    maximum_vitality: game.players.p2.selected_monster.stats.maximum_vitality
  };
  game.players.p2.stats.battle_base = { ...game.players.p2.stats.current };
  game.players.p1.stats.current.mana = 3;
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T026')),
    instance_id: 'salamander-triggering-spell',
    owner_id: 'p1'
  });
  t.mock.method(Math, 'random', () => 0.5);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0,
    zoneIndex: 0,
    faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.player_id, 'p2');

  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'resolve'
  }).success, true);
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'speed'
  }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T026');
  assert.equal(game.players.p2.stats.current.vitality, 9);
});
