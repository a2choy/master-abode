const test = require('node:test');
const assert = require('node:assert/strict');
const { create_game, GAME_PHASES } = require('../game-state');
const card_database = require('../cards');
const { battle_phase, attack, resolve_damage, check_battle_end, deal_attack_damage, deal_spell_damage } = require('../phases/battle-phase');

test('attack damage uses the calculated base damage', () => {
  const game = create_game();
  game.current_battle_turn_number = 2;
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.stats.current.power = 8;
  defender.stats.current.resolve = 3;
  defender.stats.current.vitality = 20;

  assert.equal(deal_attack_damage(game, attacker, defender, 5), 5);
  assert.equal(defender.stats.current.vitality, 15);
  assert.equal(deal_attack_damage(game, attacker, defender, 5), 5);
  assert.equal(defender.stats.current.vitality, 10);
  defender.stats.current.resolve = 9;
  assert.equal(deal_attack_damage(game, attacker, defender, 0), 0);
  assert.equal(defender.stats.current.vitality, 10);
});

test('first turn prevents attack damage and lethal damage can leave negative Vitality', () => {
  const game = create_game();
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.stats.current.power = 8;
  defender.stats.current.resolve = 3;
  defender.stats.current.vitality = 2;
  game.current_battle_turn_number = 1;

  assert.equal(deal_attack_damage(game, attacker, defender, 5), 0);
  assert.equal(defender.stats.current.vitality, 2);
  game.current_battle_turn_number = 2;
  assert.equal(deal_attack_damage(game, attacker, defender, 5), 5);
  assert.equal(defender.stats.current.vitality, -3);
});

test('attack damage consumes attack bonuses without using spell bonuses', () => {
  const game = create_game();
  game.current_battle_turn_number = 2;
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.stats.current.power = 4;
  defender.stats.current.resolve = 6;
  defender.stats.current.vitality = 10;
  attacker.bonuses.attack_damage.push(
    { id: 'temporary', amount: 3, remaining_uses: 1 },
    { id: 'permanent', amount: 1, remaining_uses: null }
  );
  attacker.bonuses.spell_damage.push({ id: 'spell', amount: 5, remaining_uses: 1 });

  assert.equal(deal_attack_damage(game, attacker, defender, 0), 4);
  assert.equal(defender.stats.current.vitality, 6);
  assert.deepEqual(attacker.bonuses.attack_damage.map(bonus => bonus.id), ['permanent']);
  assert.equal(attacker.bonuses.spell_damage[0].remaining_uses, 1);
  assert.equal(deal_attack_damage(game, attacker, defender, 0), 1);
});

test('spell damage consumes spell bonuses without using attack bonuses', () => {
  const game = create_game();
  game.current_battle_turn_number = 2;
  const caster = game.players.p1;
  const target = game.players.p2;
  target.stats.current.vitality = 4;
  caster.bonuses.spell_damage.push({ id: 'spell', amount: 2, remaining_uses: 1 });
  caster.bonuses.attack_damage.push({ id: 'attack', amount: 9, remaining_uses: 1 });

  assert.equal(deal_spell_damage(game, caster, target, 3), 5);
  assert.equal(target.stats.current.vitality, -1);
  assert.deepEqual(caster.bonuses.spell_damage, []);
  assert.equal(caster.bonuses.attack_damage[0].remaining_uses, 1);
  assert.equal(deal_spell_damage(game, caster, target, 1), 1);
});

test('first-turn immunity prevents damage but consumes both damage bonuses', () => {
  const game = create_game();
  game.current_battle_turn_number = 1;
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.stats.current.power = 5;
  defender.stats.current.vitality = 10;
  attacker.bonuses.attack_damage.push({ id: 'attack', amount: 1, remaining_uses: 1 });
  attacker.bonuses.spell_damage.push({ id: 'spell', amount: 2, remaining_uses: 1 });

  assert.equal(deal_attack_damage(game, attacker, defender, 5), 0);
  assert.equal(deal_spell_damage(game, attacker, defender, 3), 0);
  assert.equal(defender.stats.current.vitality, 10);
  assert.deepEqual(attacker.bonuses.attack_damage, []);
  assert.deepEqual(attacker.bonuses.spell_damage, []);
});

