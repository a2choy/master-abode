const test = require('node:test');
const assert = require('node:assert/strict');

const card_database = require('../cards');
const GAME_RULES = require('../constants');
const { create_game, GAME_PHASES } = require('../game-state');
const { attack } = require('../phases/battle-phase-helper');

const attack_cards = card_database.techs.filter(card => card.sub_type === 'ATTACK');

function random_between(seed, minimum, maximum) {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  const fraction = value - Math.floor(value);
  return minimum + Math.floor(fraction * (maximum - minimum + 1));
}

function clone_card(card) {
  return {
    ...structuredClone(card),
    instance_id: `${card.id}_test`,
    owner_id: 'p1',
    is_face_down: false
  };
}

function create_attack_game(card, scenario = {}) {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = scenario.turn_number ?? 2;
  game.players.p1.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M001')
  );
  game.players.p2.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M002')
  );
  game.players.p1.selected_monster.alignment =
    scenario.attacker_alignment ?? 'WATER';
  game.players.p2.selected_monster.alignment =
    scenario.defender_alignment ?? 'FOREST';
  game.players.p1.stats.current = {
    power: scenario.attacker_power ?? 12,
    resolve: scenario.attacker_resolve ?? 11,
    speed: scenario.attacker_speed ?? 2,
    mana: 10,
    faith: 10,
    vitality: 100,
    maximum_vitality: 100
  };
  game.players.p2.stats.current = {
    power: scenario.defender_power ?? 9,
    resolve: scenario.defender_resolve ?? 7,
    speed: scenario.defender_speed ?? 1,
    mana: 10,
    faith: 10,
    vitality: 100,
    maximum_vitality: 100
  };
  game.center_abode_slots = Array.from(
    { length: GAME_RULES.CENTER_ABODE_COUNT },
    (_, index) => scenario.abodes?.[index]
      ? { base_alignment: scenario.abodes[index], geomancy_on_top: null, covered_geomancies: [] }
      : null
  );
  const source_card = clone_card(card);
  game.players.p1.field_card_slots[0] = source_card;
  return { game, source_card };
}

function mock_rolls(t) {
  let values = [];
  let armed = false;
  t.mock.method(Math, 'random', () => {
    if (!armed) return 0.5;
    const next = values.shift();
    if (next === undefined) throw new Error('Attack consumed an unexpected die roll.');
    return next;
  });
  return {
    set(dice, raw_rolls) {
      assert.equal(dice.length, raw_rolls.length);
      values = raw_rolls.map((raw, index) => (raw - 1 + 0.25) / dice[index]);
      armed = true;
    },
    assert_consumed() {
      assert.deepEqual(values, []);
      armed = false;
    }
  };
}

function parse_dice(expression) {
  const match = /^(\d+)d(\d+)$/.exec(expression);
  return {
    count: Number(match[1]),
    sides: Number(match[2])
  };
}

function count_alignment(game, alignments) {
  const requested = new Set(alignments);
  const values = [
    game.players.p1.selected_monster.alignment,
    game.players.p2.selected_monster.alignment,
    ...game.center_abode_slots
      .filter(Boolean)
      .map(abode => abode.geomancy_on_top?.params?.alignment ?? abode.base_alignment)
  ];
  return values.filter(value => requested.has(value)).length;
}

function apply_modifier(values, modifier, game, rolls) {
  if (modifier.type === 'FLAT') {
    values[modifier.stat] += modifier.amount;
  } else if (modifier.type === 'STAT') {
    values[modifier.stat] += values[modifier.source_stat];
  } else if (modifier.type === 'DICE') {
    const parsed = parse_dice(modifier.dice);
    values[modifier.stat] += take_rolls(parsed, rolls);
  } else if (modifier.type === 'ALIGNMENT') {
    values[modifier.stat] += count_alignment(game, modifier.alignments) * modifier.amount;
  } else {
    throw new Error(`Unsupported test modifier: ${modifier.type}`);
  }
}

function apply_stat_change(values, effect) {
  values[effect.stat] = Math.max(0, values[effect.stat] + effect.amount);
}

function take_rolls(parsed, rolls) {
  let total = 0;
  for (let index = 0; index < parsed.count; index += 1) {
    rolls.push(parsed.sides);
    total += random_between(rolls.length + parsed.sides, 1, parsed.sides);
  }
  return total;
}

