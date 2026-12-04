const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const {
  handle_battle_action, resolve_damage, shuffle_alignment, draw_at_battle_turn_start
} = require('../phases/battle-phase');
const { get_battle_turn_draw_count } = require('../phases/battle-phase-helper');
const { create_player_state_view } = require('../state-view');
const GAME_RULES = require('../constants');

function battle_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p1';
  for (const player of Object.values(game.players)) {
    player.selected_monster = structuredClone(cards.monsters[0]);
    player.stats.current.vitality = 40;
    player.stats.current.maximum_vitality = 40;
  }
  game.players.p1.stats.current.vitality = 20;
  game.players.p1.stats.current.mana = 7;
  game.players.p2.stats.current.mana = 1;
  return game;
}

function add_card(game, id) {
  const card = structuredClone(cards.techs.find(candidate => candidate.id === id));
  game.players.p1.hand_cards.push({ ...card, owner_id: 'p1', instance_id: id });
}

function choice_target(id, owner_id = 'p2') {
  return {
    ...structuredClone(cards.techs.find(candidate => candidate.id === id)),
    owner_id, instance_id: `target-${id}`, is_face_down: true
  };
}

function pass_counter_responses(game) {
  while (game.pending_interaction?.continuation?.type === 'COUNTER_RESPONSE') {
    const player_id = game.pending_interaction.player_id;
    const result = handle_battle_action(
      game,
      player_id,
      'RESOLVE_INTERACTION',
      { choice: 'PASS' }
    );
    assert.equal(result.success, true, result.message);
  }
  return game;
}

function choose(game, choice) {
  const restored = pass_counter_responses(JSON.parse(JSON.stringify(game)));
  const result = handle_battle_action(restored, 'p1', 'RESOLVE_INTERACTION', { choice });
  assert.equal(result.success, true, `${choice}: ${result.message}`);
  return pass_counter_responses(restored);
}

test('eight choice cards resolve from Hand and set Field slots across serialized choices', t => {
  const scenarios = [
    { id: 'T013', choices: ['FIELD:p2:0'], cost: 0 },
    { id: 'T014', choices: ['faith'], cost: 0 },
    { id: 'T021', choices: [['MONSTER', 'TERRAFORM'], 'ABODE:0', 'WATER', 'SUN'], cost: 1 },
    { id: 'T024', choices: ['ABODE:0', 'HEART:0'], cost: 0 },
    { id: 'T025', choices: ['power'], cost: 0 },
    { id: 'T027', choices: ['FIELD:p2:0'], cost: 3 },
    { id: 'T039', choices: [['draw', 'damage']], cost: 1 },
    { id: 'T051', choices: ['ABODE:0', 'DONE'], cost: 0 }
  ];
  for (const { id, choices, cost } of scenarios) {
    for (const from_hand of [true, false]) {
      let game = battle_game();
      game.players.p1.stats.current.faith = 3;
      game.players.p2.field_card_slots[0] = choice_target('T002');
      game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'));
      game.center_abode_slots[0] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
      game.abode_deck = ['WATER', 'FIRE', 'SUN', 'MOON', 'METAL', 'FOREST'];
      add_card(game, id);
      if (!from_hand) {
        assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
          cardIndex: 0, zoneIndex: 1, faceUp: false
        }).success, true, id);
        game.current_battle_turn_number = 4;
      }
      const random = t.mock.method(Math, 'random', () => 0.5);
      const result = from_hand
        ? handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 1, faceUp: true })
        : handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 1 });
      assert.equal(result.success, true, `${id}: ${result.message}`);
      pass_counter_responses(game);
      assert.equal(game.players.p1.stats.current.mana, 7 - cost, id);
      assert.equal(game.players.p1.field_card_slots[1].id, id);
      assert.equal(game.players.p1.reliquary_cards.length, 0);
      assert.equal(game.pending_interaction.type, 'BATTLE_CHOICE');
      for (const choice of choices) game = choose(game, choice);
      random.mock.restore();
      assert.equal(game.pending_interaction, null, id);
      assert.equal(game.players.p1.field_card_slots[1], null, id);
      assert.equal(game.players.p1.reliquary_cards.at(-1).id, id, id);
      assert.equal(game.players.p1.stats.current.mana, 7 - cost, id);
      assert.match(game.combat_log.at(-1).text, new RegExp(`played ${cards.techs.find(card => card.id === id).name}`));
      if (id === 'T013' || id === 'T027') {
        assert.equal(game.players.p2.field_card_slots[0], null);
        assert.equal(game.players.p2.reliquary_cards[0].id, 'T002');
        assert.doesNotMatch(game.combat_log.at(-1).text, /Impact/);
      }
      if (id === 'T014') assert.equal(game.players.p1.stats.current.faith, 4);
      if (id === 'T021') {
        assert.equal(game.center_abode_slots[0].base_alignment, 'WATER');
        assert.equal(game.players.p1.selected_monster.alignment, 'SUN');
      }
      if (id === 'T024') assert.equal(game.players.p1.hand_cards[0].id, 'T003');
      if (id === 'T025') assert.equal(game.players.p1.stats.current.power, 1);
      if (id === 'T027') assert.equal(game.players.p2.stats.current.vitality, 36);
      if (id === 'T039') {
        assert.equal(game.players.p1.hand_cards[0].id, 'T003');
        assert.equal(game.players.p2.stats.current.vitality, 38);
      }
      if (id === 'T051') assert.equal(game.players.p1.stats.current.faith, 2);
    }
  }
});

test('Dispel and Mana Bolt cannot play without another target or target themselves', () => {
  for (const id of ['T013', 'T027']) {
    for (const from_hand of [true, false]) {
      const game = battle_game();
      add_card(game, id);
      if (!from_hand) {
        assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
          cardIndex: 0, zoneIndex: 0, faceUp: false
        }).success, true);
        pass_counter_responses(game);
        game.current_battle_turn_number = 4;
        assert.deepEqual(create_player_state_view(game, 'p1').game.activatableFieldSlots, []);
      } else {
        assert.equal(create_player_state_view(game, 'p1').game.battleCardOptions[0].canPlay, false);
      }
      const before = structuredClone(game);
      const result = from_hand
        ? handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 0, faceUp: true })
        : handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 0 });
      assert.equal(result.error_code, 'NO_DISCARD_TARGET', id);
      assert.deepEqual(game, before, id);
    }
  }
});

test('choice targets preserve privacy and reject invalid players and selections without mutation', () => {
  const game = battle_game();
  game.players.p2.field_card_slots[0] = choice_target('T002');
  add_card(game, 'T013');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  const own_view = create_player_state_view(game, 'p1').game.pending_interaction;
  const opponent_view = create_player_state_view(game, 'p2').game.pending_interaction;
  assert.equal(own_view.presentation, 'BOARD_TARGETS');
  assert.equal(opponent_view.presentation, 'BOARD_TARGETS');
  assert.match(own_view.options[0].label, /face-down card/);
  assert.doesNotMatch(JSON.stringify(own_view), /Impact/);
  assert.equal(opponent_view.options, undefined);
  assert.equal(own_view.options.some(option => option.id === 'FIELD:p1:0'), false);
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'FIELD:p2:0' }).error_code, 'INVALID_PLAYER');
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'FIELD:p1:0' }).error_code, 'INVALID_CHOICE');
  assert.deepEqual(game, before);
});

test('active discard triggers resolve configured bonuses before continuing the card', t => {
  let game = battle_game();
  t.mock.method(Math, 'random', () => 0);
  const target = choice_target('T035');
  target.is_face_down = false;
  target.triggers[0].effects[0].actions.decrease.amount = -4;
  game.players.p2.field_card_slots[0] = target;
  add_card(game, 'T027');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.pending_interaction.player_id, 'p2');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'decrease' }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p2.reliquary_cards[0].id, 'T035');
  assert.deepEqual(game.players.p1.bonuses.spell_damage, []);
  assert.equal(game.players.p2.stats.current.vitality, 40);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T027');
});

test('a configured Treasure can be played, discarded, and apply a one-use bonus', () => {
  let game = battle_game();
  add_card(game, 'T035');
  assert.equal(create_player_state_view(game, 'p1').game.battleCardOptions[0].canPlay, true);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  assert.equal(game.players.p1.field_card_slots[0].is_face_down, false);
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_FIELD_CARD', { zoneIndex: 0 }).success, true);
  game = choose(game, 'increase');
  assert.equal(resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 1 }), 3);
  assert.equal(resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 1 }), 1);
});

test('Bait Trap triggers for an opponent discard in either Field position', t => {
  t.mock.method(Math, 'random', () => 0.375);
  for (const is_face_down of [true, false]) {
    for (const turn of [1, 2]) {
      let game = battle_game();
      game.current_battle_turn_number = turn;
      game.players.p2.field_card_slots[0] = { ...choice_target('T011'), is_face_down };
      game.players.p2.bonuses.spell_damage.push({ id: 'bonus', amount: 2, remaining_uses: 1 });
      add_card(game, 'T013');
      assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
        cardIndex: 0, zoneIndex: 0, faceUp: true
      }).success, true);
      pass_counter_responses(game);
      game = choose(game, 'FIELD:p2:0');
      assert.equal(game.pending_interaction, null);
      assert.equal(game.players.p1.stats.current.vitality, turn === 1 ? 20 : 14);
      assert.equal(game.players.p2.stats.current.vitality, 40);
      assert.equal(game.players.p2.reliquary_cards[0].id, 'T011');
      assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T013');
      assert.deepEqual(game.players.p2.bonuses.spell_damage, []);
      assert.match(
        game.combat_log.find(entry => entry.text.includes('Bait Trap')).text,
        new RegExp(`Bait Trap.*1d8.*dealt .* Spell damage to Player ${game.players.p1.name}`)
      );
    }
  }
});

