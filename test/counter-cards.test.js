const test = require('node:test');
const assert = require('node:assert/strict');

const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const {
  begin_counter_response_window,
  resolve_spiral_storms,
  resolve_card_effect,
  resolve_damage,
  begin_choice_card,
  resolve_battle_choice
} = require('../phases/battle-phase-helper');

function get_card(id) {
  return card_database.techs.find(card => card.id === id);
}

function place_card(game, player_id, index, id, extra = {}) {
  const card = structuredClone(get_card(id));
  Object.assign(card, {
    instance_id: `${id}_${player_id}_${index}_test`,
    owner_id: player_id,
    is_face_down: true,
    ...extra
  });
  game.players[player_id].field_card_slots[index] = card;
  return card;
}

function create_battle() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  for (const [player_id, monster_index] of [['p1', 0], ['p2', 1]]) {
    const player = game.players[player_id];
    player.selected_monster = structuredClone(
      card_database.monsters[monster_index]
    );
    player.stats.current = structuredClone(player.selected_monster.stats);
    player.stats.battle_base = structuredClone(player.stats.current);
  }
  return game;
}

function queue_d20(t, raw) {
  t.mock.method(Math, 'random', () => (raw - 1 + 0.25) / 20);
}

function card_play_continuation(game, player_id, card, extra = {}) {
  const zone_index = game.players[player_id].field_card_slots.indexOf(card);
  return {
    type: 'RESUME_CARD_PLAY',
    player_id,
    card_id: card.id,
    zone_index,
    source: {
      from_hand: false,
      zone_index,
      destination: 'FIELD'
    },
    from_declaration: card.sub_type,
    payment: null,
    values: {},
    ...extra
  };
}

function open_card_play(game, source_player_id, card, extra = {}) {
  const continuation = card_play_continuation(
    game,
    source_player_id,
    card,
    extra
  );
  assert.equal(
    begin_counter_response_window(
      game,
      source_player_id,
      'CARD_PLAY',
      continuation
    ),
    true
  );
  return game.pending_interaction;
}

function open_damage(game, source_player_id, target_id, amount, source_card) {
  const result = resolve_damage(
    game,
    'SPELL',
    source_player_id,
    target_id,
    {
      amount,
      defer_battle_end: true,
      damage_bonuses: []
    },
    source_card
  );
  assert.equal(result.pending, true);
  return game.pending_interaction;
}

function counter_option(interaction, card_id) {
  return interaction.options.find(option => option.card_id === card_id);
}

function resolve_option(game, player_id, option_id) {
  return resolve_battle_choice(game, player_id, option_id);
}

function open_ocular_beam(game) {
  const ocular_beam = place_card(
    game,
    'p1',
    0,
    'T029',
    { is_face_down: false }
  );
  const effect_result = resolve_card_effect(game, 'p1', ocular_beam);
  effect_result.payment = null;
  assert.equal(effect_result.damage.pending, true);
  game.pending_interaction.continuation.played_effect = {
    player_id: 'p1',
    zone_index: 0,
    effect_result
  };
  return { ocular_beam, effect_result };
}

test('Ocular Beam redirected by Nazaar damages only the caster', () => {
  const game = create_battle();
  game.players.p1.stats.current.mana = 2;
  game.players.p2.stats.current.mana = 7;
  place_card(game, 'p2', 0, 'T012');
  const p1_vitality_before = game.players.p1.stats.current.vitality;
  const p2_vitality_before = game.players.p2.stats.current.vitality;
  const { ocular_beam } = open_ocular_beam(game);

  const option = counter_option(game.pending_interaction, 'T012');
  assert.equal(option.damage_amount, 5);
  assert.equal(option.source_card_name, 'Ocular Beam');
  const result = resolve_option(game, 'p2', option.id);

  assert.equal(result.damage, 5);
  assert.equal(
    game.players.p1.stats.current.vitality,
    p1_vitality_before - 5
  );
  assert.equal(
    game.players.p2.stats.current.vitality,
    p2_vitality_before
  );
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(
    game.players.p1.reliquary_cards.filter(
      card => card.instance_id === ocular_beam.instance_id
    ).length,
    1
  );
  assert.equal(game.players.p2.field_card_slots[0], null);
});

