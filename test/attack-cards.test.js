const test = require('node:test');
const assert = require('node:assert/strict');
const GAME_RULES = require('../constants');
const cards = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { attack, calculate_temporary_state, count_alignment, handle_battle_action } = require('../phases/battle-phase');
const { create_player_state_view } = require('../state-view');

function battle_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p1';
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    player.selected_monster = cards.monsters[0];
    player.stats.current.vitality = 40;
    player.stats.current.maximum_vitality = 40;
  }
  return game;
}

function card(id) {
  return structuredClone(cards.techs.find(tech => tech.id === id));
}

test('Seafood Meal modifies the next accuracy roll across 50 seeded random attacks', t => {
  const game = battle_game();
  game.rules.enable_battle_consumables = true;
  const attacker = game.players.p1;
  const defender = game.players.p2;
  let state = 0x7120a3;
  const random_integer = (minimum, maximum) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return minimum + Math.floor(state / 0x100000000 * (maximum - minimum + 1));
  };
  let random_value = 0;
  t.mock.method(Math, 'random', () => random_value);
  for (let index = 0; index < 50; index += 1) {
    const raw = random_integer(1, 20);
    const speed = random_integer(0, 8);
    const opposing_speed = random_integer(0, 8);
    const power = random_integer(0, 20);
    const resolve = random_integer(0, 20);
    Object.assign(attacker.stats.current, { vitality: 14, maximum_vitality: 16, speed, power });
    Object.assign(defender.stats.current, { vitality: 100, maximum_vitality: 100, speed: opposing_speed, resolve });
    attacker.inventory_items.push(structuredClone(cards.items.find(item => item.id === 'I003')));
    random_value = 0;
    assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0 }).roll_bonus, 3);
    random_value = (raw - 0.5) / 20;
    attacker.hand_cards.push({ ...card('T002'), owner_id: 'p1', instance_id: `meal-attack-${index}` });
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 0, faceUp: true });
    const total = raw + 3 + speed - opposing_speed;
    const outcome = total >= 14 ? 'CRIT' : total >= 8 ? 'HIT' : 'MISS';
    const damage = outcome === 'MISS' ? 0 : Math.max(0, power - resolve) * (outcome === 'CRIT' ? 2 : 1);
    assert.equal(result.attack_result.total, total);
    assert.equal(result.attack_result.outcome, outcome);
    assert.equal(result.attack_result.damage, damage);
    assert.deepEqual(attacker.bonuses.roll, []);
    assert.match(game.combat_log.at(-1).text, /\+ 3 from Seafood Meal/);
  }
});

