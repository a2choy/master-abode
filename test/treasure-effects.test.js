const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { discard_tech } = require('../decks');
const { spend_faith } = require('../player-statistics');
const { create_player_state_view } = require('../state-view');
const {
  handle_battle_action,
  draw_at_battle_turn_start,
  resolve_damage
} = require('../phases/battle-phase');
const { recalculate_dynamic_monster_bonuses } = require('../phases/monster-bonuses');

function card(id, owner_id, instance_id = `${id}-${owner_id}`) {
  return {
    ...structuredClone(cards.techs.find(entry => entry.id === id)),
    owner_id,
    instance_id,
    is_face_down: false
  };
}

function battle_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p1';
  for (const player of Object.values(game.players)) {
    player.selected_monster = structuredClone(cards.monsters.find(monster => monster.id === 'M001'));
    player.stats.current.vitality = 20;
    player.stats.current.maximum_vitality = 20;
    player.stats.current.mana = 5;
    player.stats.current.faith = 5;
    player.stats.current.power = 2;
    player.stats.current.resolve = 3;
    player.stats.current.speed = 4;
  }
  return game;
}

function activate_treasure(game, player_id, id, instance_id, field_index = 0) {
  const treasure = card(id, player_id, instance_id);
  game.players[player_id].field_card_slots[field_index] = treasure;
  game.players[player_id].treasures.push(treasure);
  return treasure;
}

function choose(game, choice) {
  const player_id = game.pending_interaction.player_id;
  const result = handle_battle_action(game, player_id, 'RESOLVE_INTERACTION', { choice });
  assert.equal(result.success, true, result.message);
  return result;
}

function add_hand(game, player_id, id, instance_id = id) {
  const tech = card(id, player_id, instance_id);
  game.players[player_id].hand_cards.push(tech);
  return tech;
}

test('all five newly implemented Treasures can be played face up', () => {
  for (const id of ['T020', 'T038', 'T040', 'T043', 'T050']) {
    const game = battle_game();
    add_hand(game, 'p1', id);
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    });
    assert.equal(result.success, true, `${id}: ${result.message}`);
    assert.equal(game.players.p1.field_card_slots[0].id, id);
    assert.equal(game.players.p1.treasures[0].id, id);
  }
});

test('Gilt-Bronze Burner serializes one resource choice per active copy', () => {
  const game = battle_game();
  activate_treasure(game, 'p1', 'T020', 'burner-1', 0);
  activate_treasure(game, 'p1', 'T020', 'burner-2', 1);
  game.players.p1.monster_heart_cards = [
    card('T019', 'p1', 'draw-1'),
    card('T019', 'p1', 'draw-2')
  ];

  const result = draw_at_battle_turn_start(game, 'p1');
  assert.equal(result.pending, true);
  assert.equal(game.pending_interaction.continuation.step, 'GILT_BRONZE_BURNER');
  assert.equal(create_player_state_view(game, 'p1').game.pending_interaction.title, 'Gilt-Bronze Burner');
  choose(game, 'mana');
  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p1.name}'s Gilt-Bronze Burner granted 1 Mana.`
  );
  assert.equal(game.pending_interaction.continuation.next_index, 1);
  assert.equal(game.players.p1.stats.current.mana, 6);
  choose(game, 'faith');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.mana, 6);
  assert.equal(game.players.p1.stats.current.faith, 6);
  assert.equal(game.players.p1.hand_cards.length, 2);
});

test('Goddess Slate dynamically adds current Faith per active copy and removes on discard', () => {
  const game = battle_game();
  const first = add_hand(game, 'p1', 'T038', 'slate-1');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p1.stats.dynamic_bonus.power, 5);
  assert.equal(game.players.p1.stats.dynamic_bonus.resolve, 5);
  assert.equal(game.players.p1.stats.current.power, 7);
  assert.equal(game.players.p1.stats.current.resolve, 8);
  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p1.name} played Goddess Slate: +5 Power and +5 Resolve from 5 Faith.`
  );

  activate_treasure(game, 'p1', 'T038', 'slate-2', 1);
  recalculate_dynamic_monster_bonuses(game);
  assert.equal(game.players.p1.stats.dynamic_bonus.power, 10);
  assert.equal(game.players.p1.stats.current.power, 12);

  assert.equal(spend_faith(game.players.p1, 1, game), true);
  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p1.name}'s 2 Goddess Slates grant +8 Power and +8 Resolve from 4 Faith.`
  );
  assert.equal(discard_tech(game, {
    zone: 'FIELD', player_id: 'p1', index: 0
  }).card, first);
  assert.equal(game.players.p1.stats.dynamic_bonus.power, 4);
  assert.equal(game.players.p1.stats.current.power, 6);
  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p1.name}'s Goddess Slate grants +4 Power and +4 Resolve from 4 Faith.`
  );
});