test('a set Bait Trap remains hidden until the opponent discards it', t => {
  let game = battle_game();
  t.mock.method(Math, 'random', () => 0);
  game.active_player_id = 'p2';
  game.players.p2.hand_cards.push(choice_target('T011'));
  assert.equal(handle_battle_action(game, 'p2', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: false
  }).success, true);
  game.active_player_id = 'p1';
  assert.deepEqual(create_player_state_view(game, 'p1').game.players.p2.field_card_slots[0], { is_face_down: true });
  add_card(game, 'T013');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.doesNotMatch(JSON.stringify(create_player_state_view(game, 'p1').game.pending_interaction), /Bait Trap/);
  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.players.p1.stats.current.vitality, 19);
  assert.equal(game.combat_log.some(entry => /Bait Trap/.test(entry.text)), true);
});

test('Bait Trap does not trigger when its controller discards it', t => {
  const random = t.mock.method(Math, 'random', () => 0);
  for (const is_face_down of [true, false]) {
    let game = battle_game();
    game.players.p1.field_card_slots[1] = { ...choice_target('T011', 'p1'), is_face_down };
    add_card(game, 'T013');
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).success, true);
    const calls_before_discard = random.mock.callCount();
    game = choose(game, 'FIELD:p1:1');
    assert.equal(game.players.p1.stats.current.vitality, 20);
    assert.equal(game.players.p2.stats.current.vitality, 40);
    assert.equal(game.players.p1.reliquary_cards[0].id, 'T011');
    assert.equal(random.mock.callCount(), calls_before_discard);
  }
  const game = battle_game();
  game.players.p1.field_card_slots[0] = choice_target('T011', 'p1');
  const calls_before_discard = random.mock.callCount();
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_FIELD_CARD', { zoneIndex: 0 }).success, true);
  assert.equal(random.mock.callCount(), calls_before_discard);
});

test('discard cause is compared with the Field controller rather than the card owner', t => {
  t.mock.method(Math, 'random', () => 0);
  let game = battle_game();
  game.players.p2.field_card_slots[0] = choice_target('T011', 'p1');
  add_card(game, 'T013');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.players.p1.stats.current.vitality, 19);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T011');
});

test('discard triggers use configured cause and damage data without a card-specific handler', t => {
  t.mock.method(Math, 'random', () => 0.5);
  const game = battle_game();
  const trap = choice_target('T011', 'p1');
  trap.triggers[0].caused_by = 'ANY';
  trap.triggers[0].effects[0].dice = '1d4';
  game.players.p1.field_card_slots[0] = trap;
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_FIELD_CARD', { zoneIndex: 0 }).success, true);
  assert.equal(game.players.p2.stats.current.vitality, 37);
  assert.equal(game.combat_log.some(entry => /1d4.*dealt 3 Spell damage/.test(entry.text)), true);
});

test('Wind Storm resumes through serialized discard triggers and checks defeat after finishing', t => {
  t.mock.method(Math, 'random', () => 0.375);
  let game = battle_game();
  game.players.p1.stats.current.faith = 3;
  game.players.p1.stats.current.vitality = 6;
  game.match_wins_by_player_id.p2 = 1;
  game.players.p1.field_card_slots[1] = choice_target('T011', 'p1');
  game.players.p2.field_card_slots[0] = { ...choice_target('T035'), is_face_down: false };
  game.players.p2.field_card_slots[1] = choice_target('T011');
  add_card(game, 'T048');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  assert.equal(game.pending_interaction.player_id, 'p2');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'increase' }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(game.players.p1.stats.current.vitality, 0);
  assert.equal(game.players.p2.stats.current.vitality, 37);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T048');
  assert.equal(
    game.combat_log.some(entry => /Bait Trap.*dealt 6 Spell damage/.test(entry.text)),
    true
  );
});

test('invalid applicable discard trigger fails before a Spell is paid or moved', () => {
  const game = battle_game();
  game.players.p2.field_card_slots[0] = choice_target('T011');
  game.players.p2.field_card_slots[0].triggers[0].effects[0].target = 'SELF';
  add_card(game, 'T027');
  const before = structuredClone(game);
  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(result.success, false);
  assert.deepEqual(game, before);
});

test('Brick Breaker requires distinct choices and cannot select discard without a target', () => {
  let game = battle_game();
  add_card(game, 'T039');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['discard', 'draw', 'damage']);
  assert.equal(game.pending_interaction.options.find(option => option.id === 'discard').disabled, true);
  const before = structuredClone(game);
  for (const choice of [[], ['draw'], ['draw', 'draw'], ['draw', 'damage', 'discard']]) {
    assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice }).error_code, 'INVALID_CHOICE');
    assert.deepEqual(game, before);
  }
  game = choose(game, ['draw', 'damage']);
  assert.equal(game.players.p2.stats.current.vitality, 38);
  assert.match(game.combat_log.at(-1).text, /drew 0 cards.*dealt 2 Spell damage/);
});

test('Brick Breaker discards a selected Geomancy and then deals damage', () => {
  let game = battle_game();
  const geomancy = choice_target('T057');
  game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: geomancy, covered_geomancies: [] };
  add_card(game, 'T039');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, ['discard', 'damage']);
  assert.equal(game.pending_interaction.options.some(option => option.id === 'FIELD:p1:0'), false);
  game = choose(game, 'GEOMANCY:0');
  assert.equal(game.center_abode_slots[0].geomancy_on_top, null);
  assert.equal(game.players.p2.reliquary_cards[0].id, 'T057');
  assert.equal(game.players.p2.stats.current.vitality, 38);
});

test('choice effects use configured choice count, discard count, draw count, and damage type and amount', () => {
  let game = battle_game();
  game.players.p2.field_card_slots[0] = choice_target('T002');
  game.players.p2.field_card_slots[1] = choice_target('T003');
  game.players.p1.monster_heart_cards.push(choice_target('T004', 'p1'), choice_target('T005', 'p1'));
  game.players.p1.bonuses.attack_damage.push({ id: 'attack', amount: 2, remaining_uses: 1 });
  game.players.p1.bonuses.spell_damage.push({ id: 'spell', amount: 7, remaining_uses: 1 });
  add_card(game, 'T039');
  const effect = game.players.p1.hand_cards[0].params.effects[0];
  effect.minimum = 3;
  effect.maximum = 3;
  effect.actions.discard.count = 2;
  effect.actions.draw.count = 2;
  effect.actions.damage.amount = 5;
  effect.actions.damage.damage_type = 'ATTACK';

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, ['draw', 'discard', 'damage']);
  assert.equal(game.players.p1.hand_cards.length, 2);
  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.players.p2.stats.current.vitality, 40);
  game = choose(game, 'FIELD:p2:1');
  assert.deepEqual(game.players.p2.reliquary_cards.map(card => card.id), ['T002', 'T003']);
  assert.equal(game.players.p2.stats.current.vitality, 33);
  assert.deepEqual(game.players.p1.bonuses.attack_damage, []);
  assert.equal(game.players.p1.bonuses.spell_damage.length, 1);
  assert.equal(game.players.p1.stats.current.mana, 6);
  assert.match(game.combat_log.at(-1).text, /drew 2 cards.*dealt 7 Attack damage/);
});

test('configured discard count is validated before play and resolved one target at a time', t => {
  let game = battle_game();
  game.players.p2.field_card_slots[0] = choice_target('T002');
  add_card(game, 'T027');
  game.players.p1.hand_cards[0].params.effects[0].count = 2;
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).error_code, 'NO_DISCARD_TARGET');
  assert.deepEqual(game, before);
  game.players.p2.field_card_slots[1] = choice_target('T003');
  game.players.p1.hand_cards[0].params.effects[1].dice = '2d4';
  t.mock.method(Math, 'random', () => 0.5);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.players.p2.stats.current.vitality, 40);
  game = choose(game, 'FIELD:p2:1');
  assert.equal(game.players.p2.stats.current.vitality, 34);
  assert.equal(game.players.p1.stats.current.mana, 4);
  assert.match(game.combat_log.at(-1).text, /2d4/);
});

test('configured stat choice count and amount select distinct stats', () => {
  let game = battle_game();
  add_card(game, 'T014');
  const effect = game.players.p1.hand_cards[0].params.effects[0];
  effect.count = 2;
  effect.amount = 3;
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, ['faith', 'mana']);
  assert.equal(game.players.p1.stats.current.faith, 3);
  assert.equal(game.players.p1.stats.current.mana, 10);
});

test('a configured discard may target the played card without discarding it twice', () => {
  for (const from_hand of [true, false]) {
    let game = battle_game();
    add_card(game, 'T013');
    game.players.p1.hand_cards[0].params.effects[0].exclude_source = false;
    if (!from_hand) {
      assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
        cardIndex: 0, zoneIndex: 0, faceUp: false
      }).success, true);
      game.current_battle_turn_number = 4;
    }
    const result = from_hand
      ? handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 0, faceUp: true })
      : handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 0 });
    assert.equal(result.success, true);
    game = choose(game, 'FIELD:p1:0');
    assert.equal(game.players.p1.field_card_slots[0], null);
    assert.deepEqual(game.players.p1.reliquary_cards.map(card => card.id), ['T013']);
    assert.match(game.combat_log.at(-1).text, /played Dispel/);
  }
});

