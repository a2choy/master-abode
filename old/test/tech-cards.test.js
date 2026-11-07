const test = require('node:test');
const assert = require('node:assert/strict');
const cardDB = require('../cards');
const cardEngine = require('../card_engine');
const engine = require('../engine');
const random = require('../random');
const battle = require('../battle');

const cloneCard = id => JSON.parse(JSON.stringify(cardDB.techs.find(card => card.id === id)));

const makePlayer = id => ({
  id,
  hand: [],
  fieldZones: [null, null, null],
  monsterHeart: [],
  reliquary: [],
  inventory: [],
  stats: { vitality: 20, maxVitality: 20, power: 5, resolve: 3, speed: 3, mana: 10, faith: 5 },
  flags: {}
});

const makeState = () => ({
  phase: 'BATTLE',
  activePlayer: 'p1',
  turnNumber: 2,
  centerAbodes: [{ baseAlignment: 'FIRE', geomancyOnTop: null }],
  abodeDeck: ['WATER', 'FOREST', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN'],
  combatLog: [],
  players: {
    p1: makePlayer('p1'),
    p2: makePlayer('p2')
  }
});

const resolveWithCapturedRoll = (state, card, rawRolls) => {
  const rolls = Array.isArray(rawRolls) ? rawRolls : [rawRolls];
  random.begin_roll_capture('p1', { rolls: rolls.map(raw => ({ raw })) });
  assert.equal(engine.begin_card_resolution(state, state.players.p1, card), true);
  return random.finish_roll_capture();
};

const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

const randomAlignment = () => ['FIRE', 'WATER', 'FOREST', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN'][randomInt(0, 7)];

const makeRandomPlayer = (id, preferredAlignment) => ({
  id,
  tempStats: {},
  fieldZones: [null, null, null],
  reliquary: [],
  monster: { id: `${id}-monster`, name: `${id} Monster`, alignment: preferredAlignment || randomAlignment() },
  stats: {
    vitality: randomInt(8, 20),
    maxVitality: 20,
    power: randomInt(2, 12),
    resolve: randomInt(1, 9),
    speed: randomInt(1, 8),
    mana: randomInt(3, 12),
    faith: randomInt(1, 8)
  }
});

const getRandomAttackExpectation = (state, attacker, defender, cardId, accuracyRoll, extraRolls = []) => {
  const config = cloneCard(cardId).params.attack;
  const hitThreshold = config.accuracy.hitThreshold;
  const critThreshold = config.accuracy.critThreshold;
  const attackerSpeedBoost = config.accuracy.attackerSpeedMultiplier || 1;
  const rollValue = accuracyRoll + (attacker.stats.speed * attackerSpeedBoost) - defender.stats.speed;
  const outcome = rollValue >= critThreshold ? 'CRIT' : rollValue >= hitThreshold ? 'HIT' : 'MISS';

  const forestPresence = engine.count_effective_alignment(state, attacker, 'FOREST');
  const metalPresence = engine.count_effective_alignment(state, attacker, 'METAL');
  const defenderResolveBefore = defender.stats.resolve;
  const defenderPowerBefore = defender.stats.power;

  switch (cardId) {
    case 'T002': {
      const base = Math.max(0, attacker.stats.power - defender.stats.resolve);
      return { outcome, damage: outcome === 'MISS' ? 0 : outcome === 'CRIT' ? base * 2 : base, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter: defenderPowerBefore };
    }
    case 'T003': {
      const critBonus = outcome === 'CRIT' ? 2 + (extraRolls[0] || 0) : 0;
      const damage = outcome === 'MISS' ? 0 : Math.max(0, attacker.stats.power + critBonus - defender.stats.resolve);
      return { outcome, damage, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter: defenderPowerBefore };
    }
    case 'T004': {
      const damage = outcome === 'MISS' ? 0 : Math.max(0, attacker.stats.power - 3 - defender.stats.resolve);
      const attackerPowerAfter = outcome === 'CRIT' ? attacker.stats.power + 2 : attacker.stats.power;
      return { outcome, damage, attackerPowerAfter, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter: defenderPowerBefore };
    }
    case 'T005': {
      const defenderResolveAfter = outcome === 'CRIT' ? defender.stats.resolve - 1 : defender.stats.resolve;
      const damage = outcome === 'MISS' ? 0 : Math.max(0, attacker.stats.power - defenderResolveAfter);
      return { outcome, damage, defenderResolveAfter, defenderPowerAfter: defenderPowerBefore };
    }
    case 'T006': {
      const defenderPowerAfter = outcome === 'CRIT' ? defender.stats.power - 2 : defender.stats.power;
      const damage = outcome === 'MISS' ? 0 : Math.max(0, attacker.stats.power - defenderPowerAfter);
      return { outcome, damage, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter };
    }
    case 'T007': {
      const damage = outcome === 'MISS' ? 0 : outcome === 'CRIT' ? (extraRolls[0] || 0) + (extraRolls[1] || 0) : extraRolls[0] || 0;
      return { outcome, damage, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter: defenderPowerBefore };
    }
    case 'T008': {
      const critBonus = outcome === 'CRIT' ? metalPresence : 0;
      const damage = outcome === 'MISS' ? 0 : Math.max(0, attacker.stats.power - 2 + critBonus - defender.stats.resolve);
      return { outcome, damage, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter: defenderPowerBefore };
    }
    case 'T009': {
      const modifier = outcome === 'MISS' ? 0 : -2 + forestPresence;
      const damage = outcome === 'MISS' ? 0 : Math.max(0, attacker.stats.power + modifier - defender.stats.resolve);
      const damageTaken = Math.min(damage, defender.stats.vitality);
      const heal = outcome === 'CRIT' ? Math.floor(damageTaken * 0.5) : 0;
      return { outcome, damage, heal, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter: defenderPowerBefore };
    }
    case 'T049': {
      const critModifier = outcome === 'CRIT' ? attacker.stats.speed : 0;
      const damage = outcome === 'MISS' ? 0 : Math.max(0, attacker.stats.power + critModifier - defender.stats.resolve);
      return { outcome, damage, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter: defenderPowerBefore };
    }
    default:
      return { outcome, damage: 0, defenderResolveAfter: defenderResolveBefore, defenderPowerAfter: defenderPowerBefore };
  }
};

const resolveRandomAttackCard = (cardId) => {
  const state = makeState();
  const attackCard = cloneCard(cardId);
  const attackerAlignment = cardId === 'T008' ? 'METAL' : cardId === 'T009' ? 'FOREST' : randomAlignment();
  const defenderAlignment = randomAlignment();
  state.players.p1 = makeRandomPlayer('p1', attackerAlignment);
  state.players.p2 = makeRandomPlayer('p2', defenderAlignment);
  state.players.p1.monster = { ...state.players.p1.monster, alignment: attackerAlignment };
  state.players.p2.monster = { ...state.players.p2.monster, alignment: defenderAlignment };
  state.centerAbodes = [{ baseAlignment: randomAlignment(), geomancyOnTop: null }];
  if (cardId === 'T008') state.players.p1.monster.alignment = 'METAL';
  if (cardId === 'T009') state.players.p1.monster.alignment = 'FOREST';
  if (cardId === 'T008') state.centerAbodes[0].baseAlignment = 'METAL';
  if (cardId === 'T009') state.centerAbodes[0].baseAlignment = 'FOREST';

  const attacker = state.players.p1;
  const defender = state.players.p2;
  const beforeAttackerPower = attacker.stats.power;
  const beforeAttackerVitality = attacker.stats.vitality;
  const beforeDefenderResolve = defender.stats.resolve;
  const beforeDefenderPower = defender.stats.power;
  const accuracyRoll = randomInt(1, 20);
  const extraRolls = [];

  const attackConfig = attackCard.params.attack;
  const actualAccuracyResult = accuracyRoll
    + attacker.stats.speed * (attackConfig.accuracy.attackerSpeedMultiplier || 1)
    - defender.stats.speed;
  const isCritical = actualAccuracyResult >= attackConfig.accuracy.critThreshold;
  if (cardId === 'T003') extraRolls.push(randomInt(1, 12));
  if (cardId === 'T007') {
    extraRolls.push(randomInt(1, 4));
    if (isCritical) extraRolls.push(randomInt(1, 4));
  }
  if (cardId === 'T003' || cardId === 'T007') {
    const hitThreshold = attackConfig.accuracy.hitThreshold;
    if (actualAccuracyResult < hitThreshold) extraRolls.length = 0;
  }

  const totalRolls = [accuracyRoll, ...extraRolls];
  const expected = getRandomAttackExpectation(state, attacker, defender, cardId, accuracyRoll, extraRolls);

  random.begin_roll_capture('p1', { rolls: totalRolls.map(raw => ({ raw })) });
  const actualDamage = cardEngine.resolve_attack(state, attacker, defender, attackCard, {
    accuracyDieSides: 20,
    roll_dice_for_player: random.roll_dice_for_player,
    parse_dice_expression: random.parse_dice_expression,
    get_stat: (target, stat) => target.stats[stat] + (target.tempStats?.[stat] || 0),
    count_alignment: (source, alignment) => engine.count_effective_alignment(state, source, alignment),
    modify_permanent_stat: (currentState, target, stat, amount) => {
      target.stats[stat] = (target.stats[stat] || 0) + amount;
      if (currentState) currentState.players = currentState.players || {};
    },
    resolve_damage: engine.resolve_damage,
    heal_vitality: engine.heal_vitality,
    clear_calculation_stats: (left, right) => {
      if (left) left.tempStats = {};
      if (right) right.tempStats = {};
    }
  });
  random.finish_roll_capture();

  return {
    actualDamage,
    expected,
    state,
    attacker,
    defender,
    beforeAttackerPower,
    beforeAttackerVitality,
    beforeDefenderResolve,
    beforeDefenderPower
  };
};

test('T001 Pure Field prevents spell damage once, then allows later damage', () => {
  const state = makeState();
  const spell = cloneCard('T026');
  const pureField = cloneCard('T001');
  pureField.isFaceDown = true;
  state.players.p1.stats.mana = 10;
  state.players.p2.stats.vitality = 12;
  state.players.p2.fieldZones[0] = pureField;

  random.begin_roll_capture('p1', { rolls: [{ raw: 3 }] });
  assert.equal(engine.begin_card_resolution(state, state.players.p1, spell), true);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.equal(engine.resolve_reaction(state, 'p2', 0), true);
  random.finish_roll_capture();

  assert.equal(state.players.p2.stats.vitality, 12);
  assert.equal(state.players.p2.fieldZones[0], null);
  assert.deepEqual(state.players.p2.reliquary, [pureField]);
  assert.equal(state.preventNextDamage, false);

  engine.deal_damage(state, 'p2', 2, 'SPELL', { sourceId: 'p1' });
  assert.equal(state.players.p2.stats.vitality, 10);
});

test('T001 Pure Field prevents attack damage once, then allows later damage', () => {
  const state = makeState();
  const attack = cloneCard('T002');
  const pureField = cloneCard('T001');
  pureField.isFaceDown = true;
  state.players.p2.fieldZones[0] = pureField;

  random.begin_roll_capture('p1', { rolls: [{ raw: 8 }] });
  assert.equal(engine.begin_card_resolution(state, state.players.p1, attack), true);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.equal(engine.resolve_reaction(state, 'p2', 0), true);
  random.finish_roll_capture();

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p2.fieldZones[0], null);
  assert.deepEqual(state.players.p2.reliquary, [pureField]);
  assert.equal(state.preventNextDamage, false);

  engine.deal_damage(state, 'p2', 2, 'ATTACK', { sourceId: 'p1' });
  assert.equal(state.players.p2.stats.vitality, 18);
});

test('T002 Slash misses below its hit threshold', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T002'), 7);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(
    state.combatLog[0].text,
    'Player p1 used Slash: d20 rolled 7 + Speed 3 − Speed 3 = 7 (MISS). Player p2 took 0 attack damage; Vitality 20 → 20.'
  );
});

