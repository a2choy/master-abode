const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { io: connect } = require('socket.io-client');
const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { create_player_state_view, create_waiting_state_view } = require('../state-view');
const { raising_phase, handle_raising_action } = require('../phases/raising-phase');
const { select_monster_for_player } = require('../phases/monster-selection-phase');
const { secret_raising_phase, handle_secret_raising_action } = require('../test-mode/raising-phase');
const { handle_secret_monster_selection_action } = require('../test-mode/monster-selection-phase');
const { handle_battle_action, check_battle_end } = require('../phases/battle-phase');
const { gain_exp, gain_gold } = require('../player-statistics');
const { server, io, get_or_create_room, route_action } = require('../server');

function create_raising_game() {
  const game = create_game();
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  game.current_phase = GAME_PHASES.RAISING;
  const original_random = Math.random;
  const roll_values = [0.9, 0.1];
  let roll_index = 0;
  Math.random = () => roll_index < roll_values.length
    ? roll_values[roll_index++]
    : original_random();
  try {
    raising_phase(game);
  } finally {
    Math.random = original_random;
  }
  return game;
}

test('Raising River replacement stays in the drafted card position', () => {
  const game = create_raising_game();
  const original_river = [...game.river_cards];
  const replacement = game.river_deck[0];

  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 2 }).success, true);

  assert.equal(game.river_cards[2], replacement);
  assert.deepEqual(
    game.river_cards.filter((_, index) => index !== 2),
    original_river.filter((_, index) => index !== 2)
  );
});

test('item market replacement stays in the purchased item position', () => {
  const game = create_raising_game();
  game.players.p1.gold_amount = 100;
  const original_market = [...game.item_market_cards];
  const replacement = game.item_deck[0];

  assert.equal(handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 2 }).success, true);

  assert.equal(game.item_market_cards[2], replacement);
  assert.deepEqual(
    game.item_market_cards.filter((_, index) => index !== 2),
    original_market.filter((_, index) => index !== 2)
  );
});

test('Raising uses a logged d20 roll-off and rerolls ties', t => {
  for (const secret of [false, true]) {
    const game = create_game();
    game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
    game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
    game.current_phase = GAME_PHASES.RAISING;
    const values = [0.5, 0.5, 0.95, 0.1];
    let calls = 0;
    t.mock.method(Math, 'random', () => values[calls++] ?? 0.5);

    if (secret) secret_raising_phase(game);
    else raising_phase(game);

    assert.equal(game.active_player_id, 'p1');
    const logs = game.combat_log.filter(entry => entry.action === 'RAISING_ROLL_OFF');
    assert.equal(logs.length, 2);
    assert.match(logs[0].text, /rolled 11 and Player .+ rolled 11 on d20\. Tie; rerolling\./);
    assert.match(logs[1].text, /rolled 20 and Player .+ rolled 3 on d20\. Player .+ goes first\./);
    t.mock.restoreAll();
  }
});

test('Raising alternates the roll-off winner as the starting player each season', () => {
  for (const secret of [false, true]) {
    const game = create_raising_game();
    if (secret) {
      secret_raising_phase(game);
    }
    const end_turn = secret
      ? handle_secret_raising_action
      : handle_raising_action;
    game.raising_roll_off_winner_id = 'p1';
    const expected_starters = ['p2', 'p1', 'p2'];

    for (const expected_starter of expected_starters) {
      const season_ending_player = game.current_season_number % 2 === 1 ? 'p2' : 'p1';
      game.current_raising_round_number = GAME_RULES.RAISING_ROUNDS_PER_SEASON;
      game.active_player_id = season_ending_player;
      game.players[season_ending_player].remaining_main_raising_actions = 0;

      assert.equal(end_turn(game, season_ending_player, 'END_TURN').success, true);
      assert.equal(game.active_player_id, expected_starter);
      assert.equal(game.players[expected_starter].remaining_main_raising_actions, 1);
      const previous_player = expected_starter === 'p1' ? 'p2' : 'p1';
      assert.equal(game.players[previous_player].remaining_main_raising_actions, 0);
    }
  }
});

test('Rest is unavailable at full Vitality in regular and secret Raising', () => {
  for (const secret of [false, true]) {
    const game = create_raising_game();
    if (secret) {
      secret_raising_phase(game);
      game.active_player_id = 'p1';
    }
    const before = structuredClone(game);
    const result = secret
      ? handle_secret_raising_action(game, 'p1', 'REST')
      : handle_raising_action(game, 'p1', 'REST');
    assert.equal(result.error_code, 'FULL_VITALITY');
    assert.deepEqual(game, before);
  }
});

test('Mulligan Cube offers each Work die separately and preserves roll bonuses', t => {
  let game = create_raising_game();
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I014')));
  game.players.p1.bonuses.roll.push({ id: 'I003', amount: 3, remaining_uses: 1, scope: 'ROLL' });
  const values = [0, 0.25, 0.75, 0.5];
  let calls = 0;
  t.mock.method(Math, 'random', () => {
    assert.ok(calls < values.length);
    return values[calls++];
  });
  const action = (player_id, action_name, payload = {}) => (
    route_action(game, player_id, { action: action_name, payload })
  );
  assert.equal(action('p1', 'WORK').success, true);
  assert.equal(game.pending_interaction.roll.value, 6);
  assert.deepEqual(create_player_state_view(game, 'p1').game.pending_interaction.roll,
    { sides: 12, raw: 1, bonus: 5, value: 6 });
  assert.deepEqual(create_player_state_view(game, 'p2').game.pending_interaction,
    { type: 'MULLIGAN_CHOICE', player_id: 'p1' });
  assert.equal(action('p2', 'RESOLVE_MULLIGAN', { choice: 'YES' }).error_code, 'INVALID_PLAYER');
  assert.equal(action('p1', 'END_TURN').error_code, 'PENDING_INTERACTION');
  assert.equal(action('p1', 'RESOLVE_MULLIGAN', { choice: 'INVALID' }).error_code, 'INVALID_CHOICE');
  assert.equal(game.pending_interaction.roll.value, 6);
  game = JSON.parse(JSON.stringify(game));
  assert.equal(action('p1', 'RESOLVE_MULLIGAN', { choice: 'NO' }).success, true);
  assert.equal(game.pending_interaction.roll.value, 9);
  assert.equal(game.players.p1.inventory_items.length, 1);
  assert.equal(action('p1', 'RESOLVE_MULLIGAN', { choice: 'YES' }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.deepEqual(game.players.p1.pending_work_reward.work_rolls.map(roll => roll.value), [6, 15]);
  assert.equal(game.players.p1.pending_work_reward.fatigue, 3);
  assert.equal(game.item_discard_pile[0].id, 'I014');
  assert.deepEqual(game.players.p1.bonuses.roll, []);
  assert.equal(calls, 4);
});

test('Mulligan Cube prompts for each secret Raising Work die without a fatigue roll', t => {
  const game = create_raising_game();
  secret_raising_phase(game);
  game.active_player_id = 'p1';
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I014')));
  const values = [0, 0.5, 0.75];
  let calls = 0;
  t.mock.method(Math, 'random', () => values[calls++]);
  const act = (action, payload = {}) => route_action(game, 'p1', { action, payload }, true);
  assert.equal(act('WORK').success, true);
  assert.equal(game.pending_interaction.roll.raw, 1);
  assert.equal(act('RESOLVE_MULLIGAN', { choice: 'NO' }).success, true);
  assert.equal(game.pending_interaction.roll.raw, 7);
  assert.equal(act('RESOLVE_MULLIGAN', { choice: 'YES' }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.pending_work_reward.fatigue, 0);
  assert.deepEqual(game.players.p1.pending_work_reward.work_rolls.map(roll => roll.raw), [1, 10]);
  assert.equal(calls, 3);
});

test('pending discard drafting remains usable while a player owns a Mulligan Cube', () => {
  const game = create_raising_game();
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I014')));
  game.players.p1.experience_points = GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD;
  game.river_discard_pile.push(structuredClone(card_database.techs[0]));
  assert.equal(route_action(game, 'p1', { action: 'DRAFT_DISCARD' }).success, true);
  assert.equal(game.pending_interaction.type, 'DRAFT_DISCARD');
  assert.equal(route_action(game, 'p1', {
    action: 'DRAFT_DISCARD', payload: { selected_indices: [0] }
  }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.river_discard_pile.length, 0);
  assert.equal(game.players.p1.inventory_items[0].id, 'I014');
});

test('declining Mulligan Cube leaves it available for each later Work die and fatigue', t => {
  const game = create_raising_game();
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I014')));
  const values = [0, 0.5, 0.75];
  let calls = 0;
  t.mock.method(Math, 'random', () => values[calls++]);
  assert.equal(route_action(game, 'p1', { action: 'WORK' }).success, true);
  for (const sides of [12, 12, 4]) {
    assert.equal(game.pending_interaction.roll.sides, sides);
    assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'NO' } }).success, true);
  }
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.inventory_items[0].id, 'I014');
  assert.equal(game.item_discard_pile.length, 0);
  assert.equal(calls, 3);
});