test('Labyrinth Illusion absorbs damage into Mana, discards on exhaustion, and bypasses Wisp', () => {
  const game = battle_game();
  activate_treasure(game, 'p2', 'T040', 'labyrinth', 0);
  game.players.p2.stats.current.mana = 10;
  game.players.p2.stats.current.vitality = 10;
  resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 5, damage_bonuses: [] });
  assert.equal(game.players.p2.stats.current.mana, 5);
  assert.equal(game.players.p2.stats.current.vitality, 10);
  assert.equal(game.players.p2.field_card_slots[0].id, 'T040');

  resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 8, damage_bonuses: [] });
  assert.equal(game.players.p2.stats.current.mana, 0);
  assert.equal(game.players.p2.stats.current.vitality, 7);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p2.treasures.length, 0);
  assert.equal(game.players.p2.reliquary_cards.at(-1).id, 'T040');
  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p2.name}'s Labyrinth Illusion absorbed 5 damage with Mana (5 -> 0 Mana); 3 damage continued to Vitality, and Labyrinth Illusion was discarded.`
  );

  const wisp_game = battle_game();
  wisp_game.players.p2.selected_monster = structuredClone(
    cards.monsters.find(monster => monster.id === 'M018')
  );
  activate_treasure(wisp_game, 'p2', 'T040', 'wisp-labyrinth', 0);
  wisp_game.players.p2.stats.current.mana = 10;
  resolve_damage(wisp_game, 'ATTACK', 'p1', 'p2', {
    amount: 5,
    damage_bonuses: []
  });
  assert.equal(wisp_game.players.p2.stats.current.mana, 15);
  assert.equal(wisp_game.players.p2.stats.current.vitality, 15);
  assert.equal(wisp_game.players.p2.treasures.length, 1);
});

test('Hyper-Speed appears in the damage response window, rolls once, and prevents on success', t => {
  const game = battle_game();
  const hyper_speed = activate_treasure(game, 'p2', 'T043', 'hyper-speed', 0);
  hyper_speed.uses_remaining_this_turn = 1;
  game.players.p2.stats.current.speed = 8;
  game.players.p1.stats.current.speed = 4;
  t.mock.method(Math, 'random', () => 19 / 20);

  const damage = resolve_damage(game, 'ATTACK', 'p1', 'p2', {
    amount: 5,
    damage_bonuses: []
  });
  assert.equal(damage.pending, true);
  const view = create_player_state_view(game, 'p2').game.pending_interaction;
  assert.equal(view.presentation, 'COUNTER_CARDS');
  assert.equal(view.options[0].card.id, 'T043');
  choose(game, `TREASURE:${hyper_speed.instance_id}`);

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.stats.current.vitality, 20);
  assert.equal(hyper_speed.uses_remaining_this_turn, 0);
  assert.equal(game.players.p2.treasures.length, 1);
  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p2.name} used Hyper-Speed: rolled 20 + Speed 8 - Speed 4 = 24; the incoming damage was prevented.`
  );

  resolve_damage(game, 'ATTACK', 'p1', 'p2', {
    amount: 3,
    damage_bonuses: []
  });
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.stats.current.vitality, 17);
});

test('Hyper-Speed failed rolls continue normal damage and turn start resets one use', t => {
  const game = battle_game();
  const hyper_speed = activate_treasure(game, 'p2', 'T043', 'hyper-speed', 0);
  hyper_speed.uses_remaining_this_turn = 1;
  t.mock.method(Math, 'random', () => 0);

  resolve_damage(game, 'SPELL', 'p1', 'p2', {
    amount: 4,
    damage_bonuses: []
  });
  choose(game, `TREASURE:${hyper_speed.instance_id}`);
  assert.equal(game.players.p2.stats.current.vitality, 16);
  assert.equal(hyper_speed.uses_remaining_this_turn, 0);
  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p2.name} used Hyper-Speed: rolled 1 + Speed 4 - Speed 4 = 1; the incoming damage continued resolving.`
  );

  hyper_speed.uses_remaining_this_turn = 0;
  draw_at_battle_turn_start(game, 'p2');
  assert.equal(hyper_speed.uses_remaining_this_turn, 1);
});

test('newly played Hyper-Speed is immediately available and resets at every turn start', () => {
  const game = battle_game();
  add_hand(game, 'p1', 'T043');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  const hyper_speed = game.players.p1.treasures[0];
  assert.equal(hyper_speed.uses_remaining_this_turn, 1);

  hyper_speed.uses_remaining_this_turn = 0;
  game.players.p2.monster_heart_cards = [
    card('T019', 'p2', 'draw-1'),
    card('T019', 'p2', 'draw-2')
  ];
  draw_at_battle_turn_start(game, 'p2');
  assert.equal(hyper_speed.uses_remaining_this_turn, 1);
});