test('T002 Slash deals Power minus Resolve on a hit', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T002'), 8);

  assert.equal(state.players.p2.stats.vitality, 18);
  assert.equal(
    state.combatLog[0].text,
    'Player p1 used Slash: d20 rolled 8 + Speed 3 − Speed 3 = 8 (HIT). Player p2 took 2 attack damage; Vitality 20 → 18.'
  );
});

test('T002 Slash doubles its damage on a critical hit', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T002'), 14);

  assert.equal(state.players.p2.stats.vitality, 16);
  assert.equal(
    state.combatLog[0].text,
    'Player p1 used Slash: d20 rolled 14 + Speed 3 − Speed 3 = 14 (CRIT). Player p2 took 4 attack damage; Vitality 20 → 16.'
  );
});

test('T003 Impact misses below its hit threshold', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T003'), 4);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.match(state.combatLog[0].text, /Impact: d20 rolled 4 .* \(MISS\)\. Player p2 took 0 attack damage/);
});

test('T003 Impact deals Power minus Resolve on a normal hit', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T003'), 5);

  assert.equal(state.players.p2.stats.vitality, 18);
  assert.match(state.combatLog[0].text, /Impact: d20 rolled 5 .* \(HIT\)\. Player p2 took 2 attack damage/);
});

test('T003 Impact adds its crit bonus and d12 roll to temporary Power', () => {
  const state = makeState();

  const rolls = resolveWithCapturedRoll(state, cloneCard('T003'), [17, 4]);

  assert.deepEqual(rolls.map(roll => roll.raw), [17, 4]);
  assert.equal(state.players.p2.stats.vitality, 12);
  assert.deepEqual(state.players.p1.tempStats, {});
  assert.match(
    state.combatLog[0].text,
    /Impact: d20 rolled 17 .* \(CRIT\); 1d12 rolled 4\. Player p2 took 8 attack damage; Vitality 20 → 12\./
  );
});

test('T004 Jab misses below its hit threshold without changing either player', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T004'), 2);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p1.stats.power, 5);
  assert.match(state.combatLog[0].text, /Jab: d20 rolled 2 .* \(MISS\)\. Player p2 took 0 attack damage/);
});

test('T004 Jab uses temporary -3 Power on a normal hit, floored to zero damage', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T004'), 3);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p1.stats.power, 5);
  assert.deepEqual(state.players.p1.tempStats, {});
  assert.match(state.combatLog[0].text, /Jab: d20 rolled 3 .* \(HIT\)\. Player p2 took 0 attack damage/);
});

test('T004 Jab applies temporary -3 Power for a crit, then permanently gains 2 Power', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T004'), 6);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p1.stats.power, 7);
  assert.deepEqual(state.players.p1.tempStats, {});
  assert.match(state.combatLog[0].text, /Jab: d20 rolled 6 .* \(CRIT\)\. Player p2 took 0 attack damage/);
});

test('T005 Besiege misses below its hit threshold without reducing Resolve', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T005'), 4);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p2.stats.resolve, 3);
  assert.match(state.combatLog[0].text, /Besiege: d20 rolled 4 .* \(MISS\)\. Player p2 took 0 attack damage/);
});

test('T005 Besiege deals Power minus Resolve on a normal hit', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T005'), 5);

  assert.equal(state.players.p2.stats.vitality, 18);
  assert.equal(state.players.p2.stats.resolve, 3);
  assert.match(state.combatLog[0].text, /Besiege: d20 rolled 5 .* \(HIT\)\. Player p2 took 2 attack damage/);
});

test('T005 Besiege lowers Resolve before calculating critical damage', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T005'), 7);

  assert.equal(state.players.p2.stats.resolve, 2);
  assert.equal(state.players.p2.stats.vitality, 17);
  assert.match(state.combatLog[0].text, /Besiege: d20 rolled 7 .* \(CRIT\)\. Player p2 took 3 attack damage/);
});

test('T006 Overwhelm misses below its hit threshold without changing stats', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T006'), 9);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p2.stats.power, 5);
  assert.match(state.combatLog[0].text, /Overwhelm: d20 rolled 9 .* \(MISS\)\. Player p2 took 0 attack damage/);
});

test('T006 Overwhelm uses the defender’s Power instead of Resolve on a hit', () => {
  const state = makeState();
  state.players.p1.stats.power = 5;
  state.players.p2.stats.power = 5;
  state.players.p2.stats.resolve = 3;

  resolveWithCapturedRoll(state, cloneCard('T006'), 10);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p2.stats.power, 5);
  assert.match(state.combatLog[0].text, /Overwhelm: d20 rolled 10 .* \(HIT\)\. Player p2 took 0 attack damage/);
});

test('T006 Overwhelm permanently lowers the defender’s Power before crit damage', () => {
  const state = makeState();
  state.players.p1.stats.power = 5;
  state.players.p2.stats.power = 5;
  state.players.p2.stats.resolve = 3;

  resolveWithCapturedRoll(state, cloneCard('T006'), 17);

  assert.equal(state.players.p2.stats.power, 3);
  assert.equal(state.players.p2.stats.vitality, 18);
  assert.match(state.combatLog[0].text, /Overwhelm: d20 rolled 17 .* \(CRIT\)\. Player p2 took 2 attack damage/);
});

test('T007 Stinger misses without rolling damage dice', () => {
  const state = makeState();

  const rolls = resolveWithCapturedRoll(state, cloneCard('T007'), 2);

  assert.deepEqual(rolls.map(roll => roll.raw), [2]);
  assert.equal(state.players.p2.stats.vitality, 20);
  assert.match(state.combatLog[0].text, /Stinger: d20 rolled 2 .* \(MISS\)\. Player p2 took 0 attack damage/);
});

test('T007 Stinger deals its 1d4 roll on a hit instead of stat-based damage', () => {
  const state = makeState();

  const rolls = resolveWithCapturedRoll(state, cloneCard('T007'), [3, 3]);

  assert.deepEqual(rolls.map(roll => roll.raw), [3, 3]);
  assert.equal(state.players.p2.stats.vitality, 17);
  assert.match(
    state.combatLog[0].text,
    /Stinger: d20 rolled 3 .* \(HIT\); 1d4 rolled 3\. Player p2 took 3 attack damage/
  );
});

test('T007 Stinger deals the sum of its 2d4 rolls on a crit', () => {
  const state = makeState();

  const rolls = resolveWithCapturedRoll(state, cloneCard('T007'), [20, 2, 3]);

  assert.deepEqual(rolls.map(roll => roll.raw), [20, 2, 3]);
  assert.equal(state.players.p2.stats.vitality, 15);
  assert.match(
    state.combatLog[0].text,
    /Stinger: d20 rolled 20 .* \(CRIT\); 2d4 rolled \[2, 3\] = 5\. Player p2 took 5 attack damage/
  );
});

test('T008 Blade uses double-Speed accuracy and misses below its hit threshold', () => {
  const state = makeState();
  state.players.p1.stats.power = 5;
  state.players.p1.stats.speed = 4;
  state.players.p2.stats.resolve = 3;
  state.players.p2.stats.speed = 2;

  resolveWithCapturedRoll(state, cloneCard('T008'), 8);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.match(
    state.combatLog[0].text,
    /Blade: d20 rolled 8 \+ \(Speed 4 × 2\) − Speed 2 = 14 \(MISS\)\. Player p2 took 0 attack damage/
  );
});

