const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { draw_from_heart } = require('../decks');
const { handle_deck_building_action } = require('../phases/deck-building-phase');
const { handle_battle_order_action } = require('../phases/battle-order-phase');
const { create_player_state_view } = require('../state-view');
const { pay_card_cost } = require('../player-statistics');
const {
  battle_phase,
  draw_at_battle_turn_start,
  handle_battle_action,
  resolve_damage
} = require('../phases/battle-phase');

function monster(id) {
  return structuredClone(cards.monsters.find(entry => entry.id === id));
}

function tech(id, owner_id = 'p1', instance_id = id) {
  return {
    ...structuredClone(cards.techs.find(entry => entry.id === id)),
    owner_id,
    instance_id
  };
}

function battle_game(monster_id) {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p1';
  game.players.p1.selected_monster = monster(monster_id);
  game.players.p2.selected_monster = monster('M001');
  for (const player of Object.values(game.players)) {
    player.stats.current.vitality = 10;
    player.stats.current.maximum_vitality = 20;
    player.stats.current.mana = 7;
  }
  return game;
}

function choose(game, choice) {
  const player_id = game.pending_interaction.player_id;
  const result = handle_battle_action(game, player_id, 'RESOLVE_INTERACTION', { choice });
  assert.equal(result.success, true, result.message);
  return result;
}

test('Wisp sets Vitality from Mana at Battle start', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.DECK_BUILDING;
  game.players.p1.selected_monster = monster('M018');
  game.players.p2.selected_monster = monster('M001');
  game.players.p1.stats.current.vitality = 4;
  game.players.p1.stats.current.mana = 12;

  battle_phase(game);

  assert.equal(game.players.p1.stats.current.vitality, 12);
  assert.equal(game.players.p1.stats.current.mana, 12);
});

test('Wisp Battle-start initialization survives the real deck submission transition', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.DECK_BUILDING;
  game.players.p1.selected_monster = monster('M018');
  game.players.p2.selected_monster = monster('M001');
  game.players.p1.stats.current.mana = 11;
  game.players.p1.stats.current.vitality = 4;
  for (const player_id of ['p1', 'p2']) {
    const heart = cards.techs.slice(0, 8).map((card, index) => ({
      ...structuredClone(card),
      instance_id: `${player_id}-${index}`,
      owner_id: player_id
    }));
    assert.equal(handle_deck_building_action(game, player_id, 'SUBMIT_DECK', {
      heart,
      sideboard: []
    }).success, true);
  }

  assert.equal(handle_battle_order_action(
    game,
    game.battle_order_chooser_player_id,
    'CHOOSE_BATTLE_ORDER',
    { go_first: true }
  ).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(game.players.p1.stats.current.vitality, 11);
  assert.equal(game.players.p1.stats.current.mana, 11);
});

test('Wisp synchronizes Vitality after normal and Syncretism Mana payments', () => {
  const game = battle_game('M018');
  const wisp = game.players.p1;
  assert.equal(pay_card_cost(wisp, 'mana', 2, game), true);
  assert.equal(wisp.stats.current.mana, 5);
  assert.equal(wisp.stats.current.vitality, 5);

  assert.equal(pay_card_cost(wisp, 'faith', 2, game, 0, 'mana'), true);
  assert.equal(wisp.stats.current.mana, 3);
  assert.equal(wisp.stats.current.vitality, 3);
});

test('Wisp synchronizes Mana after damage and Battle deck-out loss', () => {
  const game = battle_game('M018');
  const wisp = game.players.p1;
  wisp.stats.current.mana = 10;

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 3,
    damage_bonuses: []
  });
  assert.equal(wisp.stats.current.vitality, 7);
  assert.equal(wisp.stats.current.mana, 7);

  wisp.monster_heart_cards = [];
  wisp.reliquary_cards = [tech('T002', 'p1', 'deckout')];
  draw_from_heart(game, 'p1', 1);
  assert.equal(wisp.stats.current.vitality, 6);
  assert.equal(wisp.stats.current.mana, 6);
});

