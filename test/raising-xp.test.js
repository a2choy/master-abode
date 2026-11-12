const test = require('node:test');
const assert = require('node:assert/strict');
const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { create_player_state_view, create_waiting_state_view } = require('../state-view');
const { raising_phase, handle_raising_action } = require('../phases/raising-phase');

function create_raising_game() {
  const game = create_game();
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  game.current_phase = GAME_PHASES.RAISING;
  raising_phase(game);
  return game;
}

test('player views include the monster catalog and shared XP costs', () => {
  const game = create_raising_game();
  const active_view = create_player_state_view(game, 'p1').game;
  const waiting_view = create_waiting_state_view('p1').game;

  for (const view of [active_view, waiting_view]) {
    assert.equal(view.rules.xp_cost_level_up, GAME_RULES.XP_COST_LEVEL_UP);
    assert.equal(view.rules.xp_cost_draft_river_discard, GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD);
    assert.equal(view.rules.xp_cost_transmutation_full, GAME_RULES.XP_COST_TRANSMUTATION_FULL);
    assert.equal(view.rules.xp_cost_transmutation_alignment, GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT);
    assert.equal(view.monster_card_database.length, card_database.monsters.length);
  }
});

test('monster transmutation enforces the cost, turn and available monsters, and preserves bonuses', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  const replacement = card_database.monsters[2];
  const request = { monster_id: replacement.id };

  player.experience_points = GAME_RULES.XP_COST_TRANSMUTATION_FULL - 1;
  assert.equal(handle_raising_action(game, 'p1', 'TRANSMUTE_MONSTER_DURING_RAISING', request).error_code, 'INSUFFICIENT_XP');
  assert.equal(player.selected_monster.id, card_database.monsters[0].id);

  player.experience_points = GAME_RULES.XP_COST_TRANSMUTATION_FULL;
  assert.equal(handle_raising_action(game, 'p2', 'TRANSMUTE_MONSTER_DURING_RAISING', request).error_code, 'INVALID_ACTIVE_PLAYER');
  assert.equal(handle_raising_action(game, 'p1', 'TRANSMUTE_MONSTER_DURING_RAISING', { monster_id: game.players.p2.selected_monster.id }).error_code, 'MONSTER_IN_USE');
  assert.equal(handle_raising_action(game, 'p1', 'TRANSMUTE_MONSTER_DURING_RAISING', { monster_id: 'invalid' }).success, false);
  assert.equal(player.experience_points, GAME_RULES.XP_COST_TRANSMUTATION_FULL);

  player.stats.current.power += 9;
  player.stats.current.maximum_vitality += 5;
  player.stats.current.vitality -= 3;
  player.stats.raising.power += 2;
  player.stats.raising.maximum_vitality += 1;
  const damage = player.stats.current.maximum_vitality - player.stats.current.vitality;
  const result = handle_raising_action(game, 'p1', 'TRANSMUTE_MONSTER_DURING_RAISING', request);
  assert.equal(result.success, true);
  assert.equal(player.experience_points, 0);
  assert.equal(player.selected_monster.id, replacement.id);
  assert.equal(player.stats.current.power, replacement.stats.power + 2);
  assert.equal(player.stats.current.maximum_vitality, replacement.stats.maximum_vitality + 1);
  assert.equal(player.stats.current.vitality, replacement.stats.maximum_vitality + 1 - damage);
  assert.equal(game.combat_log.at(-1).result.exp_spent, GAME_RULES.XP_COST_TRANSMUTATION_FULL);
  assert.equal(handle_raising_action(game, 'p1', 'SKIP_RAISING').success, true);
  assert.equal(player.stats.current.power, replacement.stats.power + 2);
  assert.equal(player.stats.current.maximum_vitality, replacement.stats.maximum_vitality + 1);
});

test('transmutation preserves the vitality difference without clamping', () => {
  for (const damage of [-3, 25]) {
    const game = create_raising_game();
    const player = game.players.p1;
    const replacement = card_database.monsters[2];
    player.experience_points = GAME_RULES.XP_COST_TRANSMUTATION_FULL;
    player.stats.current.vitality = player.stats.current.maximum_vitality - damage;

    const result = handle_raising_action(game, 'p1', 'TRANSMUTE_MONSTER_DURING_RAISING', { monster_id: replacement.id });
    assert.equal(result.success, true);
    assert.equal(player.stats.current.vitality, replacement.stats.maximum_vitality - damage);
  }
});

test('Raising XP actions reject insufficient XP and spend their configured costs', () => {
  const cases = [
    { action: 'LEVEL_UP', cost: GAME_RULES.XP_COST_LEVEL_UP, payload: { stat: 'power' } },
    { action: 'TRANSMUTE_ALIGNMENT_DURING_RAISING', cost: GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT, payload: { alignment: 'FIRE' } },
    { action: 'DRAFT_DISCARD', cost: GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD, payload: { selected_indices: [0] } }
  ];

  for (const { action, cost, payload } of cases) {
    const game = create_raising_game();
    const player = game.players.p1;
    game.river_discard_pile.push(game.river_cards.pop());
    player.experience_points = cost - 1;
    assert.equal(handle_raising_action(game, 'p1', action, payload).error_code, 'INSUFFICIENT_XP', action);
    player.experience_points = cost;
    assert.equal(handle_raising_action(game, 'p1', action, payload).success, true, action);
    assert.equal(player.experience_points, 0, action);
  }
});