test('only the rolling player is prompted, and Diamond Pickaxe skips the fatigue prompt', t => {
  for (const owner_id of ['p1', 'p2']) {
    const game = create_raising_game();
    game.players[owner_id].inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I014')));
    game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I008')));
    let calls = 0;
    t.mock.method(Math, 'random', () => { calls += 1; return 0; });
    assert.equal(route_action(game, 'p1', { action: 'WORK' }).success, true);
    if (owner_id === 'p1') {
      for (let index = 0; index < 2; index += 1) {
        assert.equal(game.pending_interaction.roll.sides, 12);
        assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'NO' } }).success, true);
      }
    }
    assert.equal(game.pending_interaction, null);
    assert.equal(game.players.p1.pending_work_reward.fatigue, 1);
    assert.equal(calls, 2);
    t.mock.restoreAll();
  }
});

test('multiple Mulligan Cubes can reroll the same die repeatedly', t => {
  const game = create_raising_game();
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.stats.current.maximum_vitality = 20;
  game.players.p1.inventory_items.push(...Array.from({ length: 2 }, () => (
    structuredClone(card_database.items.find(item => item.id === 'I014'))
  )));
  const values = [0, 0.5, 0.99];
  let calls = 0;
  t.mock.method(Math, 'random', () => values[calls++]);
  assert.equal(route_action(game, 'p1', { action: 'REST' }).success, true);
  assert.equal(game.pending_interaction.roll.value, 1);
  assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'YES' } }).success, true);
  assert.equal(game.pending_interaction.roll.value, 5);
  assert.equal(game.players.p1.inventory_items.length, 1);
  assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'YES' } }).success, true);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.stats.current.vitality, 9);
  assert.equal(game.item_discard_pile.length, 2);
  assert.equal(calls, 3);
});

test('Mulligan Cube and a healing item are both consumed when the Cube precedes the item', t => {
  const game = create_raising_game();
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.stats.current.maximum_vitality = 20;
  game.players.p1.inventory_items.push(...['I014', 'I003'].map(id => (
    structuredClone(card_database.items.find(item => item.id === id))
  )));
  const values = [0, 0.75, 0.25];
  let calls = 0;
  t.mock.method(Math, 'random', () => values[calls++]);
  assert.equal(route_action(game, 'p1', { action: 'USE_ITEM', payload: { index: 1 } }).success, true);
  assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'YES' } }).success, true);
  assert.equal(game.players.p1.stats.current.vitality, 7);
  assert.deepEqual(game.item_discard_pile.map(item => item.id), ['I014', 'I003']);
  assert.deepEqual(game.players.p1.inventory_items, []);
  assert.equal(calls, 3);
});

test('Mulligan Cube pauses Attack accuracy and damage rolls without replaying the card twice', t => {
  let game = create_raising_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.players.p1.stats.current.speed = 0;
  game.players.p2.stats.current.speed = 0;
  game.players.p2.stats.current.vitality = 20;
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I014')));
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T007')),
    instance_id: 'mulligan-attack', owner_id: 'p1'
  });
  const values = [0.5, 0, 0.75];
  let calls = 0;
  t.mock.method(Math, 'random', () => values[calls++]);
  assert.equal(route_action(game, 'p1', {
    action: 'PLACE_CARD', payload: { cardIndex: 0, zoneIndex: 0, faceUp: true }
  }).success, true);
  assert.equal(game.pending_interaction.roll.sides, 20);
  assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'NO' } }).success, true);
  assert.equal(game.pending_interaction.roll.sides, 4);
  game = JSON.parse(JSON.stringify(game));
  assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'YES' } }).success, true);
  assert.equal(game.players.p2.stats.current.vitality, 16);
  assert.equal(game.players.p1.reliquary_cards.filter(card => card.id === 'T007').length, 1);
  assert.equal(game.combat_log.filter(entry => entry.action === 'PLAY_ATTACK').length, 1);
  assert.equal(calls, 3);
});

test('Mulligan Cube preserves a preceding shuffle and card effects while replaying', t => {
  const game = create_raising_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  const player = game.players.p1;
  player.stats.current.vitality = 10;
  player.stats.current.mana = 5;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I014')));
  player.monster_heart_cards = [];
  player.reliquary_cards = ['T002', 'T003'].map(id => ({
    ...structuredClone(card_database.techs.find(card => card.id === id)), instance_id: id, owner_id: 'p1'
  }));
  game.players.p2.stats.current.vitality = 20;
  const card = structuredClone(card_database.techs.find(candidate => candidate.id === 'T028'));
  card.instance_id = 'shuffle-before-roll';
  card.owner_id = 'p1';
  card.params.effects = [
    { type: 'DRAW', target: 'SELF', count: 1 },
    { type: 'DAMAGE', target: 'OPPONENT', damage_type: 'SPELL', dice: '1d6' }
  ];
  player.hand_cards.push(card);
  const values = [0.75, 0.2, 0.8];
  let calls = 0;
  t.mock.method(Math, 'random', () => {
    assert.ok(calls < values.length);
    return values[calls++];
  });
  assert.equal(route_action(game, 'p1', {
    action: 'PLACE_CARD', payload: { cardIndex: 0, zoneIndex: 0, faceUp: true }
  }).success, true);
  const drawn_id = game.players.p1.hand_cards[0].instance_id;
  assert.equal(game.pending_interaction.roll.value, 2);
  assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'YES' } }).success, true);
  assert.equal(game.players.p1.hand_cards[0].instance_id, drawn_id);
  assert.equal(game.players.p1.stats.current.vitality, 9);
  assert.equal(game.players.p2.stats.current.vitality, 15);
  assert.equal(game.combat_log.filter(entry => entry.action === 'DECKOUT_RESHUFFLE').length, 1);
  assert.equal(game.combat_log.filter(entry => entry.action === 'DRAW').length, 1);
  assert.equal(calls, 3);
});

test('Mulligan Cube roll decisions continue into the existing Ichor prompt', t => {
  const game = create_raising_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.players.p1.stats.current.speed = 0;
  game.players.p2.stats.current.speed = 0;
  game.players.p2.stats.current.vitality = 1;
  game.players.p2.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I014')));
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T007')),
    instance_id: 'mulligan-ichor', owner_id: 'p1'
  });
  const values = [0.5, 0.99];
  let calls = 0;
  t.mock.method(Math, 'random', () => values[calls++]);
  assert.equal(route_action(game, 'p1', {
    action: 'PLACE_CARD', payload: { cardIndex: 0, zoneIndex: 0, faceUp: true }
  }).success, true);
  for (let index = 0; index < 2; index += 1) {
    assert.equal(game.pending_interaction.type, 'MULLIGAN_CHOICE');
    assert.equal(route_action(game, 'p1', { action: 'RESOLVE_MULLIGAN', payload: { choice: 'NO' } }).success, true);
  }
  assert.equal(game.pending_interaction.type, 'BATTLE_CHOICE');
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.equal(route_action(game, 'p2', { action: 'RESOLVE_INTERACTION', payload: { choice: 'YES' } }).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.inventory_items[0].id, 'I014');
  assert.equal(game.item_discard_pile[0].id, 'I013');
  assert.equal(calls, 2);
});