function calculate_expected_attack(game, card, accuracy_raw, dice_raw_queue) {
  const attacker = structuredClone(game.players.p1.stats.current);
  const defender = structuredClone(game.players.p2.stats.current);
  const attacker_before = { ...attacker };
  const defender_before = { ...defender };
  const attack_config = card.params.attack;
  const accuracy_total = accuracy_raw
    + attacker.speed * attack_config.accuracy.attacker_speed_multiplier
    - defender.speed;
  const outcome = accuracy_total >= attack_config.accuracy.crit_threshold
    ? 'CRIT'
    : accuracy_total >= attack_config.accuracy.hit_threshold
      ? 'HIT'
      : 'MISS';
  if (outcome === 'MISS') {
    return {
      outcome,
      accuracy_total,
      damage: 0,
      attacker_before,
      defender_before,
      attacker_after: attacker,
      defender_after: defender
    };
  }

  const effects = outcome === 'CRIT'
    ? [attack_config.on_hit, attack_config.on_crit]
    : [attack_config.on_hit];
  for (const group of effects) {
    for (const effect of group.before_damage) {
      const values = effect.target === 'attacker' ? attacker : defender;
      apply_stat_change(values, effect);
    }
  }

  const damage_config = outcome === 'CRIT' && attack_config.on_crit.damage !== null
    ? attack_config.on_crit.damage
    : attack_config.on_hit.damage;
  const all_dice = dice_raw_queue;
  let damage;
  if (damage_config.type === 'DICE') {
    const { count, sides } = parse_dice(damage_config.dice);
    const rolls = all_dice.splice(0, count);
    damage = rolls.reduce((total, roll) => total + roll, 0);
  } else {
    const modifiers = effects.flatMap(effect => effect.modifiers);
    const attack_values = { ...attacker };
    const defense_values = { ...defender };
    for (const modifier of modifiers) {
      const target = modifier.target === 'attacker' ? attack_values : defense_values;
      if (modifier.type === 'DICE') {
        const { count } = parse_dice(modifier.dice);
        target[modifier.stat] += all_dice.splice(0, count).reduce((sum, value) => sum + value, 0);
      } else {
        apply_modifier(target, modifier, game, all_dice);
      }
    }
    damage = Math.max(
      0,
      attack_values[damage_config.attack_stat] - defense_values[damage_config.defense_stat]
    );
  }

  if (outcome === 'CRIT' && typeof attack_config.on_crit.damage_multiplier === 'number') {
    damage *= attack_config.on_crit.damage_multiplier;
  }
  if (game.current_battle_turn_number === 1) damage = 0;
  damage = Math.max(0, damage);
  defender.vitality -= damage;

  for (const group of effects) {
    for (const effect of group.after_damage) {
      const values = effect.target === 'attacker' ? attacker : defender;
      if (effect.type === 'STAT_CHANGE') {
        apply_stat_change(values, effect);
      } else if (effect.type === 'HEAL_DAMAGE') {
        values.vitality = Math.min(
          values.maximum_vitality,
          values.vitality + Math.ceil(damage * effect.fraction)
        );
      } else if (effect.type === 'VITALITY_LOSS') {
        values.vitality -= effect.amount;
      }
    }
  }

  return {
    outcome,
    accuracy_total,
    damage,
    attacker_before,
    defender_before,
    attacker_after: attacker,
    defender_after: defender
  };
}

function roll_plan(card, scenario, accuracy_raw, seed) {
  const game_setup = create_attack_game(card, scenario);
  const expected = calculate_expected_attack(
    game_setup.game,
    card,
    accuracy_raw,
    Array.from({ length: 8 }, (_, index) => random_between(seed + index, 1, 12))
  );
  const outcome = expected.outcome;
  const raw_rolls = [accuracy_raw];
  const dice = [20];
  if (outcome !== 'MISS') {
    const effects = outcome === 'CRIT'
      ? [card.params.attack.on_hit, card.params.attack.on_crit]
      : [card.params.attack.on_hit];
    const damage_config = outcome === 'CRIT' && card.params.attack.on_crit.damage !== null
      ? card.params.attack.on_crit.damage
      : card.params.attack.on_hit.damage;
    if (damage_config.type === 'DICE') {
      const parsed = parse_dice(damage_config.dice);
      for (let index = 0; index < parsed.count; index += 1) {
        dice.push(parsed.sides);
        raw_rolls.push(random_between(seed + 100 + index, 1, parsed.sides));
      }
    } else {
      for (const modifier of effects.flatMap(effect => effect.modifiers)) {
        if (modifier.type !== 'DICE') continue;
        const parsed = parse_dice(modifier.dice);
        for (let index = 0; index < parsed.count; index += 1) {
          dice.push(parsed.sides);
          raw_rolls.push(random_between(seed + 200 + index, 1, parsed.sides));
        }
      }
    }
  }
  return { raw_rolls, dice };
}