test('Armor reduces incoming damage across 50 seeded random attacks without reducing its own damage', t => {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  const attacker = game.players.p1;
  const defender = game.players.p2;
  attacker.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M001'));
  defender.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M010'));
  attacker.stats.current.vitality = 100;
  defender.stats.current.vitality = 100;
  attacker.monster_heart_cards = card_database.techs.slice(0, 2).map((card, index) => ({
    ...structuredClone(card), instance_id: `armor-test-${index}`, owner_id: 'p1'
  }));
  battle_phase(game);
  game.current_battle_turn_number = 2;
  const slash = structuredClone(card_database.techs.find(card => card.id === 'T002'));
  let state = 0x184621;
  const random_integer = (minimum, maximum) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return minimum + Math.floor(state / 0x100000000 * (maximum - minimum + 1));
  };
  let die = 1;
  t.mock.method(Math, 'random', () => (die - 0.5) / 20);
  for (let index = 0; index < 50; index += 1) {
    die = random_integer(1, 20);
    const power = random_integer(0, 12);
    const resolve = random_integer(0, 12);
    const speed = random_integer(0, 5);
    const opposing_speed = random_integer(0, 5);
    Object.assign(attacker.stats.current, { power, speed, vitality: 100 });
    Object.assign(defender.stats.current, { resolve, speed: opposing_speed, vitality: 100 });
    const accuracy = die + speed - opposing_speed;
    const base_damage = accuracy < 8 ? 0 : Math.max(0, power - resolve) * (accuracy >= 14 ? 2 : 1);
    const expected_damage = base_damage >= 2 ? base_damage - 1 : base_damage;
    const result = attack(game, 'p1', slash);
    assert.equal(result.damage, expected_damage);
    assert.equal(defender.stats.current.vitality, 100 - expected_damage);
  }
  assert.equal(defender.bonuses.attack_damage[0].remaining_uses, null);
  assert.equal(defender.bonuses.spell_damage[0].remaining_uses, null);
  attacker.stats.current.vitality = 100;
  assert.equal(deal_attack_damage(game, defender, attacker, 4), 4);
  attacker.bonuses.spell_damage.push({ id: 'spell', amount: 2, remaining_uses: 1 });
  assert.equal(deal_spell_damage(game, attacker, defender, 1), 2);
  assert.equal(deal_spell_damage(game, attacker, defender, 1), 1);
  assert.equal(deal_spell_damage(game, attacker, defender, 2), 1);
  assert.equal(deal_spell_damage(game, attacker, defender, 0), 0);
  const before = defender.stats.current.vitality;
  assert.equal(resolve_damage(game, 'VITALITY_LOSS', 'p1', 'p2', { amount: 3 }), 3);
  assert.equal(defender.stats.current.vitality, before - 3);
  game.current_battle_turn_number = 1;
  assert.equal(deal_spell_damage(game, attacker, defender, 4), 0);
  defender.stats.current.vitality = 0;
  assert.equal(check_battle_end(game).status, 'battle_complete');
  assert.deepEqual(defender.bonuses.attack_damage, []);
  assert.deepEqual(defender.bonuses.spell_damage, []);
  game.current_phase = GAME_PHASES.BATTLE;
  attacker.stats.current.vitality = 100;
  defender.stats.current.vitality = 100;
  attacker.monster_heart_cards = attacker.draft_pool_cards.splice(0, 2);
  battle_phase(game);
  assert.equal(defender.bonuses.attack_damage.length, 1);
  assert.equal(defender.bonuses.spell_damage.length, 1);
});