test('T008 Blade uses double-Speed accuracy and temporary -2 Power on a hit', () => {
  const state = makeState();
  state.players.p1.stats.power = 5;
  state.players.p1.stats.speed = 4;
  state.players.p2.stats.resolve = 3;
  state.players.p2.stats.speed = 2;

  resolveWithCapturedRoll(state, cloneCard('T008'), 9);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p1.stats.power, 5);
  assert.deepEqual(state.players.p1.tempStats, {});
  assert.match(
    state.combatLog[0].text,
    /Blade: d20 rolled 9 \+ \(Speed 4 × 2\) − Speed 2 = 15 \(HIT\)\. Player p2 took 0 attack damage/
  );
});

test('T008 Blade scales crit Power with Metal presence and clears its temporary penalty', () => {
  const state = makeState();
  state.players.p1.stats.power = 5;
  state.players.p1.stats.speed = 4;
  state.players.p1.monster = { name: 'Metal Tester', alignment: 'METAL' };
  state.players.p2.stats.resolve = 3;
  state.players.p2.stats.speed = 2;
  state.centerAbodes[0].baseAlignment = 'METAL';

  assert.equal(engine.count_effective_alignment(state, state.players.p1, 'METAL'), 2);
  resolveWithCapturedRoll(state, cloneCard('T008'), 10);

  assert.equal(state.players.p2.stats.vitality, 18);
  assert.equal(state.players.p1.stats.power, 5);
  assert.deepEqual(state.players.p1.tempStats, {});
  assert.match(
    state.combatLog[0].text,
    /Blade: d20 rolled 10 \+ \(Speed 4 × 2\) − Speed 2 = 16 \(CRIT\)\. Player p2 took 2 attack damage/
  );
});

test('T009 Drain Root misses below its hit threshold without damage or healing', () => {
  const state = makeState();
  state.players.p1.stats.power = 8;
  state.players.p1.stats.vitality = 10;
  state.players.p1.monster = { name: 'Forest Tester', alignment: 'FOREST' };

  resolveWithCapturedRoll(state, cloneCard('T009'), 6);

  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p1.stats.vitality, 10);
  assert.deepEqual(state.players.p1.tempStats, {});
});

test('T009 Drain Root scales temporary Power with Forest presence on a hit', () => {
  const state = makeState();
  state.players.p1.stats.power = 8;
  state.players.p1.monster = { name: 'Forest Tester', alignment: 'FOREST' };

  assert.equal(engine.count_effective_alignment(state, state.players.p1, 'FOREST'), 1);
  resolveWithCapturedRoll(state, cloneCard('T009'), 7);

  assert.equal(state.players.p2.stats.vitality, 16);
  assert.equal(state.players.p1.stats.vitality, 20);
  assert.equal(state.players.p1.stats.power, 8);
  assert.deepEqual(state.players.p1.tempStats, {});
});

test('T009 Drain Root heals half the damage dealt on a crit', () => {
  const state = makeState();
  state.players.p1.stats.power = 8;
  state.players.p1.stats.vitality = 10;
  state.players.p1.monster = { name: 'Forest Tester', alignment: 'FOREST' };

  resolveWithCapturedRoll(state, cloneCard('T009'), 11);

  assert.equal(state.players.p2.stats.vitality, 16);
  assert.equal(state.players.p1.stats.vitality, 12);
  assert.equal(state.players.p1.stats.power, 8);
  assert.deepEqual(state.players.p1.tempStats, {});
});

test('T049 Raptor Dive deals Power minus Resolve on a normal hit', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T049'), 7);

  assert.equal(state.players.p2.stats.vitality, 18);
  assert.equal(state.players.p1.stats.vitality, 20);
  assert.match(state.combatLog[0].text, /Raptor Dive: d20 rolled 7 .* \(HIT\)\. Player p2 took 2 attack damage/);
});

test('T049 Raptor Dive adds Speed to crit damage and deals 1 self-damage', () => {
  const state = makeState();

  resolveWithCapturedRoll(state, cloneCard('T049'), 18);

  assert.equal(state.players.p2.stats.vitality, 15);
  assert.equal(state.players.p1.stats.vitality, 19);
  assert.match(
    state.combatLog[0].text,
    /Raptor Dive: d20 rolled 18 .* \(CRIT\)\. Player p2 took 5 attack damage; Vitality 20 → 15\. Player p1 also took 1 self damage; Vitality 20 → 19\./
  );
});

for (const cardId of ['T002', 'T003', 'T004', 'T005', 'T006', 'T007', 'T008', 'T009', 'T049']) {
  test(`${cardId} resolves correctly against 10 random monster stat sets`, () => {
    const cardsToCheck = new Set(['T002', 'T003', 'T004', 'T005', 'T006', 'T007', 'T008', 'T009', 'T049']);
    assert.ok(cardsToCheck.has(cardId));

    for (let i = 0; i < 10; i++) {
      const { actualDamage, expected, state, attacker, defender, beforeAttackerPower, beforeAttackerVitality } = resolveRandomAttackCard(cardId);
      assert.equal(actualDamage, expected.damage, `${cardId} random run ${i + 1} returned the wrong damage`);

      if (cardId === 'T004' && expected.outcome === 'CRIT') {
        assert.equal(attacker.stats.power, beforeAttackerPower + 2, `${cardId} random run ${i + 1} did not grant the crit power bonus`);
      }
      if (cardId === 'T005' && expected.outcome === 'CRIT') {
        assert.equal(defender.stats.resolve, expected.defenderResolveAfter, `${cardId} random run ${i + 1} used the wrong pre-damage Resolve reduction`);
      }
      if (cardId === 'T006' && expected.outcome === 'CRIT') {
        assert.equal(defender.stats.power, expected.defenderPowerAfter, `${cardId} random run ${i + 1} used the wrong pre-damage Power reduction`);
      }
      if (cardId === 'T009' && expected.outcome === 'CRIT') {
        assert.equal(
          attacker.stats.vitality,
          Math.min(attacker.stats.maxVitality, beforeAttackerVitality + expected.heal),
          `${cardId} random run ${i + 1} healed the wrong amount on crit`
        );
      }

      if (cardId === 'T049' && expected.outcome === 'CRIT') {
        assert.equal(attacker.stats.vitality, beforeAttackerVitality - 1, `${cardId} random run ${i + 1} did not take the expected self-damage`);
      }
    }
  });
}

test('T010 Bomb Trap deals spell damage and forces Slash to miss without an attack roll', () => {
  const state = makeState();
  const attack = cloneCard('T002');
  const bombTrap = cloneCard('T010');
  bombTrap.isFaceDown = true;
  state.players.p1.stats.resolve = 3;
  state.players.p2.fieldZones[0] = bombTrap;

  random.begin_roll_capture('p1', { rolls: [{ raw: 8 }] });
  assert.equal(engine.begin_card_resolution(state, state.players.p1, attack), true);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.equal(engine.resolve_reaction(state, 'p2', 0), true);
  const rolls = random.finish_roll_capture();

  assert.deepEqual(rolls.map(roll => roll.raw), [8]);
  assert.equal(rolls[0].playerId, 'p2');
  assert.equal(state.players.p1.stats.vitality, 15);
  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p2.fieldZones[0], null);
  assert.deepEqual(state.players.p2.reliquary, [bombTrap]);
  assert.ok(state.combatLog.some(entry => /Bomb Trap rolled d20 .*: 5\./.test(entry.text)));
  assert.ok(state.combatLog.some(entry => /Slash.*MISS/.test(entry.text)));
});

test('T010 Bomb Trap remains set and does not respond to a damaging spell', () => {
  const state = makeState();
  const spell = cloneCard('T026');
  const bombTrap = cloneCard('T010');
  bombTrap.isFaceDown = true;
  state.players.p1.stats.mana = 10;
  state.players.p2.fieldZones[0] = bombTrap;

  resolveWithCapturedRoll(state, spell, 3);

  assert.equal(state.players.p2.stats.vitality, 17);
  assert.equal(state.players.p2.fieldZones[0], bombTrap);
  assert.deepEqual(state.players.p2.reliquary, []);
});

test('T011 Bait Trap G damages the caster and Dispel continues to its discard choice', () => {
  const state = makeState();
  const dispel = cloneCard('T013');
  const baitTrap = cloneCard('T011');
  const fieldCard = { id: 'test-field-card', name: 'Test Field Card' };
  baitTrap.isFaceDown = true;
  state.players.p1.fieldZones[1] = fieldCard;
  state.players.p2.fieldZones[0] = baitTrap;

  random.begin_roll_capture('p1', { rolls: [{ raw: 4 }] });
  assert.equal(engine.begin_card_resolution(state, state.players.p1, dispel), true);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.equal(engine.resolve_reaction(state, 'p2', 0), true);
  const rolls = random.finish_roll_capture();

  assert.deepEqual(rolls.map(roll => roll.raw), [4]);
  assert.equal(state.players.p1.stats.vitality, 16);
  assert.equal(state.players.p2.fieldZones[0], null);
  assert.deepEqual(state.players.p2.reliquary, [baitTrap]);
  assert.equal(state.pendingInteraction?.type, 'CARD_FIELD_DISCARD_CHOICE');
  assert.deepEqual(state.pendingInteraction.targets.map(target => target.name), ['Test Field Card']);

  assert.equal(engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 }), true);
  assert.equal(state.players.p1.fieldZones[1], null);
  assert.deepEqual(state.players.p1.reliquary, [fieldCard]);
});