test('Passing Ocular Beam damage damages only the original defender', () => {
  const game = create_battle();
  game.players.p1.stats.current.mana = 6;
  game.players.p2.stats.current.mana = 1;
  place_card(game, 'p2', 0, 'T012');
  const p1_vitality_before = game.players.p1.stats.current.vitality;
  const p2_vitality_before = game.players.p2.stats.current.vitality;
  open_ocular_beam(game);

  const result = resolve_option(game, 'p2', 'PASS');

  assert.equal(result.damage, 5);
  assert.equal(
    game.players.p1.stats.current.vitality,
    p1_vitality_before
  );
  assert.equal(
    game.players.p2.stats.current.vitality,
    p2_vitality_before - 5
  );
});

test('Ocular Beam with no Mana gap does not open a Nazaar response', () => {
  const game = create_battle();
  game.players.p1.stats.current.mana = 4;
  game.players.p2.stats.current.mana = 4;
  const ocular_beam = place_card(
    game,
    'p1',
    0,
    'T029',
    { is_face_down: false }
  );
  place_card(game, 'p2', 0, 'T012');
  const p1_vitality_before = game.players.p1.stats.current.vitality;
  const p2_vitality_before = game.players.p2.stats.current.vitality;

  const result = resolve_card_effect(game, 'p1', ocular_beam);

  assert.equal(result.damage, 0);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.vitality, p1_vitality_before);
  assert.equal(game.players.p2.stats.current.vitality, p2_vitality_before);
  assert.notEqual(game.players.p2.field_card_slots[0], null);
});

test('CARD_PLAY and DAMAGE counters identify the triggering source', () => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T010');
  const card_play = open_card_play(game, 'p1', slash);
  const card_play_option = counter_option(card_play, 'T010');
  assert.equal(card_play_option.source_card_id, 'T002');
  assert.equal(card_play_option.source_card_name, 'Slash');
  assert.equal(
    game.pending_interaction.options[0].source_card_name,
    'Slash'
  );

  game.pending_interaction = null;
  place_card(game, 'p2', 1, 'T012');
  const mana_bolt = get_card('T027');
  const damage = open_damage(game, 'p1', 'p2', 3, mana_bolt);
  const damage_option = counter_option(damage, 'T012');
  assert.equal(damage_option.source_card_id, 'T027');
  assert.equal(damage_option.source_card_name, 'Mana Bolt');
  assert.equal(damage_option.damage_amount, 3);
});

test('Pass clears the response and applies damage once', () => {
  const game = create_battle();
  const source_card = get_card('T026');
  place_card(game, 'p2', 0, 'T012');
  open_damage(game, 'p1', 'p2', 4, source_card);
  const vitality_before = game.players.p2.stats.current.vitality;

  const result = resolve_option(game, 'p2', 'PASS');

  assert.equal(result.success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.stats.current.vitality, vitality_before - 4);
});

test('Psychic Damage Vitality loss does not trigger counters or Mushroomin', t => {
  const game = create_battle();
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M017')
  );
  game.players.p2.ability_counters.mushroomin_toxic_spores_uses = 1;
  const counters = ['T001', 'T012', 'T041'].map((id, index) => (
    place_card(game, 'p2', index, id)
  ));
  const psychic_damage = place_card(
    game,
    'p1',
    0,
    'T028',
    { is_face_down: false }
  );
  const vitality_before = game.players.p2.stats.current.vitality;
  t.mock.method(Math, 'random', () => {
    throw new Error('Vitality loss must not roll Mushroomin Toxic Spores.');
  });

  const result = begin_choice_card(
    game,
    'p1',
    psychic_damage,
    { from_hand: false, zone_index: 0 },
    null,
    {}
  );

  assert.equal(result.success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.stats.current.vitality, vitality_before - 2);
  assert.equal(game.players.p2.ability_counters.mushroomin_toxic_spores_uses, 1);
  counters.forEach(counter => {
    assert.ok(game.players.p2.field_card_slots.some(card => card === counter));
  });
});