test('Mushroomin d1 damages the opponent and consumes its once-per-Turn use', t => {
  const game = battle_game('M017');
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  t.mock.method(Math, 'random', () => 0);

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 3,
    damage_bonuses: []
  });
  assert.equal(game.players.p1.stats.current.vitality, 7);
  assert.equal(game.players.p2.stats.current.vitality, 8);
  assert.equal(game.players.p1.ability_counters.mushroomin_toxic_spores_uses, 0);

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 2,
    damage_bonuses: []
  });
  assert.equal(game.players.p1.stats.current.vitality, 5);
  assert.equal(game.players.p2.stats.current.vitality, 8);
});

test('Mushroomin logs the activated Toxic Spores outcome for all four rolls', t => {
  const expected_effects = [
    /rolled a 1; Player .* takes 2 Vitality loss/,
    /rolled a 2; Discard one board card/,
    /rolled a 3; Terraform one Abode/,
    /rolled a 4; Player .* draws 1 fewer card on their next Turn/
  ];
  for (const [index, random_value] of [0, 0.25, 0.5, 0.75].entries()) {
    const game = battle_game('M017');
    game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
    const random = t.mock.method(Math, 'random', () => random_value);

    resolve_damage(game, 'ATTACK', 'p2', 'p1', {
      amount: 2,
      damage_bonuses: []
    });

    const activation_log = game.combat_log.find(
      entry => entry.action === 'MUSHROOMIN_ROLL'
    );
    assert.match(activation_log.text, /activated Toxic Spores/);
    assert.match(activation_log.text, expected_effects[index]);
    random.mock.restore();
  }
});

test('Mushroomin triggers from Spell damage without targeting an excluded source', t => {
  const game = battle_game('M017');
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  t.mock.method(Math, 'random', () => 0.25);

  resolve_damage(game, 'SPELL', 'p2', 'p1', {
    amount: 3,
    damage_bonuses: [],
    source_player_id: 'p2',
    source_zone_index: 0
  });

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.ability_counters.mushroomin_toxic_spores_uses, 0);
});

test('Mushroomin d2 excludes the Mana Needles source and completes the Spell', t => {
  const game = battle_game('M017');
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  game.players.p2.hand_cards.push(tech('T026', 'p2', 'mana-needles'));
  game.players.p2.field_card_slots[1] = tech('T020', 'p2', 'discard-target');
  game.active_player_id = 'p2';
  t.mock.method(Math, 'random', () => 0.25);

  handle_battle_action(game, 'p2', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(
    game.pending_interaction.options.some(option => option.id === 'FIELD:p2:0'),
    false
  );
  choose(game, 'SKIP');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T026');
});

test('Mushroomin d2 uses the shared board discard flow and excludes the resolving Attack', t => {
  const game = battle_game('M017');
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  game.players.p2.field_card_slots[0] = tech('T002', 'p2', 'source-attack');
  game.players.p2.field_card_slots[1] = tech('T020', 'p2', 'target');
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    geomancy_on_top: tech('T057', 'p2', 'geomancy'),
    covered_geomancies: []
  };
  t.mock.method(Math, 'random', () => 0.25);

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 2,
    damage_bonuses: [],
    source_player_id: 'p2',
    source_zone_index: 0
  });
  assert.equal(game.pending_interaction.continuation.type, 'CARD_EFFECT');
  assert.equal(game.pending_interaction.continuation.context.step, 'DISCARD_TARGET');
  assert.equal(
    game.pending_interaction.options.some(option => option.id === 'FIELD:p2:0'),
    false
  );
  assert.equal(
    game.pending_interaction.options.some(option => option.id === 'GEOMANCY:0'),
    true
  );
  choose(game, 'FIELD:p2:1');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.field_card_slots[0].id, 'T002');
  assert.equal(game.players.p2.field_card_slots[1], null);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T020');
});