for (const [card_id, hit_threshold, crit_threshold, speed_multiplier] of [
  ['T002', 8, 14, 1],
  ['T003', 5, 17, 1],
  ['T004', 3, 6, 1],
  ['T005', 5, 7, 1],
  ['T006', 10, 17, 1],
  ['T007', 3, 20, 1],
  ['T008', 15, 16, 2],
  ['T009', 7, 11, 1],
  ['T049', 7, 18, 1]
]) {
  test(`${card_id} matches its formulas across 50 seeded random attacks`, t => {
    const seed = 0x12340000 + Number(card_id.slice(1));
    let random_state = seed;
    const random_integer = (minimum, maximum) => {
      random_state = (Math.imul(random_state, 1664525) + 1013904223) >>> 0;
      return minimum + Math.floor(random_state / 0x100000000 * (maximum - minimum + 1));
    };

    for (let iteration = 0; iteration < 50; iteration += 1) {
      const desired_outcome = ['MISS', 'HIT', 'CRIT'][iteration % 3];
      let accuracy_roll, attacker_speed, defender_speed, accuracy, outcome;
      do {
        accuracy_roll = random_integer(1, 20);
        attacker_speed = random_integer(0, 8);
        defender_speed = random_integer(0, 8);
        accuracy = accuracy_roll + speed_multiplier * attacker_speed - defender_speed;
        outcome = accuracy >= crit_threshold ? 'CRIT' : accuracy >= hit_threshold ? 'HIT' : 'MISS';
      } while (outcome !== desired_outcome);

      const attacker_power = random_integer(0, 20);
      const attacker_resolve = random_integer(0, 20);
      const defender_power = random_integer(0, 20);
      const defender_resolve = random_integer(0, 20);
      const game = battle_game();
      const attacker = game.players.p1;
      const defender = game.players.p2;
      Object.assign(attacker.stats.current, {
        power: attacker_power, resolve: attacker_resolve, speed: attacker_speed,
        vitality: 40, maximum_vitality: 80
      });
      Object.assign(defender.stats.current, {
        power: defender_power, resolve: defender_resolve, speed: defender_speed,
        vitality: 80, maximum_vitality: 80
      });
      const alignments = game.center_abode_slots.map(() => (
        ['WATER', 'FOREST', 'METAL'][random_integer(0, 2)]
      ));
      game.center_abode_slots = alignments.map(base_alignment => ({
        base_alignment, geomancy_on_top: null, covered_geomancies: []
      }));
      const forest_count = alignments.filter(alignment => alignment === 'FOREST').length;
      const metal_count = alignments.filter(alignment => alignment === 'METAL').length;
      const impact_roll = random_integer(1, 12);
      const stinger_rolls = [random_integer(1, 4), random_integer(1, 4)];
      const random_values = [(accuracy_roll - 0.5) / 20];
      let expected_damage = 0;
      let expected_attacker_power = attacker_power;
      let expected_defender_power = defender_power;
      let expected_defender_resolve = defender_resolve;
      let expected_attacker_vitality = 40;
      const expected_effects = [];

      if (outcome !== 'MISS') {
        switch (card_id) {
          case 'T002':
            expected_damage = Math.max(0, attacker_power - defender_resolve) * (outcome === 'CRIT' ? 2 : 1);
            break;
          case 'T003':
            expected_damage = Math.max(0, attacker_power - defender_resolve
              + (outcome === 'CRIT' ? 2 + impact_roll : 0));
            if (outcome === 'CRIT') random_values.push((impact_roll - 0.5) / 12);
            break;
          case 'T004':
            expected_damage = Math.max(0, attacker_power - 3 - defender_resolve);
            if (outcome === 'CRIT') {
              expected_attacker_power += 2;
              expected_effects.push(['STAT_CHANGE', 'p1', 'after_damage', 'power', attacker_power, expected_attacker_power]);
            }
            break;
          case 'T005':
            if (outcome === 'CRIT') {
              expected_defender_resolve = Math.max(0, defender_resolve - 1);
              expected_effects.push(['STAT_CHANGE', 'p2', 'before_damage', 'resolve', defender_resolve, expected_defender_resolve]);
            }
            expected_damage = Math.max(0, attacker_power - expected_defender_resolve);
            break;
          case 'T006': {
            const power_during_damage = Math.max(0, defender_power - (outcome === 'CRIT' ? 1 : 0));
            expected_damage = Math.max(0, attacker_power - power_during_damage);
            expected_defender_power = Math.max(0, power_during_damage - 1);
            if (outcome === 'CRIT') {
              expected_effects.push(['STAT_CHANGE', 'p2', 'before_damage', 'power', defender_power, power_during_damage]);
            }
            expected_effects.push(['STAT_CHANGE', 'p2', 'after_damage', 'power', power_during_damage, expected_defender_power]);
            break;
          }
          case 'T007': {
            const damage_rolls = stinger_rolls.slice(0, outcome === 'CRIT' ? 2 : 1);
            expected_damage = damage_rolls.reduce((sum, roll) => sum + roll, 0);
            random_values.push(...damage_rolls.map(roll => (roll - 0.5) / 4));
            break;
          }
          case 'T008':
            expected_damage = Math.max(0, attacker_resolve - 2
              + (outcome === 'CRIT' ? metal_count : 0) - defender_resolve);
            break;
          case 'T009':
            expected_damage = Math.max(0, attacker_power - 2 + forest_count - defender_resolve);
            if (outcome === 'CRIT') {
              const half_damage = expected_damage / 2;
              expected_attacker_vitality += GAME_RULES.ROUND_UP
                ? Math.ceil(half_damage) : Math.floor(half_damage);
              expected_effects.push(['HEAL_DAMAGE', 'p1', 'after_damage', 'vitality', 40, expected_attacker_vitality]);
            }
            break;
          case 'T049':
            expected_damage = Math.max(0, attacker_power - defender_resolve
              + (outcome === 'CRIT' ? attacker_speed : 0));
            if (outcome === 'CRIT') {
              expected_attacker_vitality -= 1;
              expected_effects.push(['VITALITY_LOSS', 'p1', 'after_damage', 'vitality', 40, expected_attacker_vitality]);
            }
            break;
          default:
            assert.fail(`Missing formula for ${card_id}`);
        }
      }

      const context = `${card_id}, seed ${seed}, iteration ${iteration}`;
      const random = t.mock.method(Math, 'random', () => {
        assert.ok(random_values.length > 0, `${context}: unexpected die roll`);
        return random_values.shift();
      });
      const result = attack(game, 'p1', card(card_id));
      random.mock.restore();
      assert.equal(random_values.length, 0, `${context}: missing die roll`);
      assert.equal(result.total, accuracy, `${context}: accuracy`);
      assert.equal(result.outcome, outcome, `${context}: outcome`);
      assert.equal(result.damage, expected_damage, `${context}: damage`);
      assert.deepEqual(result.effect_changes.map(effect => [
        effect.type, effect.player_id, effect.timing, effect.stat, effect.before, effect.after
      ]), expected_effects, `${context}: effect changes`);
      assert.equal(defender.stats.current.vitality, 80 - expected_damage, `${context}: defender Vitality`);
      assert.equal(attacker.stats.current.vitality, expected_attacker_vitality, `${context}: attacker Vitality`);
      assert.equal(attacker.stats.current.power, expected_attacker_power, `${context}: attacker Power`);
      assert.equal(attacker.stats.current.resolve, attacker_resolve, `${context}: attacker Resolve`);
      assert.equal(defender.stats.current.power, expected_defender_power, `${context}: defender Power`);
      assert.equal(defender.stats.current.resolve, expected_defender_resolve, `${context}: defender Resolve`);
    }
  });
}

test('playing an Attack from hand resolves and discards it on a miss or crit', t => {
  for (const [roll, outcome, damage, turn] of [[0, 'MISS', 0, 2], [13 / 20, 'CRIT', 10, 2], [13 / 20, 'CRIT', 0, 1]]) {
    const game = battle_game();
    game.current_battle_turn_number = turn;
    const player = game.players.p1;
    player.stats.current.power = 8;
    game.players.p2.stats.current.resolve = 3;
    player.hand_cards.push({ ...card('T002'), owner_id: 'p1', instance_id: `slash-${outcome}` });
    t.mock.method(Math, 'random', () => roll);
    assert.equal(create_player_state_view(game, 'p1').game.battleCardOptions[0].canPlay, true);
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 1, faceUp: true
    });
    assert.equal(result.success, true);
    assert.equal(result.attack_result.outcome, outcome);
    assert.equal(result.attack_result.damage, damage);
    assert.equal(player.hand_cards.length, 0);
    assert.equal(player.field_card_slots[1], null);
    assert.equal(player.reliquary_cards[0].instance_id, `slash-${outcome}`);
    assert.equal(player.reliquary_cards[0].is_face_down, true);
    assert.match(game.combat_log.at(-1).text, new RegExp(`${outcome}.*${damage} Attack damage`));
    t.mock.restoreAll();
  }
});