test('T011 Bait Trap G stays set and does not respond to a spell without a discard effect', () => {
  const state = makeState();
  const manaNeedles = cloneCard('T026');
  const baitTrap = cloneCard('T011');
  baitTrap.isFaceDown = true;
  state.players.p2.fieldZones[0] = baitTrap;

  resolveWithCapturedRoll(state, manaNeedles, 3);

  assert.equal(state.players.p1.stats.vitality, 20);
  assert.equal(state.players.p2.stats.vitality, 17);
  assert.equal(state.players.p2.fieldZones[0], baitTrap);
  assert.deepEqual(state.players.p2.reliquary, []);
});

test('T012 Nazaar reflects damaging Spell damage to its caster', () => {
  const state = makeState();
  const manaNeedles = cloneCard('T026');
  const nazaar = cloneCard('T012');
  nazaar.isFaceDown = true;
  state.players.p1.stats.mana = 10;
  state.players.p1.stats.vitality = 12;
  state.players.p2.stats.vitality = 12;
  state.players.p2.fieldZones[0] = nazaar;

  random.begin_roll_capture('p1', { rolls: [{ raw: 3 }] });
  assert.equal(engine.begin_card_resolution(state, state.players.p1, manaNeedles), true);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.equal(engine.resolve_reaction(state, 'p2', 0), true);
  random.finish_roll_capture();

  assert.equal(state.players.p1.stats.vitality, 9);
  assert.equal(state.players.p2.stats.vitality, 12);
  assert.equal(state.players.p2.fieldZones[0], null);
  assert.deepEqual(state.players.p2.reliquary, [nazaar]);
  assert.equal(state.reflectNextSpellDamage, false);
});

test('T012 Nazaar stays set and does not respond to a non-damaging Spell', () => {
  const state = makeState();
  const superCombination = cloneCard('T042');
  const nazaar = cloneCard('T012');
  nazaar.isFaceDown = true;
  state.players.p1.stats.mana = 10;
  state.players.p2.fieldZones[0] = nazaar;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, superCombination), true);

  assert.equal(state.pendingInteraction, null);
  assert.equal(state.players.p1.tempStats.power, 3);
  assert.equal(state.players.p2.fieldZones[0], nazaar);
  assert.deepEqual(state.players.p2.reliquary, []);
});

test('T013 Dispel lets its player discard a selected field card and does nothing without a target', () => {
  const state = makeState();
  const fieldCard = { id: 'test-field-card', name: 'Test Field Card' };
  state.players.p2.fieldZones[1] = fieldCard;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T013')), true);
  assert.equal(state.pendingInteraction.type, 'CARD_FIELD_DISCARD_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 }), true);
  assert.equal(state.players.p2.fieldZones[1], null);
  assert.deepEqual(state.players.p2.reliquary, [fieldCard]);

  const emptyState = makeState();
  assert.equal(engine.begin_card_resolution(emptyState, emptyState.players.p1, cloneCard('T013')), true);
  assert.equal(emptyState.pendingInteraction, null);
  assert.deepEqual(emptyState.players.p1.reliquary, []);
});

test('T014 Ritual lets its player choose Mana or Faith', () => {
  const state = makeState();
  const manaBefore = state.players.p1.stats.mana;
  const faithBefore = state.players.p1.stats.faith;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T014')), true);

  assert.equal(state.pendingInteraction?.type, 'RESOURCE_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { resource: 'gold' }), false);
  assert.equal(state.pendingInteraction?.type, 'RESOURCE_CHOICE');
  assert.equal(state.players.p1.stats.mana, manaBefore);
  assert.equal(state.players.p1.stats.faith, faithBefore);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { resource: 'faith' }), true);
  assert.equal(state.players.p1.stats.mana, manaBefore);
  assert.equal(state.players.p1.stats.faith, faithBefore + 1);
});

test('T015 Mana Shell scales Mana with Water presence', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Water Tester', alignment: 'WATER' };
  state.centerAbodes[0].baseAlignment = 'WATER';
  const manaBefore = state.players.p1.stats.mana;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T015')), true);

  assert.equal(state.players.p1.stats.mana, manaBefore + 2);
});

test('T016 Rite of Forest permanently gains Speed per Forest presence', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Forest Tester', alignment: 'FOREST' };
  state.centerAbodes[0].baseAlignment = 'FOREST';
  const speedBefore = state.players.p1.stats.speed;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T016')), true);

  assert.equal(state.players.p1.stats.speed, speedBefore + 2);
});

test('T017 Burning Fight permanently raises Power for each Fire presence', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Fire Tester', alignment: 'FIRE' };
  state.centerAbodes[0].baseAlignment = 'FIRE';
  const powerBefore = state.players.p1.stats.power;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T017')), true);

  assert.equal(state.players.p1.stats.power, powerBefore + 2);
  assert.deepEqual(state.players.p1.tempStats || {}, {});
});

test('T018 Fresh Air permanently gains Resolve per Mountain presence', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Mountain Tester', alignment: 'MOUNTAIN' };
  state.centerAbodes[0].baseAlignment = 'MOUNTAIN';
  const resolveBefore = state.players.p1.stats.resolve;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T018')), true);

  assert.equal(state.players.p1.stats.resolve, resolveBefore + 2);
});

test('T019 Wind Chimes gains Faith for the full Metal presence count', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Metal Tester', alignment: 'METAL' };
  state.players.p2.monster = { name: 'Metal Opponent', alignment: 'METAL' };
  state.centerAbodes[0].baseAlignment = 'METAL';
  const faithBefore = state.players.p1.stats.faith;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T019')), true);

  assert.equal(state.players.p1.stats.faith, faithBefore + 3);
});

test('T020 Gilt-Bronze Burner grants one chosen resource at a later turn start', () => {
  const state = makeState();
  const burner = cloneCard('T020');
  state.players.p1.fieldZones[0] = burner;
  const manaBefore = state.players.p1.stats.mana;
  const faithBefore = state.players.p1.stats.faith;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, burner), true);
  assert.equal(state.pendingInteraction, null);
  assert.equal(state.players.p1.stats.mana, manaBefore);
  assert.equal(state.players.p1.stats.faith, faithBefore);

  state.players.p1.monsterHeart = [{ id: 'draw-1' }, { id: 'draw-2' }];
  assert.equal(engine.start_battle_turn(state, state.players.p1), false);
  assert.equal(state.pendingInteraction?.type, 'RESOURCE_CHOICE');
  assert.equal(state.pendingInteraction?.turnStartTreasure, true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { resource: 'faith' }), true);
  assert.equal(state.players.p1.stats.faith, faithBefore + 1);
  assert.equal(state.players.p1.hand.length, 2);
});

test('T020 Gilt-Bronze Burners stack and can choose different resources', () => {
  const state = makeState();
  state.players.p1.fieldZones[0] = cloneCard('T020');
  state.players.p1.fieldZones[1] = cloneCard('T020');
  state.players.p1.monsterHeart = [{ id: 'draw-1' }, { id: 'draw-2' }];
  const manaBefore = state.players.p1.stats.mana;
  const faithBefore = state.players.p1.stats.faith;

  assert.equal(engine.start_battle_turn(state, state.players.p1), false);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { resource: 'mana' }), true);
  assert.equal(state.pendingInteraction?.turnStartTreasure, true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { resource: 'faith' }), true);
  assert.equal(state.players.p1.stats.mana, manaBefore + 1);
  assert.equal(state.players.p1.stats.faith, faithBefore + 1);
  assert.equal(state.players.p1.hand.length, 2);
});

test('T033 Latte Stones sets the turn-start draw baseline to three without stacking', () => {
  const state = makeState();
  state.players.p1.fieldZones[0] = cloneCard('T033');
  state.players.p1.fieldZones[1] = cloneCard('T033');
  state.players.p1.monsterHeart = [
    { id: 'draw-1' },
    { id: 'draw-2' },
    { id: 'draw-3' },
    { id: 'draw-4' }
  ];

  assert.equal(engine.start_battle_turn(state, state.players.p1), true);
  assert.equal(state.players.p1.hand.length, 3);
});

test('T033 Latte Stones applies draw penalties from the three-card baseline', () => {
  const state = makeState();
  state.players.p1.fieldZones[0] = cloneCard('T033');
  state.players.p1.drawModifiers = [{
    id: 'TEST_PENALTY',
    target: 'TURN_START_DRAW',
    operation: 'SUBTRACT',
    value: 1,
    remainingUses: 1
  }];
  state.players.p1.monsterHeart = [
    { id: 'draw-1' },
    { id: 'draw-2' },
    { id: 'draw-3' }
  ];

  assert.equal(engine.start_battle_turn(state, state.players.p1), true);
  assert.equal(state.players.p1.hand.length, 2);
  assert.deepEqual(state.players.p1.drawModifiers, []);
});