function assert_attack_matches_expected(actual, expected, game) {
  assert.equal(actual.outcome, expected.outcome);
  assert.equal(actual.total, expected.accuracy_total);
  assert.equal(actual.damage, expected.damage);
  assert.deepEqual(game.players.p1.stats.current, {
    ...game.players.p1.stats.current,
    power: expected.attacker_after.power,
    resolve: expected.attacker_after.resolve,
    vitality: expected.attacker_after.vitality
  });
  assert.deepEqual(game.players.p2.stats.current, {
    ...game.players.p2.stats.current,
    power: expected.defender_after.power,
    resolve: expected.defender_after.resolve,
    vitality: expected.defender_after.vitality
  });
}

function execute_attack(card, scenario, accuracy_raw, raw_rolls, dice, rolls) {
  const setup = create_attack_game(card, scenario);
  const expected = calculate_expected_attack(
    setup.game,
    card,
    accuracy_raw,
    raw_rolls.slice(1)
  );
  rolls.set(dice, raw_rolls);
  const actual = attack(setup.game, 'p1', setup.source_card);
  rolls.assert_consumed();
  assert_attack_matches_expected(actual, expected, setup.game);
  return { actual, expected, setup };
}

for (const card of attack_cards) {
  test(`${card.name}: 10 randomized attacks match independent formulas`, t => {
    const rolls = mock_rolls(t);
    for (let index = 0; index < 10; index += 1) {
      const seed = card.id.charCodeAt(1) * 100 + index + 1;
      const scenario = {
        attacker_power: random_between(seed, 6, 18),
        defender_power: random_between(seed + 1, 4, 15),
        attacker_resolve: random_between(seed + 2, 5, 17),
        defender_resolve: random_between(seed + 3, 3, 14),
        attacker_speed: random_between(seed + 4, 0, 5),
        defender_speed: random_between(seed + 5, 0, 5),
        attacker_alignment: index % 2 === 0 ? 'FOREST' : 'WATER',
        defender_alignment: index % 3 === 0 ? 'METAL' : 'FIRE',
        abodes: index % 2 === 0 ? ['METAL', 'FOREST'] : ['WATER']
      };
      const accuracy_raw = random_between(seed + 10, 1, 20);
      const plan = roll_plan(card, scenario, accuracy_raw, seed);
      execute_attack(
        card,
        scenario,
        accuracy_raw,
        plan.raw_rolls,
        plan.dice,
        rolls
      );
    }
  });

  test(`${card.name}: damage counter identifies the Attack`, t => {
    const rolls = mock_rolls(t);
    const scenario = {
      attacker_power: 20,
      defender_power: 1,
      attacker_resolve: 20,
      defender_resolve: 1,
      attacker_speed: 0,
      defender_speed: 0
    };
    const accuracy_raw = card.params.attack.accuracy.hit_threshold;
    const plan = roll_plan(card, scenario, accuracy_raw, 700 + Number(card.id.slice(1)));
    const { game, source_card } = create_attack_game(card, scenario);
    const pure_field = clone_card(
      card_database.techs.find(tech => tech.id === 'T001')
    );
    pure_field.owner_id = 'p2';
    pure_field.is_face_down = true;
    game.players.p2.field_card_slots[0] = pure_field;
    rolls.set(plan.dice, plan.raw_rolls);
    const result = attack(game, 'p1', source_card);
    rolls.assert_consumed();
    assert.equal(result.damage.pending, true);
    const option = game.pending_interaction.options[0];
    assert.equal(option.source_card_id, card.id);
    assert.equal(option.source_card_name, card.name);
  });
}

test('Slash doubles base damage before damage bonuses on a Crit', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Slash');
  const { game, source_card } = create_attack_game(card, {
    attacker_power: 12,
    defender_resolve: 4
  });
  game.players.p1.bonuses.attack_damage.push({
    id: 'TEST', amount: 3, remaining_uses: null, scope: 'BATTLE'
  });
  rolls.set([20], [14]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.damage, 19);
});