test('purchased passive items stack, persist, and only modify actual XP or Gold gains', t => {
  for (const resource of ['XP', 'GOLD']) {
    const game = create_raising_game();
    const player = game.players.p1;
    player.gold_amount = 100;
    game.item_market_cards = ['I010', 'I010', 'I011'].map(id => (
      structuredClone(card_database.items.find(item => item.id === id))
    ));
    game.item_deck = [];
    for (let index = 0; index < 3; index += 1) {
      assert.equal(handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 0 }).success, true);
    }
    player.stats.current.vitality = player.stats.current.maximum_vitality;
    t.mock.method(Math, 'random', () => 0);
    assert.equal(handle_raising_action(game, 'p1', 'WORK').success, true);
    const result = handle_raising_action(game, 'p1', 'DISTRIBUTE_WORK', {
      allocations: [resource, resource]
    });
    assert.equal(result.success, true);
    assert.equal(result.experience_points_gained, resource === 'XP' ? 14 : 0);
    assert.equal(result.gold_amount_gained, resource === 'GOLD' ? 10 : 0);
    const text = game.combat_log.at(-1).text;
    if (resource === 'XP') {
      assert.match(text, /3 exp \+ 2 from Votive Figure \+ 2 from Votive Figure and 3 exp \+ 2 from Votive Figure \+ 2 from Votive Figure/);
      assert.doesNotMatch(text, /Lucky Cat/);
    } else {
      assert.match(text, /3 gold \+ 2 from Lucky Cat and 3 gold \+ 2 from Lucky Cat/);
      assert.doesNotMatch(text, /Votive Figure/);
    }
    assert.equal(gain_exp(player, 1).total_amount, 5);
    assert.equal(gain_exp(player, 1).total_amount, 5);
    assert.equal(gain_gold(player, 1).total_amount, 3);
    assert.equal(gain_gold(player, 1).total_amount, 3);
    assert.ok(player.bonuses.exp.every(bonus => bonus.remaining_uses === null));
    assert.ok(player.bonuses.gold.every(bonus => bonus.remaining_uses === null));
    t.mock.restoreAll();
  }
});

test('Work applies bonuses independently to each die in normal and secret Raising', () => {
  for (const secret of [false, true]) {
    for (const allocations of [['GOLD', 'GOLD'], ['XP', 'XP'], ['XP', 'GOLD']]) {
      const game = create_raising_game();
      const player = game.players.p1;
      const action = secret ? handle_secret_raising_action : handle_raising_action;
      if (secret) {
        secret_raising_phase(game);
        game.active_player_id = 'p1';
      }
      player.gold_amount = 100;
      game.item_market_cards = ['I010', 'I011'].map(id => (
        structuredClone(card_database.items.find(item => item.id === id))
      ));
      game.item_deck = [];
      assert.equal(action(game, 'p1', 'BUY_ITEM', { index: 0 }).success, true);
      assert.equal(action(game, 'p1', 'BUY_ITEM', { index: secret ? 1 : 0 }).success, true);
      player.pending_work_reward = { work_rolls: [{ value: 4 }, { value: 5 }], fatigue: 0 };
      const gold_before = player.gold_amount;
      const exp_before = player.experience_points;
      const result = action(game, 'p1', 'DISTRIBUTE_WORK', { allocations });
      assert.equal(result.success, true);
      const expected_gold = allocations.reduce((sum, resource, index) => (
        resource === 'GOLD' ? sum + [4, 5][index] + 2 : sum
      ), 0);
      const expected_exp = allocations.reduce((sum, resource, index) => (
        resource === 'XP' ? sum + [4, 5][index] + 2 : sum
      ), 0);
      assert.equal(player.gold_amount - gold_before, expected_gold);
      assert.equal(player.experience_points - exp_before, expected_exp);
      if (!secret) {
        assert.equal(result.gold_amount_gained, expected_gold);
        assert.equal(result.experience_points_gained, expected_exp);
      }
      assert.deepEqual(game.combat_log.at(-1).result.work_gains.map(gain => gain.resource), allocations);
    }
  }
});

test('a one-use gain bonus applies only to the first allocated Work die', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.bonuses.gold.push({ id: 'I011', amount: 2, remaining_uses: 1 });
  player.pending_work_reward = { work_rolls: [{ value: 4 }, { value: 5 }], fatigue: 0 };
  const result = handle_raising_action(game, 'p1', 'DISTRIBUTE_WORK', {
    allocations: ['GOLD', 'GOLD']
  });
  assert.equal(result.gold_amount_gained, 11);
  assert.deepEqual(game.combat_log.at(-1).result.work_gains.map(gain => gain.total_amount), [6, 5]);
  assert.deepEqual(player.bonuses.gold, []);
});

test('zero XP and Gold gains do not consume one-use bonuses', () => {
  const player = create_game().players.p1;
  for (const [key, gain] of [['exp', gain_exp], ['gold', gain_gold]]) {
    player.bonuses[key].push({ id: 'I010', amount: 2, remaining_uses: 1 });
    assert.deepEqual(gain(player, 0), {
      raw_amount: 0, bonus_amount: 0, bonus_id: null, bonus_sources: [], total_amount: 0
    });
    assert.equal(player.bonuses[key][0].remaining_uses, 1);
    assert.equal(gain(player, 1).total_amount, 3);
    assert.deepEqual(player.bonuses[key], []);
  }
});

test('a failed item purchase never grants its passive bonus', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  game.item_market_cards[0] = structuredClone(card_database.items.find(item => item.id === 'I010'));
  player.gold_amount = 0;
  assert.equal(handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 0 }).error_code, 'INSUFFICIENT_GOLD');
  assert.deepEqual(player.bonuses.exp, []);
  assert.deepEqual(player.inventory_items, []);
});

test('Fragrance triggers separately for both players at each new Season', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  const opponent = game.players.p2;
  player.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M002'));
  player.stats.current.maximum_vitality = 16;
  player.stats.current.vitality = 3;
  player.bonuses.heal.push({ id: 'I001', amount: 1, remaining_uses: 1 });
  player.gold_amount = 100;
  game.item_market_cards = ['I015', 'I015', 'I010'].map(id => (
    structuredClone(card_database.items.find(item => item.id === id))
  ));
  game.item_deck = [];
  for (let index = 0; index < 3; index += 1) {
    assert.equal(handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 0 }).success, true);
  }
  assert.equal(game.combat_log.filter(entry => entry.action === 'SEASON_START_ITEM').length, 0);
  opponent.gold_amount = 100;
  opponent.stats.current.vitality = opponent.stats.current.maximum_vitality - 1;
  game.current_raising_round_number = GAME_RULES.RAISING_ROUNDS_PER_SEASON - 1;
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 }).success, true);
  assert.equal(handle_raising_action(game, 'p1', 'END_TURN').success, true);
  game.item_market_cards[0] = structuredClone(card_database.items.find(item => item.id === 'I015'));
  assert.equal(handle_raising_action(game, 'p2', 'BUY_ITEM', { index: 0 }).success, true);
  const p1_exp = player.experience_points;
  const p2_exp = opponent.experience_points;
  assert.equal(handle_raising_action(game, 'p2', 'DRAFT_RIVER', { index: 0 }).success, true);
  assert.equal(handle_raising_action(game, 'p2', 'END_TURN').success, true);
  assert.equal(player.experience_points, p1_exp);
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 }).success, true);
  assert.equal(handle_raising_action(game, 'p1', 'END_TURN').success, true);
  assert.equal(handle_raising_action(game, 'p2', 'DRAFT_RIVER', { index: 0 }).success, true);
  assert.equal(handle_raising_action(game, 'p2', 'END_TURN').success, true);

  assert.equal(game.current_season_number, 2);
  assert.equal(player.stats.current.vitality, 16);
  assert.equal(player.experience_points - p1_exp, 20);
  assert.equal(opponent.stats.current.vitality, opponent.stats.current.maximum_vitality);
  assert.equal(opponent.experience_points - p2_exp, 8);
  assert.equal(player.inventory_items.length, 3);
  assert.equal(opponent.inventory_items.length, 1);
  const events = game.combat_log.filter(entry => entry.action === 'SEASON_START_ITEM');
  assert.deepEqual(events.map(entry => entry.result.heal.total_healed), [9, 4, 1]);
  assert.deepEqual(events.map(entry => entry.result.exp_gain.total_amount), [10, 10, 8]);
  assert.match(events[0].text, /Fragrance healed 9 Vitality.*\+ 1 from Green Tea.*10 XP.*\+ 2 from Votive Figure/);
  assert.match(events[1].text, /Fragrance healed 4 Vitality.*10 XP.*\+ 2 from Votive Figure/);
  assert.doesNotMatch(events[1].text, /\+ 0/);

  game.current_raising_round_number = GAME_RULES.RAISING_ROUNDS_PER_SEASON;
  game.active_player_id = 'p1';
  game.players.p1.remaining_main_raising_actions = 1;
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 }).success, true);
  assert.equal(handle_raising_action(game, 'p1', 'END_TURN').success, true);
  assert.equal(player.experience_points - p1_exp, 40);
  assert.equal(game.combat_log.filter(entry => entry.action === 'SEASON_START_ITEM').length, 6);

  game.current_season_number = GAME_RULES.RAISING_SEASONS_COUNT;
  game.current_raising_round_number = GAME_RULES.RAISING_ROUNDS_PER_SEASON;
  game.active_player_id = 'p1';
  game.players.p1.remaining_main_raising_actions = 1;
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 }).success, true);
  assert.equal(handle_raising_action(game, 'p1', 'END_TURN').success, true);
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);
  assert.equal(player.experience_points - p1_exp, 40);
  assert.equal(game.combat_log.filter(entry => entry.action === 'SEASON_START_ITEM').length, 6);
});