test('a configured effect without a choice finalizes exactly once', () => {
  const game = battle_game();
  game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'));
  add_card(game, 'T039');
  game.players.p1.hand_cards[0].params.effects = [{ type: 'DRAW', target: 'SELF', count: 1 }];
  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(result.success, true);
  assert.equal(result.effect_result.pending, false);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.hand_cards[0].id, 'T003');
  assert.equal(game.players.p1.reliquary_cards.filter(card => card.id === 'T039').length, 1);
  assert.equal(game.combat_log.filter(entry => entry.text.includes('played Brick Breaker')).length, 1);
});

test('invalid configured effects fail before payment or movement', () => {
  for (const invalid of ['damage_type', 'missing_action_effect']) {
    const game = battle_game();
    add_card(game, invalid === 'damage_type' ? 'T039' : 'T051');
    game.players.p1.stats.current.faith = 2;
    const effect = game.players.p1.hand_cards[0].params.effects[0];
    if (invalid === 'damage_type') effect.actions.damage.damage_type = 'FIRE';
    else delete effect.options[0].effect;
    const before = structuredClone(game);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).error_code, 'INVALID_CARD');
    assert.deepEqual(game, before);
  }
});

test('Wish on Star requires both a Star target and a nonempty Heart', () => {
  for (const missing of ['target', 'heart']) {
    const game = battle_game();
    add_card(game, 'T024');
    if (missing !== 'target') game.center_abode_slots[0] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
    if (missing !== 'heart') game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'));
    const before = structuredClone(game);
    assert.equal(create_player_state_view(game, 'p1').game.battleCardOptions[0].canPlay, false);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).error_code, 'NO_SEARCH_TARGET');
    assert.deepEqual(game, before);
  }
});

test('Wish on Star shuffles an exposed Star Geomancy and privately searches any Heart card', () => {
  let game = battle_game();
  const geomancy = choice_target('T062');
  game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: geomancy, covered_geomancies: [] };
  game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'), choice_target('T004', 'p1'));
  add_card(game, 'T024');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(create_player_state_view(game, 'p1').game.pending_interaction.presentation, 'BOARD_TARGETS');
  game = choose(game, 'GEOMANCY:0');
  assert.equal(game.players.p2.reliquary_cards[0].id, 'T062');
  assert.equal(game.center_abode_slots[0].base_alignment, 'FIRE');
  assert.equal(create_player_state_view(game, 'p2').game.pending_interaction.options, undefined);
  const search_view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(search_view.presentation, 'CARD_TILES');
  assert.deepEqual(search_view.options.map(option => option.card.id), ['T003', 'T004']);
  assert.ok(search_view.options.every(option => option.card.image && !option.card.is_face_down));
  assert.equal(game.players.p1.monster_heart_cards[0].is_face_down, true);
  game = choose(game, 'HEART:1');
  assert.equal(game.players.p1.hand_cards[0].id, 'T004');
  assert.doesNotMatch(game.combat_log.at(-1).text, /Besiege/);
});

test('configured Heart search count requires and selects enough cards', () => {
  let game = battle_game();
  game.center_abode_slots[0] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
  game.abode_deck = ['FIRE', 'WATER', 'MOON', 'SUN', 'METAL'];
  game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'));
  add_card(game, 'T024');
  game.players.p1.hand_cards[0].params.effects[1].count = 2;
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).error_code, 'NO_SEARCH_TARGET');
  assert.deepEqual(game, before);
  game.players.p1.monster_heart_cards.push(choice_target('T004', 'p1'), choice_target('T005', 'p1'));
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, 'ABODE:0');
  assert.deepEqual(game.pending_interaction.selection, { minimum: 2, maximum: 2 });
  const search_state = structuredClone(game);
  for (const choice of [['HEART:0'], ['HEART:0', 'HEART:0'], ['HEART:0', 'HEART:3']]) {
    assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice }).error_code, 'INVALID_CHOICE');
    assert.deepEqual(game, search_state);
  }
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: ['HEART:0', 'HEART:1']
  }).error_code, 'INVALID_PLAYER');
  game = choose(game, ['HEART:2', 'HEART:0']);
  assert.equal(game.pending_interaction, null);
  assert.deepEqual(game.players.p1.hand_cards.map(card => card.id), ['T003', 'T005']);
  assert.deepEqual(game.players.p1.monster_heart_cards.map(card => card.id), ['T004']);
});

test('shuffle-and-search supports another Alignment for Abodes and exposed Geomancies', () => {
  for (const target of ['ABODE:0', 'GEOMANCY:1']) {
    let game = battle_game();
    game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
    game.center_abode_slots[1] = {
      base_alignment: 'WATER', geomancy_on_top: choice_target('T059'), covered_geomancies: []
    };
    game.center_abode_slots[2] = {
      base_alignment: 'FIRE', geomancy_on_top: choice_target('T057'), covered_geomancies: []
    };
    game.abode_deck = ['STAR', 'SUN', 'MOON'];
    game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'));
    add_card(game, 'T024');
    game.players.p1.hand_cards[0].params.effects[0].alignment = 'FIRE';

    const before = structuredClone(game);
    assert.equal(shuffle_alignment(game, 'FIRE', { zone: 'GEOMANCY', index: 2 }).error_code, 'INVALID_ALIGNMENT_TARGET');
    assert.deepEqual(game, before);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).success, true);
    assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['ABODE:0', 'GEOMANCY:1']);
    assert.deepEqual(game.pending_interaction.options.map(option => option.label), ['Fire Abode 1', 'Fire Geomancy 2']);
    game = choose(game, target);
    game = choose(game, 'HEART:0');
    assert.equal(game.players.p1.hand_cards[0].id, 'T003');
    assert.equal(game.center_abode_slots[2].geomancy_on_top.id, 'T057');
    if (target === 'GEOMANCY:1') {
      assert.equal(game.players.p2.reliquary_cards[0].id, 'T059');
      assert.match(game.combat_log.at(-1).text, /shuffled Fire Geomancy 2/);
    } else {
      assert.match(game.combat_log.at(-1).text, /shuffled Fire Abode 1/);
    }
  }
});

test('Wish on Star shuffling bypasses Laddy because it is not a discard effect', () => {
  let game = battle_game();
  game.players.p2.selected_monster = structuredClone(
    cards.monsters.find(monster => monster.id === 'M019')
  );
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.center_abode_slots[0] = {
    base_alignment: 'WATER',
    geomancy_on_top: choice_target('T057'),
    covered_geomancies: []
  };
  game.center_abode_slots[0].geomancy_on_top.params.alignment = 'STAR';
  game.abode_deck = ['FIRE'];
  game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'));
  add_card(game, 'T024');

  handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  game = choose(game, 'GEOMANCY:0');

  assert.equal(game.pending_interaction.continuation.context.step, 'SEARCH_HEART');
  assert.equal(game.players.p2.ability_counters.laddy_monolith_guard_uses, 1);
});

test('shuffle-and-search reports the configured Alignment when no target exists', () => {
  const game = battle_game();
  game.center_abode_slots[0] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
  game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'));
  add_card(game, 'T024');
  game.players.p1.hand_cards[0].params.effects[0].alignment = 'FIRE';
  const before = structuredClone(game);
  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(result.error_code, 'NO_SEARCH_TARGET');
  assert.equal(result.message, 'A Fire target and a card in your Heart are required.');
  assert.deepEqual(game, before);
});

test('Typhoon requires an action and allows two uncovered Abodes and a discard', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 2;
  add_card(game, 'T051');
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).error_code, 'NO_EFFECT_TARGET');
  assert.deepEqual(game, before);
  game.center_abode_slots[0] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
  game.center_abode_slots[1] = { base_alignment: 'SUN', geomancy_on_top: null, covered_geomancies: [] };
  game.abode_deck = ['WATER', 'FIRE', 'MOON', 'METAL', 'FOREST'];
  game.players.p2.field_card_slots[0] = choice_target('T002');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  const view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(view.presentation, 'BOARD_TARGETS');
  assert.deepEqual(view.options.map(option => option.id), ['ABODE:0', 'ABODE:1', 'FIELD:p2:0']);
  assert.equal(create_player_state_view(game, 'p2').game.pending_interaction.options, undefined);
  assert.equal(game.pending_interaction.options.some(option => option.id === 'DONE'), false);
  game = choose(game, 'ABODE:0');
  assert.equal(game.pending_interaction.options.some(option => option.id === 'ABODE:0'), false);
  game = choose(game, 'ABODE:1');
  assert.equal(game.pending_interaction.options.some(option => option.id.startsWith('ABODE:')), false);
  assert.equal(game.pending_interaction.options.some(option => option.id === 'FIELD:p1:0'), false);
  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.faith, 1);
  assert.equal(game.players.p2.reliquary_cards[0].id, 'T002');
  assert.match(game.combat_log.at(-1).text, /shuffled Abode 1.*shuffled Abode 2.*discarded/);
});