test('T034 Crystal Terrarium chooses an alignment and contributes to effective counts', () => {
  const state = makeState();
  const terrarium = cloneCard('T034');
  state.players.p1.fieldZones[0] = terrarium;
  state.centerAbodes[0].baseAlignment = 'WATER';

  assert.equal(engine.begin_card_resolution(state, state.players.p1, terrarium), true);
  assert.equal(state.pendingInteraction?.type, 'TREASURE_ALIGNMENT_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { alignment: 'WATER' }), true);
  assert.equal(terrarium.chosenAlignment, 'WATER');
  assert.equal(engine.count_effective_alignment(state, state.players.p1, 'WATER'), 2);
});

test('T035 Geoglyph modifies the next Spell damage instance after discard', () => {
  const state = makeState();
  const geoglyph = cloneCard('T035');
  state.players.p1.fieldZones[0] = geoglyph;

  assert.equal(engine.discard_from_field(state.players.p1, 0, state), true);
  assert.equal(state.pendingInteraction?.type, 'GEOGlyph_DISCARD_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { choice: 'increase' }), true);
  assert.equal(engine.resolve_damage(state, 'p2', 3, 'ATTACK').finalAmount, 3);
  assert.equal(engine.resolve_damage(state, 'p2', 3, 'SPELL').finalAmount, 5);
  assert.equal(engine.resolve_damage(state, 'p2', 3, 'SPELL').finalAmount, 3);
});

test('T035 Geoglyph ignores non-Spell damage and supports decreasing damage', () => {
  const state = makeState();
  const geoglyph = cloneCard('T035');
  state.players.p1.fieldZones[0] = geoglyph;

  assert.equal(engine.discard_from_field(state.players.p1, 0, state), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { choice: 'decrease' }), true);
  assert.equal(engine.resolve_damage(state, 'p2', 3, 'ATTACK').finalAmount, 3);
  assert.equal(engine.resolve_damage(state, 'p2', 3, 'SPELL').finalAmount, 1);
});

test('T038 Goddess Slate scales Power and Resolve with current Faith', () => {
  const state = makeState();
  const slate = cloneCard('T038');
  state.players.p1.fieldZones[0] = slate;

  assert.equal(engine.get_stat(state.players.p1, 'power'), 10);
  assert.equal(engine.get_stat(state.players.p1, 'resolve'), 8);

  state.players.p1.stats.faith = 2;
  assert.equal(engine.get_stat(state.players.p1, 'power'), 7);
  assert.equal(engine.get_stat(state.players.p1, 'resolve'), 5);

  state.players.p1.fieldZones[0] = null;
  assert.equal(engine.get_stat(state.players.p1, 'power'), 5);
  assert.equal(engine.get_stat(state.players.p1, 'resolve'), 3);
});

test('multiple Goddess Slates each add the current Faith to Power and Resolve', () => {
  const state = makeState();
  state.players.p1.fieldZones[0] = cloneCard('T038');
  state.players.p1.fieldZones[1] = cloneCard('T038');

  assert.equal(engine.get_stat(state.players.p1, 'power'), 15);
  assert.equal(engine.get_stat(state.players.p1, 'resolve'), 13);
});

test('T040 Labyrinth Illusion spends Mana before Vitality and discards at zero Mana', () => {
  const state = makeState();
  const illusion = cloneCard('T040');
  state.players.p2.fieldZones[0] = illusion;
  state.players.p2.stats.mana = 2;
  const result = engine.resolve_damage(state, 'p2', 5, 'SPELL');

  assert.equal(result.manaSpent, 2);
  assert.equal(result.finalAmount, 3);
  assert.equal(state.players.p2.stats.vitality, 17);
  assert.equal(state.players.p2.fieldZones[0], null);
  assert.equal(state.players.p2.reliquary.includes(illusion), true);
});

test('T040 Labyrinth Illusion fully absorbs damage when Mana is sufficient', () => {
  const state = makeState();
  const illusion = cloneCard('T040');
  state.players.p2.fieldZones[0] = illusion;
  state.players.p2.stats.mana = 5;

  const result = engine.resolve_damage(state, 'p2', 3, 'ATTACK');

  assert.equal(result.manaSpent, 3);
  assert.equal(result.finalAmount, 0);
  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(state.players.p2.fieldZones[0], illusion);
});

test('T043 Hyper-Speed can negate damage on a natural 20 and is once per turn', () => {
  const state = makeState();
  const hyperSpeed = cloneCard('T043');
  state.players.p2.fieldZones[0] = hyperSpeed;
  random.begin_roll_capture('p2', { rolls: [{ raw: 20 }] });

  const pending = engine.resolve_damage(state, 'p2', 4, 'SPELL');
  assert.equal(pending.pending, true);
  assert.equal(state.pendingInteraction?.type, 'HYPER_SPEED_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { choice: 'ROLL' }), true);
  random.finish_roll_capture();
  assert.equal(state.players.p2.stats.vitality, 20);
  assert.equal(hyperSpeed.lastUsedTurn, state.turnNumber);

  const second = engine.resolve_damage(state, 'p2', 4, 'SPELL');
  assert.equal(second.pending, undefined);
  assert.equal(state.players.p2.stats.vitality, 16);
});

test('T043 Hyper-Speed allows damage after passing or failing the roll', () => {
  const state = makeState();
  const hyperSpeed = cloneCard('T043');
  state.players.p2.fieldZones[0] = hyperSpeed;

  engine.resolve_damage(state, 'p2', 2, 'ATTACK');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { choice: 'PASS' }), true);
  assert.equal(state.players.p2.stats.vitality, 18);

  state.turnNumber += 1;
  random.begin_roll_capture('p2', { rolls: [{ raw: 19 }] });
  engine.resolve_damage(state, 'p2', 2, 'ABILITY');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { choice: 'ROLL' }), true);
  random.finish_roll_capture();
  assert.equal(state.players.p2.stats.vitality, 16);
});

test('T050 Syncretism allows a Mana card cost to be paid with Faith', () => {
  const state = makeState();
  const syncretism = cloneCard('T050');
  state.players.p1.fieldZones[0] = syncretism;
  state.players.p1.stats.mana = 1;
  state.players.p1.stats.faith = 3;
  const card = cloneCard('T026');

  assert.equal(engine.begin_card_resolution(state, state.players.p1, card), true);
  assert.equal(state.pendingInteraction?.type, 'CARD_COST_RESOURCE_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { resource: 'faith' }), true);
  assert.equal(state.players.p1.stats.faith, 2);
});

test('T050 Syncretism allows a Faith card cost to be paid with Mana', () => {
  const state = makeState();
  const syncretism = cloneCard('T050');
  state.players.p1.fieldZones[0] = syncretism;
  state.players.p1.stats.mana = 3;
  state.players.p1.stats.faith = 3;
  const card = cloneCard('T052');

  assert.equal(engine.begin_card_resolution(state, state.players.p1, card), true);
  assert.equal(state.pendingInteraction?.type, 'CARD_COST_RESOURCE_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { resource: 'mana' }), true);
  assert.equal(state.players.p1.stats.mana, 0);
});

test('T021 Alchemical Transmutation changes the selected abode and monster alignment', () => {
  const state = makeState();
  const originalAlignment = 'FIRE';
  state.players.p1.monster = { name: 'Tester', alignment: originalAlignment };
  state.centerAbodes[0].baseAlignment = 'WATER';
  const card = cloneCard('T021');

  assert.equal(engine.begin_card_resolution(state, state.players.p1, card), true);

  assert.equal(state.pendingInteraction?.type, 'TERRAFORM_AND_ALIGN_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', {
    abodeSlot: 0,
    alignment: 'METAL'
  }), true);
  assert.equal(state.centerAbodes[0].baseAlignment, 'METAL');
  assert.equal(state.players.p1.monster.alignment, 'METAL');
  assert.equal(state.abodeDeck.includes('WATER'), true);
  assert.equal(state.abodeDeck.includes('METAL'), false);
});

test('T021 rejects an alignment that is no longer available in the Abode deck', () => {
  const state = makeState();
  state.centerAbodes[0].baseAlignment = 'WATER';
  state.abodeDeck = ['FOREST', 'FIRE'];
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T021')), true);
  assert.equal(state.pendingInteraction.alignments.includes('METAL'), false);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', {
    abodeSlot: 0,
    alignment: 'METAL'
  }), false);
  assert.equal(state.centerAbodes[0].baseAlignment, 'WATER');
});

test('T021 Alchemical Transmutation excludes Abodes with exposed Geomancy', () => {
  const state = makeState();
  state.centerAbodes = [
    { baseAlignment: 'WATER', geomancyOnTop: { id: 'T057', name: 'Geomancy of Water' } },
    { baseAlignment: 'FIRE', geomancyOnTop: null }
  ];
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T021')), true);
  assert.deepEqual(state.pendingInteraction.targets.map(target => target.index), [1]);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { abodeSlot: 0, alignment: 'METAL' }), false);
  assert.equal(state.centerAbodes[0].baseAlignment, 'WATER');
});

test('T022 Moon Gaze rolls for Mana only when Moon is present', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Moon Tester', alignment: 'MOON' };
  state.centerAbodes[0].baseAlignment = 'MOON';
  const manaBefore = state.players.p1.stats.mana;

  const rolls = resolveWithCapturedRoll(state, cloneCard('T022'), 3);

  assert.deepEqual(rolls.map(roll => roll.raw), [3]);
  assert.equal(state.players.p1.stats.mana, manaBefore + 3);

  const noMoonState = makeState();
  const noMoonManaBefore = noMoonState.players.p1.stats.mana;
  const noMoonRolls = resolveWithCapturedRoll(noMoonState, cloneCard('T022'), 4);
  assert.deepEqual(noMoonRolls, []);
  assert.equal(noMoonState.players.p1.stats.mana, noMoonManaBefore);
});

test('T023 Photosynthesis heals only with Sun presence and respects the Vitality limit', () => {
  const state = makeState();
  state.players.p1.stats.vitality = 18;
  state.players.p1.monster = { name: 'Sun Tester', alignment: 'SUN' };
  state.centerAbodes[0].baseAlignment = 'SUN';

  const rolls = resolveWithCapturedRoll(state, cloneCard('T023'), 4);

  assert.deepEqual(rolls.map(roll => roll.raw), [4]);
  assert.equal(state.players.p1.stats.vitality, 20);

  const noSunState = makeState();
  noSunState.players.p1.stats.vitality = 15;
  const noSunRolls = resolveWithCapturedRoll(noSunState, cloneCard('T023'), 4);
  assert.deepEqual(noSunRolls, []);
  assert.equal(noSunState.players.p1.stats.vitality, 15);
});