test('Attack play logs modifier and damage dice with their individual rolls and bonuses', t => {
  for (const [id, random_values, roll_uses, expected_dice, expected_damage] of [
    ['T003', [16 / 20, 3 / 12], 2, {
      player_id: 'p1', purpose: 'power', expression: '1d12',
      rolls: [{ raw: 4, bonus: 1, value: 5, bonus_sources: [{ id: 'T035', amount: 1 }] }], total: 5
    }, 7],
    ['T007', [18 / 20, 0, 3 / 4], 3, {
      player_id: 'p1', purpose: 'damage', expression: '2d4',
      rolls: [
        { raw: 1, bonus: 1, value: 2, bonus_sources: [{ id: 'T035', amount: 1 }] },
        { raw: 4, bonus: 1, value: 5, bonus_sources: [{ id: 'T035', amount: 1 }] }
      ], total: 7
    }, 7]
  ]) {
    const game = battle_game();
    const player = game.players.p1;
    player.bonuses.roll.push({ id: 'T035', amount: 1, remaining_uses: roll_uses });
    player.hand_cards.push({ ...card(id), owner_id: 'p1', instance_id: id });
    t.mock.method(Math, 'random', () => random_values.shift());
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    });
    assert.equal(result.attack_result.outcome, 'CRIT');
    assert.equal(result.attack_result.damage, expected_damage);
    assert.deepEqual(result.attack_result.dice_rolls, [expected_dice]);
    const log = create_player_state_view(game, 'p2').game.combat_log.at(-1);
    assert.deepEqual(log.result.dice_rolls, [expected_dice]);
    assert.ok(log.text.includes(expected_dice.expression));
    for (const roll of expected_dice.rolls) {
      assert.ok(log.text.includes(`${roll.raw} + ${roll.bonus} from Geoglyph = ${roll.value}`));
    }
    assert.equal(random_values.length, 0);
    t.mock.restoreAll();
  }
});

test('missed Attacks do not roll or log card-effect dice', t => {
  const game = battle_game();
  const rolls = [0];
  const random = t.mock.method(Math, 'random', () => rolls.shift());
  game.players.p1.hand_cards.push({ ...card('T007'), owner_id: 'p1', instance_id: 'stinger-miss' });
  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(result.attack_result.outcome, 'MISS');
  assert.deepEqual(result.attack_result.dice_rolls, []);
  assert.deepEqual(game.combat_log.at(-1).result.dice_rolls, []);
  assert.doesNotMatch(game.combat_log.at(-1).text, /1d4|2d4/);
  assert.equal(rolls.length, 0);
  assert.equal(random.mock.callCount(), 1);
});

test('Attack dice identify a defender stat modifier and do not log fixed values as rolls', t => {
  const game = battle_game();
  const rolls = [4 / 20, 1 / 4];
  t.mock.method(Math, 'random', () => rolls.shift());
  game.players.p1.stats.current.power = 10;
  const custom_card = card('T003');
  custom_card.params.attack.on_hit.modifiers = [
    { target: 'attacker', stat: 'power', type: 'DICE', dice: '2' },
    { target: 'defender', stat: 'resolve', type: 'DICE', dice: '1d4' }
  ];
  const result = attack(game, 'p1', custom_card);
  assert.equal(result.damage, 10);
  assert.deepEqual(result.dice_rolls, [{
    player_id: 'p2', purpose: 'resolve', expression: '1d4',
    rolls: [{ raw: 2, bonus: 0, value: 2 }], total: 2
  }]);
  assert.equal(rolls.length, 0);
});

test('Overwhelm cannot reduce the defender Power below zero', t => {
  const game = battle_game();
  t.mock.method(Math, 'random', () => 16 / 20);
  game.players.p1.stats.current.power = 4;
  game.players.p2.stats.current.power = 0;
  const result = attack(game, 'p1', card('T006'));
  assert.equal(result.outcome, 'CRIT');
  assert.equal(result.damage, 4);
  assert.equal(game.players.p2.stats.current.power, 0);
});

test('set Attacks can only be activated on a later turn and use the same resolution', t => {
  const game = battle_game();
  const player = game.players.p1;
  player.stats.current.power = 8;
  game.players.p2.stats.current.resolve = 3;
  player.hand_cards.push({ ...card('T002'), owner_id: 'p1', instance_id: 'set-slash' });
  t.mock.method(Math, 'random', () => 13 / 20);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 1, faceUp: false
  }).success, true);
  assert.deepEqual(create_player_state_view(game, 'p1').game.activatableFieldSlots, []);
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 1 }).error_code, 'CARD_NOT_READY');
  game.current_battle_turn_number += 1;
  game.active_player_id = 'p2';
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 1 }).error_code, 'INVALID_ACTIVE_PLAYER');
  game.current_battle_turn_number += 1;
  game.active_player_id = 'p1';
  assert.deepEqual(create_player_state_view(game, 'p1').game.activatableFieldSlots, [1]);
  const result = handle_battle_action(game, 'p1', 'ACTIVATE_FIELD_CARD', { zoneIndex: 1 });
  assert.equal(result.attack_result.outcome, 'CRIT');
  assert.equal(result.attack_result.damage, 10);
  assert.equal(player.field_card_slots[1], null);
  assert.equal(player.reliquary_cards[0].instance_id, 'set-slash');
});