test('Pure Field prevents Attack damage and is consumed into the Reliquary', () => {
  const game = create_battle();
  const slash = get_card('T002');
  const pure_field = place_card(game, 'p2', 0, 'T001');
  const pending_result = resolve_damage(
    game,
    'ATTACK',
    'p1',
    'p2',
    {
      amount: 5,
      defender_id: 'p2',
      after_damage: [],
      effect_changes: [],
      damage_bonuses: []
    },
    slash
  );
  assert.equal(pending_result.pending, true);
  const before = game.players.p2.stats.current.vitality;

  const result = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(result.damage, 0);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.stats.current.vitality, before);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p2.reliquary_cards.at(-1).instance_id, pure_field.instance_id);
});

test('Nazaar redirects Spell damage and retains the triggering source identity', () => {
  const game = create_battle();
  const mana_bolt = get_card('T027');
  place_card(game, 'p2', 0, 'T012');
  open_damage(game, 'p1', 'p2', 3, mana_bolt);
  const p1_before = game.players.p1.stats.current.vitality;
  const p2_before = game.players.p2.stats.current.vitality;

  const result = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(result.damage, 3);
  assert.equal(game.players.p1.stats.current.vitality, p1_before - 3);
  assert.equal(game.players.p2.stats.current.vitality, p2_before);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p2.name}'s Nazaar reflected 3 Spell damage from Mana Bolt to Player ${game.players.p1.name}.`
  );
});

test('Pure Field can counter Nazaar reflected damage', () => {
  const game = create_battle();
  place_card(game, 'p2', 0, 'T012');
  const pure_field = place_card(game, 'p1', 0, 'T001');
  open_damage(game, 'p1', 'p2', 3, get_card('T027'));
  const p1_before = game.players.p1.stats.current.vitality;
  const p2_before = game.players.p2.stats.current.vitality;

  const reflected = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(reflected.pending, true);
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.ok(counter_option(game.pending_interaction, 'T001'));

  const prevented = resolve_option(game, 'p1', 'COUNTER:0');

  assert.equal(prevented.damage, 0);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.vitality, p1_before);
  assert.equal(game.players.p2.stats.current.vitality, p2_before);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(
    game.players.p1.reliquary_cards.at(-1).instance_id,
    pure_field.instance_id
  );
});

test('Nazaar can counter Nazaar reflected damage', () => {
  const game = create_battle();
  place_card(game, 'p2', 0, 'T012');
  place_card(game, 'p1', 0, 'T012');
  open_damage(game, 'p1', 'p2', 3, get_card('T027'));
  const p1_before = game.players.p1.stats.current.vitality;
  const p2_before = game.players.p2.stats.current.vitality;

  const first_reflection = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(first_reflection.pending, true);
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.ok(counter_option(game.pending_interaction, 'T012'));

  const second_reflection = resolve_option(game, 'p1', 'COUNTER:0');

  assert.equal(second_reflection.damage, 3);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.vitality, p1_before);
  assert.equal(game.players.p2.stats.current.vitality, p2_before - 3);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p2.field_card_slots[0], null);
});

test('Nazaar log identifies the reflected Bait Trap damage', () => {
  const game = create_battle();
  const bait_trap = get_card('T011');
  place_card(game, 'p2', 0, 'T012');
  open_damage(game, 'p1', 'p2', 7, bait_trap);

  resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(
    game.combat_log.at(-1).text,
    `Player ${game.players.p2.name}'s Nazaar reflected 7 Spell damage from Bait Trap to Player ${game.players.p1.name}.`
  );
});

test('Nazaar is not offered for Attack damage', () => {
  const game = create_battle();
  place_card(game, 'p2', 0, 'T012');
  const result = resolve_damage(
    game,
    'ATTACK',
    'p1',
    'p2',
    {
      amount: 3,
      defender_id: 'p2',
      after_damage: [],
      effect_changes: [],
      damage_bonuses: []
    },
    get_card('T002')
  );
  assert.equal(result.pending, true);
  assert.equal(counter_option(game.pending_interaction, 'T012'), undefined);
  assert.deepEqual(
    game.pending_interaction.options.map(option => option.id),
    ['PASS']
  );
  const passed = resolve_option(game, 'p2', 'PASS');
  assert.equal(passed.success, true);
  assert.equal(game.pending_interaction, null);
});