test('T024 Wish on Star shuffles away a Star Abode then searches for any Heart card', () => {
  const state = makeState();
  const firstCard = { id: 'heart-1', name: 'Fire Monster', alignment: 'FIRE' };
  const secondCard = { id: 'heart-2', name: 'Water Monster', alignment: 'WATER' };
  state.centerAbodes[0].baseAlignment = 'STAR';
  state.abodeDeck = ['MOON'];
  state.players.p1.monsterHeart = [firstCard, secondCard];

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T024')), true);

  assert.equal(state.pendingInteraction?.type, 'SHUFFLE_AND_SEARCH_TARGET');
  assert.deepEqual(state.pendingInteraction.targets.map(target => target.kind), ['abode']);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', {
    kind: 'abode',
    targetIndex: 0
  }), true);

  assert.equal(state.abodeDeck.length, 1);
  assert.deepEqual(
    [state.centerAbodes[0].baseAlignment, state.abodeDeck[0]].sort(),
    ['MOON', 'STAR']
  );
  assert.equal(state.pendingInteraction?.type, 'HEART_SEARCH_CHOICE');
  assert.deepEqual(state.pendingInteraction.cards.map(card => card.name), ['Fire Monster', 'Water Monster']);
  assert.equal(state.pendingInteraction.cards[0].card, firstCard);
  assert.equal(state.pendingInteraction.cards[1].card, secondCard);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { cardIndex: 1 }), true);
  assert.equal(state.players.p1.hand.at(-1), secondCard);
  assert.deepEqual(state.players.p1.monsterHeart, [firstCard]);
});

test('T024 Wish on Star returns selected Star Geomancy to its owner then searches any Heart card', () => {
  const state = makeState();
  const geomancy = {
    id: 'star-geomancy',
    name: 'Star Geomancy',
    alignment: 'STAR',
    controllerId: 'p2'
  };
  const searchedCard = { id: 'heart-card', name: 'Fire Monster', alignment: 'FIRE' };
  state.centerAbodes[0].baseAlignment = 'FIRE';
  state.centerAbodes[0].geomancyOnTop = geomancy;
  state.players.p1.monsterHeart = [searchedCard];

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T024')), true);
  assert.equal(state.pendingInteraction?.type, 'SHUFFLE_AND_SEARCH_TARGET');
  assert.deepEqual(state.pendingInteraction.targets.map(target => target.kind), ['geomancy']);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', {
    kind: 'geomancy',
    targetIndex: 0
  }), true);

  assert.equal(state.centerAbodes[0].geomancyOnTop, null);
  assert.deepEqual(state.players.p2.reliquary, [geomancy]);
  assert.equal(state.pendingInteraction?.type, 'HEART_SEARCH_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { cardIndex: 0 }), true);
  assert.equal(state.players.p1.hand.at(-1), searchedCard);
  assert.deepEqual(state.players.p1.monsterHeart, []);
});

test('T024 Wish on Star does not search when no Star Abode or Geomancy exists', () => {
  const state = makeState();
  const heartCard = { id: 'heart-card', name: 'Fire Monster', alignment: 'FIRE' };
  state.players.p1.monsterHeart = [heartCard];

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T024')), true);
  assert.equal(state.pendingInteraction, null);
  assert.deepEqual(state.players.p1.hand, []);
  assert.deepEqual(state.players.p1.monsterHeart, [heartCard]);
});

test('T025 Raise Power Level permanently increases one of its listed stats', () => {
  const state = makeState();
  const powerBefore = state.players.p1.stats.power;
  const resolveBefore = state.players.p1.stats.resolve;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T025')), true);

  assert.equal(state.pendingInteraction?.type, 'STAT_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'speed' }), false);
  assert.equal(state.pendingInteraction?.type, 'STAT_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'resolve' }), true);
  assert.equal(state.players.p1.stats.power, powerBefore);
  assert.equal(state.players.p1.stats.resolve, resolveBefore + 1);
});

test('T027 Mana Bolt discards a Field card then deals 1d6 Spell damage', () => {
  const state = makeState();
  const discardedCard = { id: 'field-card', name: 'Field Card' };
  const handCard = { id: 'hand-card', name: 'Hand Card' };
  state.players.p2.fieldZones[1] = discardedCard;
  state.players.p1.hand.push(handCard);
  const defenderVitality = state.players.p2.stats.vitality;

  random.begin_roll_capture('p1', { rolls: [{ raw: 4 }] });
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T027')), true);
  assert.equal(state.pendingInteraction?.type, 'CARD_FIELD_DISCARD_CHOICE');
  assert.equal(state.pendingInteraction.continuation.type, 'MANA_BOLT_DAMAGE');
  assert.deepEqual(state.pendingInteraction.targets.map(target => target.name), ['Field Card']);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 }), true);

  assert.deepEqual(random.finish_roll_capture().map(roll => roll.raw), [4]);
  assert.equal(state.players.p2.fieldZones[1], null);
  assert.deepEqual(state.players.p2.reliquary, [discardedCard]);
  assert.deepEqual(state.players.p1.hand, [handCard]);
  assert.equal(state.players.p2.stats.vitality, defenderVitality - 4);
});

test('T027 Mana Bolt can discard exposed Geomancy and damages even when there is no discard target', () => {
  const state = makeState();
  const geomancy = {
    id: 'star-geomancy',
    name: 'Star Geomancy',
    alignment: 'STAR',
    controllerId: 'p2'
  };
  state.centerAbodes[0].geomancyOnTop = geomancy;
  const defenderVitality = state.players.p2.stats.vitality;

  random.begin_roll_capture('p1', { rolls: [{ raw: 5 }] });
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T027')), true);
  assert.equal(state.pendingInteraction?.type, 'CARD_FIELD_DISCARD_CHOICE');
  assert.equal(state.pendingInteraction.targets[0].kind, 'geomancy');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 }), true);
  assert.deepEqual(random.finish_roll_capture().map(roll => roll.raw), [5]);
  assert.equal(state.centerAbodes[0].geomancyOnTop, null);
  assert.deepEqual(state.players.p2.reliquary, [geomancy]);
  assert.equal(state.players.p2.stats.vitality, defenderVitality - 5);

  const noTargetState = makeState();
  const noTargetVitality = noTargetState.players.p2.stats.vitality;
  random.begin_roll_capture('p1', { rolls: [{ raw: 6 }] });
  assert.equal(engine.begin_card_resolution(noTargetState, noTargetState.players.p1, cloneCard('T027')), true);
  assert.equal(noTargetState.pendingInteraction, null);
  assert.deepEqual(random.finish_roll_capture().map(roll => roll.raw), [6]);
  assert.equal(noTargetState.players.p2.stats.vitality, noTargetVitality - 6);
});

test('T028 Psychic Damage stacks its next-turn damage and draw reduction', () => {
  const state = makeState();
  state.players.p2.monsterHeart = [
    { id: 'draw-1', name: 'Draw 1' },
    { id: 'draw-2', name: 'Draw 2' }
  ];
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T028')), true);
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T028')), true);

  assert.equal(state.players.p2.stats.power, 5);
  assert.equal(
    state.players.p2.drawModifiers
      .filter(modifier => modifier.operation === 'SUBTRACT')
      .reduce((total, modifier) => total + modifier.value, 0),
    2
  );
  assert.equal(state.players.p2.flags.spellDamageAtTurnStart.length, 2);
  assert.equal(engine.start_battle_turn(state, state.players.p2), true);
  assert.equal(state.players.p2.stats.vitality, 16);
  assert.equal(state.players.p2.hand.length, 0);
});

test('T029 Ocular Beam deals the absolute Mana gap, including when the opponent has more Mana', () => {
  const state = makeState();
  state.players.p1.stats.mana = 12;
  state.players.p2.stats.mana = 3;
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T029')), true);
  assert.equal(state.players.p2.stats.vitality, 14);

  const reverseState = makeState();
  reverseState.players.p1.stats.mana = 3;
  reverseState.players.p2.stats.mana = 6;
  assert.equal(engine.begin_card_resolution(reverseState, reverseState.players.p1, cloneCard('T029')), true);
  assert.equal(reverseState.players.p2.stats.vitality, 14);
});

test('T030 Breath Weapon deals one damage per unique Alignment present', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Fire Tester', alignment: 'FIRE' };
  state.players.p2.monster = { name: 'Water Tester', alignment: 'WATER' };
  state.centerAbodes = [
    { baseAlignment: 'FOREST', geomancyOnTop: null },
    { baseAlignment: 'METAL', geomancyOnTop: null },
    { baseAlignment: 'FIRE', geomancyOnTop: null }
  ];

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T030')), true);

  assert.equal(state.players.p2.stats.vitality, 16);
  assert.equal(cardEngine.count_unique_alignments(
    ['FIRE', 'FIRE', 'WATER', 'MOON'],
    alignment => alignment === 'FIRE' || alignment === 'MOON' ? 1 : 0
  ), 2);
});

test('T036-T037 and T057-T064 Geomancies place their configured Alignment on the selected Abode', () => {
  const geomancyIds = ['T036', 'T037', 'T057', 'T058', 'T059', 'T060', 'T061', 'T062', 'T063', 'T064'];

  for (const id of geomancyIds) {
    const state = makeState();
    const player = state.players.p1;
    const card = cloneCard(id);
    player.hand.push(card);

    engine.play_geomancy(player, 0, 0, state);

    assert.equal(state.centerAbodes[0].geomancyOnTop.alignment, card.params.alignment, `${id} placed the wrong Alignment`);
    assert.equal(state.centerAbodes[0].geomancyOnTop.controllerId, 'p1', `${id} was assigned to the wrong player`);
    assert.equal(player.hand.length, 0, `${id} was not removed from hand`);
  }
});