test('unimplemented Tech subtypes fail without moving cards', () => {
  for (const id of ['T001', 'T036']) {
    const game = battle_game();
    game.players.p1.hand_cards.push({ ...card(id), owner_id: 'p1', instance_id: id });
    const before = structuredClone(game);
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    });
    assert.equal(result.error_code, 'BATTLE_CARD_PLAY_NOT_IMPLEMENTED', id);
    assert.deepEqual(game, before, id);
  }
});

test('card play finishes before checking simultaneous defeat', t => {
  const game = battle_game();
  const attacker = game.players.p1;
  attacker.stats.current.vitality = 1;
  attacker.stats.current.power = 8;
  game.players.p2.stats.current.vitality = 3;
  attacker.hand_cards.push({ ...card('T049'), owner_id: 'p1', instance_id: 'raptor' });
  t.mock.method(Math, 'random', () => 17 / 20);
  const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  });
  assert.equal(result.attack_result.outcome, 'CRIT');
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.deepEqual(game.match_wins_by_player_id, { p1: 0, p2: 0 });
  assert.equal(attacker.draft_pool_cards.filter(entry => entry.instance_id === 'raptor').length, 1);
  assert.equal(game.combat_log.some(entry => entry.action === 'PLAY_ATTACK'), true);
  assert.equal(game.combat_log.at(-1).action, 'BATTLE_RESULT');
});

test('a pending Attack finishes and is discarded after the response', t => {
  for (const choice of ['PASS', 'prevent']) {
    let game = battle_game();
    const player = game.players.p1;
    player.stats.current.power = 8;
    const attack_card = { ...card('T002'), owner_id: 'p1', instance_id: `pending-${choice}`, is_face_down: false };
    player.field_card_slots[0] = attack_card;
    t.mock.method(Math, 'random', () => 13 / 20);
    const attack_result = attack(game, 'p1', attack_card, [
      { id: 'prevent', label: 'Prevent', effect: 'PREVENT' }
    ], true);
    game.pending_interaction.continuation.played_attack = {
      player_id: 'p1', zone_index: 0, attack_result
    };
    game = JSON.parse(JSON.stringify(game));
    const result = handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice });
    assert.equal(result.damage, choice === 'PASS' ? 16 : 0);
    assert.equal(game.players.p1.field_card_slots[0], null);
    assert.equal(game.players.p1.reliquary_cards[0].instance_id, `pending-${choice}`);
    assert.match(game.combat_log.at(-1).text, new RegExp(`${result.damage} Attack damage`));
    t.mock.restoreAll();
  }
});

test('Attack logs identify stacked nonzero roll, stat, and damage bonus sources', t => {
  const game = battle_game();
  const player = game.players.p1;
  player.stats.current.power = 8;
  player.bonuses.roll.push(
    { id: 'T035', amount: 2, remaining_uses: 1 },
    { id: 'I012', amount: -1, remaining_uses: 1 },
    { id: 'T033', amount: 0, remaining_uses: 1 }
  );
  player.bonuses.stats.speed.push({ id: 'T042', amount: 3, remaining_uses: 1, scope: 'ATTACK' });
  player.bonuses.stats.power.push({ id: 'T042', amount: 3, remaining_uses: 1 });
  player.bonuses.attack_damage.push({ id: 'I012', amount: 2, remaining_uses: 1 });
  player.hand_cards.push({ ...card('T002'), owner_id: 'p1', instance_id: 'logged-attack' });
  t.mock.method(Math, 'random', () => 0.6);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  const text = game.combat_log.at(-1).text;
  assert.match(text, /13 \+ 2 from Geoglyph - 1 from Slingstone = 14/);
  assert.match(text, /accuracy Speed \+ 3 from Super Combination/);
  assert.match(text, /power \+ 3 from Super Combination/);
  assert.match(text, /damage bonuses: \+ 2 from Slingstone/);
  assert.doesNotMatch(text, /Latte Stones|\+ 0|- 0/);
});

test('Attack dice survive a serialized damage response and appear in the final log', t => {
  let game = battle_game();
  const attack_card = { ...card('T007'), owner_id: 'p1', instance_id: 'pending-stinger', is_face_down: false };
  game.players.p1.field_card_slots[0] = attack_card;
  const rolls = [19 / 20, 0, 3 / 4];
  t.mock.method(Math, 'random', () => rolls.shift());
  const attack_result = attack(game, 'p1', attack_card, [
    { id: 'prevent', label: 'Prevent', effect: 'PREVENT' }
  ], true);
  game.pending_interaction.continuation.played_attack = {
    player_id: 'p1', zone_index: 0, attack_result
  };
  game = JSON.parse(JSON.stringify(game));
  const result = handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'prevent' });
  assert.equal(result.damage, 0);
  assert.match(game.combat_log.at(-1).text, /2d4: \[1, 4\] = 5/);
  assert.deepEqual(game.combat_log.at(-1).result.dice_rolls, attack_result.dice_rolls);
  assert.equal(rolls.length, 0);
});