test('repeated action limits and finishing behavior come from card data', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 1;
  game.center_abode_slots[0] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
  game.center_abode_slots[1] = { base_alignment: 'SUN', geomancy_on_top: null, covered_geomancies: [] };
  game.abode_deck = ['WATER', 'FIRE', 'MOON', 'METAL', 'FOREST'];
  game.players.p2.field_card_slots[0] = choice_target('T002');
  game.players.p2.field_card_slots[1] = choice_target('T003');
  add_card(game, 'T051');
  const options = game.players.p1.hand_cards[0].params.effects[0].options;
  options[0].maximum = 1;
  options[1].maximum = 2;
  options[1].finish_after = false;
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, 'ABODE:0');
  assert.equal(game.pending_interaction.options.some(option => option.id.startsWith('ABODE:')), false);
  game = choose(game, 'FIELD:p2:0');
  game = choose(game, 'FIELD:p2:1');
  assert.equal(game.pending_interaction, null);
  assert.deepEqual(game.players.p2.reliquary_cards.map(card => card.id), ['T002', 'T003']);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T051');
});

test('an action that finishes resolution cannot bypass the configured minimum', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 1;
  game.center_abode_slots[0] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
  game.abode_deck = ['WATER', 'FIRE', 'MOON', 'METAL', 'FOREST'];
  game.players.p2.field_card_slots[0] = choice_target('T002');
  add_card(game, 'T051');
  const effect = game.players.p1.hand_cards[0].params.effects[0];
  effect.minimum = 2;
  effect.options[0].maximum = 1;
  effect.options[1].finish_after = true;
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['ABODE:0']);
  game = choose(game, 'ABODE:0');
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['FIELD:p2:0']);
  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T051');
});

test('Alchemical Transmutation offers independent Monster and uncovered Abode choices', () => {
  for (const action of ['MONSTER', 'TERRAFORM']) {
    let game = battle_game();
    game.center_abode_slots[0] = {
      base_alignment: 'STAR', geomancy_on_top: choice_target('T057'), covered_geomancies: []
    };
    game.center_abode_slots[1] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
    game.abode_deck = ['WATER'];
    add_card(game, 'T021');
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).success, true);
    game = choose(game, action);
    if (action === 'TERRAFORM') {
      assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['ABODE:1']);
      assert.equal(create_player_state_view(game, 'p1').game.pending_interaction.presentation, 'BOARD_TARGETS');
      game = choose(game, 'ABODE:1');
      assert.deepEqual(game.pending_interaction.options.map(option => option.id), GAME_RULES.ALIGNMENTS);
      assert.deepEqual(game.pending_interaction.options.filter(option => !option.disabled).map(option => option.id), ['WATER']);
      assert.equal(create_player_state_view(game, 'p1').game.pending_interaction.presentation, 'ALIGNMENT_CHOICE');
      game = choose(game, 'WATER');
      assert.equal(game.center_abode_slots[1].base_alignment, 'WATER');
    } else {
      game = choose(game, 'MOON');
      assert.equal(game.players.p1.selected_monster.alignment, 'MOON');
      assert.equal(game.center_abode_slots[1].base_alignment, 'FIRE');
    }
    assert.equal(game.players.p1.stats.current.mana, 6);
  }
});

test('Alchemical Transmutation validates and resolves and-or selections through board and Alignment choices', () => {
  let game = battle_game();
  game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
  game.abode_deck = ['WATER'];
  add_card(game, 'T021');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  const view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.deepEqual(view.selection, { minimum: 1, maximum: 2 });
  assert.deepEqual(view.options.map(option => option.id), ['TERRAFORM', 'MONSTER']);
  const before = structuredClone(game);
  for (const choice of [[], ['MONSTER', 'MONSTER'], ['MONSTER', 'TERRAFORM', 'other']]) {
    assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice }).error_code, 'INVALID_CHOICE');
    assert.deepEqual(game, before);
  }
  game = choose(game, ['MONSTER', 'TERRAFORM']);
  assert.equal(create_player_state_view(game, 'p1').game.pending_interaction.presentation, 'BOARD_TARGETS');
  game = choose(game, 'ABODE:0');
  const alignment_view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(alignment_view.title, 'Terraform');
  assert.equal(alignment_view.presentation, 'ALIGNMENT_CHOICE');
  assert.equal(create_player_state_view(game, 'p2').game.pending_interaction.title, undefined);
  assert.deepEqual(alignment_view.options.map(option => option.id), GAME_RULES.ALIGNMENTS);
  assert.deepEqual(
    alignment_view.options.map(option => option.icon),
    GAME_RULES.ALIGNMENTS.map(alignment => `/images/icons/${alignment.toLowerCase()}.png`)
  );
  const before_alignment = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: ['FIRE'] }).error_code, 'INVALID_CHOICE');
  assert.deepEqual(game, before_alignment);
  game = choose(game, ['WATER']);
  const transmutation_view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(transmutation_view.title, 'Transmute Alignment');
  assert.equal(transmutation_view.presentation, 'ALIGNMENT_CHOICE');
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), GAME_RULES.ALIGNMENTS);
  assert.deepEqual(
    transmutation_view.options.map(option => option.icon),
    GAME_RULES.ALIGNMENTS.map(alignment => `/images/icons/${alignment.toLowerCase()}.png`)
  );
  game = choose(game, ['SUN']);
  assert.equal(game.center_abode_slots[0].base_alignment, 'WATER');
  assert.equal(game.players.p1.selected_monster.alignment, 'SUN');
});

test('Alchemical Transmutation creating Water triggers Ayuyu even on a Water-to-Water Terraform', () => {
  let game = battle_game();
  game.players.p1.selected_monster = structuredClone(cards.monsters.find(monster => monster.id === 'M006'));
  game.center_abode_slots[0] = { base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: [] };
  game.abode_deck = ['WATER'];
  add_card(game, 'T021');

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, 'TERRAFORM');
  game = choose(game, 'ABODE:0');
  game = choose(game, 'WATER');

  assert.equal(game.center_abode_slots[0].base_alignment, 'WATER');
  assert.equal(game.pending_interaction.continuation.type, 'MONSTER_STAT_CHOICE');
  assert.equal(game.pending_interaction.continuation.remaining, 2);
  assert.deepEqual(
    game.pending_interaction.options.map(option => option.id),
    ['power', 'resolve', 'maximum_vitality', 'mana', 'faith', 'speed']
  );
  assert.deepEqual(
    create_player_state_view(game, 'p1').game.pending_interaction.options.map(option => option.icon),
    [
      '/images/icons/power.png',
      '/images/icons/resolve.png',
      '/images/icons/vitality.png',
      '/images/icons/mana.png',
      '/images/icons/faith.png',
      '/images/icons/speed.png'
    ]
  );
});

test('Ayuyu interrupts an Alchemical Transmutation continuation and restores it afterward', () => {
  let game = battle_game();
  game.players.p1.selected_monster = structuredClone(
    cards.monsters.find(monster => monster.id === 'M006')
  );
  game.center_abode_slots[0] = {
    base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: []
  };
  game.abode_deck = ['WATER', 'FIRE'];
  add_card(game, 'T021');

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, ['MONSTER', 'TERRAFORM']);
  game = choose(game, 'ABODE:0');
  game = choose(game, 'WATER');

  assert.equal(game.pending_interaction.continuation.type, 'MONSTER_STAT_CHOICE');
  assert.equal(game.pending_interaction_stack.length, 1);
  game = choose(game, 'power');
  game = choose(game, 'resolve');

  assert.equal(game.pending_interaction.continuation.type, 'CARD_EFFECT');
  assert.equal(game.pending_interaction.continuation.context.step, 'MONSTER_ALIGNMENT');
  game = choose(game, 'SUN');
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.selected_monster.alignment, 'SUN');
});

test('battle choice labels capitalize resource and stat names without changing choice IDs', () => {
  for (const [card_id, expected] of [
    ['T014', [['mana', 'Mana'], ['faith', 'Faith']]],
    ['T025', [['power', 'Power'], ['resolve', 'Resolve']]],
    ['T056', [['mana', 'Mana'], ['faith', 'Faith'], ['vitality', 'Vitality']]]
  ]) {
    const game = battle_game();
    game.players.p1.stats.current.faith = 2;
    add_card(game, card_id);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).success, true);
    const options = create_player_state_view(game, 'p1').game.pending_interaction.options;
    assert.deepEqual(options.map(({ id, label }) => [id, label]), expected);
  }
});

test('Typhoon can discard without shuffling and never targets a covered Abode', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 1;
  game.center_abode_slots[0] = {
    base_alignment: 'STAR', geomancy_on_top: choice_target('T057'), covered_geomancies: []
  };
  add_card(game, 'T051');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['GEOMANCY:0']);
  game = choose(game, 'GEOMANCY:0');
  assert.equal(game.players.p2.reliquary_cards[0].id, 'T057');
  assert.equal(game.center_abode_slots[0].base_alignment, 'STAR');
  assert.equal(game.players.p1.stats.current.faith, 0);
});

test('Typhoon can discard a face-down card with an inactive discard trigger', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 1;
  game.players.p2.field_card_slots[0] = choice_target('T002');
  game.players.p2.field_card_slots[1] = choice_target('T035');
  add_card(game, 'T051');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['FIELD:p2:0', 'FIELD:p2:1']);
  game = choose(game, 'FIELD:p2:1');
  assert.equal(game.players.p2.field_card_slots[1], null);
  assert.deepEqual(game.players.p2.bonuses.spell_damage, []);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T051');
});