test('preventing Mahoraga damage resumes and finishes the original Spell', t => {
  const game = battle_game();
  game.players.p1.selected_monster = structuredClone(
    cards.monsters.find(monster => monster.id === 'M004')
  );
  game.players.p1.stats.current.mana = 5;
  game.players.p2.stats.current.speed = 8;
  game.players.p1.stats.current.speed = 4;
  const hyper_speed = activate_treasure(game, 'p2', 'T043', 'hyper-speed', 0);
  hyper_speed.uses_remaining_this_turn = 1;
  add_hand(game, 'p1', 'T055');
  t.mock.method(Math, 'random', () => 19 / 20);

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_RESPONSE');
  choose(game, `TREASURE:${hyper_speed.instance_id}`);

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T055');
});

test('Syncretism offers Mana or Faith for a fixed cost and pays the selection', () => {
  const game = battle_game();
  activate_treasure(game, 'p1', 'T050', 'syncretism', 0);
  add_hand(game, 'p1', 'T055');

  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: true
  });
  assert.equal(result.success, true);
  const interaction = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(interaction.title, 'Use:');
  assert.deepEqual(interaction.options.map(option => option.id), ['mana', 'faith']);
  choose(game, 'faith');

  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.mana, 5);
  assert.equal(game.players.p1.stats.current.faith, 1);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T055');
  assert.equal(
    game.combat_log.some(entry => entry.text
      === `Player ${game.players.p1.name} used Syncretism to pay Accumulation's 4 Mana cost with 4 Faith.`),
    true
  );
});

test('Syncretism skips choices when only one resource is affordable', () => {
  const game = battle_game();
  activate_treasure(game, 'p1', 'T050', 'syncretism', 0);
  game.players.p1.stats.current.mana = 1;
  game.players.p1.stats.current.faith = 5;
  add_hand(game, 'p1', 'T055');

  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: true
  });
  assert.equal(result.success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.mana, 1);
  assert.equal(game.players.p1.stats.current.faith, 1);
});

test('Syncretism applies discounted costs and sequential Offerings payments', () => {
  const game = battle_game();
  activate_treasure(game, 'p1', 'T050', 'syncretism', 0);
  game.players.p1.stats.current.mana = 2;
  game.players.p1.stats.current.faith = 3;
  game.players.p1.bonuses.mana.push({
    id: 'discount',
    type: 'cost',
    amount: -1,
    remaining_uses: 1
  });
  add_hand(game, 'p1', 'T055');
  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: true
  });
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.mana, 2);
  assert.equal(game.players.p1.stats.current.faith, 0);

  const offerings_game = battle_game();
  activate_treasure(offerings_game, 'p1', 'T050', 'offerings-syncretism', 0);
  offerings_game.players.p1.stats.current.mana = 1;
  offerings_game.players.p1.stats.current.faith = 1;
  offerings_game.players.p1.monster_heart_cards = [
    card('T019', 'p1', 'draw-1'),
    card('T019', 'p1', 'draw-2')
  ];
  add_hand(offerings_game, 'p1', 'T056');
  handle_battle_action(offerings_game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: true
  });
  choose(offerings_game, ['mana', 'faith']);
  assert.equal(offerings_game.pending_interaction.continuation.type, 'PAYMENT_RESOURCE_CHOICE');
  choose(offerings_game, 'mana');

  assert.equal(offerings_game.pending_interaction, null);
  assert.equal(offerings_game.players.p1.stats.current.mana, 0);
  assert.equal(offerings_game.players.p1.stats.current.faith, 0);
  assert.equal(offerings_game.players.p1.hand_cards.length, 2);
  const syncretism_logs = offerings_game.combat_log.filter(entry => (
    entry.action === 'SYNCRETISM_PAYMENT'
  ));
  assert.equal(syncretism_logs.length, 1);
  assert.match(syncretism_logs[0].text, /Offerings's 1 Mana cost with 1 Mana/);
});

test('Syncretism rejects an unallocatable multi-resource selection without partial payment', () => {
  const game = battle_game();
  activate_treasure(game, 'p1', 'T050', 'syncretism', 0);
  game.players.p1.stats.current.mana = 1;
  game.players.p1.stats.current.faith = 0;
  add_hand(game, 'p1', 'T056');

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: true
  });
  const result = handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: ['mana', 'faith']
  });

  assert.equal(result.error_code, 'INSUFFICIENT_RESOURCE');
  assert.equal(game.players.p1.stats.current.mana, 1);
  assert.equal(game.players.p1.hand_cards.at(-1).id, 'T056');
  assert.equal(game.pending_interaction.continuation.type, 'PAYMENT_CHOICE');
});

test('Syncretism supports variable Mana costs through Faith', () => {
  const game = battle_game();
  activate_treasure(game, 'p1', 'T050', 'syncretism', 0);
  game.players.p1.stats.current.mana = 0;
  game.players.p1.stats.current.faith = 5;
  add_hand(game, 'p1', 'T032');

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: true
  });
  assert.equal(game.pending_interaction.number.resource, 'mana');
  choose(game, 4);

  assert.equal(game.players.p1.stats.current.mana, 0);
  assert.equal(game.players.p1.stats.current.faith, 1);
  assert.equal(game.pending_interaction.continuation.type, 'CARD_EFFECT');
});