test('an unrelated face-down card opens a pass-only bluff window', () => {
  const game = create_battle();
  place_card(game, 'p2', 0, 'T020');
  const vitality_before = game.players.p2.stats.current.vitality;

  const result = resolve_damage(
    game,
    'ATTACK',
    'p1',
    'p2',
    {
      amount: 3,
      defender_id: 'p2',
      after_damage: [],
      effect_changes: [],
      damage_bonuses: []
    },
    get_card('T002')
  );

  assert.equal(result.pending, true);
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['PASS']);
  const passed = resolve_option(game, 'p2', 'PASS');
  assert.equal(passed.success, true);
  assert.equal(game.players.p2.stats.current.vitality, vitality_before - 3);
});

test('Bomb Trap zero damage consumes itself and resumes the Attack', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T010');
  game.players.p1.stats.current.resolve = 10;
  open_card_play(game, 'p1', slash);
  queue_d20(t, 5);

  const result = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(result.counter_continuation.type, 'RESUME_CARD_PLAY');
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p1.field_card_slots[0].id, 'T002');
});

test('Bomb Trap positive damage uses Bomb Trap as the source and cancels the Attack', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T010');
  game.players.p1.stats.current.resolve = 1;
  open_card_play(game, 'p1', slash);
  queue_d20(t, 6);

  const result = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(result.damage, 5);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T002');
  assert.equal(game.combat_log.some(entry => entry.result?.counter_id === 'T010'), true);
});

test('Bomb Trap damage can be reflected by Nazaar', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T010');
  place_card(game, 'p1', 1, 'T012');
  game.players.p1.stats.current.resolve = 1;
  const p1_before = game.players.p1.stats.current.vitality;
  const p2_before = game.players.p2.stats.current.vitality;
  open_card_play(game, 'p1', slash);
  queue_d20(t, 6);

  const bomb_damage = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(bomb_damage.success, true);
  assert.ok(game.pending_interaction);
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.ok(counter_option(game.pending_interaction, 'T012'));

  const reflected_damage = resolve_option(game, 'p1', 'COUNTER:1');

  assert.equal(reflected_damage.damage, 5);
  assert.equal(game.players.p1.stats.current.vitality, p1_before);
  assert.equal(game.players.p2.stats.current.vitality, p2_before - 5);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.field_card_slots[1], null);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.pending_interaction, null);
});

test('Bomb Trap damage can be prevented by Pure Field', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T010');
  place_card(game, 'p1', 1, 'T001');
  game.players.p1.stats.current.resolve = 1;
  const p1_before = game.players.p1.stats.current.vitality;
  const p2_before = game.players.p2.stats.current.vitality;
  open_card_play(game, 'p1', slash);
  queue_d20(t, 6);

  const bomb_damage = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(bomb_damage.success, true);
  assert.ok(game.pending_interaction);
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.ok(counter_option(game.pending_interaction, 'T001'));

  const prevented_damage = resolve_option(game, 'p1', 'COUNTER:1');

  assert.equal(prevented_damage.damage, 0);
  assert.equal(game.players.p1.stats.current.vitality, p1_before);
  assert.equal(game.players.p2.stats.current.vitality, p2_before);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.field_card_slots[1], null);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.pending_interaction, null);
});

test('Bomb Trap damage can pass through consecutive Nazaars', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T010');
  place_card(game, 'p1', 1, 'T012');
  place_card(game, 'p2', 1, 'T012');
  game.players.p1.stats.current.resolve = 1;
  const p1_before = game.players.p1.stats.current.vitality;
  const p2_before = game.players.p2.stats.current.vitality;
  open_card_play(game, 'p1', slash);
  queue_d20(t, 6);

  const bomb_damage = resolve_option(game, 'p2', 'COUNTER:0');
  assert.equal(bomb_damage.success, true);
  assert.ok(game.pending_interaction);
  assert.equal(game.pending_interaction.player_id, 'p1');

  const first_reflection = resolve_option(game, 'p1', 'COUNTER:1');
  assert.equal(first_reflection.pending, true);
  assert.equal(game.pending_interaction.player_id, 'p2');

  const second_reflection = resolve_option(game, 'p2', 'COUNTER:1');

  assert.equal(second_reflection.damage, 5);
  assert.equal(game.players.p1.stats.current.vitality, p1_before - 5);
  assert.equal(game.players.p2.stats.current.vitality, p2_before);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.field_card_slots[1], null);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p2.field_card_slots[1], null);
  assert.equal(game.pending_interaction, null);
});