test('Typhoon keeps Abodes on the board when Laddy requires a discard response', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 1;
  game.players.p2.selected_monster = structuredClone(
    cards.monsters.find(monster => monster.id === 'M019')
  );
  game.players.p2.ability_counters.laddy_monolith_guard_uses = 1;
  game.center_abode_slots[0] = {
    base_alignment: 'STAR',
    geomancy_on_top: null,
    covered_geomancies: []
  };
  game.abode_deck = ['WATER'];
  game.players.p2.field_card_slots[0] = choice_target('T002');
  add_card(game, 'T051');

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);
  const view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(view.presentation, 'BOARD_TARGETS');
  assert.equal(view.options.some(option => option.id === 'ABODE:0'), true);
  assert.equal(view.options.some(option => option.id === 'FIELD:p2:0'), true);

  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.pending_interaction.continuation.step, 'LADDY_DISCARD_RESPONSE');
});

test('Typhoon direct targeting continues a configured multiple-card discard', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 1;
  game.players.p2.field_card_slots[0] = choice_target('T002');
  game.players.p2.field_card_slots[1] = choice_target('T003');
  add_card(game, 'T051');
  game.players.p1.hand_cards[0].params.effects[0].options[1].effect.count = 2;
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, 'FIELD:p2:0');
  assert.equal(game.players.p1.field_card_slots[0].id, 'T051');
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['FIELD:p2:1']);
  game = choose(game, 'FIELD:p2:1');
  assert.equal(game.pending_interaction, null);
  assert.deepEqual(game.players.p2.reliquary_cards.map(card => card.id), ['T002', 'T003']);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T051');
});

test('Typhoon offers remaining Abode shuffles after discarding', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 1;
  game.center_abode_slots[0] = {
    base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: []
  };
  game.abode_deck = ['WATER', 'FIRE', 'MOON', 'METAL'];
  game.players.p2.field_card_slots[0] = choice_target('T002');
  add_card(game, 'T051');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);

  game = choose(game, 'FIELD:p2:0');

  assert.deepEqual(
    game.pending_interaction.options.map(option => option.id),
    ['ABODE:0', 'DONE']
  );
  game = choose(game, 'ABODE:0');
  const remaining_options = game.pending_interaction.options.map(option => option.id);
  assert.ok(remaining_options.some(option => option.startsWith('ABODE:')));
  assert.ok(remaining_options.includes('DONE'));
  game = choose(game, remaining_options.find(option => option.startsWith('ABODE:')));
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T051');
});

test('Typhoon permits a multiple-card discard including an inactive trigger', () => {
  const game = battle_game();
  game.players.p1.stats.current.faith = 1;
  game.center_abode_slots[0] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
  game.players.p2.field_card_slots[0] = choice_target('T002');
  game.players.p2.field_card_slots[1] = choice_target('T035');
  add_card(game, 'T051');
  const effect = game.players.p1.hand_cards[0].params.effects[0];
  effect.minimum = 2;
  effect.options[1].effect.count = 2;
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
});

test('Mana Bolt uses paid-cost, roll, and damage bonuses and first-turn immunity', t => {
  for (const turn of [1, 2]) {
    let game = battle_game();
    game.current_battle_turn_number = turn;
    game.players.p1.stats.current.mana = 2;
    game.players.p1.bonuses.mana.push({ id: 'I009', type: 'cost', amount: -1, remaining_uses: 1 });
    game.players.p1.bonuses.roll.push({ id: 'I012', amount: 1, remaining_uses: 1 });
    game.players.p1.bonuses.spell_damage.push({ id: 'T035', amount: 2, remaining_uses: 1 });
    game.players.p2.field_card_slots[0] = choice_target('T002');
    add_card(game, 'T027');
    const random = t.mock.method(Math, 'random', () => 0.5);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).success, true);
    assert.equal(game.players.p1.stats.current.mana, 0);
    game = choose(game, 'FIELD:p2:0');
    random.mock.restore();
    const damage = turn === 1 ? 0 : 7;
    assert.equal(game.players.p2.stats.current.vitality, 40 - damage);
    assert.deepEqual(game.players.p1.bonuses.mana, []);
    assert.deepEqual(game.players.p1.bonuses.roll, []);
    assert.deepEqual(game.players.p1.bonuses.spell_damage, []);
    assert.match(game.combat_log.at(-1).text, new RegExp(`paid 2 mana \\(cost modifiers: - 1 from Crystal Orb\\).*1d6: \\[4 \\+ 1 from Slingstone = 5\\].*dealt ${damage} Spell damage.*\\+ 2 from Geoglyph`));
  }
});

test('choice damage resumes remaining effects after a serialized damage response', () => {
  for (const response of ['PASS', 'prevent']) {
    let game = battle_game();
    const card = choice_target('T039', 'p1');
    card.is_face_down = false;
    game.players.p1.field_card_slots[0] = card;
    game.players.p1.monster_heart_cards.push(choice_target('T003', 'p1'));
    assert.deepEqual(resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 2, defer_battle_end: true }, [
      { id: 'prevent', label: 'Prevent', effect: 'PREVENT' }
    ]), { pending: true });
    game.pending_interaction.continuation.card_effect = {
      player_id: 'p1', zone_index: 0, damage_type: 'SPELL',
      remaining_effects: [{ type: 'DRAW', target: 'SELF', count: 1 }],
      result: { type: 'CHOICE_EFFECT', payment: { resource: 'mana', amount: 1 }, dice_rolls: [], effects: [] }
    };
    game = JSON.parse(JSON.stringify(game));
    assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: response }).success, true);
    assert.equal(game.players.p2.stats.current.vitality, response === 'PASS' ? 38 : 40);
    assert.equal(game.players.p1.hand_cards[0].id, 'T003');
    assert.equal(game.players.p1.reliquary_cards[0].id, 'T039');
    assert.match(game.combat_log.at(-1).text, /dealt .* Spell damage.*drew 1 card/);
  }
});

test('Brick Breaker finishes both effects and discards before lethal deck-out is checked', () => {
  let game = battle_game();
  game.match_wins_by_player_id.p2 = 1;
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.reliquary_cards.push(choice_target('T003', 'p1'));
  add_card(game, 'T039');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, ['draw', 'damage']);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.ok(game.players.p1.stats.current.vitality <= 0);
  assert.equal(game.players.p2.stats.current.vitality, 38);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T039');
});

test('implemented Spells and Instants resolve from Hand and a set Field slot', t => {
  for (const [id, alignment, stat, expected_value, expected_damage, has_dice, expected_mana] of [
    ['T015', 'WATER', 'mana', 11, 0, false, 11],
    ['T016', 'FOREST', 'speed', 2, 0, false, 7],
    ['T017', 'FIRE', 'power', 2, 0, false, 7],
    ['T018', 'MOUNTAIN', 'resolve', 2, 0, false, 7],
    ['T019', 'METAL', 'faith', 2, 0, false, 7],
    ['T022', 'MOON', 'mana', 12, 0, true, 12],
    ['T023', 'SUN', 'vitality', 27, 0, true, 7],
    ['T026', 'WATER', null, null, 6, true, 6],
    ['T029', 'WATER', null, null, 4, false, 4],
    ['T046', 'FIRE', null, null, 3, false, 6]
  ]) {
    for (const from_hand of [true, false]) {
      const game = battle_game();
      const player = game.players.p1;
      player.name = 'Alex';
      game.players.p2.name = 'Blair';
      game.center_abode_slots[0] = { base_alignment: alignment, geomancy_on_top: null, covered_geomancies: [] };
      game.center_abode_slots[1] = { base_alignment: alignment, geomancy_on_top: null, covered_geomancies: [] };
      player.bonuses.roll.push({ id: 'roll', amount: 2, remaining_uses: 1 });
      player.bonuses.heal.push({ id: 'heal', amount: 2, remaining_uses: 1 });
      player.bonuses.spell_damage.push({ id: 'damage', amount: 1, remaining_uses: 1 });
      add_card(game, id);
      const options = create_player_state_view(game, 'p1').game.battleCardOptions[0];
      assert.equal(options.canPlay, true, id);
      assert.deepEqual(options.fieldSlots, [0, 1, 2]);

      if (!from_hand) {
        assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
          cardIndex: 0, zoneIndex: 1, faceUp: false
        }).success, true, id);
        assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 1 }).error_code, 'CARD_NOT_READY');
        assert.deepEqual(create_player_state_view(game, 'p2').game.players.p1.field_card_slots[1], { is_face_down: true });
        game.current_battle_turn_number = 4;
        assert.deepEqual(create_player_state_view(game, 'p1').game.activatableFieldSlots, [1]);
      }

      const random = t.mock.method(Math, 'random', () => 0.5);
      const result = from_hand
        ? handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 1, faceUp: true })
        : handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 1 });
      assert.equal(result.success, true, id);
      assert.equal(random.mock.callCount(), has_dice ? 1 : 0, id);
      random.mock.restore();
      if (stat !== null) assert.equal(player.stats.current[stat], expected_value, id);
      assert.equal(player.stats.current.mana, expected_mana, id);
      assert.equal(game.players.p2.stats.current.vitality, 40 - expected_damage, id);
      assert.equal(player.hand_cards.length, 0);
      assert.equal(player.field_card_slots[1], null);
      assert.equal(player.reliquary_cards[0].instance_id, id);
      assert.equal(player.reliquary_cards[0].is_face_down, true);
      const log = create_player_state_view(game, 'p2').game.combat_log.at(-1);
      assert.equal(log.action, 'PLAY_EFFECT');
      assert.match(log.text, /^Player Alex played /);
      if (has_dice) {
        assert.match(log.text, /1d4: \[3 \+ 2 from unknown source \(roll\) = 5\] = 5/);
        assert.equal(player.bonuses.roll.length, 0);
      } else {
        assert.equal(player.bonuses.roll.length, 1);
      }
      if (stat === 'vitality') assert.match(log.text, /healed 7 Vitality \(20 -> 27\)/);
      else if (stat !== null) assert.match(log.text, new RegExp(`gained .* ${stat} `));
      else assert.match(log.text, new RegExp(`dealt ${expected_damage} Spell damage to Player Blair`));
    }
  }
});