test('secret Raising applies purchased Votive Figure to each Fragrance trigger', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.RAISING;
  for (const player of Object.values(game.players)) {
    player.selected_monster = structuredClone(card_database.monsters[1]);
  }
  secret_raising_phase(game);
  game.active_player_id = 'p1';
  game.raising_roll_off_winner_id = 'p1';
  const player = game.players.p1;
  for (const id of ['I015', 'I015', 'I010']) {
    const index = game.item_market_cards.findIndex(item => item.id === id);
    assert.equal(handle_secret_raising_action(game, 'p1', 'BUY_ITEM', { index }).success, true);
  }
  player.stats.current.vitality = 1;
  game.current_raising_round_number = GAME_RULES.RAISING_ROUNDS_PER_SEASON;
  game.active_player_id = 'p2';
  const exp_before = player.experience_points;
  assert.equal(handle_secret_raising_action(game, 'p2', 'END_TURN').success, true);
  assert.equal(player.experience_points - exp_before, 20);
  assert.equal(player.stats.current.vitality, player.stats.current.maximum_vitality);
  const events = game.combat_log.filter(entry => entry.action === 'SEASON_START_ITEM');
  assert.equal(events.length, 2);
  assert.ok(events.every(entry => entry.text.includes('+ 2 from Votive Figure')));
});

test('the item market does not refill after purchases in the final Raising round', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.gold_amount = 100;
  game.current_raising_round_number = GAME_RULES.RAISING_ROUNDS_PER_SEASON;
  game.item_market_cards = card_database.items
    .slice(0, GAME_RULES.RAISING_MARKET_SIZE)
    .map((item, index) => ({ ...structuredClone(item), instance_id: `market-${index}` }));
  game.item_deck = card_database.items
    .slice(0, 5)
    .map((item, index) => ({ ...structuredClone(item), instance_id: `deck-${index}` }));

  const result = handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 0 });
  assert.equal(result.success, true);
  assert.equal(game.item_market_cards.length, GAME_RULES.RAISING_MARKET_SIZE - 1);
  assert.equal(game.item_deck.length, 5);

  game.active_player_id = 'p2';
  game.players.p2.stats.current.vitality -= 1;
  assert.equal(handle_raising_action(game, 'p2', 'REST').success, true);
  assert.equal(handle_raising_action(game, 'p2', 'END_TURN').success, true);
  assert.equal(game.current_season_number, 2);
  assert.equal(game.current_raising_round_number, 1);
  assert.equal(game.item_market_cards.length, GAME_RULES.RAISING_MARKET_SIZE);
  assert.equal(game.item_deck.length, 0);
});

test('a Fragrance already owned at the first Season triggers after either Raising setup', () => {
  for (const secret of [false, true]) {
    const game = create_game();
    for (const player of Object.values(game.players)) {
      player.offered_monster_cards = [structuredClone(card_database.monsters[0])];
    }
    game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I015')));
    const exp_before = game.players.p1.experience_points;
    for (const player_id of ['p1', 'p2']) {
      const result = secret
        ? handle_secret_monster_selection_action(game, player_id, 'SELECT_MONSTER', { index: 0 })
        : select_monster_for_player(game, player_id, 0);
      assert.equal(result.success, true);
    }
    assert.equal(game.current_season_number, 1);
    assert.equal(game.players.p1.experience_points - exp_before, 8);
    assert.equal(game.combat_log.filter(entry => entry.action === 'SEASON_START_ITEM').length, 1);
  }
});

test('Gourmet Meals stack extra actions without advancing the turn', t => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.gold_amount = 100;
  game.item_market_cards = Array.from({ length: 2 }, () => (
    structuredClone(card_database.items.find(item => item.id === 'I004'))
  ));
  game.item_deck = [];
  for (let index = 0; index < 2; index += 1) {
    assert.equal(handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 0 }).success, true);
  }
  assert.equal(player.remaining_main_raising_actions, 1);
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  assert.equal(player.remaining_main_raising_actions, 2);
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: -1 }).error_code, 'INVALID_RIVER_SELECTION');
  assert.equal(player.remaining_main_raising_actions, 2);
  t.mock.method(Math, 'random', () => 0);
  assert.equal(handle_raising_action(game, 'p1', 'WORK').success, true);
  assert.equal(player.remaining_main_raising_actions, 1);
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).error_code, 'PENDING_WORK_REWARD');
  assert.equal(player.inventory_items.length, 1);
  assert.equal(handle_raising_action(game, 'p1', 'DISTRIBUTE_WORK', { allocations: ['XP', 'GOLD'] }).success, true);
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  assert.equal(player.remaining_main_raising_actions, 2);
  assert.equal(handle_raising_action(game, 'p1', 'REST').success, true);
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 }).success, true);
  assert.equal(player.remaining_main_raising_actions, 0);
  assert.equal(handle_raising_action(game, 'p1', 'REST').error_code, 'MAIN_ACTION_ALREADY_TAKEN');
  assert.equal(game.active_player_id, 'p1');
  assert.equal(game.current_season_number, 1);
  assert.equal(game.current_raising_round_number, 1);
  assert.equal(game.item_discard_pile.filter(item => item.id === 'I004').length, 2);
  const item_logs = game.combat_log.filter(entry => entry.action === 'USE_ITEM');
  assert.equal(item_logs.length, 2);
  assert.ok(item_logs.every(entry => entry.text.includes('used Gourmet Meal; gained 1 extra main Raising action')));
});

test('Gourmet Meal can be used after the main action but its extra action must be taken', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  const meal = card_database.items.find(item => item.id === 'I004');
  player.inventory_items.push(structuredClone(meal), structuredClone(meal));
  player.stats.current.vitality -= 1;
  assert.equal(handle_raising_action(game, 'p1', 'REST').success, true);
  assert.equal(player.remaining_main_raising_actions, 0);
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  player.stats.current.vitality -= 1;
  assert.equal(handle_raising_action(game, 'p1', 'REST').success, true);
  assert.equal(player.remaining_main_raising_actions, 0);
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  assert.equal(player.remaining_main_raising_actions, 1);
  assert.equal(handle_raising_action(game, 'p1', 'END_TURN').error_code, 'MAIN_ACTION_REQUIRED');
  player.stats.current.vitality -= 1;
  assert.equal(handle_raising_action(game, 'p1', 'REST').success, true);
  assert.equal(handle_raising_action(game, 'p1', 'END_TURN').success, true);
  assert.equal(player.remaining_main_raising_actions, 0);
  assert.equal(game.players.p2.remaining_main_raising_actions, 1);
  game.players.p2.stats.current.vitality -= 1;
  assert.equal(handle_raising_action(game, 'p2', 'REST').success, true);
  assert.equal(handle_raising_action(game, 'p2', 'END_TURN').success, true);
  assert.equal(player.remaining_main_raising_actions, 1);
  player.stats.current.vitality -= 1;
  assert.equal(handle_raising_action(game, 'p1', 'REST').success, true);
  assert.equal(handle_raising_action(game, 'p1', 'REST').error_code, 'MAIN_ACTION_ALREADY_TAKEN');
});