test('Attack logs show actual stat changes in order after serialized responses', t => {
  for (const choice of ['PASS', 'prevent', 'redirect']) {
    let game = battle_game();
    game.players.p1.name = 'Attacker';
    game.players.p2.name = 'Defender';
    game.players.p1.stats.current.power = 3;
    game.players.p2.stats.current.power = 1;
    const attack_card = { ...card('T006'), owner_id: 'p1', instance_id: `overwhelm-${choice}`, is_face_down: false };
    game.players.p1.field_card_slots[0] = attack_card;
    t.mock.method(Math, 'random', () => 16 / 20);
    const attack_result = attack(game, 'p1', attack_card, [
      { id: 'prevent', label: 'Prevent', effect: 'PREVENT' },
      { id: 'redirect', label: 'Redirect', effect: 'REDIRECT', target_player_id: 'p1' }
    ], true);
    assert.equal(game.players.p2.stats.current.power, 0);
    assert.equal(game.combat_log.length, 0);
    game.pending_interaction.continuation.played_attack = {
      player_id: 'p1', zone_index: 0, attack_result
    };
    game = JSON.parse(JSON.stringify(game));
    const result = handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice });
    const damage = choice === 'prevent' ? 0 : 3;
    assert.equal(result.damage, damage);
    const log = create_player_state_view(game, 'p2').game.combat_log.at(-1);
    assert.match(log.text, new RegExp(
      `Player Defender lost 1 power \\(1 -> 0\\); dealt ${damage} Attack damage; Player Defender lost 0 power \\(0 -> 0\\)`
    ));
    assert.deepEqual(log.result.effect_changes.map(effect => effect.amount), [-1, 0]);
    t.mock.restoreAll();
  }
});

test('Attack logs report actual stat gains and capped healing', t => {
  const game = battle_game();
  const attacker = game.players.p1;
  attacker.name = 'Attacker';
  attacker.stats.current.power = 10;
  t.mock.method(Math, 'random', () => 5 / 20);
  attacker.hand_cards.push({ ...card('T004'), owner_id: 'p1', instance_id: 'jab-log' });
  handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 0, faceUp: true });
  assert.match(game.combat_log.at(-1).text, /dealt 7 Attack damage; Player Attacker gained 2 power \(10 -> 12\)/);
  t.mock.restoreAll();

  for (const [vitality, actual_healing] of [[40, 0], [38, 2]]) {
    const heal_game = battle_game();
    const healer = heal_game.players.p1;
    healer.name = 'Attacker';
    healer.stats.current.power = 10;
    healer.stats.current.vitality = vitality;
    healer.bonuses.heal.push({ id: 'heal', amount: 3, remaining_uses: 1 });
    healer.hand_cards.push({ ...card('T009'), owner_id: 'p1', instance_id: `drain-${vitality}` });
    t.mock.method(Math, 'random', () => 10 / 20);
    handle_battle_action(heal_game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 0, faceUp: true });
    const log = create_player_state_view(heal_game, 'p2').game.combat_log.at(-1);
    assert.match(log.text, new RegExp(`Player Attacker healed ${actual_healing} Vitality \\(${vitality} -> 40\\)`));
    assert.equal(log.result.effect_changes[0].amount, actual_healing);
    t.mock.restoreAll();
  }
});

test('Attack logs show Raptor Dive Vitality loss despite first-turn immunity', t => {
  const game = battle_game();
  game.current_battle_turn_number = 1;
  game.players.p1.name = 'Attacker';
  game.players.p1.hand_cards.push({ ...card('T049'), owner_id: 'p1', instance_id: 'raptor-log' });
  t.mock.method(Math, 'random', () => 17 / 20);
  handle_battle_action(game, 'p1', 'PLACE_CARD', { cardIndex: 0, zoneIndex: 0, faceUp: true });
  const log = game.combat_log.at(-1);
  assert.match(log.text, /dealt 0 Attack damage; Player Attacker lost 1 Vitality \(40 -> 39\)/);
  assert.equal(log.result.effect_changes[0].amount, -1);
});

test('Attack logs capture healing and Vitality loss after serialized responses', t => {
  for (const [card_id, choice, expected_text] of [
    ['T009', 'PASS', /dealt 8 Attack damage; Player p1 healed 2 Vitality \(38 -> 40\)/],
    ['T009', 'prevent', /dealt 0 Attack damage; Player p1 healed 0 Vitality \(38 -> 38\)/],
    ['T049', 'PASS', /dealt 10 Attack damage; Player p1 lost 1 Vitality \(38 -> 37\)/],
    ['T049', 'prevent', /dealt 0 Attack damage; Player p1 lost 1 Vitality \(38 -> 37\)/]
  ]) {
    let game = battle_game();
    game.players.p1.stats.current.power = 10;
    game.players.p1.stats.current.vitality = 38;
    const attack_card = { ...card(card_id), owner_id: 'p1', instance_id: `${card_id}-${choice}`, is_face_down: false };
    game.players.p1.field_card_slots[0] = attack_card;
    t.mock.method(Math, 'random', () => 19 / 20);
    const attack_result = attack(game, 'p1', attack_card, [
      { id: 'prevent', label: 'Prevent', effect: 'PREVENT' }
    ], true);
    assert.deepEqual(attack_result.effect_changes, []);
    game.pending_interaction.continuation.played_attack = {
      player_id: 'p1', zone_index: 0, attack_result
    };
    game = JSON.parse(JSON.stringify(game));
    handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice });
    const player_expected_text = new RegExp(
      expected_text.source.replace('Player p1', `Player ${game.players.p1.name}`)
    );
    assert.match(game.combat_log.at(-1).text, player_expected_text);
    t.mock.restoreAll();
  }
});