test('conditional Instants resolve without an effect or dice roll when Alignment is absent', t => {
  for (const [id, alignment] of [['T022', 'MOON'], ['T023', 'SUN']]) {
    const game = battle_game();
    const player = game.players.p1;
    player.bonuses.roll.push({ id: 'roll', amount: 2, remaining_uses: 1 });
    player.bonuses.heal.push({ id: 'heal', amount: 2, remaining_uses: 1 });
    add_card(game, id);
    const random = t.mock.method(Math, 'random', () => 0.5);
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    });
    assert.equal(result.success, true);
    assert.equal(random.mock.callCount(), 0);
    assert.equal(player.stats.current.mana, 7);
    assert.equal(player.stats.current.vitality, 20);
    assert.equal(player.bonuses.roll.length, 1);
    assert.equal(player.bonuses.heal.length, 1);
    assert.equal(player.reliquary_cards[0].id, id);
    assert.match(game.combat_log.at(-1).text, new RegExp(`no effect: no ${alignment} Alignment`));
    random.mock.restore();
  }
});

test('Photosynthesis logs actual healing when the Monster is at maximum Vitality', t => {
  const game = battle_game();
  const player = game.players.p1;
  player.stats.current.vitality = 40;
  game.center_abode_slots[0] = { base_alignment: 'SUN', geomancy_on_top: null, covered_geomancies: [] };
  add_card(game, 'T023');
  t.mock.method(Math, 'random', () => 0.5);
  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(result.success, true);
  assert.equal(player.stats.current.vitality, 40);
  assert.match(game.combat_log.at(-1).text, /healed 0 Vitality \(40 -> 40\)/);
});

test('Spell payment and invalid configuration fail without moving cards or consuming bonuses', () => {
  for (const invalid of ['insufficient', 'owner', 'alignment', 'cost']) {
    const game = battle_game();
    add_card(game, 'T046');
    const player = game.players.p1;
    player.bonuses.mana.push({ id: 'cost', type: 'cost', amount: 1, remaining_uses: 1 });
    if (invalid === 'insufficient') player.stats.current.mana = 1;
    if (invalid === 'owner') player.hand_cards[0].owner_id = null;
    if (invalid === 'alignment') player.hand_cards[0].params.alignment = 'INVALID';
    if (invalid === 'cost') player.hand_cards[0].cost = { mana: 'variable' };
    const before = structuredClone(game);
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    });
    assert.equal(result.success, false, invalid);
    assert.deepEqual(game, before, invalid);
  }
});

test('Spell costs use cost bonuses and first-turn damage immunity', t => {
  const game = battle_game();
  game.current_battle_turn_number = 1;
  const player = game.players.p1;
  player.stats.current.mana = 0;
  player.bonuses.mana.push({ id: 'discount', type: 'cost', amount: -1, remaining_uses: 1 });
  player.bonuses.spell_damage.push({ id: 'damage', amount: 2, remaining_uses: 1 });
  add_card(game, 'T026');
  t.mock.method(Math, 'random', () => 0.5);
  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(result.success, true);
  assert.equal(player.stats.current.mana, 0);
  assert.deepEqual(player.bonuses.mana, []);
  assert.deepEqual(player.bonuses.spell_damage, []);
  assert.equal(game.players.p2.stats.current.vitality, 40);
  assert.match(game.combat_log.at(-1).text, /paid 0 mana.*dealt 0 Spell damage/);
});

test('an unaffordable set Spell stays face down on the Field', () => {
  const game = battle_game();
  game.players.p1.stats.current.mana = 0;
  add_card(game, 'T026');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: false
  }).success, true);
  game.current_battle_turn_number = 4;
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 1 }).error_code, 'INSUFFICIENT_RESOURCE');
  assert.deepEqual(game, before);
});

test('a lethal Spell is discarded and logged before the Battle ends', t => {
  const game = battle_game();
  game.match_wins_by_player_id.p1 = 1;
  game.players.p2.stats.current.vitality = 1;
  add_card(game, 'T026');
  t.mock.method(Math, 'random', () => 0.5);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(game.players.p2.stats.current.vitality, -2);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T026');
  assert.equal(game.combat_log.some(entry => /dealt 3 Spell damage/.test(entry.text)), true);
});

test('pending Spell damage finalizes and logs after serialized responses', () => {
  for (const choice of ['PASS', 'prevent', 'redirect']) {
    let game = battle_game();
    const card = { ...structuredClone(cards.techs.find(candidate => candidate.id === 'T026')),
      owner_id: 'p1', instance_id: `pending-${choice}`, is_face_down: false };
    game.players.p1.field_card_slots[0] = card;
    game.players.p1.bonuses.spell_damage.push({ id: 'T035', amount: 2, remaining_uses: 1 });
    assert.deepEqual(resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 3, defer_battle_end: true }, [
      { id: 'prevent', label: 'Prevent', effect: 'PREVENT' },
      { id: 'redirect', label: 'Redirect', effect: 'REDIRECT', target_player_id: 'p1' }
    ]), { pending: true });
    game.pending_interaction.continuation.played_effect = {
      player_id: 'p1', zone_index: 0,
      effect_result: { type: 'DAMAGE', target_id: 'p2', damage: { pending: true }, dice_rolls: [], payment: null }
    };
    game = JSON.parse(JSON.stringify(game));
    const result = handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice });
    const damage = choice === 'prevent' ? 0 : 5;
    const target = choice === 'redirect' ? 'p1' : 'p2';
    assert.equal(result.damage, damage);
    assert.equal(game.players.p1.field_card_slots[0], null);
    assert.equal(game.players.p1.reliquary_cards[0].instance_id, `pending-${choice}`);
    assert.match(
      game.combat_log.at(-1).text,
      new RegExp(`dealt ${damage} Spell damage to Player ${game.players[target].name}`)
    );
    if (choice === 'prevent') {
      assert.doesNotMatch(game.combat_log.at(-1).text, /Geoglyph/);
      assert.equal(game.players.p1.bonuses.spell_damage.length, 1);
    } else {
      assert.match(game.combat_log.at(-1).text, /damage bonuses: \+ 2 from Geoglyph/);
      assert.equal(game.players.p1.bonuses.spell_damage.length, 0);
    }
  }
});

test('Breath Weapon deals damage for unique Alignments and pays Faith', () => {
  const game = battle_game();
  game.players.p1.stats.current.faith = 2;
  game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
  game.center_abode_slots[1] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
  game.center_abode_slots[2] = { base_alignment: 'STAR', geomancy_on_top: null, covered_geomancies: [] };
  add_card(game, 'T030');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p1.stats.current.faith, 0);
  assert.equal(game.players.p2.stats.current.vitality, 37);
});

test('Necromancy uses the Reliquary size for damage and enforces its minimum cost', () => {
  const game = battle_game();
  game.players.p1.stats.current.mana = 4;
  for (let index = 0; index < 10; index += 1) {
    game.players.p1.reliquary_cards.push(choice_target('T002', 'p1'));
  }
  add_card(game, 'T044');
  game.players.p1.bonuses.mana.push({ id: 'cost-discount', type: 'cost', amount: -3 });
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p1.stats.current.mana, 0);
  assert.equal(game.players.p2.stats.current.vitality, 30);
  assert.equal(game.players.p1.reliquary_cards.length, 11);
});

test('Necromancy cannot be played below its minimum Mana cost', () => {
  const game = battle_game();
  game.players.p1.stats.current.mana = 3;
  for (let index = 0; index < 10; index += 1) {
    game.players.p1.reliquary_cards.push(choice_target('T002', 'p1'));
  }
  add_card(game, 'T044');
  const before = structuredClone(game);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).error_code, 'INSUFFICIENT_RESOURCE');
  assert.deepEqual(game, before);
});

test('turn-scoped stat bonuses apply to multiple Attacks and expire at turn end', t => {
  const game = battle_game();
  game.players.p1.stats.current.power = 4;
  game.players.p1.stats.current.speed = 1;
  add_card(game, 'T042');
  add_card(game, 'T002');
  add_card(game, 'T002');
  t.mock.method(Math, 'random', () => 0.4);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  for (let index = 0; index < 2; index += 1) {
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    });
    assert.equal(result.success, true);
    assert.equal(result.attack_result.modifiers.attacker_speed, 4);
    assert.equal(result.attack_result.damage, 7);
  }
  assert.equal(game.players.p1.bonuses.stats.power.length, 1);
  assert.equal(handle_battle_action(game, 'p1', 'END_TURN').success, true);
  assert.deepEqual(game.players.p1.bonuses.stats.power, []);
  assert.deepEqual(game.players.p1.bonuses.stats.speed, []);
});

test('configured successful rolls deal separate damage events', t => {
  const game = battle_game();
  game.players.p1.stats.current.faith = 4;
  game.center_abode_slots[0] = { base_alignment: 'METAL', geomancy_on_top: null, covered_geomancies: [] };
  game.players.p1.bonuses.spell_damage.push({ id: 'one-use', amount: 3, remaining_uses: 1 });
  add_card(game, 'T047');
  const rolls = [0.5, 0.75, 0.25];
  t.mock.method(Math, 'random', () => rolls.shift());
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p1.stats.current.faith, 0);
  assert.equal(game.players.p2.stats.current.vitality, 33);
  assert.match(game.combat_log.at(-1).text, /dealt 5 Spell damage.*dealt 2 Spell damage/);
});