test('Mushroomin d3 uses the shared board Terraform flow', t => {
  const game = battle_game('M017');
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    geomancy_on_top: null,
    covered_geomancies: []
  };
  game.abode_deck = ['WATER'];
  t.mock.method(Math, 'random', () => 0.5);

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 2,
    damage_bonuses: [],
    source_player_id: 'p2',
    source_zone_index: 0
  });
  assert.equal(game.pending_interaction.continuation.type, 'CARD_EFFECT');
  assert.equal(game.pending_interaction.continuation.context.step, 'TERRAFORM_TARGET');
  assert.equal(
    create_player_state_view(game, 'p1').game.pending_interaction.presentation,
    'BOARD_TARGETS'
  );
  choose(game, 'ABODE:0');
  assert.equal(
    game.pending_interaction.continuation.context.step,
    'TERRAFORM_ALIGNMENT'
  );
  assert.equal(
    create_player_state_view(game, 'p1').game.pending_interaction.title,
    'Terraform'
  );
  choose(game, 'WATER');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.center_abode_slots[0].base_alignment, 'WATER');
});

test('Mushroomin d2 can skip the discard from the below-hand control', t => {
  const game = battle_game('M017');
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  game.players.p2.field_card_slots[0] = tech('T020', 'p2', 'protected');
  t.mock.method(Math, 'random', () => 0.25);

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 2,
    damage_bonuses: []
  });
  assert.equal(game.pending_interaction.continuation.context.step, 'DISCARD_TARGET');
  const view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(
    view.options.some(option => option.id === 'SKIP' && option.label === 'Skip Discard'),
    true
  );
  choose(game, 'SKIP');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.field_card_slots[0].id, 'T020');
});

test('Mushroomin resets on the opponent global Turn and can trigger again', t => {
  const game = battle_game('M017');
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p1';
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  game.players.p1.monster_heart_cards = [];
  game.players.p2.monster_heart_cards = [];
  t.mock.method(Math, 'random', () => 0.75);

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 2,
    damage_bonuses: []
  });
  assert.equal(game.players.p1.ability_counters.mushroomin_toxic_spores_uses, 0);

  handle_battle_action(game, 'p1', 'END_TURN');
  assert.equal(game.active_player_id, 'p2');
  assert.equal(game.players.p1.ability_counters.mushroomin_toxic_spores_uses, 1);

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 2,
    damage_bonuses: []
  });
  assert.equal(game.players.p1.ability_counters.mushroomin_toxic_spores_uses, 0);
  assert.equal(
    game.combat_log.filter(entry => entry.action === 'MUSHROOMIN_ROLL').length,
    2
  );
});

test('Mana Needles completes after Mushroomin Terraform and can trigger again next Turn', t => {
  const game = battle_game('M001');
  game.players.p2.selected_monster = monster('M017');
  game.players.p2.ability_counters.mushroomin_toxic_spores_uses = 1;
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE',
    geomancy_on_top: null,
    covered_geomancies: []
  };
  game.abode_deck = ['WATER'];
  game.players.p1.hand_cards.push(tech('T026', 'p1', 'mana-needles'));
  t.mock.method(Math, 'random', () => 0.5);

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(game.pending_interaction.continuation.context.step, 'TERRAFORM_TARGET');
  choose(game, 'ABODE:0');
  assert.equal(
    game.pending_interaction.continuation.context.step,
    'TERRAFORM_ALIGNMENT'
  );
  choose(game, 'WATER');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T026');
  assert.equal(game.players.p2.ability_counters.mushroomin_toxic_spores_uses, 0);

  game.current_battle_turn_number += 1;
  draw_at_battle_turn_start(game, 'p2');
  assert.equal(game.players.p2.ability_counters.mushroomin_toxic_spores_uses, 1);
});

test('Mushroomin d4 applies a one-use draw penalty and resets at turn start', t => {
  const game = battle_game('M017');
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  t.mock.method(Math, 'random', () => 0.75);

  resolve_damage(game, 'ATTACK', 'p2', 'p1', {
    amount: 2,
    damage_bonuses: []
  });
  assert.equal(game.players.p2.draw_modifiers.at(-1).id, 'M017');
  assert.equal(game.players.p2.draw_modifiers.at(-1).value, -1);

  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 0;
  game.players.p1.monster_heart_cards = [tech('T002', 'p1', 'draw-1')];
  draw_at_battle_turn_start(game, 'p1');
  assert.equal(game.players.p1.ability_counters.mushroomin_toxic_spores_uses, 1);
});