test('Attack logs include the defender Vitality loss for Raptor Dive damage', t => {
  const game = battle_game();
  t.mock.method(Math, 'random', () => 19 / 20);
  game.players.p1.stats.current.power = 7;
  game.players.p1.stats.current.speed = 4;
  game.players.p2.stats.current.speed = 3;
  game.players.p2.stats.current.resolve = 7;
  game.players.p2.stats.current.vitality = 16;
  game.players.p1.bonuses.attack_damage.push(
    { id: 'I012', amount: 1, remaining_uses: null },
    { id: 'I012', amount: 1, remaining_uses: null }
  );
  game.players.p1.hand_cards.push({
    ...card('T049'),
    owner_id: 'p1',
    instance_id: 'raptor-log'
  });

  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.match(
    game.combat_log.at(-1).text,
    /dealt 6 Attack damage.*Player Aster lost 6 Vitality \(16 -> 10\)/
  );
});

test('Slash misses below 8, deals basic damage on hit, and doubles base damage on crit', t => {
  const game = battle_game();
  let roll = 6 / 20;
  t.mock.method(Math, 'random', () => roll);
  const attacker = game.players.p1;
  attacker.stats.current.power = 8;
  game.players.p2.stats.current.resolve = 3;
  attacker.bonuses.attack_damage.push({ id: 'damage', amount: 2, remaining_uses: 2 });
  assert.equal(attack(game, 'p1', card('T002')).outcome, 'MISS');
  assert.equal(attacker.bonuses.attack_damage[0].remaining_uses, 2);
  roll = 7 / 20;
  assert.equal(attack(game, 'p1', card('T002')).damage, 7);
  roll = 13 / 20;
  const result = attack(game, 'p1', card('T002'));
  assert.equal(result.outcome, 'CRIT');
  assert.equal(result.damage, 12);
  assert.deepEqual(attacker.bonuses.attack_damage, []);
});

test('Slash crit includes stat bonuses and respects immunity and pending responses', t => {
  let game = battle_game();
  t.mock.method(Math, 'random', () => 13 / 20);
  game.current_battle_turn_number = 1;
  game.players.p1.stats.current.power = 6;
  game.players.p2.stats.current.resolve = 3;
  game.players.p1.bonuses.stats.power.push({ id: 'stat', amount: 2, remaining_uses: 2 });
  game.players.p1.bonuses.attack_damage.push({ id: 'damage', amount: 2, remaining_uses: 2 });
  assert.equal(attack(game, 'p1', card('T002')).damage, 0);
  assert.equal(game.players.p1.bonuses.stats.power[0].remaining_uses, 1);
  assert.equal(game.players.p1.bonuses.attack_damage[0].remaining_uses, 1);
  game.current_battle_turn_number = 2;
  assert.deepEqual(attack(game, 'p1', card('T002'), [
    { id: 'prevent', label: 'Prevent', effect: 'PREVENT' }
  ]).damage, { pending: true });
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'PASS' }).damage, 12);
  assert.equal(game.players.p2.stats.current.vitality, 28);
});

test('Impact applies stat and damage bonuses on hit and its temporary dice bonus on crit', t => {
  const game = battle_game();
  let rolls = [4 / 20];
  t.mock.method(Math, 'random', () => rolls.shift());
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.stats.current.power = 6;
  defender.stats.current.resolve = 3;
  attacker.bonuses.stats.power.push({ id: 'stat', amount: 1, remaining_uses: 2 });
  attacker.bonuses.attack_damage.push({ id: 'damage', amount: 2, remaining_uses: 2 });
  assert.equal(attack(game, 'p1', card('T003')).damage, 6);
  assert.equal(attacker.bonuses.stats.power[0].remaining_uses, 1);
  rolls = [16 / 20, 3 / 12];
  const result = attack(game, 'p1', card('T003'));
  assert.equal(result.outcome, 'CRIT');
  assert.equal(result.damage, 12);
  assert.equal(attacker.stats.current.power, 6);
  assert.deepEqual(attacker.bonuses.stats.power, []);
  assert.deepEqual(attacker.bonuses.attack_damage, []);
});

test('base stat damage is floored before adding the damage bonus', t => {
  t.mock.method(Math, 'random', () => 4 / 20);
  const game = battle_game();
  game.players.p1.stats.current.power = 2;
  game.players.p2.stats.current.resolve = 7;
  game.players.p1.bonuses.attack_damage.push({ id: 'damage', amount: 3, remaining_uses: 1 });
  assert.equal(attack(game, 'p1', card('T003')).damage, 3);
});

test('a miss does not consume stat bonuses or apply hit effects', t => {
  const game = battle_game();
  t.mock.method(Math, 'random', () => 0);
  game.players.p1.bonuses.stats.power.push({ id: 'stat', amount: 2, remaining_uses: 1 });
  game.players.p2.stats.current.power = 5;
  assert.equal(attack(game, 'p1', card('T006')).outcome, 'MISS');
  assert.equal(game.players.p1.bonuses.stats.power[0].remaining_uses, 1);
  assert.equal(game.players.p2.stats.current.power, 5);
});

test('Besiege reduces defender Resolve before crit damage', t => {
  const game = battle_game();
  t.mock.method(Math, 'random', () => 6 / 20);
  game.players.p1.stats.current.power = 8;
  game.players.p2.stats.current.resolve = 4;
  assert.equal(attack(game, 'p1', card('T005')).damage, 5);
  assert.equal(game.players.p2.stats.current.resolve, 3);
});