test('Extinguish Life allows zero payment and uses the configured rounding direction', t => {
  const original = GAME_RULES.ROUND_UP;
  t.after(() => { GAME_RULES.ROUND_UP = original; });
  for (const [round_up, paid, expected_damage] of [[true, 3, 2], [false, 3, 1], [true, 0, 0]]) {
    GAME_RULES.ROUND_UP = round_up;
    let game = battle_game();
    game.players.p1.stats.current.vitality = 4;
    add_card(game, 'T045');
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).success, true);
    assert.deepEqual(game.pending_interaction.number, { minimum: 0, maximum: 3, resource: 'vitality' });
    game = choose(game, paid);
    assert.equal(game.players.p1.stats.current.vitality, 4 - paid);
    assert.equal(game.players.p2.stats.current.vitality, 40 - expected_damage);
  }
});

test('matching shuffle can select uncovered layers but not the replacement Abode', () => {
  let game = battle_game();
  const top = choice_target('T062');
  const lower = choice_target('T063');
  game.center_abode_slots[0] = {
    base_alignment: 'SUN', geomancy_on_top: top, covered_geomancies: [lower]
  };
  for (let index = 1; index < game.center_abode_slots.length; index += 1) {
    game.center_abode_slots[index] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
  }
  game.abode_deck = ['STAR'];
  add_card(game, 'T031');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  for (const choice of ['GEOMANCY:0', 'GEOMANCY:0', 'ABODE:0']) game = choose(game, choice);
  assert.deepEqual(game.pending_interaction.options.map(option => option.id), ['DONE']);
  game = choose(game, 'DONE');
  assert.equal(game.players.p2.monster_heart_cards.length, 2);
  assert.equal(game.players.p2.stats.current.vitality, 37);
});

test('discard-all counts other exposed cards and resumes through discard triggers', () => {
  let game = battle_game();
  game.players.p1.stats.current.faith = 3;
  game.players.p1.field_card_slots[1] = choice_target('T002', 'p1');
  game.players.p2.field_card_slots[0] = { ...choice_target('T035'), is_face_down: false };
  game.center_abode_slots[0] = {
    base_alignment: 'FIRE', geomancy_on_top: choice_target('T057'),
    covered_geomancies: [choice_target('T058')]
  };
  add_card(game, 'T048');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.player_id, 'p2');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'decrease' }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.center_abode_slots[0].geomancy_on_top.id, 'T058');
  assert.equal(game.players.p2.stats.current.vitality, 39);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T048');
  assert.equal(game.players.p1.stats.current.faith, 0);
});

test('variable payment uses the amount actually paid to reduce the chosen stat', () => {
  let game = battle_game();
  game.players.p1.bonuses.mana.push({ id: 'discount', type: 'cost', amount: -1, remaining_uses: 1 });
  game.players.p2.stats.current.power = 2;
  add_card(game, 'T032');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p1.hand_cards[0].id, 'T032');
  game = choose(game, 4);
  assert.equal(game.players.p1.stats.current.mana, 3);
  game = choose(game, 'power');
  assert.equal(game.players.p2.stats.current.power, 0);
  assert.equal(game.players.p1.reliquary_cards.at(-1).id, 'T032');
});

test('numeric payments enforce bounds, privacy, and cost modifiers without listing every amount', () => {
  for (const [offset, minimum] of [[-2, 1], [0, 1], [2, 3]]) {
    let game = battle_game();
    game.players.p1.stats.current.mana = 100000;
    if (offset !== 0) {
      game.players.p1.bonuses.mana.push({ id: 'cost', type: 'cost', amount: offset, remaining_uses: 1 });
    }
    game.players.p2.stats.current.power = 10;
    add_card(game, 'T032');
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).success, true);
    const own_view = create_player_state_view(game, 'p1').game.pending_interaction;
    assert.deepEqual(own_view.number, { minimum, maximum: 100000, resource: 'mana' });
    assert.equal(own_view.options, undefined);
    assert.equal(create_player_state_view(game, 'p2').game.pending_interaction.number, undefined);
    assert.ok(JSON.stringify(game.pending_interaction).length < 1000);
    const before = structuredClone(game);
    for (const choice of [minimum - 1, 100001, 1.5, '2', null]) {
      assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice }).error_code, 'INVALID_CHOICE');
      assert.deepEqual(game, before);
    }
    assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: minimum }).error_code, 'INVALID_PLAYER');
    game = choose(game, minimum);
    assert.equal(game.players.p1.stats.current.mana, 100000 - minimum);
    assert.deepEqual(game.players.p1.bonuses.mana, []);
    game = choose(game, 'power');
    assert.equal(game.players.p2.stats.current.power, 10 - Math.max(0, minimum - 2));
  }
});

test('numeric Vitality payment allows zero and rejects the last Vitality', () => {
  let game = battle_game();
  game.players.p1.stats.current.vitality = 1;
  add_card(game, 'T045');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.deepEqual(game.pending_interaction.number, { minimum: 0, maximum: 0, resource: 'vitality' });
  const before = structuredClone(game);
  for (const choice of [-1, 1, 0.5, '0', null]) {
    assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice }).error_code, 'INVALID_CHOICE');
    assert.deepEqual(game, before);
  }
  game = choose(game, 0);
  assert.equal(game.players.p1.stats.current.vitality, 1);
});

test('variable payment can spend all available Mana after a discount', () => {
  let game = battle_game();
  game.players.p1.bonuses.mana.push({ id: 'discount', type: 'cost', amount: -2, remaining_uses: 1 });
  game.players.p2.stats.current.power = 10;
  add_card(game, 'T032');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  game = choose(game, 7);
  assert.equal(game.players.p1.stats.current.mana, 0);
  game = choose(game, 'power');
  assert.equal(game.players.p2.stats.current.power, 5);
});

test('unaffordable variable payment leaves the card and bonuses unchanged', () => {
  const game = battle_game();
  game.players.p1.stats.current.mana = 1;
  game.players.p1.bonuses.mana.push({ id: 'cost', type: 'cost', amount: 1, remaining_uses: 1 });
  add_card(game, 'T032');
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).error_code, 'INSUFFICIENT_RESOURCE');
  assert.deepEqual(game, before);
});

test('multi-resource payment draws per selected cost and cannot spend the last Vitality', () => {
  let game = battle_game();
  game.players.p1.stats.current.mana = 1;
  game.players.p1.stats.current.faith = 1;
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.monster_heart_cards.push(choice_target('T002', 'p1'), choice_target('T003', 'p1'));
  add_card(game, 'T056');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.deepEqual(
    game.pending_interaction.options.map(option => [option.id, option.disabled]),
    [['mana', false], ['faith', false], ['vitality', true]]
  );
  assert.equal(game.pending_interaction.selection.minimum, 1);
  assert.equal(game.pending_interaction.selection.maximum, 2);
  game = choose(game, ['mana', 'faith']);
  assert.equal(game.players.p1.stats.current.vitality, 1);
  assert.equal(game.players.p1.stats.current.mana, 0);
  assert.equal(game.players.p1.stats.current.faith, 0);
  assert.equal(game.players.p1.hand_cards.length, 2);
  assert.match(game.combat_log.at(-1).text, /paid 1 mana.*paid 1 faith.*drew 2 cards/);
});

test('Offerings pays all selected resources from one popup and rejects invalid multi-selection', () => {
  const game = battle_game();
  game.players.p1.stats.current.mana = 2;
  game.players.p1.stats.current.faith = 2;
  game.players.p1.stats.current.vitality = 3;
  game.players.p1.monster_heart_cards.push(
    choice_target('T002', 'p1'),
    choice_target('T003', 'p1'),
    choice_target('T004', 'p1')
  );
  add_card(game, 'T056');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  pass_counter_responses(game);

  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: ['mana', 'mana']
  }).error_code, 'INVALID_CHOICE');
  assert.deepEqual(game, before);

  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', {
    choice: ['mana', 'faith', 'vitality']
  }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.mana, 1);
  assert.equal(game.players.p1.stats.current.faith, 1);
  assert.equal(game.players.p1.stats.current.vitality, 2);
  assert.equal(game.players.p1.hand_cards.length, 3);
  assert.match(game.combat_log.at(-1).text, /drew 3 cards/);
});

test('new Spells resolve when activated from a set Field slot', () => {
  const scenarios = [
    ['T030', []], ['T031', ['DONE']], ['T032', [3, 'power']], ['T042', []],
    ['T044', []], ['T045', [0]], ['T047', []], ['T048', []], ['T056', [['mana']]]
  ];
  for (const [id, choices] of scenarios) {
    let game = battle_game();
    game.players.p1.stats.current.mana = 20;
    game.players.p1.stats.current.faith = 20;
    game.players.p1.monster_heart_cards.push(choice_target('T002', 'p1'));
    add_card(game, id);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: false
    }).success, true, id);
    game.current_battle_turn_number = 3;
    assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 0 }).success, true, id);
    for (const choice of choices) game = choose(game, choice);
    assert.equal(game.pending_interaction, null, id);
    assert.equal(game.players.p1.field_card_slots[0], null, id);
    assert.equal(game.players.p1.reliquary_cards.at(-1).id, id, id);
  }
});