test('T037 Sanctuary grants +3 Resolve while exposed, then removes the bonus when covered', () => {
  const sanctuaryState = makeState();
  const sanctuary = cloneCard('T037');
  sanctuaryState.players.p1.hand.push(sanctuary);
  const p1Resolve = sanctuaryState.players.p1.stats.resolve;
  const p2Resolve = sanctuaryState.players.p2.stats.resolve;
  engine.play_geomancy(sanctuaryState.players.p1, 0, 0, sanctuaryState);

  assert.equal(sanctuaryState.players.p1.stats.resolve, p1Resolve + 3);
  assert.equal(sanctuaryState.players.p2.stats.resolve, p2Resolve + 3);
  assert.equal(engine.count_effective_alignment(sanctuaryState, sanctuaryState.players.p1, 'FIRE'), 0);

  sanctuaryState.players.p1.hand.push(cloneCard('T057'));
  engine.play_geomancy(sanctuaryState.players.p1, 0, 0, sanctuaryState);
  assert.equal(sanctuaryState.players.p1.stats.resolve, p1Resolve);
  assert.equal(sanctuaryState.players.p2.stats.resolve, p2Resolve);
});

test('T036 Spiral Storm scales end-turn damage by Treasures', () => {
  const stormState = makeState();
  stormState.players.p1.hand.push(cloneCard('T036'));
  stormState.players.p1.fieldZones[0] = { id: 'treasure-1', subType: 'TREASURE' };
  stormState.players.p1.fieldZones[1] = { id: 'treasure-2', subType: 'TREASURE' };
  stormState.players.p2.fieldZones[0] = { id: 'treasure-3', type: 'TREASURE' };
  stormState.players.p2.fieldZones[1] = { id: 'face-down-treasure', type: 'TREASURE', isFaceDown: true };
  engine.play_geomancy(stormState.players.p1, 0, 0, stormState);

  battle.advance_battle_turn(stormState);
  assert.equal(stormState.players.p2.stats.vitality, 20);
  battle.advance_battle_turn(stormState);

  assert.equal(stormState.players.p2.stats.vitality, 17);
});

test('T039 Brick Breaker resolves two of its three listed effects', () => {
  const state = makeState();
  const discardCard = { id: 'brick-breaker-discard', name: 'Discard Me' };
  state.players.p1.hand.push(discardCard);
  state.players.p1.monsterHeart.push(
    { id: 'draw-1', name: 'Draw 1' },
    { id: 'draw-2', name: 'Draw 2' }
  );
  const defenderVitality = state.players.p2.stats.vitality;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T039')), true);
  assert.equal(state.pendingInteraction?.type, 'CHOICE_EFFECT');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { choices: ['draw', 'damage'] }), true);

  assert.equal(state.players.p1.hand.length, 2);
  assert.equal(state.players.p2.stats.vitality, defenderVitality - 2);
  assert.deepEqual(state.players.p1.reliquary, []);
});

test('T039 Brick Breaker can select Dispel-style Field discard as one of its modes', () => {
  const state = makeState();
  const fieldCard = { id: 'field-target', name: 'Field Target' };
  state.players.p2.fieldZones[1] = fieldCard;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T039')), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { choices: ['discard', 'draw'] }), true);
  assert.equal(state.pendingInteraction?.type, 'CARD_FIELD_DISCARD_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 }), true);

  assert.equal(state.players.p2.fieldZones[1], null);
  assert.ok(state.players.p2.reliquary.includes(fieldCard));
  assert.equal(state.players.p1.hand.length, 0);
});
test('T042 Super Combination applies +3 temporary Power and Speed', () => {
  const state = makeState();

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T042')), true);

  assert.equal(state.players.p1.tempStats.power, 3);
  assert.equal(state.players.p1.tempStats.speed, 3);
  assert.equal(state.players.p1.stats.power, 5);
  assert.equal(state.players.p1.stats.speed, 3);
});

test('T046 Fire Ball scales damage with Fire presence and deals no damage without it', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Fire Tester', alignment: 'FIRE' };
  state.centerAbodes[0].baseAlignment = 'FIRE';
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T046')), true);
  assert.equal(state.players.p2.stats.vitality, 18);

  const noFireState = makeState();
  noFireState.players.p1.monster = { name: 'Water Tester', alignment: 'WATER' };
  noFireState.centerAbodes[0].baseAlignment = 'WATER';
  assert.equal(engine.begin_card_resolution(noFireState, noFireState.players.p1, cloneCard('T046')), true);
  assert.equal(noFireState.players.p2.stats.vitality, 20);
});

test('T051 Typhoon costs Faith, shuffles up to two Abodes, and can discard a Geomancy', () => {
  const state = makeState();
  state.centerAbodes = [
    { baseAlignment: 'FIRE', geomancyOnTop: null },
    { baseAlignment: 'WATER', geomancyOnTop: null },
    { baseAlignment: 'FOREST', geomancyOnTop: { id: 'geomancy', name: 'Test Geomancy', controllerId: 'p2' } }
  ];
  state.abodeDeck = ['METAL', 'SUN'];
  const geomancy = state.centerAbodes[2].geomancyOnTop;
  const manaBefore = state.players.p1.stats.mana;
  const faithBefore = state.players.p1.stats.faith;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T051')), true);
  assert.equal(state.pendingInteraction?.type, 'TYPHOON_ABODE_CHOICE');
  assert.equal(state.players.p1.stats.mana, manaBefore);
  assert.equal(state.players.p1.stats.faith, faithBefore - 1);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', {
    shuffleSlots: [0, 1]
  }), true);
  assert.equal(state.pendingInteraction?.type, 'TYPHOON_DISCARD_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { targetIndex: 0 }), true);

  assert.equal(state.centerAbodes[2].geomancyOnTop, null);
  assert.equal(state.players.p2.monsterHeart.includes(geomancy), false);
  assert.ok(state.players.p2.reliquary.includes(geomancy));
  assert.equal(state.abodeDeck.length, 2);
});

test('T051 Typhoon can shuffle an exposed Geomancy into its owner’s Heart and skip the discard', () => {
  const state = makeState();
  const geomancy = {
    id: 'T059',
    name: 'Geomancy of Fire',
    alignment: 'FIRE',
    controllerId: 'p2'
  };
  state.centerAbodes[0] = { baseAlignment: 'WATER', geomancyOnTop: geomancy, coveredGeomancies: [] };
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T051')), true);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { shuffleSlots: [0] }), true);

  assert.equal(state.centerAbodes[0].geomancyOnTop, null);
  assert.ok(state.players.p2.monsterHeart.includes(geomancy));
  assert.equal(state.players.p2.reliquary.includes(geomancy), false);
  assert.equal(state.pendingInteraction, null);
});
test('T031 Space Shooter only targets exposed Star, Moon, or Sun Abodes and Geomancies', () => {
  const state = makeState();
  state.centerAbodes = [
    { baseAlignment: 'FIRE', geomancyOnTop: null },
    { baseAlignment: 'STAR', geomancyOnTop: null },
    {
      baseAlignment: 'FIRE',
      geomancyOnTop: { id: 'T060', name: 'Geomancy of Sun', params: { alignment: 'SUN' }, controllerId: 'p2' },
      coveredGeomancies: []
    },
    {
      baseAlignment: 'MOON',
      geomancyOnTop: { id: 'T057', name: 'Geomancy of Water', params: { alignment: 'WATER' }, controllerId: 'p2' },
      coveredGeomancies: []
    }
  ];
  state.abodeDeck = ['METAL', 'WATER'];
  const geomancy = state.centerAbodes[2].geomancyOnTop;
  const vitalityBefore = state.players.p2.stats.vitality;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T031')), true);
  assert.deepEqual(state.pendingInteraction.targets.map(target => target.index), [1, 2]);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { indices: [0] }), false);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { indices: [1, 2] }), true);

  assert.equal(state.centerAbodes[2].geomancyOnTop, null);
  assert.ok(state.players.p2.monsterHeart.includes(geomancy));
  assert.equal(state.players.p2.reliquary.includes(geomancy), false);
  assert.equal(state.players.p2.stats.vitality, vitalityBefore - 2);
});

test('T032 Mana Burn drains a selected stat by max(0, Mana paid - 2)', () => {
  const state = makeState();
  state.players.p2.stats.mana = 1;
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T032')), true);
  assert.equal(state.pendingInteraction?.type, 'VARIABLE_MANA_COST');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { amount: 6 }), true);
  assert.equal(state.pendingInteraction?.type, 'MANA_BURN_STAT_CHOICE');
  assert.equal(state.pendingInteraction.amount, 4);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'gold' }), false);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { stat: 'mana' }), true);
  assert.equal(state.players.p1.stats.mana, 4);
  assert.equal(state.players.p2.stats.mana, 0);
  assert.equal(state.players.p2.stats.faith, 5);

  const powerState = makeState();
  powerState.players.p2.stats.power = 2;
  engine.begin_card_resolution(powerState, powerState.players.p1, cloneCard('T032'));
  engine.resolve_pending_interaction(powerState, 'p1', { amount: 5 });
  engine.resolve_pending_interaction(powerState, 'p1', { stat: 'power' });
  assert.equal(powerState.players.p2.stats.power, 0);
});