test('Nazaar reflected Bomb Trap damage can be prevented by Pure Field', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T010');
  place_card(game, 'p1', 1, 'T012');
  place_card(game, 'p2', 1, 'T001');
  game.players.p1.stats.current.resolve = 1;
  const p1_before = game.players.p1.stats.current.vitality;
  const p2_before = game.players.p2.stats.current.vitality;
  open_card_play(game, 'p1', slash);
  queue_d20(t, 6);

  const bomb_damage = resolve_option(game, 'p2', 'COUNTER:0');
  assert.equal(bomb_damage.success, true);
  assert.ok(game.pending_interaction);
  assert.equal(game.pending_interaction.player_id, 'p1');

  const reflected_damage = resolve_option(game, 'p1', 'COUNTER:1');
  assert.equal(reflected_damage.pending, true);
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.ok(counter_option(game.pending_interaction, 'T001'));

  const prevented_damage = resolve_option(game, 'p2', 'COUNTER:1');

  assert.equal(prevented_damage.damage, 0);
  assert.equal(game.players.p1.stats.current.vitality, p1_before);
  assert.equal(game.players.p2.stats.current.vitality, p2_before);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.field_card_slots[1], null);
  assert.equal(game.players.p2.field_card_slots[0], null);
  assert.equal(game.players.p2.field_card_slots[1], null);
  assert.equal(game.pending_interaction, null);
});

test('Bomb Trap d20 outcome matches its independent formula across 10 rolls', t => {
  for (let raw = 1; raw <= 10; raw += 1) {
    const game = create_battle();
    const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
    place_card(game, 'p2', 0, 'T010');
    game.players.p1.stats.current.resolve = 4;
    open_card_play(game, 'p1', slash);
    queue_d20(t, raw);
    const expected = Math.max(0, raw - 4);

    const result = resolve_option(game, 'p2', 'COUNTER:0');

    if (expected === 0) {
      assert.equal(result.counter_continuation.type, 'RESUME_CARD_PLAY');
    } else {
      assert.equal(result.damage, expected);
    }
    t.mock.reset();
  }
});

test('Bomb Trap damage can be followed by Adrenaline and still cancel the Attack', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T010');
  place_card(game, 'p1', 1, 'T041');
  game.players.p1.stats.current.resolve = 1;
  open_card_play(game, 'p1', slash);
  queue_d20(t, 6);

  const bomb_result = resolve_option(game, 'p2', 'COUNTER:0');
  assert.equal(bomb_result.success, true);
  assert.equal(game.pending_interaction.player_id, 'p1');

  const adrenaline_result = resolve_option(game, 'p1', 'COUNTER:1');
  assert.equal(adrenaline_result.pending, true);
  assert.equal(
    game.pending_interaction.continuation.final_context.counter_followups.at(-1).type,
    'BOMB_TRAP_CANCEL'
  );

  const resolve_before = game.players.p1.stats.current.resolve;
  const completed = resolve_option(game, 'p1', 'resolve');

  assert.equal(completed.damage, 5);
  assert.equal(game.players.p1.stats.current.resolve, resolve_before + 5);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).instance_id, slash.instance_id);
  assert.equal(game.pending_interaction, null);
});