test('Venus Light deals damage, mills both Hearts, and blocks only the opponent for the turn', t => {
  const game = battle_game();
  game.players.p1.stats.current.faith = 3;
  game.players.p1.monster_heart_cards.push(choice_target('T002', 'p1'));
  game.players.p2.monster_heart_cards.push(choice_target('T003', 'p2'));
  game.players.p2.field_card_slots[0] = {
    ...structuredClone(cards.techs.find(entry => entry.id === 'T001')),
    owner_id: 'p2',
    instance_id: 'venus-pure-field',
    is_face_down: true
  };
  add_card(game, 'T052');
  t.mock.method(Math, 'random', () => 0);

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_RESPONSE');
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'PASS'
  }).success, true);
  assert.equal(game.pending_interaction.continuation.type, 'COUNTER_RESPONSE');
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', {
    choice: 'PASS'
  }).success, true);

  assert.equal(game.players.p1.stats.current.faith, 0);
  assert.equal(game.players.p2.stats.current.vitality, 35);
  assert.equal(game.players.p1.reliquary_cards.some(entry => entry.id === 'T002'), true);
  assert.equal(game.players.p2.reliquary_cards.some(entry => entry.id === 'T003'), true);
  assert.equal(game.players.p2.flags.damage_blocked_turn, 2);
  assert.equal(resolve_damage(game, 'SPELL', 'p1', 'p2', {
    amount: 3, damage_bonuses: []
  }), 0);
  assert.equal(resolve_damage(game, 'SPELL', 'p2', 'p1', {
    amount: 3, damage_bonuses: []
  }), 3);
  game.players.p2.field_card_slots[0] = null;
  game.current_battle_turn_number = 3;
  assert.equal(resolve_damage(game, 'SPELL', 'p1', 'p2', {
    amount: 3, damage_bonuses: []
  }), 3);
  assert.equal(game.combat_log.some(entry => (
    entry.action === 'PLAY_EFFECT'
    && /milled 1 card from each Monster Heart/.test(entry.text)
    && /prevented/.test(entry.text)
  )), true);
});

test('Venus Light is unavailable after the opponent has already taken Damage this turn', () => {
  const game = battle_game();
  game.players.p1.stats.current.faith = 3;
  game.players.p2.flags.damage_taken_turn = game.current_battle_turn_number;
  add_card(game, 'T052');

  assert.equal(create_player_state_view(game, 'p1').game.battleCardOptions[0].canPlay, false);
  const before = structuredClone(game);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).error_code, 'OPPONENT_ALREADY_DAMAGED');
  assert.deepEqual(game, before);
});

test('Accumulation and Latte Stones use the highest override before Psychic Damage adjustments', () => {
  const game = battle_game();
  const player = game.players.p1;
  player.stats.current.mana = 20;
  player.monster_heart_cards = [2, 3, 4, 5, 6, 7].map(number => (
    choice_target(`T00${number}`, 'p1')
  ));
  add_card(game, 'T055');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  add_card(game, 'T033');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(get_battle_turn_draw_count(player), 4);

  game.active_player_id = 'p2';
  game.players.p2.stats.current.mana = 3;
  game.players.p2.hand_cards.push(choice_target('T028', 'p2'));
  assert.equal(handle_battle_action(game, 'p2', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(get_battle_turn_draw_count(player), 3);
  assert.equal(draw_at_battle_turn_start(game, 'p1').length, 3);
  assert.match(game.combat_log.at(-1).text, /drew 3 cards \(draw override 4 from Accumulation; - 1 from Psychic Damage\)/);
  assert.doesNotMatch(game.combat_log.at(-1).text, /Latte Stones/);
  assert.deepEqual(player.draw_modifiers.map(modifier => modifier.id), ['T033']);
  assert.equal(get_battle_turn_draw_count(player), 3);

  game.active_player_id = 'p1';
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_FIELD_CARD', { zoneIndex: 0 }).success, true);
  assert.equal(get_battle_turn_draw_count(player), GAME_RULES.BATTLE_STARTING_DRAW_COUNT);
});

test('turn-start draw overrides and additions stack and expire after a zero draw', () => {
  const game = battle_game();
  const player = game.players.p1;
  player.monster_heart_cards = [choice_target('T002', 'p1'), choice_target('T003', 'p1')];
  player.draw_modifiers.push(
    { id: 'T033', target: 'TURN_START_DRAW', operation: 'SET_BASELINE', value: 3, remaining_uses: 1 },
    { id: 'T055', target: 'TURN_START_DRAW', operation: 'SET_BASELINE', value: 4, remaining_uses: 1 },
    { id: 'T028', target: 'TURN_START_DRAW', operation: 'ADD', value: -3, remaining_uses: 1 },
    { id: 'T028', target: 'TURN_START_DRAW', operation: 'ADD', value: -2, remaining_uses: 1 }
  );
  assert.equal(get_battle_turn_draw_count(player), 0);
  assert.equal(draw_at_battle_turn_start(game, 'p1').length, 0);
  assert.match(game.combat_log.at(-1).text, /drew 0 cards \(draw override 4 from Accumulation; - 3 from Psychic Damage; - 2 from Psychic Damage\)/);
  assert.deepEqual(player.draw_modifiers, []);
  assert.equal(get_battle_turn_draw_count(player), GAME_RULES.BATTLE_STARTING_DRAW_COUNT);
});

test('a zero draw override remains visible while a zero additive modifier is omitted', () => {
  const game = battle_game();
  game.players.p1.stats.current.mana = 10;
  add_card(game, 'T055');
  game.players.p1.hand_cards[0].params.effects[0].value = 0;
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.match(game.combat_log.at(-1).text, /next turn draw set to 0/);

  add_card(game, 'T028');
  game.players.p1.hand_cards[0].params.effects[0].value = 0;
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.doesNotMatch(game.combat_log.at(-1).text, /modified by 0/);
  assert.equal(game.combat_log.some(entry => /lost 2 Vitality/.test(entry.text)), true);
  assert.equal(draw_at_battle_turn_start(game, 'p1').length, 0);
  assert.match(game.combat_log.at(-1).text, /drew 0 cards \(draw override 0 from Accumulation\)/);
});

test('Psychic Damage immediately causes direct Vitality loss despite first-turn immunity', () => {
  const game = battle_game();
  game.current_battle_turn_number = 1;
  game.players.p1.bonuses.spell_damage.push({ id: 'bonus', amount: 5, remaining_uses: 1 });
  add_card(game, 'T028');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p2.stats.current.vitality, 38);
  assert.equal(game.players.p1.bonuses.spell_damage.length, 1);
  assert.equal(get_battle_turn_draw_count(game.players.p2), 1);
  assert.match(game.combat_log.at(-1).text, /lost 2 Vitality/);
});

test('lethal Psychic Damage finishes the card and clears Battle draw modifiers', () => {
  const game = battle_game();
  game.players.p2.stats.current.vitality = 2;
  add_card(game, 'T028');
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.deepEqual(game.players.p2.draw_modifiers, []);
  assert.equal(game.players.p1.draft_pool_cards.some(card => card.id === 'T028'), true);
  assert.equal(game.combat_log.some(entry => /lost 2 Vitality/.test(entry.text)), true);
});

test('Psychic Damage penalties stack on the next turn and then expire', () => {
  const game = battle_game();
  game.players.p2.monster_heart_cards = [2, 3, 4].map(number => choice_target(`T00${number}`, 'p2'));
  for (let index = 0; index < 2; index += 1) {
    add_card(game, 'T028');
    game.players.p1.hand_cards[0].instance_id = `psychic-${index}`;
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    }).success, true);
  }
  assert.equal(game.players.p2.stats.current.vitality, 36);
  assert.equal(handle_battle_action(game, 'p1', 'END_TURN').success, true);
  assert.equal(game.players.p2.hand_cards.length, 0);
  assert.deepEqual(game.players.p2.draw_modifiers, []);
  assert.equal(get_battle_turn_draw_count(game.players.p2), GAME_RULES.BATTLE_STARTING_DRAW_COUNT);
});

test('draw modifier cards activate correctly from set Field slots', () => {
  for (const id of ['T028', 'T033', 'T055']) {
    const game = battle_game();
    add_card(game, id);
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: false
    }).success, true);
    assert.deepEqual(game.players.p1.draw_modifiers, []);
    assert.deepEqual(game.players.p2.draw_modifiers, []);
    game.current_battle_turn_number += 1;
    assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 0 }).success, true);
    const target = id === 'T028' ? game.players.p2 : game.players.p1;
    assert.equal(target.draw_modifiers.length, 1, id);
    assert.equal(target.draw_modifiers[0].value, id === 'T028' ? -1 : id === 'T033' ? 3 : 4);
  }
});

test('each Latte Stones modifier follows its own Field card', () => {
  const game = battle_game();
  for (let index = 0; index < 2; index += 1) {
    add_card(game, 'T033');
    game.players.p1.hand_cards[0].instance_id = `latte-${index}`;
    assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: index, faceUp: true
    }).success, true);
  }
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_FIELD_CARD', { zoneIndex: 0 }).success, true);
  assert.equal(get_battle_turn_draw_count(game.players.p1), 3);
  assert.equal(handle_battle_action(game, 'p1', 'DISCARD_FIELD_CARD', { zoneIndex: 1 }).success, true);
  assert.equal(get_battle_turn_draw_count(game.players.p1), GAME_RULES.BATTLE_STARTING_DRAW_COUNT);
});