test('Overwhelm applies its approved before and after Power losses at the correct times', t => {
  let roll = 9 / 20;
  t.mock.method(Math, 'random', () => roll);
  const game = battle_game();
  game.players.p1.stats.current.power = 8;
  game.players.p2.stats.current.power = 5;
  assert.equal(attack(game, 'p1', card('T006')).damage, 3);
  assert.equal(game.players.p2.stats.current.power, 4);
  game.players.p2.stats.current.power = 5;
  roll = 16 / 20;
  assert.equal(attack(game, 'p1', card('T006')).damage, 4);
  assert.equal(game.players.p2.stats.current.power, 3);
});

test('Stinger uses replacement dice for crit and does not consume stat bonuses', t => {
  const game = battle_game();
  const rolls = [19 / 20, 0, 3 / 4];
  t.mock.method(Math, 'random', () => rolls.shift());
  game.players.p1.bonuses.stats.power.push({ id: 'stat', amount: 4, remaining_uses: 1 });
  game.players.p1.bonuses.attack_damage.push({ id: 'damage', amount: 2, remaining_uses: 1 });
  const result = attack(game, 'p1', card('T007'));
  assert.equal(result.outcome, 'CRIT');
  assert.equal(result.damage, 7);
  assert.equal(game.players.p1.bonuses.stats.power[0].remaining_uses, 1);
});

test('Blade uses Resolve and Metal presence for its temporary calculation', t => {
  t.mock.method(Math, 'random', () => 15 / 20);
  const game = battle_game();
  game.players.p1.stats.current.resolve = 8;
  game.players.p2.stats.current.resolve = 3;
  game.center_abode_slots[0] = { base_alignment: 'METAL', geomancy_on_top: null, covered_geomancies: [] };
  const metal = count_alignment(game, ['METAL']);
  const result = attack(game, 'p1', card('T008'));
  assert.equal(result.outcome, 'CRIT');
  assert.equal(result.damage, 8 - 2 + metal - 3);
  assert.equal(game.players.p1.stats.current.resolve, 8);
});

test('stat modifiers can add another stat and consume its bonus once', t => {
  t.mock.method(Math, 'random', () => 16 / 20);
  const game = battle_game();
  const attacker = game.players.p1;
  attacker.stats.current.power = 4;
  attacker.stats.current.faith = 2;
  attacker.bonuses.stats.faith.push({ id: 'faith', amount: 1, remaining_uses: 1 });
  const custom_card = card('T003');
  custom_card.params.attack.on_crit.modifiers = [
    { target: 'attacker', stat: 'faith', type: 'FLAT', amount: 3 },
    { target: 'attacker', stat: 'power', type: 'STAT', source_stat: 'faith' }
  ];
  assert.equal(attack(game, 'p1', custom_card).damage, 10);
  assert.deepEqual(attacker.bonuses.stats.faith, []);
  assert.equal(attacker.stats.current.faith, 2);
});

test('Attack stat multipliers apply after additions for both attacker and defender', t => {
  const game = battle_game();
  t.mock.method(Math, 'random', () => 4 / 20);
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.stats.current.power = 6;
  defender.stats.current.resolve = 4;
  attacker.bonuses.stats.power.push({ id: 'power', amount: 2, remaining_uses: 1 });
  defender.bonuses.stats.resolve.push({ id: 'resolve', amount: 1, remaining_uses: 1 });
  attacker.bonuses.attack_damage.push({ id: 'damage', amount: 3, remaining_uses: 1 });
  const custom_card = card('T003');
  custom_card.params.attack.on_hit.modifiers = [
    { target: 'attacker', stat: 'power', type: 'MULTIPLY', factor: 2 },
    { target: 'defender', stat: 'resolve', type: 'MULTIPLY', factor: 2 },
    { target: 'attacker', stat: 'power', type: 'FLAT', amount: 3 }
  ];
  assert.equal(attack(game, 'p1', custom_card).damage, 15);
  assert.equal(attacker.stats.current.power, 6);
  assert.equal(defender.stats.current.resolve, 4);
  assert.deepEqual(attacker.bonuses.stats.power, []);
  assert.deepEqual(defender.bonuses.stats.resolve, []);
});

test('temporary multipliers combine after additions without storing or consuming stats', () => {
  const game = battle_game();
  const player = game.players.p1;
  player.stats.current.speed = 4;
  player.bonuses.stats.speed.push({ id: 'speed', amount: 1, remaining_uses: 1 });
  const value = calculate_temporary_state(game, player, 'speed', [
    { stat: 'speed', type: 'MULTIPLY', factor: 2 },
    { stat: 'speed', type: 'FLAT', amount: 2 },
    { stat: 'speed', type: 'MULTIPLY', factor: 3 }
  ]);
  assert.equal(value, 42);
  assert.equal(player.stats.current.speed, 4);
  assert.equal(player.bonuses.stats.speed[0].remaining_uses, 1);
});

test('stat changes use Mana and Faith helpers and can affect maximum Vitality', t => {
  const game = battle_game();
  t.mock.method(Math, 'random', () => 4 / 20);
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.stats.current.faith = 3;
  defender.stats.current.mana = 4;
  const custom_card = card('T003');
  custom_card.params.attack.on_hit.damage.attack_stat = 'faith';
  custom_card.params.attack.on_hit.damage.defense_stat = 'mana';
  custom_card.params.attack.on_hit.before_damage = [
    { type: 'STAT_CHANGE', target: 'attacker', stat: 'faith', amount: 2 },
    { type: 'STAT_CHANGE', target: 'defender', stat: 'mana', amount: -1 }
  ];
  custom_card.params.attack.on_hit.after_damage = [
    { type: 'STAT_CHANGE', target: 'attacker', stat: 'maximum_vitality', amount: 1 }
  ];
  assert.equal(attack(game, 'p1', custom_card).damage, 2);
  assert.equal(attacker.stats.current.faith, 5);
  assert.equal(defender.stats.current.mana, 3);
  assert.equal(attacker.stats.current.maximum_vitality, 41);
});