test('Gourmet Meal is unavailable in Battle and invalid item uses leave it untouched', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I004')));
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: '0' }).error_code, 'INVALID_ITEM_SELECTION');
  assert.equal(handle_raising_action(game, 'p2', 'USE_ITEM', { index: 0 }).error_code, 'INVALID_ACTIVE_PLAYER');
  assert.equal(player.remaining_main_raising_actions, 1);
  game.current_phase = GAME_PHASES.BATTLE;
  game.rules.enable_battle_consumables = true;
  assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0 }).error_code, 'INVALID_PHASE');
  assert.equal(player.inventory_items.length, 1);
  assert.equal(player.remaining_main_raising_actions, 1);
});

test('Monster Fan discards selected River cards, refills, and preserves the turn and main action', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  const fan = { ...card_database.items.find(item => item.id === 'I002'), instance_id: 'fan' };
  player.inventory_items.push(fan);
  const original_river = [...game.river_cards];
  const original_deck = [...game.river_deck];
  const original_discard = [...game.river_discard_pile];
  const original_turn = [game.active_player_id, game.current_season_number, game.current_raising_round_number];
  const selected_indices = [1, 4, 8];
  const selected_cards = selected_indices.map(index => original_river[index]);

  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  assert.equal(player.inventory_items[0], fan);
  const restored = JSON.parse(JSON.stringify(game));
  assert.equal(handle_raising_action(restored, 'p1', 'MONSTER_FAN_SELECTION', { selected_indices: [] }).success, true);
  assert.equal(restored.players.p1.inventory_items.length, 0);
  assert.deepEqual(create_player_state_view(game, 'p2').game.pending_interaction, {
    type: 'MONSTER_FAN_SELECTION', player_id: 'p1'
  });
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_RIVER', { index: 0 }).error_code, 'PENDING_INTERACTION');
  assert.equal(handle_raising_action(game, 'p1', 'END_TURN').error_code, 'PENDING_INTERACTION');
  assert.equal(handle_raising_action(game, 'p2', 'MONSTER_FAN_SELECTION', { selected_indices }).error_code, 'INVALID_ACTIVE_PLAYER');
  assert.equal(handle_raising_action(game, 'p1', 'MONSTER_FAN_SELECTION', { selected_indices }).success, true);

  assert.equal(game.river_cards.length, GAME_RULES.RAISING_RIVER_SIZE);
  assert.deepEqual(game.river_cards.slice(0, 7), original_river.filter((card, index) => !selected_indices.includes(index)));
  assert.deepEqual(game.river_cards.slice(7), original_deck.slice(0, 3));
  assert.deepEqual(game.river_deck, original_deck.slice(3));
  assert.deepEqual(game.river_discard_pile, [...original_discard, ...selected_cards]);
  assert.deepEqual(game.item_discard_pile, [fan]);
  assert.equal(player.inventory_items.length, 0);
  assert.equal(game.pending_interaction, null);
  assert.equal(player.remaining_main_raising_actions, 1);
  assert.deepEqual([game.active_player_id, game.current_season_number, game.current_raising_round_number], original_turn);
  const log = game.combat_log.at(-1);
  assert.equal(log.action, 'USE_ITEM');
  assert.deepEqual(log.result.discarded_cards, selected_cards);
  assert.match(log.text, /used Monster Fan; discarded 3 River card/);
  assert.ok(selected_cards.every(card => log.text.includes(card.name)));
});

test('Monster Fan permits zero or all cards and refills only from the River Deck', () => {
  for (const select_all of [false, true]) {
    const game = create_raising_game();
    const player = game.players.p1;
    player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I002')));
    const original_river = [...game.river_cards];
    const original_deck = [...game.river_deck];
    if (!select_all) game.river_deck = [];
    assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
    const selected_indices = select_all ? original_river.map((card, index) => index) : [];
    assert.equal(handle_raising_action(game, 'p1', 'MONSTER_FAN_SELECTION', { selected_indices }).success, true);
    assert.equal(game.river_cards.length, GAME_RULES.RAISING_RIVER_SIZE);
    assert.deepEqual(game.river_cards, select_all ? original_deck.slice(0, 10) : original_river);
    assert.deepEqual(game.river_discard_pile, select_all ? original_river : []);
    assert.equal(game.item_discard_pile.length, 1);
    assert.equal(player.remaining_main_raising_actions, 1);
  }
});

test('a card discarded by Monster Fan can be drafted from the River Discard', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  const selected_card = game.river_cards[2];
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I002')));
  player.experience_points = GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD;
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  assert.equal(handle_raising_action(game, 'p1', 'MONSTER_FAN_SELECTION', { selected_indices: [2] }).success, true);
  const result = handle_raising_action(game, 'p1', 'DRAFT_DISCARD', { selected_indices: [0] });
  assert.equal(result.success, true);
  assert.equal(result.drafted_card, selected_card);
  assert.equal(player.draft_pool_cards.at(-1), selected_card);
  assert.equal(game.river_discard_pile.length, 0);
});

test('paid discard drafting charges XP only after a pending selection resolves', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  const card = structuredClone(card_database.techs[0]);
  game.river_discard_pile.push(card);
  player.experience_points = GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD;
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_DISCARD').success, true);
  assert.equal(player.experience_points, GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD);
  assert.equal(handle_raising_action(game, 'p1', 'DRAFT_DISCARD', { selected_indices: [0] }).drafted_card, card);
  assert.equal(player.experience_points, 0);
  assert.equal(game.pending_interaction, null);
});

test('Offering Fruit and Looking Glass draft the chosen card for free in both Raising modes', () => {
  for (const secret of [false, true]) {
    for (const [item_id, source_key] of [['I006', 'river_discard_pile'], ['I007', 'river_deck']]) {
      const game = create_raising_game();
      if (secret) {
        secret_raising_phase(game);
        game.active_player_id = 'p1';
      }
      const player = game.players.p1;
      const item = structuredClone(card_database.items.find(candidate => candidate.id === item_id));
      player.inventory_items.push(item);
      const cards = card_database.techs.slice(0, 3).map(card => structuredClone(card));
      game[source_key] = cards.slice();
      const pool_size = player.draft_pool_cards.length;
      const exp_before = player.experience_points;
      const actions_before = player.remaining_main_raising_actions;
      const action = secret ? handle_secret_raising_action : handle_raising_action;
      const result = action(game, 'p1', 'USE_ITEM', { index: 0, selected_indices: [1] });
      assert.equal(result.success, true);
      assert.equal(result.drafted_card, cards[1]);
      assert.equal(result.drafted_card.is_public, true);
      assert.deepEqual(game[source_key], [cards[0], cards[2]]);
      assert.equal(player.draft_pool_cards.length, pool_size + 1);
      assert.equal(player.draft_pool_cards.at(-1), cards[1]);
      assert.equal(player.experience_points, exp_before);
      assert.equal(player.remaining_main_raising_actions, actions_before);
      assert.deepEqual(game.item_discard_pile, [item]);
      assert.deepEqual(player.inventory_items, []);
      assert.match(game.combat_log.at(-1).text, new RegExp(`used ${item.name}; drafted`));
    }
  }
});

test('drafting items reject empty sources, invalid selections, and Battle without consuming the item', () => {
  for (const [item_id, source_key, empty_code] of [
    ['I006', 'river_discard_pile', 'NO_DISCARD_CARDS'],
    ['I007', 'river_deck', 'NO_RIVER_DECK_CARDS']
  ]) {
    const game = create_raising_game();
    const player = game.players.p1;
    player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === item_id)));
    game[source_key] = [];
    let before = structuredClone(game);
    assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0, selected_indices: [] }).error_code, empty_code);
    assert.deepEqual(game, before);
    game[source_key].push(structuredClone(card_database.techs[0]));
    for (const selected_indices of [[], [1], [0, 0], ['0']]) {
      before = structuredClone(game);
      assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0, selected_indices }).success, false);
      assert.deepEqual(game, before);
    }
    game.current_phase = GAME_PHASES.BATTLE;
    game.rules.enable_battle_consumables = true;
    before = structuredClone(game);
    assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0, selected_indices: [0] }).error_code, 'INVALID_PHASE');
    assert.deepEqual(game, before);
  }
});