test('Counter Attack damage can be followed by Adrenaline and resume the original Attack', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T053');
  place_card(game, 'p1', 1, 'T041');
  const counter_attack = structuredClone(get_card('T002'));
  Object.assign(counter_attack, {
    instance_id: 'adrenaline_counter_attack',
    owner_id: 'p2'
  });
  game.players.p2.monster_heart_cards.push(counter_attack);
  game.players.p2.stats.current.power = 10;
  open_card_play(game, 'p1', slash);

  const counter_result = resolve_option(game, 'p2', 'COUNTER:0');
  assert.equal(counter_result.pending, true);
  queue_d20(t, 20);
  const attack_result = resolve_option(game, 'p2', 'HEART:0');
  assert.equal(attack_result.success, true);
  assert.equal(game.pending_interaction.player_id, 'p1');

  const adrenaline_result = resolve_option(game, 'p1', 'COUNTER:1');
  assert.equal(adrenaline_result.pending, true);
  const resolve_before = game.players.p1.stats.current.resolve;
  const completed = resolve_option(game, 'p1', 'resolve');

  assert.equal(completed.damage, 10);
  assert.equal(game.players.p1.stats.current.resolve, resolve_before + 10);
  assert.equal(completed.counter_continuation.type, 'RESUME_CARD_PLAY');
  assert.equal(game.players.p1.field_card_slots[0].instance_id, slash.instance_id);
  assert.equal(game.pending_interaction, null);
});

test('Nazaar damage can be followed by Adrenaline and finish the original Spell', () => {
  const game = create_battle();
  const mana_bolt = place_card(
    game,
    'p1',
    0,
    'T027',
    { is_face_down: false }
  );
  place_card(game, 'p1', 1, 'T041');
  place_card(game, 'p2', 0, 'T012');
  const initial_damage = open_damage(game, 'p1', 'p2', 3, mana_bolt);
  initial_damage.continuation.played_effect = {
    player_id: 'p1',
    zone_index: 0,
    effect_result: {
      type: 'DAMAGE',
      target_id: 'p2',
      dice_rolls: [],
      damage_bonuses: [],
      payment: null
    }
  };

  const reflected = resolve_option(game, 'p2', 'COUNTER:0');
  assert.equal(reflected.pending, true);
  assert.equal(game.pending_interaction.player_id, 'p1');

  const adrenaline_result = resolve_option(game, 'p1', 'COUNTER:1');
  assert.equal(adrenaline_result.pending, true);
  const mana_before = game.players.p1.stats.current.mana;
  const completed = resolve_option(game, 'p1', 'mana');

  assert.equal(completed.damage, 3);
  assert.equal(game.players.p1.stats.current.mana, mana_before + 3);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(
    game.players.p1.reliquary_cards.at(-1).instance_id,
    mana_bolt.instance_id
  );
  assert.equal(game.pending_interaction, null);
});

test('Abjuration Field pays the matched Spell cost and negates the Spell', () => {
  const game = create_battle();
  const spell = place_card(game, 'p1', 0, 'T027', { is_face_down: false });
  place_card(game, 'p2', 0, 'T054');
  game.players.p2.stats.current.mana = 3;
  open_card_play(game, 'p1', spell, {
    payment: { resource: 'mana', amount: 3 }
  });

  const result = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(result.negated, true);
  assert.equal(game.players.p2.stats.current.mana, 0);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.flags.spell_play_blocked_turn, 2);
});

test('Adrenaline applies damage first, then gains the resolved damage in a chosen stat', () => {
  const game = create_battle();
  place_card(game, 'p2', 0, 'T041');
  open_damage(game, 'p1', 'p2', 4, get_card('T026'));

  const followup = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(followup.pending, true);
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_FOLLOWUP');
  const vitality_after_damage = game.players.p2.stats.current.vitality;
  const resolve_before = game.players.p2.stats.current.resolve;

  const result = resolve_option(game, 'p2', 'resolve');

  assert.equal(result.success, true);
  assert.equal(game.players.p2.stats.current.vitality, vitality_after_damage);
  assert.equal(game.players.p2.stats.current.resolve, resolve_before + 4);
});

test('Counter Attack consumes the counter and moves the selected Heart Attack to Reliquary', t => {
  const game = create_battle();
  const slash = place_card(game, 'p1', 0, 'T002', { is_face_down: false });
  place_card(game, 'p2', 0, 'T053');
  const counter_attack = structuredClone(get_card('T002'));
  counter_attack.owner_id = 'p2';
  counter_attack.instance_id = 'counter_attack_test';
  game.players.p2.monster_heart_cards.push(counter_attack);
  open_card_play(game, 'p1', slash);

  const choice = resolve_option(game, 'p2', 'COUNTER:0');

  assert.equal(choice.pending, true);
  assert.equal(game.pending_interaction.continuation.step, 'COUNTER_ATTACK_SEARCH');
  queue_d20(t, 20);
  const result = resolve_option(game, 'p2', 'HEART:0');
  assert.equal(result.success, true);
  assert.equal(game.players.p2.monster_heart_cards.length, 0);
  assert.equal(game.players.p2.reliquary_cards.some(card => card.instance_id === counter_attack.instance_id), true);
  assert.equal(game.players.p2.field_card_slots[0], null);
});