test('Drain Root heals based on actual damage and the configured rounding direction', t => {
  t.mock.method(Math, 'random', () => 10 / 20);
  const original_rounding = GAME_RULES.ROUND_UP;
  t.after(() => { GAME_RULES.ROUND_UP = original_rounding; });
  for (const round_up of [true, false]) {
    GAME_RULES.ROUND_UP = round_up;
    const game = battle_game();
    const forest = count_alignment(game, ['FOREST']);
    game.players.p1.stats.current.power = 7 - forest;
    game.players.p1.stats.current.vitality = 4;
    const result = attack(game, 'p1', card('T009'));
    assert.equal(result.damage, 5);
    assert.equal(game.players.p1.stats.current.vitality, round_up ? 7 : 6);
  }
});

test('post-damage effects resume after a response and run before Battle end', t => {
  t.mock.method(Math, 'random', () => 5 / 20);
  let game = battle_game();
  game.match_wins_by_player_id.p1 = 1;
  game.players.p1.stats.current.power = 6;
  game.players.p2.stats.current.vitality = 1;
  const result = attack(game, 'p1', card('T004'), [
    { id: 'prevent', label: 'Prevent', effect: 'PREVENT' }
  ]);
  assert.deepEqual(result.damage, { pending: true });
  assert.equal(game.players.p1.stats.current.power, 6);
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'PASS' }).damage, 3);
  assert.equal(game.players.p1.stats.current.power, 8);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
});

test('prevented damage still resolves post-damage Attack effects', t => {
  const game = battle_game();
  t.mock.method(Math, 'random', () => 5 / 20);
  game.players.p1.stats.current.power = 6;
  const result = attack(game, 'p1', card('T004'), [
    { id: 'prevent', label: 'Prevent', effect: 'PREVENT' }
  ]);
  assert.deepEqual(result.damage, { pending: true });
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'prevent' }).damage, 0);
  assert.equal(game.players.p1.stats.current.power, 8);
  assert.equal(game.players.p2.stats.current.vitality, 40);
});

test('Raptor Dive loses Vitality only on a crit and adds Speed to Power temporarily', t => {
  const game = battle_game();
  let roll = 1 / 20;
  t.mock.method(Math, 'random', () => roll);
  const attacker = game.players.p1;
  attacker.stats.current.power = 6;
  attacker.stats.current.speed = 4;
  game.players.p2.stats.current.resolve = 3;
  attacker.bonuses.stats.speed.push({ id: 'speed', amount: 2, remaining_uses: 1 });
  assert.equal(attack(game, 'p1', card('T049')).outcome, 'MISS');
  assert.equal(attacker.stats.current.vitality, 40);
  roll = 2 / 20;
  assert.equal(attack(game, 'p1', card('T049')).damage, 3);
  assert.equal(attacker.stats.current.vitality, 40);
  assert.equal(attacker.bonuses.stats.speed[0].remaining_uses, 1);
  roll = 13 / 20;
  const result = attack(game, 'p1', card('T049'));
  assert.equal(result.outcome, 'CRIT');
  assert.equal(result.damage, 9);
  assert.equal(attacker.stats.current.vitality, 39);
  assert.equal(attacker.stats.current.power, 6);
  assert.equal(attacker.stats.current.speed, 4);
  assert.deepEqual(attacker.bonuses.stats.speed, []);
});

test('Raptor Dive Vitality loss bypasses immunity and occurs after a response', t => {
  let game = battle_game();
  t.mock.method(Math, 'random', () => 17 / 20);
  game.current_battle_turn_number = 1;
  assert.equal(attack(game, 'p1', card('T049')).damage, 0);
  assert.equal(game.players.p1.stats.current.vitality, 39);
  assert.equal(game.players.p2.stats.current.vitality, 40);

  game.current_battle_turn_number = 2;
  assert.deepEqual(attack(game, 'p1', card('T049'), [
    { id: 'prevent', label: 'Prevent', effect: 'PREVENT' }
  ]).damage, { pending: true });
  assert.equal(game.players.p1.stats.current.vitality, 39);
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'prevent' }).damage, 0);
  assert.equal(game.players.p1.stats.current.vitality, 38);
  assert.equal(game.players.p2.stats.current.vitality, 40);
});

test('Raptor Dive checks for a draw after both Attack damage and Vitality loss', t => {
  const game = battle_game();
  t.mock.method(Math, 'random', () => 14 / 20);
  game.players.p1.stats.current.power = 5;
  game.players.p1.stats.current.speed = 3;
  game.players.p1.stats.current.vitality = 1;
  game.players.p2.stats.current.resolve = 2;
  game.players.p2.stats.current.vitality = 6;
  game.players.p1.stats.battle_base.vitality = 12;
  game.players.p2.stats.battle_base.vitality = 12;
  assert.equal(attack(game, 'p1', card('T049')).damage, 6);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.deepEqual(game.match_wins_by_player_id, { p1: 0, p2: 0 });
  assert.equal(game.players.p1.stats.current.vitality, 12);
  assert.equal(game.players.p2.stats.current.vitality, 12);
});