test('Impact adds 2 Power and 1d12 Power on a Crit without changing base stats', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Impact');
  const { game, source_card } = create_attack_game(card, {
    attacker_power: 10,
    defender_resolve: 4
  });
  rolls.set([20, 12], [17, 7]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.damage, 15);
  assert.equal(game.players.p1.stats.current.power, 10);
});

test('Jab applies its temporary penalty to damage and permanent Crit Power afterward', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Jab');
  const { game, source_card } = create_attack_game(card, {
    attacker_power: 10,
    defender_resolve: 4
  });
  rolls.set([20], [6]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.damage, 3);
  assert.equal(game.players.p1.stats.current.power, 12);
});

test('Besiege lowers Resolve before Crit damage', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Besiege');
  const { game, source_card } = create_attack_game(card, {
    attacker_power: 10,
    defender_resolve: 4
  });
  rolls.set([20], [7]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.damage, 7);
  assert.equal(game.players.p2.stats.current.resolve, 3);
});

test('Overwhelm lowers Power before and after a Crit', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Overwhelm');
  const { game, source_card } = create_attack_game(card, {
    attacker_power: 10,
    defender_power: 6
  });
  rolls.set([20], [17]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.damage, 5);
  assert.equal(game.players.p2.stats.current.power, 4);
});

test('Stinger uses 2d4 for Crit damage', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Stinger');
  const { game, source_card } = create_attack_game(card);
  rolls.set([20, 4, 4], [20, 4, 2]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.damage, 6);
});

test('Blade doubles attacker Speed for accuracy and retains temporary Resolve only for damage', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Blade');
  const { game, source_card } = create_attack_game(card, {
    attacker_speed: 4,
    defender_speed: 0,
    attacker_resolve: 12,
    defender_resolve: 6
  });
  rolls.set([20], [8]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.outcome, 'CRIT');
  assert.equal(result.damage, 4);
  assert.equal(game.players.p1.stats.current.resolve, 12);
});

test('Drain Root heals half the resolved Crit damage with ceiling rounding', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Drain Root');
  const { game, source_card } = create_attack_game(card, {
    attacker_power: 10,
    defender_resolve: 4,
    attacker_alignment: 'FOREST',
    defender_alignment: 'FIRE'
  });
  game.players.p1.stats.current.vitality = 80;
  rolls.set([20], [11]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.damage, 5);
  assert.equal(game.players.p1.stats.current.vitality, 83);
});

test('Raptor Dive applies Speed to Crit damage and direct Vitality loss afterward', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Raptor Dive');
  const { game, source_card } = create_attack_game(card, {
    attacker_power: 10,
    attacker_speed: 4,
    defender_resolve: 5
  });
  rolls.set([20], [18]);
  const result = attack(game, 'p1', source_card);
  rolls.assert_consumed();
  assert.equal(result.damage, 9);
  assert.equal(game.players.p1.stats.current.vitality, 99);
});

test('Raptor Dive Vitality loss does not trigger damage counters or Mushroomin', t => {
  const rolls = mock_rolls(t);
  const card = attack_cards.find(candidate => candidate.name === 'Raptor Dive');
  const { game, source_card } = create_attack_game(card, {
    attacker_power: 10,
    attacker_speed: 4,
    defender_resolve: 5
  });
  game.players.p1.selected_monster = structuredClone(
    card_database.monsters.find(monster => monster.id === 'M017')
  );
  game.players.p1.ability_counters.mushroomin_toxic_spores_uses = 1;
  for (const [index, id] of ['T001', 'T012', 'T041'].entries()) {
    const counter = structuredClone(
      card_database.techs.find(candidate => candidate.id === id)
    );
    Object.assign(counter, {
      instance_id: `${id}_raptor_test`,
      owner_id: 'p1',
      is_face_down: true
    });
    game.players.p1.field_card_slots[index + 1] = counter;
  }
  rolls.set([20], [18]);

  const result = attack(game, 'p1', source_card);

  rolls.assert_consumed();
  assert.equal(result.damage, 9);
  assert.equal(game.players.p1.stats.current.vitality, 99);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.ability_counters.mushroomin_toxic_spores_uses, 1);
  for (let index = 1; index <= 3; index += 1) {
    assert.notEqual(game.players.p1.field_card_slots[index], null);
  }
});

test('Attack Tech catalog is fully covered by the suite', () => {
  assert.deepEqual(
    attack_cards.map(card => card.name),
    [
      'Slash',
      'Impact',
      'Jab',
      'Besiege',
      'Overwhelm',
      'Stinger',
      'Blade',
      'Drain Root',
      'Raptor Dive'
    ]
  );
});
