const test = require('node:test');
const assert = require('node:assert/strict');
const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { attack, get_attack_accuracy_modifiers } = require('../phases/battle-phase');

function create_battle_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.players.p1.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M001'));
  game.players.p2.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M002'));
  game.players.p1.stats.current.vitality = 20;
  game.players.p2.stats.current.vitality = 20;
  return game;
}

function get_card(id) {
  const card = structuredClone(card_database.techs.find(candidate => candidate.id === id));
  if (card.sub_type === 'ATTACK') {
    card.params.attack.on_hit = {
      damage: { type: 'STAT', attack_stat: 'power', defense_stat: 'resolve' },
      modifiers: [], before_damage: [], after_damage: []
    };
    card.params.attack.on_crit = { damage: null, modifiers: [], before_damage: [], after_damage: [] };
  }
  return card;
}

test('accuracy uses modified rolls and inclusive hit and critical thresholds', t => {
  const game = create_battle_game();
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.stats.current.speed = 3;
  defender.stats.current.speed = 2;
  let die_roll = 6;
  t.mock.method(Math, 'random', () => (die_roll - 1) / 20);
  const card = get_card('T002');

  assert.equal(attack(game, 'p1', card).outcome, 'MISS');
  die_roll = 7;
  assert.equal(attack(game, 'p1', card).outcome, 'HIT');
  die_roll = 12;
  assert.equal(attack(game, 'p1', card).outcome, 'HIT');
  die_roll = 13;
  assert.equal(attack(game, 'p1', card).outcome, 'CRIT');

  attacker.bonuses.roll.push({ id: 'bonus', amount: 2, remaining_uses: 1 });
  const result = attack(game, 'p1', card);
  assert.deepEqual(result.roll, { raw: 13, bonus: 2, value: 15, bonus_sources: [{ id: 'bonus', amount: 2 }] });
  assert.equal(result.total, 16);
  assert.equal(attacker.bonuses.roll.length, 0);
  assert.equal(attack(game, 'p1', card).total, 14);
});

test('Blade multiplies effective attacker Speed, not the die or defender Speed', t => {
  const game = create_battle_game();
  game.players.p1.stats.current.speed = 5;
  game.players.p2.stats.current.speed = 3;
  t.mock.method(Math, 'random', () => 0.45);

  const result = attack(game, 'p1', get_card('T008'));
  assert.equal(result.modifiers.attacker_speed, 10);
  assert.equal(result.modifiers.defender_speed, 3);
  assert.equal(result.total, 17);
  assert.equal(result.outcome, 'CRIT');
  assert.equal(game.players.p1.stats.current.speed, 5);
});

test('natural 1 and 20 use the total rather than automatic outcomes', t => {
  const game = create_battle_game();
  let die_roll = 1;
  t.mock.method(Math, 'random', () => (die_roll - 1) / 20);
  game.players.p1.stats.current.speed = 13;
  assert.equal(attack(game, 'p1', get_card('T002')).outcome, 'CRIT');
  die_roll = 20;
  game.players.p1.stats.current.speed = 0;
  game.players.p2.stats.current.speed = 13;
  assert.equal(attack(game, 'p1', get_card('T002')).outcome, 'MISS');
});

test('accuracy modifiers use each player\'s current Speed', () => {
  const game = create_battle_game();
  const attacker = game.players.p2;
  const defender = game.players.p1;
  attacker.stats.current.speed = 2;
  defender.stats.current.speed = 1;
  assert.deepEqual(get_attack_accuracy_modifiers(attacker, defender, get_card('T002')), {
    attacker_speed: 2,
    defender_speed: 1
  });
  attacker.stats.current.speed = 4;
  assert.equal(get_attack_accuracy_modifiers(attacker, defender, get_card('T002')).attacker_speed, 4);
});

test('invalid accuracy data fails before consuming a roll bonus', () => {
  const game = create_battle_game();
  const attacker = game.players.p1;
  attacker.bonuses.roll.push({ id: 'bonus', amount: 1, remaining_uses: 1 });
  assert.throws(() => attack(game, 'p1', get_card('T016')), /Attack card/);
  assert.throws(() => attack(game, 'p3', get_card('T002')), /Invalid attacking player/);
  attacker.bonuses.roll[0].amount = undefined;
  assert.throws(() => attack(game, 'p1', get_card('T002')), /Roll bonuses/);
  assert.equal(attacker.bonuses.roll[0].remaining_uses, 1);
  const unsupported_card = get_card('T002');
  unsupported_card.params.attack.on_crit.self_damage = 1;
  assert.throws(() => attack(game, 'p1', unsupported_card), /Unsupported attack card effect/);
  assert.equal(attacker.bonuses.roll[0].remaining_uses, 1);
  game.current_phase = GAME_PHASES.RAISING;
  assert.throws(() => attack(game, 'p1', get_card('T002')), /Battle phase/);
});