test('Looking Glass can only draft from the top 10 River Deck cards', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.inventory_items.push(structuredClone(
    card_database.items.find(item => item.id === 'I007')
  ));
  game.river_deck = card_database.techs
    .slice(0, 12)
    .map((card, index) => ({
      ...structuredClone(card),
      instance_id: `looking-glass-${index}`
    }));
  const before = structuredClone(game);

  assert.equal(
    handle_raising_action(game, 'p1', 'USE_ITEM', {
      index: 0,
      selected_indices: [10]
    }).error_code,
    'INVALID_RIVER_DECK_SELECTION'
  );
  assert.deepEqual(game, before);

  const tenth_card = game.river_deck[9];
  const result = handle_raising_action(game, 'p1', 'USE_ITEM', {
    index: 0,
    selected_indices: [9]
  });
  assert.equal(result.success, true);
  assert.equal(result.drafted_card.instance_id, tenth_card.instance_id);
  assert.equal(game.river_deck[9].instance_id, 'looking-glass-10');
  assert.equal(player.draft_pool_cards.at(-1), tenth_card);
  assert.equal(player.inventory_items.length, 0);
});

test('Diamond Pickaxe sets Work fatigue to one without rolling a fatigue die', t => {
  for (const has_pickaxe of [false, true]) {
    const game = create_raising_game();
    const player = game.players.p1;
    if (has_pickaxe) {
      player.gold_amount = 100;
      game.item_market_cards[0] = structuredClone(card_database.items.find(item => item.id === 'I008'));
      assert.equal(handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 0 }).success, true);
    }
    player.bonuses.roll.push({ id: 'I003', amount: 1, remaining_uses: 3, scope: 'DIE' });
    let rolls = 0;
    t.mock.method(Math, 'random', () => { rolls += 1; return 0.99; });
    const vitality_before = player.stats.current.vitality;
    const result = handle_raising_action(game, 'p1', 'WORK');
    assert.equal(result.pending_work_reward.fatigue, has_pickaxe ? 1 : GAME_RULES.DICE_WORK_FATIGUE + 1);
    assert.equal(rolls, has_pickaxe ? 2 : 3);
    assert.equal(player.bonuses.roll.length, has_pickaxe ? 1 : 0);
    if (has_pickaxe) {
      assert.equal(player.bonuses.roll[0].remaining_uses, 1);
      assert.match(game.combat_log.at(-1).text, /1 fatigue \(from Diamond Pickaxe\)/);
    }
    assert.equal(handle_raising_action(game, 'p1', 'DISTRIBUTE_WORK', { allocations: ['XP', 'GOLD'] }).success, true);
    assert.equal(player.stats.current.vitality, vitality_before - result.pending_work_reward.fatigue);
    t.mock.restoreAll();
  }
});

test('zero Vitality only blocks Working as a main Raising action', t => {
  t.mock.method(Math, 'random', () => 0);

  const work_game = create_raising_game();
  work_game.players.p1.stats.current.vitality = 0;
  assert.equal(handle_raising_action(work_game, 'p1', 'WORK').error_code, 'ZERO_VITALITY');
  assert.equal(work_game.players.p1.remaining_main_raising_actions, 1);

  const rest_game = create_raising_game();
  rest_game.players.p1.stats.current.vitality = 0;
  assert.equal(handle_raising_action(rest_game, 'p1', 'REST').success, true);
  assert.equal(rest_game.players.p1.stats.current.vitality > 0, true);
  assert.equal(rest_game.players.p1.remaining_main_raising_actions, 0);

  const draft_game = create_raising_game();
  draft_game.players.p1.stats.current.vitality = 0;
  const drafted_card = draft_game.river_cards[0];
  assert.equal(handle_raising_action(draft_game, 'p1', 'DRAFT_RIVER', { index: 0 }).success, true);
  assert.equal(draft_game.players.p1.draft_pool_cards.at(-1), drafted_card);
  assert.equal(draft_game.players.p1.remaining_main_raising_actions, 0);
});

test('Monster Fan rejects invalid selections and unavailable items without changing the game', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  const fan = { ...card_database.items.find(item => item.id === 'I002'), instance_id: 'fan' };
  player.inventory_items.push(fan);
  assert.equal(handle_raising_action(game, 'p1', 'MONSTER_FAN_SELECTION', { selected_indices: [] }).error_code, 'INVALID_INTERACTION');
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  for (const selected_indices of [[0, 0], [-1], [10], ['0'], null]) {
    const before = structuredClone(game);
    assert.equal(handle_raising_action(game, 'p1', 'MONSTER_FAN_SELECTION', { selected_indices }).error_code, 'INVALID_RIVER_SELECTION');
    assert.deepEqual(game, before);
  }
  player.inventory_items[0] = { ...fan, instance_id: 'different' };
  const before = structuredClone(game);
  assert.equal(handle_raising_action(game, 'p1', 'MONSTER_FAN_SELECTION', { selected_indices: [] }).error_code, 'INVALID_ITEM_SELECTION');
  assert.deepEqual(game, before);
});

test('Monster Fan fails before mutation when the River cannot be refilled', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I002')));
  game.river_deck = game.river_deck.slice(0, 1);
  game.river_discard_pile.push(structuredClone(card_database.techs[0]));
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  const before = structuredClone(game);
  assert.throws(() => handle_raising_action(game, 'p1', 'MONSTER_FAN_SELECTION', { selected_indices: [0, 1] }), /cannot refill the River/);
  assert.deepEqual(game, before);
});

test('Monster Fan reports refill errors over the socket without stopping the server', async t => {
  const game = create_raising_game();
  game.players.p1.inventory_items.push({ ...card_database.items.find(item => item.id === 'I002'), instance_id: 'socket-fan' });
  game.river_cards.pop();
  game.river_deck = [];
  get_or_create_room('monster-fan-socket-test').game = game;
  server.listen(0);
  await once(server, 'listening');
  const socket = connect(`http://localhost:${server.address().port}`);
  t.after(() => {
    socket.disconnect();
    io.close();
  });
  await once(socket, 'connect');
  const started = once(socket, 'game_state_update');
  socket.emit('join_room', { room_code: 'monster-fan-socket-test', player_id: 'p1' });
  await started;
  const action = (name, payload) => new Promise((resolve, reject) => {
    socket.timeout(5000).emit('player_action', { action: name, payload }, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
  assert.equal((await action('USE_ITEM', { index: 0 })).success, true);
  const before = structuredClone(game);
  const result = await action('MONSTER_FAN_SELECTION', { selected_indices: [0] });
  assert.equal(result.error_code, 'RIVER_REFILL_FAILED');
  assert.match(result.message, /cannot refill the River/);
  assert.deepEqual(game, before);
  assert.equal((await action('END_TURN', {})).error_code, 'PENDING_INTERACTION');
});

test('Monster Fan is unavailable in secret Raising and Battle', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I002')));
  assert.equal(handle_secret_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).error_code, 'ITEM_EFFECT_NOT_IMPLEMENTED');
  assert.equal(game.pending_interaction, null);
  game.current_phase = GAME_PHASES.BATTLE;
  game.rules.enable_battle_consumables = true;
  assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0 }).error_code, 'INVALID_PHASE');
  assert.equal(player.inventory_items.length, 1);
});

test('Magic Mango uses the same level-up as Raising without spending XP or a main action', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  const paid_game = structuredClone(game);
  const mango = structuredClone(card_database.items.find(item => item.id === 'I005'));
  player.inventory_items.push(mango);
  player.experience_points = 0;
  paid_game.players.p1.experience_points = GAME_RULES.XP_COST_LEVEL_UP;
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0, stat: 'power' }).success, true);
  assert.equal(handle_raising_action(paid_game, 'p1', 'LEVEL_UP', { stat: 'power' }).success, true);
  assert.equal(paid_game.combat_log.at(-1).text, 'Monster leveled up!');
  assert.deepEqual(player.stats, paid_game.players.p1.stats);
  assert.equal(player.experience_points, 0);
  assert.equal(player.remaining_main_raising_actions, 1);
  assert.deepEqual(game.item_discard_pile, [mango]);
  assert.match(game.combat_log.at(-1).text, /used Magic Mango; Monster leveled up!/);
});