test('Laddy responds to a selected discard, cancels it, and continues Mana Bolt damage', t => {
  const game = battle_game('M001');
  game.players.p2.selected_monster = monster('M019');
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.players.p2.stats.current.vitality = 20;
  game.players.p2.field_card_slots[0] = tech('T020', 'p2', 'protected-target');
  game.players.p1.hand_cards.push(tech('T027', 'p1', 'mana-bolt'));
  t.mock.method(Math, 'random', () => 0);

  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(result.success, true, result.message);
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.equal(game.pending_interaction.continuation.context.step, 'DISCARD_TARGET');
  choose(game, 'FIELD:p2:0');
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.equal(
    game.pending_interaction.continuation.step,
    'LADDY_DISCARD_RESPONSE'
  );
  const view = create_player_state_view(game, 'p2').game.pending_interaction;
  assert.equal(view.title, '');
  assert.deepEqual(view.options.map(option => option.label), [
    'Cancel Discard',
    'Pass'
  ]);
  assert.notEqual(view.presentation, 'BOARD_TARGETS');

  choose(game, 'CANCEL_DISCARD');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.ability_counters.laddy_monolith_guard_uses, 0);
  assert.equal(game.players.p2.field_card_slots[0].id, 'T020');
  assert.equal(game.players.p2.stats.current.vitality, 17);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.combat_log.some(entry => entry.text.includes('discard was cancelled by Laddy')), true);
});

test('Laddy Pass completes the concrete discard through the shared resolver', () => {
  const game = battle_game('M001');
  game.players.p2.selected_monster = monster('M019');
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.players.p2.stats.current.vitality = 20;
  game.players.p2.field_card_slots[0] = tech('T020', 'p2', 'protected-target');
  game.players.p1.hand_cards.push(tech('T027', 'p1', 'mana-bolt'));

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  choose(game, 'FIELD:p2:0');
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.equal(game.pending_interaction.continuation.step, 'LADDY_DISCARD_RESPONSE');
  choose(game, 'PASS');

  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T020');
  assert.equal(game.players.p2.ability_counters.laddy_monolith_guard_uses, 1);
});

test('two sequential Mana Bolts complete after Laddy cancels the first discard', t => {
  const game = battle_game('M001');
  game.players.p2.selected_monster = monster('M019');
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.players.p2.stats.current.vitality = 20;
  game.players.p2.field_card_slots[0] = tech('T020', 'p2', 'protected-target');
  game.players.p1.hand_cards.push(
    tech('T027', 'p1', 'first-mana-bolt'),
    tech('T027', 'p1', 'second-mana-bolt')
  );
  t.mock.method(Math, 'random', () => 0);

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  choose(game, 'FIELD:p2:0');
  assert.equal(game.pending_interaction.continuation.step, 'LADDY_DISCARD_RESPONSE');
  choose(game, 'CANCEL_DISCARD');
  assert.equal(game.players.p1.field_card_slots[0], null);

  const second = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(second.success, true, second.message);
  assert.equal(game.pending_interaction.continuation.context.step, 'DISCARD_TARGET');
  choose(game, 'FIELD:p2:0');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards.filter(card => card.id === 'T027').length, 2);
  assert.equal(game.players.p2.stats.current.vitality, 16);
});

test("Laddy's Monolith Guard counter resets to one at turn start", () => {
  const game = battle_game('M019');
  game.players.p1.ability_counters.laddy_monolith_guard_uses = 0;

  draw_at_battle_turn_start(game, 'p1');

  assert.equal(game.players.p1.ability_counters.laddy_monolith_guard_uses, 1);
});