test('Hyper-Speed uses exactly one charge and matches 10 d20 prevention outcomes', t => {
  for (let raw = 1; raw <= 10; raw += 1) {
    const game = create_battle();
    game.players.p2.stats.current.speed = 5;
    game.players.p1.stats.current.speed = 0;
    const hyper_speed = structuredClone(get_card('T043'));
    Object.assign(hyper_speed, {
      instance_id: `hyper_${raw}`,
      owner_id: 'p2',
      uses_remaining_this_turn: 1
    });
    game.players.p2.treasures.push(hyper_speed);
    open_damage(game, 'p1', 'p2', 3, get_card('T026'));
    queue_d20(t, raw);
    const before = game.players.p2.stats.current.vitality;

    const result = resolve_option(game, 'p2', `TREASURE:${hyper_speed.instance_id}`);
    const prevented = raw + 5 >= 20;

    assert.equal(hyper_speed.uses_remaining_this_turn, 0);
    assert.equal(game.players.p2.stats.current.vitality, before - (prevented ? 0 : 3));
    assert.equal(result.damage, prevented ? 0 : 3);
    t.mock.reset();
  }
});

test('Spiral Storm damage opens Adrenaline before completing the turn', () => {
  const game = create_battle();
  game.active_player_id = 'p2';
  const storm = structuredClone(get_card('T036'));
  Object.assign(storm, {
    instance_id: 'spiral_storm_test',
    owner_id: 'p1',
    controller_id: 'p1'
  });
  const treasure = structuredClone(get_card('T038'));
  Object.assign(treasure, {
    instance_id: 'goddess_slate_test',
    owner_id: 'p1'
  });
  game.players.p1.treasures.push(treasure);
  place_card(game, 'p2', 0, 'T041');
  const resolve_before = game.players.p2.stats.current.resolve;
  const vitality_before = game.players.p2.stats.current.vitality;

  const damage_window = resolve_spiral_storms(game, 'p2', [storm]);

  assert.equal(damage_window.pending, true);
  const counter_result = resolve_option(game, 'p2', 'COUNTER:0');
  assert.equal(counter_result.pending, true);
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_FOLLOWUP');
  assert.equal(game.pending_interaction.continuation.step, 'ADRENALINE_STAT');
  assert.equal(game.players.p2.stats.current.vitality, vitality_before - 1);

  const completed = resolve_option(game, 'p2', 'resolve');

  assert.equal(completed.success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.stats.current.resolve, resolve_before + 1);
});

test('Mushroomin interaction resumes Adrenaline afterward', t => {
  const game = create_battle();
  game.current_battle_turn_number = 2;
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(card => card.id === 'M017')
  );
  game.players.p2.stats.current = structuredClone(
    game.players.p2.selected_monster.stats
  );
  game.players.p2.ability_counters.mushroomin_toxic_spores_uses = 1;
  place_card(game, 'p2', 0, 'T041');
  place_card(game, 'p1', 0, 'T020', { is_face_down: true });
  t.mock.method(Math, 'random', () => 0.30);

  const result = resolve_damage(
    game,
    'SPELL',
    'p1',
    'p2',
    {
      amount: 2,
      damage_bonuses: []
    },
    get_card('T026')
  );
  assert.equal(result.pending, true);

  const counter_result = resolve_option(game, 'p2', 'COUNTER:0');
  assert.equal(counter_result.success, true);
  assert.equal(game.pending_interaction.continuation.type, 'CARD_EFFECT');
  assert.equal(game.pending_interaction.continuation.counter_followups.at(-1).type, 'ADRENALINE');

  const mushroom_result = resolve_option(game, 'p2', 'SKIP');
  assert.equal(mushroom_result.success, true);
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_FOLLOWUP');
  assert.equal(game.pending_interaction.continuation.step, 'ADRENALINE_STAT');

  const resolve_before = game.players.p2.stats.current.resolve;
  const final_result = resolve_option(game, 'p2', 'resolve');
  assert.equal(final_result.success, true);
  assert.equal(game.players.p2.stats.current.resolve, resolve_before + 2);
  assert.equal(game.pending_interaction, null);
});