test('Funny Flower sets Vitality to maximum, levels down, and caps Vitality after maximum reduction', () => {
  for (const stat of ['power', 'maximum_vitality']) {
    const game = create_raising_game();
    const player = game.players.p1;
    const flower = structuredClone(card_database.items.find(item => item.id === 'I016'));
    player.inventory_items.push(flower);
    const original_stat = player.stats.current[stat];
    const maximum = player.stats.current.maximum_vitality;
    player.stats.current.vitality = maximum + 5;
    player.bonuses.heal.push({ id: 'I001', amount: 2, remaining_uses: 1 });
    const result = handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0, stat });
    assert.equal(result.success, true);
    assert.equal(player.stats.current[stat], original_stat - 1);
    assert.equal(player.stats.raising[stat], -1);
    assert.equal(player.stats.current.vitality, stat === 'maximum_vitality' ? maximum - 1 : maximum);
    assert.equal(player.bonuses.heal.length, 1);
    assert.equal(player.remaining_main_raising_actions, 1);
    assert.deepEqual(game.item_discard_pile, [flower]);
    assert.match(game.combat_log.at(-1).text, /used Funny Flower/);
    if (stat === 'maximum_vitality') {
      assert.equal(handle_raising_action(game, 'p1', 'SKIP_RAISING').success, true);
      assert.ok(player.stats.battle_base.vitality <= player.stats.battle_base.maximum_vitality);
    }
  }
});

test('Magic Mango and Funny Flower reject invalid choices before changing anything', () => {
  for (const item_id of ['I005', 'I016']) {
    const game = create_raising_game();
    const player = game.players.p1;
    player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === item_id)));
    player.stats.current.vitality = 2;
    player.stats.current.speed = 0;
    for (const stat of [undefined, 'vitality', ...(item_id === 'I016' ? ['speed'] : [])]) {
      const before = structuredClone(game);
      assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0, stat }).error_code, 'INVALID_LEVEL_STAT');
      assert.deepEqual(game, before);
    }
    assert.equal(handle_raising_action(game, 'p2', 'USE_ITEM', { index: 0, stat: 'power' }).error_code, 'INVALID_ACTIVE_PLAYER');
  }
});

test('item level changes work in secret Raising and obey Battle consumable rules', () => {
  for (const item_id of ['I005', 'I016']) {
    const game = create_raising_game();
    const player = game.players.p1;
    const item = card_database.items.find(candidate => candidate.id === item_id);
    player.inventory_items.push(structuredClone(item), structuredClone(item));
    const before = player.stats.current.power;
    assert.equal(handle_secret_raising_action(game, 'p1', 'USE_ITEM', { index: 0, stat: 'power' }).success, true);
    const increment = item_id === 'I005' ? 1 : -1;
    assert.equal(player.stats.current.power, before + increment);
    player.stats.battle_base = { ...player.stats.current };
    game.current_phase = GAME_PHASES.BATTLE;
    game.current_battle_turn_number = 2;
    assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0, stat: 'power' }).error_code, 'BATTLE_CONSUMABLES_DISABLED');
    game.rules.enable_battle_consumables = true;
    assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0, stat: 'power' }).success, true);
    assert.equal(player.stats.current.power, before + 2 * increment);
    assert.equal(player.stats.battle_base.power, before + 2 * increment);
    for (const [player_id, battle_player] of Object.entries(game.players)) {
      battle_player.draft_pool_cards.forEach(card => { card.owner_id = player_id; });
    }
    game.players.p2.stats.current.vitality = 0;
    check_battle_end(game);
    assert.equal(player.stats.current.power, before + 2 * increment);
  }
});

test('Funny Flower level-downs respect stat floors after transmutation and Raising', () => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I016')));
  const next_monster = card_database.monsters.find(monster => (
    monster.id !== player.selected_monster.id && monster.id !== game.players.p2.selected_monster.id
      && monster.stats.mana === 0
  ));
  assert.ok(next_monster);
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0, stat: 'mana' }).success, true);
  player.experience_points = GAME_RULES.XP_COST_TRANSMUTATION_FULL;
  assert.equal(handle_raising_action(game, 'p1', 'TRANSMUTE_MONSTER_DURING_RAISING', { monster_id: next_monster.id }).success, true);
  assert.equal(player.stats.current.mana, 0);
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I005')));
  assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0, stat: 'mana' }).success, true);
  assert.equal(player.stats.current.mana, 1);
  assert.equal(handle_raising_action(game, 'p1', 'SKIP_RAISING').success, true);
  assert.equal(player.stats.battle_base.mana, 1);
});

test('Funny Flower can end Battle when lowering maximum Vitality to zero', () => {
  const game = create_raising_game();
  for (const [player_id, player] of Object.entries(game.players)) {
    player.draft_pool_cards.forEach(card => { card.owner_id = player_id; });
    player.stats.battle_base = { ...player.stats.current };
  }
  const player = game.players.p1;
  player.stats.current.maximum_vitality = 1;
  player.stats.current.vitality = 1;
  player.stats.battle_base.maximum_vitality = 1;
  player.stats.battle_base.vitality = 1;
  player.selected_monster.stats.maximum_vitality = 1;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I016')));
  game.current_phase = GAME_PHASES.BATTLE;
  game.rules.enable_battle_consumables = true;
  assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0, stat: 'maximum_vitality' }).success, true);
  assert.equal(game.match_wins_by_player_id.p2, 1);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(player.stats.current.vitality, 0);
  assert.equal(game.item_discard_pile.at(-1).id, 'I016');
});

test('secret Raising can use Gourmet Meal without limiting its unrestricted actions', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.RAISING;
  for (const player of Object.values(game.players)) {
    player.selected_monster = structuredClone(card_database.monsters[0]);
  }
  secret_raising_phase(game);
  game.active_player_id = 'p1';
  const player = game.players.p1;
  const index = game.item_market_cards.findIndex(item => item.id === 'I004');
  assert.equal(handle_secret_raising_action(game, 'p1', 'BUY_ITEM', { index }).success, true);
  assert.equal(handle_secret_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).success, true);
  assert.equal(player.remaining_main_raising_actions, 2);
  for (let count = 0; count < 3; count += 1) {
    player.stats.current.vitality -= 1;
    assert.equal(handle_secret_raising_action(game, 'p1', 'REST').success, true);
  }
  assert.equal(handle_secret_raising_action(game, 'p1', 'END_TURN').success, true);
  assert.equal(player.remaining_main_raising_actions, 0);
});

test('Raising healing items and Rest cap Banyan at maximum Vitality', t => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M002'));
  player.stats.current.maximum_vitality = 16;
  player.stats.current.vitality = 14;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I001')));
  const used = handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 });
  assert.equal(used.success, true);
  assert.equal(used.heal.total_healed, 2);
  assert.equal(player.stats.current.vitality, 16);
  assert.equal(player.inventory_items.length, 0);
  assert.equal(game.item_discard_pile.at(-1).id, 'I001');
  assert.match(game.combat_log.at(-1).text, /used Green Tea; healed 2 Vitality/);

  player.stats.current.vitality = 14;
  t.mock.method(Math, 'random', () => 0.99);
  assert.equal(handle_raising_action(game, 'p1', 'REST').success, true);
  assert.equal(player.stats.current.vitality, 16);
});

test('Seafood Meal applies its bonus to every die of the next roll only', t => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.stats.current.maximum_vitality = 16;
  player.stats.current.vitality = 14;
  const meal = card_database.items.find(item => item.id === 'I003');
  player.inventory_items.push(structuredClone(meal), structuredClone(meal));
  t.mock.method(Math, 'random', () => 0);
  const first = handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 });
  assert.equal(first.heal.total_healed, 2);
  assert.equal(first.roll_bonus, 3);
  assert.equal(player.bonuses.roll.length, 1);
  player.stats.current.vitality = 4;
  const second = handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 });
  assert.equal(second.heal.total_healed, 8);
  assert.equal(second.roll_bonus, 0);
  assert.equal(player.stats.current.vitality, 12);
  assert.deepEqual(player.bonuses.roll, []);
  assert.match(game.combat_log.at(-1).text, /\[1 \+ 3 from Seafood Meal = 4, 1 \+ 3 from Seafood Meal = 4\]/);
  assert.equal(game.item_discard_pile.filter(item => item.id === 'I003').length, 2);
});

test('Seafood Meal bonuses apply to both Work dice or the next Rest roll', t => {
  for (const action of ['WORK', 'REST']) {
    const game = create_raising_game();
    const player = game.players.p1;
    player.stats.current.maximum_vitality = 16;
    player.stats.current.vitality = 14;
    player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I003')));
    t.mock.method(Math, 'random', () => 0);
    assert.equal(handle_raising_action(game, 'p1', 'USE_ITEM', { index: 0 }).roll_bonus, 3);
    if (action === 'REST') player.stats.current.vitality = 10;
    const result = handle_raising_action(game, 'p1', action);
    assert.equal(result.success, true);
    if (action === 'WORK') {
      assert.deepEqual(result.pending_work_reward.work_rolls.map(roll => roll.value), [6, 6]);
      assert.equal(result.pending_work_reward.fatigue, 1);
      assert.match(game.combat_log.at(-1).text, /1 \+ 2 from the near-maximum Vitality rule \+ 3 from Seafood Meal/);
    } else {
      assert.equal(result.heal_amount, 4);
      assert.match(game.combat_log.at(-1).text, /1 \+ 3 from Seafood Meal = 4/);
    }
    assert.deepEqual(player.bonuses.roll, []);
    t.mock.restoreAll();
  }
});