test("Laddy's Monolith Guard resets on an opponent global Turn", () => {
  const game = battle_game('M019');
  game.players.p1.ability_counters.laddy_monolith_guard_uses = 0;
  game.players.p2.monster_heart_cards = [];

  draw_at_battle_turn_start(game, 'p2');

  assert.equal(game.players.p1.ability_counters.laddy_monolith_guard_uses, 1);
});

test('Laddy does not respond to a voluntary manual discard', () => {
  const game = battle_game('M001');
  game.active_player_id = 'p2';
  game.players.p2.selected_monster = monster('M019');
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.players.p2.field_card_slots[0] = tech('T020', 'p2', 'voluntary-discard');

  const result = handle_battle_action(game, 'p2', 'DISCARD_FIELD_CARD', {
    zoneIndex: 0
  });

  assert.equal(result.success, true, result.message);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T020');
  assert.equal(game.players.p2.ability_counters.laddy_monolith_guard_uses, 1);
});

test('Automobile gains Mana per drawn card below the overload threshold', () => {
  const game = battle_game('M020');
  const automobile = game.players.p1;
  automobile.stats.current.mana = 3;
  automobile.monster_heart_cards = [
    tech('T002', 'p1', 'draw-1'),
    tech('T003', 'p1', 'draw-2')
  ];

  draw_at_battle_turn_start(game, 'p1');

  assert.equal(automobile.hand_cards.length, 2);
  assert.equal(automobile.stats.current.mana, 5);
});

test('Automobile overloads at 7, stops its draw, discards the drawn Hand, and ends Turn', () => {
  const game = battle_game('M020');
  const automobile = game.players.p1;
  automobile.stats.current.mana = 6;
  automobile.monster_heart_cards = [
    tech('T002', 'p1', 'draw-1'),
    tech('T003', 'p1', 'draw-2'),
    tech('T004', 'p1', 'draw-3')
  ];

  const result = draw_at_battle_turn_start(game, 'p1');

  assert.equal(result.success, true);
  assert.equal(automobile.stats.current.mana, 0);
  assert.equal(automobile.stats.current.vitality, 3);
  assert.equal(automobile.hand_cards.length, 0);
  assert.equal(automobile.reliquary_cards.at(-1).id, 'T004');
  assert.equal(automobile.monster_heart_cards.length, 2);
  assert.equal(game.active_player_id, 'p2');
  assert.equal(game.pending_interaction, null);
  assert.equal(
    game.combat_log.some(entry => entry.action === 'AUTOMOBILE_OVERLOAD'),
    true
  );
});

test('Automobile overload can pause for Ichor and then end the Turn', () => {
  const game = battle_game('M020');
  const automobile = game.players.p1;
  automobile.stats.current.mana = 6;
  automobile.stats.current.vitality = 5;
  automobile.stats.current.maximum_vitality = 20;
  automobile.inventory_items.push(structuredClone(
    cards.items.find(item => item.id === 'I013')
  ));
  automobile.monster_heart_cards = [tech('T002', 'p1', 'draw-1')];

  draw_at_battle_turn_start(game, 'p1');
  assert.equal(game.pending_interaction.continuation.type, 'ICHOR');
  choose(game, 'YES');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.active_player_id, 'p2');
  assert.equal(automobile.stats.current.mana, 0);
  assert.equal(automobile.stats.current.vitality, 10);
  assert.equal(automobile.hand_cards.length, 0);
});

test('Automobile overload from a card draw completes the card and then ends the Turn', () => {
  const game = battle_game('M020');
  const automobile = game.players.p1;
  automobile.stats.current.mana = 6;
  automobile.monster_heart_cards = [tech('T002', 'p1', 'drawn-card')];
  automobile.hand_cards.push(tech('T056', 'p1', 'offerings'));

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  choose(game, 'vitality');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.active_player_id, 'p2');
  assert.equal(automobile.stats.current.mana, 0);
  assert.equal(automobile.hand_cards.length, 0);
  assert.equal(automobile.reliquary_cards.some(card => card.id === 'T056'), true);
});