test('Salamander Level Ups resume and finish the played Spell once', () => {
  const game = create_battle();
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(card => card.id === 'M013')
  );
  game.players.p2.stats.current = structuredClone(
    game.players.p2.selected_monster.stats
  );
  const source_card = place_card(
    game,
    'p1',
    0,
    'T026',
    { is_face_down: false }
  );
  const effect_result = {
    type: 'DAMAGE',
    target_id: 'p2',
    dice_rolls: [],
    damage_bonuses: [],
    payment: null
  };
  const result = resolve_damage(
    game,
    'SPELL',
    'p1',
    'p2',
    {
      amount: 2,
      damage_bonuses: []
    },
    source_card
  );
  assert.equal(result.pending, true);
  game.pending_interaction.continuation.played_effect = {
    player_id: 'p1',
    zone_index: 0,
    effect_result
  };
  assert.equal(
    game.pending_interaction.continuation.type,
    'MONSTER_STAT_CHOICE'
  );

  resolve_option(game, 'p2', 'power');
  assert.equal(
    game.pending_interaction.continuation.type,
    'MONSTER_STAT_CHOICE'
  );
  const final_result = resolve_option(game, 'p2', 'resolve');

  assert.equal(final_result.success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(
    game.players.p1.reliquary_cards.filter(
      card => card.instance_id === source_card.instance_id
    ).length,
    1
  );
});

test('Mushroomin retaliation plus Ichor finishes the original Spell once', t => {
  const game = create_battle();
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(card => card.id === 'M017')
  );
  game.players.p2.stats.current = structuredClone(
    game.players.p2.selected_monster.stats
  );
  game.players.p2.ability_counters.mushroomin_toxic_spores_uses = 1;
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.inventory_items.push({
    id: 'I013',
    name: 'Ichor',
    effect_type: 'PASSIVE_TRIGGER',
    params: { trigger: 'zero_vitality', action: 'revive_half' }
  });
  const source_card = place_card(
    game,
    'p1',
    0,
    'T026',
    { is_face_down: false }
  );
  t.mock.method(Math, 'random', () => 0.1);

  const result = resolve_damage(
    game,
    'SPELL',
    'p1',
    'p2',
    {
      amount: 2,
      damage_bonuses: []
    },
    source_card
  );
  assert.equal(result.pending, true);
  assert.equal(game.pending_interaction.continuation.type, 'ICHOR');
  game.pending_interaction.continuation.played_effect = {
    player_id: 'p1',
    zone_index: 0,
    effect_result: {
      type: 'DAMAGE',
      target_id: 'p2',
      dice_rolls: [],
      damage_bonuses: [],
      payment: null
    }
  };

  const resolved = resolve_option(game, 'p1', 'YES');

  assert.equal(resolved.success, true);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(
    game.players.p1.reliquary_cards.filter(
      card => card.instance_id === source_card.instance_id
    ).length,
    1
  );
});

test('discarding Crystal Terrarium clears its represented Alignment', () => {
  const game = create_battle();
  const terrarium = place_card(
    game,
    'p1',
    0,
    'T034',
    {
      is_face_down: false,
      chosen_alignment: 'WATER'
    }
  );
  game.players.p1.treasures.push(terrarium);

  const result = require('../decks').discard_tech(game, {
    zone: 'FIELD',
    player_id: 'p1',
    index: 0
  });

  assert.equal(result.success, true);
  assert.equal(Object.hasOwn(terrarium, 'chosen_alignment'), false);
  assert.equal(game.players.p1.treasures.length, 0);
  assert.equal(
    game.players.p1.reliquary_cards.at(-1).instance_id,
    terrarium.instance_id
  );
});