test('Battle healing items honor the toggle, turn and pending interaction', t => {
  const game = create_raising_game();
  const player = game.players.p1;
  player.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M002'));
  player.stats.current.maximum_vitality = 16;
  player.stats.current.vitality = 15;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I003')));
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0 }).error_code, 'BATTLE_CONSUMABLES_DISABLED');
  game.rules.enable_battle_consumables = true;
  assert.equal(handle_battle_action(game, 'p2', 'USE_ITEM', { index: 0 }).error_code, 'INVALID_ACTIVE_PLAYER');
  game.pending_interaction = { type: 'BATTLE_CHOICE' };
  assert.equal(handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0 }).error_code, 'PENDING_INTERACTION');
  assert.equal(player.inventory_items.length, 1);
  game.pending_interaction = null;
  t.mock.method(Math, 'random', () => 0);
  const result = handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0 });
  assert.equal(result.success, true);
  assert.equal(player.stats.current.vitality, 17);
  assert.equal(result.roll_bonus, 3);
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I001')));
  const tea = handle_battle_action(game, 'p1', 'USE_ITEM', { index: 0 });
  assert.equal(tea.heal.total_healed, 6);
  assert.equal(player.stats.current.vitality, 23);
  assert.equal(player.bonuses.roll.length, 1);
});

test('purchased Crystal Orbs reduce repeated Mana costs, stack, and leave Faith costs unchanged', t => {
  let game = create_raising_game();
  game.players.p1.gold_amount = 100;
  game.item_market_cards = Array.from({ length: 2 }, () => (
    structuredClone(card_database.items.find(item => item.id === 'I009'))
  ));
  game.item_deck = [];
  for (let index = 0; index < 2; index += 1) {
    assert.equal(handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 0 }).success, true);
  }
  game = JSON.parse(JSON.stringify(game));
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  const player = game.players.p1;
  player.stats.current.mana = 5;
  player.stats.current.faith = 2;
  player.stats.current.vitality = 100;
  game.players.p2.stats.current.vitality = 100;
  t.mock.method(Math, 'random', () => 0);

  for (const [card_id, expected_mana, expected_faith, payment] of [
    ['T029', 4, 2, '1 mana'],
    ['T029', 3, 2, '1 mana'],
    ['T026', 3, 2, '0 mana'],
    ['T030', 3, 0, '2 faith']
  ]) {
    player.hand_cards.push({
      ...structuredClone(card_database.techs.find(card => card.id === card_id)),
      owner_id: 'p1', instance_id: `orb-${card_id}-${expected_mana}`
    });
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    });
    assert.equal(result.success, true);
    assert.equal(player.stats.current.mana, expected_mana);
    assert.equal(player.stats.current.faith, expected_faith);
    const text = game.combat_log.at(-1).text;
    assert.ok(text.includes(`paid ${payment}`));
    if (card_id === 'T030') assert.doesNotMatch(text, /Crystal Orb/);
    else assert.match(text, /- 1 from Crystal Orb - 1 from Crystal Orb/);
  }
  assert.deepEqual(player.bonuses.mana, [
    { id: 'I009', type: 'cost', amount: -1, remaining_uses: null },
    { id: 'I009', type: 'cost', amount: -1, remaining_uses: null }
  ]);
});

test('a purchased Slingstone matches the damage formula across 50 seeded random attacks', t => {
  let game = create_raising_game();
  game.players.p1.gold_amount = 100;
  game.item_market_cards[0] = structuredClone(card_database.items.find(item => item.id === 'I012'));
  assert.equal(handle_raising_action(game, 'p1', 'BUY_ITEM', { index: 0 }).success, true);
  game = JSON.parse(JSON.stringify(game));
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  const attacker = game.players.p1;
  const defender = game.players.p2;
  let random_state = 0x1038502;
  const random_integer = (minimum, maximum) => {
    random_state = (Math.imul(random_state, 1664525) + 1013904223) >>> 0;
    return minimum + Math.floor(random_state / 0x100000000 * (maximum - minimum + 1));
  };
  let random_roll = 0;
  t.mock.method(Math, 'random', () => (random_roll - 0.5) / 20);
  const outcomes = new Set();
  for (let iteration = 0; iteration < 50; iteration += 1) {
    random_roll = random_integer(1, 20);
    const power = random_integer(0, 20);
    const resolve = random_integer(0, 20);
    const attacker_speed = random_integer(0, 8);
    const defender_speed = random_integer(0, 8);
    Object.assign(attacker.stats.current, { power, speed: attacker_speed, vitality: 100 });
    Object.assign(defender.stats.current, { resolve, speed: defender_speed, vitality: 100 });
    const accuracy = random_roll + attacker_speed - defender_speed;
    const outcome = accuracy >= 14 ? 'CRIT' : accuracy >= 8 ? 'HIT' : 'MISS';
    const damage = outcome === 'MISS' ? 0 : Math.max(0, power - resolve) * (outcome === 'CRIT' ? 2 : 1) + 1;
    attacker.hand_cards.push({
      ...structuredClone(card_database.techs.find(card => card.id === 'T002')),
      owner_id: 'p1', instance_id: `slingstone-attack-${iteration}`
    });
    const result = handle_battle_action(game, 'p1', 'PLACE_CARD', {
      cardIndex: 0, zoneIndex: 0, faceUp: true
    });
    assert.equal(result.success, true);
    assert.equal(result.attack_result.outcome, outcome);
    assert.equal(result.attack_result.damage, damage);
    assert.equal(defender.stats.current.vitality, 100 - damage);
    if (outcome !== 'MISS') assert.match(game.combat_log.at(-1).text, /\+ 1 from Slingstone/);
    outcomes.add(outcome);
  }
  assert.deepEqual([...outcomes].sort(), ['CRIT', 'HIT', 'MISS']);
  assert.deepEqual(attacker.bonuses.attack_damage, [{ id: 'I012', amount: 1, remaining_uses: null }]);
});

test('Work and Rest logs identify stacked bonuses without printing zero bonuses', t => {
  const game = create_raising_game();
  const player = game.players.p1;
  const bonus = (id, amount) => ({ id, amount, remaining_uses: 1 });
  player.stats.current.vitality = player.stats.current.maximum_vitality;
  player.bonuses.exp.push(bonus('T035', 2), bonus('I012', -1), bonus('T033', 0));
  player.bonuses.gold.push(bonus('I009', 3));
  t.mock.method(Math, 'random', () => 0);
  assert.equal(handle_raising_action(game, 'p1', 'WORK').success, true);
  assert.match(game.combat_log.at(-1).text, /1 \+ 2 from the near-maximum Vitality rule/);
  assert.equal(handle_raising_action(game, 'p1', 'DISTRIBUTE_WORK', { allocations: ['XP', 'GOLD'] }).success, true);
  const work_text = game.combat_log.at(-1).text;
  assert.match(work_text, /3 exp \+ 2 from Geoglyph - 1 from Slingstone/);
  assert.match(work_text, /3 gold \+ 3 from Crystal Orb/);
  assert.doesNotMatch(work_text, /Latte Stones|\+ 0/);

  const rest_game = create_raising_game();
  const resting_player = rest_game.players.p1;
  resting_player.stats.current.vitality = resting_player.stats.current.maximum_vitality - 1;
  resting_player.bonuses.heal.push(bonus('T035', 2), bonus('I012', -1), bonus('T033', 0));
  assert.equal(handle_raising_action(rest_game, 'p1', 'REST').success, true);
  const rest_text = rest_game.combat_log.at(-1).text;
  assert.match(rest_text, /healed for 1 \(healing bonuses: \+ 2 from Geoglyph - 1 from Slingstone\)/);
  assert.doesNotMatch(rest_text, /Latte Stones|\+ 0/);
});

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