test('T041 Adrenaline offers Mana, Resolve, or Speed after taking damage', () => {
  const state = makeState();
  state.players.p2.fieldZones[0] = { ...cloneCard('T041'), isFaceDown: true };
  const manaBefore = state.players.p2.stats.mana;

  resolveWithCapturedRoll(state, cloneCard('T026'), 2);

  assert.equal(state.pendingInteraction?.type, 'REACTION');
  assert.equal(engine.resolve_reaction(state, 'p2'), true);
  assert.equal(state.players.p2.fieldZones[0]?.handlerName, 'handle_adrenaline');

  resolveWithCapturedRoll(state, cloneCard('T026'), 2);
  assert.equal(state.pendingInteraction?.type, 'REACTION');
  assert.equal(engine.resolve_reaction(state, 'p2', 0), true);
  assert.equal(state.pendingInteraction?.type, 'ADRENALINE_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'power' }), false);
  assert.equal(engine.resolve_pending_interaction(state, 'p2', { stat: 'mana' }), true);
  assert.equal(state.players.p2.stats.mana, manaBefore + 2);
});

test('T045 Extinguish Life costs 4 Mana, sacrifices 1 to current Vitality minus 1, and deals half as damage', () => {
  const state = makeState();
  const manaBefore = state.players.p1.stats.mana;
  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T045')), true);
  assert.equal(state.players.p1.stats.mana, manaBefore - 4);
  assert.equal(state.pendingInteraction?.type, 'EXTINGUISH_VITALITY_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { amount: 20 }), false);
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { amount: 9 }), true);
  assert.equal(state.players.p1.stats.vitality, 11);
  assert.equal(state.players.p2.stats.vitality, 16);
});

test('T047 Thunder Storm rolls only for Water, Mountain, and Metal presence', () => {
  const state = makeState();
  state.players.p1.monster = { name: 'Water Tester', alignment: 'WATER' };
  state.players.p2.monster = { name: 'Fire Tester', alignment: 'FIRE' };
  state.centerAbodes = [
    { baseAlignment: 'WATER', geomancyOnTop: null },
    { baseAlignment: 'MOUNTAIN', geomancyOnTop: null },
    { baseAlignment: 'METAL', geomancyOnTop: null }
  ];
  state.players.p1.fieldZones[0] = { name: 'Mountain Field', alignment: 'MOUNTAIN' };
  state.players.p2.fieldZones[0] = { name: 'Fire Field', alignment: 'FIRE' };
  const rolls = resolveWithCapturedRoll(state, cloneCard('T047'), [4, 2, 4, 1, 3]);

  assert.equal(rolls.length, 5);
  assert.equal(state.players.p2.stats.vitality, 18);
});

test('T052 Venus’s Light costs 3 Faith', () => {
  const state = makeState();
  state.players.p1.monsterHeart.push({ id: 'p1-card', name: 'P1 Card' });
  state.players.p2.monsterHeart.push({ id: 'p2-card', name: 'P2 Card' });
  const manaBefore = state.players.p1.stats.mana;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T052')), true);

  assert.equal(state.players.p1.stats.faith, 2);
  assert.equal(state.players.p1.stats.mana, manaBefore);
  assert.equal(state.players.p2.stats.vitality, 15);
  assert.equal(state.players.p1.reliquary.length, 1);
  assert.equal(state.players.p2.reliquary.length, 1);
});

test('T056 Offerings pays one selected resource per card drawn', () => {
  const state = makeState();
  state.players.p1.monsterHeart = [
    { id: 'draw-1', name: 'Draw 1' },
    { id: 'draw-2', name: 'Draw 2' },
    { id: 'draw-3', name: 'Draw 3' }
  ];
  const manaBefore = state.players.p1.stats.mana;
  const faithBefore = state.players.p1.stats.faith;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T056')), true);
  assert.equal(state.pendingInteraction?.type, 'RESOURCE_CHOICE');
  assert.equal(engine.resolve_pending_interaction(state, 'p1', { resources: ['mana', 'vitality'] }), true);

  assert.equal(state.players.p1.stats.mana, manaBefore - 1);
  assert.equal(state.players.p1.stats.faith, faithBefore);
  assert.equal(state.players.p1.stats.vitality, 19);
  assert.equal(state.players.p1.hand.length, 2);
});

test('T055 Accumulation sets the next turn draw target to four cards', () => {
  const state = makeState();
  state.players.p1.hand.push({ id: 'existing-card', name: 'Existing Card' });
  state.players.p1.monsterHeart = [
    { id: 'draw-1', name: 'Draw 1' },
    { id: 'draw-2', name: 'Draw 2' },
    { id: 'draw-3', name: 'Draw 3' }
  ];

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T055')), true);
  assert.deepEqual(state.players.p1.drawModifiers, [{
    id: 'T055',
    target: 'TURN_START_DRAW',
    operation: 'SET_HAND_TARGET',
    value: 4,
    remainingUses: 1
  }]);

  assert.equal(engine.draw_at_turn_start(state, state.players.p1), 3);
  assert.equal(state.players.p1.hand.length, 4);
  assert.deepEqual(state.players.p1.drawModifiers, []);
});

test('T044 Necromancy x10 deals Spell damage equal to Reliquary size', () => {
  const state = makeState();
  const reliquaryCards = [{ name: 'Card 1' }, { name: 'Card 2' }, { name: 'Card 3' }];
  state.players.p1.reliquary = reliquaryCards;
  state.players.p2.stats.vitality = 10;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T044')), true);

  assert.equal(state.players.p1.stats.mana, 3);
  assert.equal(state.players.p2.stats.vitality, 7);
  assert.deepEqual(state.players.p1.reliquary, reliquaryCards);
});

test('T048 Wind Storm discards selected field cards and deals one damage per discard', () => {
  const state = makeState();
  const fieldCard = { id: 'wind-target', name: 'Wind Target' };
  state.players.p2.stats.vitality = 10;
  state.players.p2.fieldZones[1] = fieldCard;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T048')), true);
  assert.equal(state.pendingInteraction.type, 'WIND_STORM_TARGETS');
  assert.deepEqual(state.pendingInteraction.targets, [{
    playerId: 'p2',
    index: 1,
    name: 'Wind Target'
  }]);

  assert.equal(engine.resolve_pending_interaction(state, 'p1', {
    targets: [{ playerId: 'p2', index: 1 }]
  }), true);

  assert.equal(state.players.p2.stats.vitality, 9);
  assert.equal(state.players.p2.fieldZones[1], null);
  assert.deepEqual(state.players.p2.reliquary, [fieldCard]);
});

test('T053 Counter Attack searches Monster Heart for an Attack and resumes the original attack', () => {
  const state = makeState();
  const counterAttack = cloneCard('T053');
  const storedAttack = cloneCard('T002');
  counterAttack.isFaceDown = true;
  storedAttack.name = 'Stored Slash';
  state.players.p2.fieldZones[0] = counterAttack;
  state.players.p2.monsterHeart = [storedAttack];

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T002')), true);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.deepEqual(state.pendingInteraction.counters.map(counter => counter.handlerName), ['handle_counter_attack']);

  assert.equal(engine.resolve_reaction(state, 'p2', 0), true);
  assert.equal(state.pendingInteraction.type, 'COUNTER_ATTACK_SEARCH');
  assert.deepEqual(state.pendingInteraction.attacks.map(card => card.name), ['Stored Slash']);

  assert.equal(engine.resolve_pending_interaction(state, 'p2', { index: 0 }), true);
  assert.equal(state.pendingInteraction, null);
  assert.equal(state.players.p2.fieldZones[0], null);
  assert.deepEqual(state.players.p2.reliquary, [counterAttack, storedAttack]);
});

test('T054 Abjuration Field pays double the Spell cost and negates the Spell', () => {
  const state = makeState();
  const abjurationField = cloneCard('T054');
  abjurationField.isFaceDown = true;
  state.players.p2.stats.mana = 2;
  state.players.p2.stats.vitality = 10;
  state.players.p2.fieldZones[0] = abjurationField;

  assert.equal(engine.begin_card_resolution(state, state.players.p1, cloneCard('T026')), true);
  assert.equal(state.pendingInteraction.type, 'REACTION');
  assert.equal(engine.resolve_reaction(state, 'p2', 0), true);

  assert.equal(state.players.p1.stats.mana, 9);
  assert.equal(state.players.p2.stats.mana, 0);
  assert.equal(state.players.p2.stats.vitality, 10);
  assert.equal(state.players.p2.fieldZones[0], null);
  assert.deepEqual(state.players.p2.reliquary, [abjurationField]);
});

const testedTechIds = new Set([
  'T001', 'T002', 'T003', 'T004', 'T005', 'T006',
  'T007', 'T008', 'T009', 'T010', 'T011', 'T012', 'T013', 'T014',
  'T015', 'T016', 'T017', 'T018', 'T019', 'T020', 'T021', 'T022', 'T023', 'T024',
  'T025', 'T026', 'T027', 'T028', 'T029', 'T030', 'T031', 'T032', 'T033', 'T034', 'T035', 'T036', 'T037', 'T038', 'T040', 'T043', 'T050',
  'T039', 'T041', 'T042', 'T044', 'T045', 'T046', 'T047', 'T048', 'T049', 'T051', 'T052', 'T053', 'T054', 'T055', 'T056', 'T057', 'T058',
  'T059', 'T060', 'T061', 'T062', 'T063', 'T064'
]);

for (const card of cardDB.techs.filter(tech => !testedTechIds.has(tech.id))) {
  test.todo(`${card.id} ${card.name}: add behavior assertions`);
}
