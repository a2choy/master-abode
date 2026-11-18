const test = require('node:test');
const assert = require('node:assert/strict');
const { create_game } = require('../game-state');
const { deal_attack_damage, deal_spell_damage } = require('../phases/battle-phase');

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
