const test = require('node:test');
const assert = require('node:assert/strict');

const GAME_RULES = require('../constants');
const { GAME_PHASES, create_game } = require('../game-state');
const { transition_to_phase } = require('../phase-transitions');
const { raising_phase, handle_raising_action } = require('../phases/raising-phase');
const { handle_deck_building_action } = require('../phases/deck-building-phase');
const { handle_battle_order_action } = require('../phases/battle-order-phase');
const { route_action } = require('../server');
const {
  secret_monster_selection_phase,
  handle_secret_monster_selection_action
} = require('../test-mode/monster-selection-phase');
const { handle_secret_raising_action } = require('../test-mode/raising-phase');

function use_non_tie_rolls(t) {
  let use_high_roll = false;
  t.mock.method(Math, 'random', () => {
    use_high_roll = !use_high_roll;
    return use_high_roll ? 0.75 : 0.25;
  });
}

function create_raising_game(t) {
  use_non_tie_rolls(t);
  const game = create_game();
  game.players.p1.selected_monster = structuredClone(game.monster_card_database[0]);
  game.players.p2.selected_monster = structuredClone(game.monster_card_database[1]);

  const result = transition_to_phase(game, GAME_PHASES.RAISING);
  assert.equal(result.success, true, result.message);
  raising_phase(game);
  return game;
}

function create_secret_raising_game(t) {
  use_non_tie_rolls(t);
  const game = create_game();
  secret_monster_selection_phase(game);

  assert_action_succeeded(
    handle_secret_monster_selection_action(
      game,
      'p1',
      'SELECT_MONSTER',
      { index: 0 }
    )
  );
  assert_action_succeeded(
    handle_secret_monster_selection_action(
      game,
      'p2',
      'SELECT_MONSTER',
      { index: 1 }
    )
  );
  assert.equal(game.current_phase, GAME_PHASES.RAISING);
  return game;
}

function assert_action_succeeded(result) {
  assert.equal(result.success, true, result.message);
  assert.equal(result.state_changed, true, result.message);
}

function snapshot_player_state(player) {
  return {
    stats: structuredClone(player.stats),
    alignment: player.selected_monster.alignment,
    draft_pool_card_ids: player.draft_pool_cards.map(card => card.instance_id).sort(),
    monster_heart_card_ids: player.monster_heart_cards.map(card => card.instance_id).sort(),
    sideboard_card_ids: player.sideboard_cards.map(card => card.instance_id).sort()
  };
}

function snapshot_players(game) {
  return {
    p1: snapshot_player_state(game.players.p1),
    p2: snapshot_player_state(game.players.p2)
  };
}

function assert_cards_have_original_owner(cards, player_id) {
  for (const card of cards) {
    assert.equal(card.owner_id, player_id);
  }
}

function assert_deck_building_matches_raising(game, raising_snapshot) {
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);
  assert.equal(game.active_player_id, null);
  assert.deepEqual(snapshot_players(game), raising_snapshot);
}

function submit_heart(game, player_id) {
  const player = game.players[player_id];
  assert.ok(
    player.draft_pool_cards.length >= GAME_RULES.MIN_MONSTER_HEART_SIZE,
    `${player_id} needs at least ${GAME_RULES.MIN_MONSTER_HEART_SIZE} drafted cards.`
  );

  return handle_deck_building_action(
    game,
    player_id,
    'SUBMIT_DECK',
    {
      selected_indices: Array.from(
        { length: GAME_RULES.MIN_MONSTER_HEART_SIZE },
        (_, index) => index
      )
    }
  );
}

function enter_battle_from_deck_building(game, raising_snapshot) {
  assert_deck_building_matches_raising(game, raising_snapshot);

  const selected_heart_ids = {
    p1: game.players.p1.draft_pool_cards
      .slice(0, GAME_RULES.MIN_MONSTER_HEART_SIZE)
      .map(card => card.instance_id)
      .sort(),
    p2: game.players.p2.draft_pool_cards
      .slice(0, GAME_RULES.MIN_MONSTER_HEART_SIZE)
      .map(card => card.instance_id)
      .sort()
  };
  const selected_sideboard_ids = {
    p1: game.players.p1.draft_pool_cards
      .slice(GAME_RULES.MIN_MONSTER_HEART_SIZE)
      .map(card => card.instance_id)
      .sort(),
    p2: game.players.p2.draft_pool_cards
      .slice(GAME_RULES.MIN_MONSTER_HEART_SIZE)
      .map(card => card.instance_id)
      .sort()
  };

  const p1_result = submit_heart(game, 'p1');
  assert_action_succeeded(p1_result);
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);

  const p2_result = submit_heart(game, 'p2');
  assert_action_succeeded(p2_result);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_ORDER_SELECTION);
  const deck_building_snapshot = snapshot_players(game);

  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    assert.deepEqual(
      deck_building_snapshot[player_id].stats.current,
      raising_snapshot[player_id].stats.current
    );
    assert.equal(
      deck_building_snapshot[player_id].alignment,
      raising_snapshot[player_id].alignment
    );
    assert.deepEqual(
      deck_building_snapshot[player_id].monster_heart_card_ids,
      selected_heart_ids[player_id]
    );
    assert.deepEqual(
      deck_building_snapshot[player_id].sideboard_card_ids,
      selected_sideboard_ids[player_id]
    );
    assert.deepEqual(deck_building_snapshot[player_id].draft_pool_card_ids, []);
    assert_cards_have_original_owner(player.monster_heart_cards, player_id);
    assert_cards_have_original_owner(player.sideboard_cards, player_id);
  }

  const chooser_player_id = game.battle_order_chooser_player_id;
  assert.ok(['p1', 'p2'].includes(chooser_player_id));

  const result = handle_battle_order_action(
    game,
    chooser_player_id,
    'CHOOSE_BATTLE_ORDER',
    { go_first: true }
  );
  assert_action_succeeded(result);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(game.active_player_id, chooser_player_id);
  assert.equal(game.battle_number, 1);
  assert.equal(game.current_battle_turn_number, 1);

  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    const completed_deck_snapshot = deck_building_snapshot[player_id];
    assert.deepEqual(player.stats.current, completed_deck_snapshot.stats.current);
    assert.deepEqual(player.stats.battle_base, completed_deck_snapshot.stats.battle_base);
    assert.equal(player.selected_monster.alignment, completed_deck_snapshot.alignment);
    assert.equal(player.battle_base_alignment, completed_deck_snapshot.alignment);
    assert.deepEqual(
      [
        ...player.monster_heart_cards,
        ...player.hand_cards
      ].map(card => card.instance_id).sort(),
      completed_deck_snapshot.monster_heart_card_ids
    );
    assert.deepEqual(
      player.sideboard_cards.map(card => card.instance_id).sort(),
      completed_deck_snapshot.sideboard_card_ids
    );
    assert_cards_have_original_owner([
      ...player.monster_heart_cards,
      ...player.hand_cards
    ], player_id);
    assert_cards_have_original_owner(player.sideboard_cards, player_id);
  }
}

function complete_normal_raising(game) {
  const maximum_raising_turns =
    GAME_RULES.RAISING_SEASONS_COUNT * GAME_RULES.RAISING_ROUNDS_PER_SEASON * 2;
  let completed_turns = 0;

  while (game.current_phase === GAME_PHASES.RAISING
      && completed_turns < maximum_raising_turns) {
    const active_player_id = game.active_player_id;
    const draft_result = handle_raising_action(
      game,
      active_player_id,
      'DRAFT_RIVER',
      { index: 0 }
    );
    assert_action_succeeded(draft_result);

    const end_turn_result = handle_raising_action(
      game,
      active_player_id,
      'END_TURN'
    );
    assert_action_succeeded(end_turn_result);
    completed_turns += 1;
  }

  assert.equal(completed_turns, maximum_raising_turns);
}

function apply_deterministic_work_fatigue(game, player_id, fatigue) {
  game.players[player_id].pending_work_reward = {
    work_rolls: [{ value: 1 }],
    fatigue
  };

  return handle_raising_action(game, player_id, 'DISTRIBUTE_WORK', {
    allocations: ['XP']
  });
}

function finish_raising_with_skip(game) {
  const result = handle_raising_action(
    game,
    game.active_player_id,
    'SKIP_RAISING'
  );
  assert_action_succeeded(result);
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);
  return snapshot_players(game);
}

function complete_secret_raising(game) {
  const maximum_raising_turns =
    GAME_RULES.RAISING_SEASONS_COUNT * GAME_RULES.RAISING_ROUNDS_PER_SEASON * 2;
  const configured_player_ids = new Set();

  for (let completed_turns = 0; completed_turns < maximum_raising_turns; completed_turns += 1) {
    const active_player_id = game.active_player_id;
    if (!configured_player_ids.has(active_player_id)) {
      set_secret_test_stats(game, active_player_id);
      configured_player_ids.add(active_player_id);
    }
    assert_action_succeeded(
      handle_secret_raising_action(game, active_player_id, 'END_TURN')
    );
  }
}

function set_secret_test_stats(game, player_id) {
  const offset = player_id === 'p1' ? 0 : 10;
  const test_stats = {
    power: 11 + offset,
    resolve: 12 + offset,
    speed: 13 + offset,
    vitality: 14 + offset,
    maximum_vitality: 24 + offset
  };

  for (const [stat, value] of Object.entries(test_stats)) {
    assert_action_succeeded(
      handle_secret_raising_action(
        game,
        player_id,
        'SET_TEST_STAT',
        { stat, value }
      )
    );
  }
}

test('normal Raising preserves phase-boundary state into Battle', t => {
  const game = create_raising_game(t);
  complete_normal_raising(game);
  const raising_snapshot = snapshot_players(game);

  enter_battle_from_deck_building(game, raising_snapshot);
});

test('normal Skip Raising preserves phase-boundary state into Battle', t => {
  const game = create_raising_game(t);
  const active_player_id = game.active_player_id;

  const result = handle_raising_action(game, active_player_id, 'SKIP_RAISING');

  assert_action_succeeded(result);
  const raising_snapshot = snapshot_players(game);

  enter_battle_from_deck_building(game, raising_snapshot);
});

test('Work injury is preserved from Raising into Battle', t => {
  const game = create_raising_game(t);
  const player_id = game.active_player_id;
  const player = game.players[player_id];

  assert_action_succeeded(apply_deterministic_work_fatigue(game, player_id, 4));
  assert.equal(player.stats.current.vitality, 14);
  const raising_snapshot = finish_raising_with_skip(game);

  assert.equal(raising_snapshot[player_id].stats.current.vitality, 14);
  enter_battle_from_deck_building(game, raising_snapshot);

  assert.equal(player.stats.current.vitality, 14);
  assert.equal(player.stats.current.maximum_vitality, 18);
  assert.equal(player.stats.battle_base.vitality, 14);
});

test('Maximum Vitality level-up preserves a Work injury into Battle', t => {
  const game = create_raising_game(t);
  const player_id = game.active_player_id;
  const player = game.players[player_id];

  assert_action_succeeded(apply_deterministic_work_fatigue(game, player_id, 5));
  assert.equal(player.stats.current.vitality, 13);
  player.experience_points = GAME_RULES.XP_COST_LEVEL_UP;
  assert_action_succeeded(
    handle_raising_action(game, player_id, 'LEVEL_UP', {
      allocations: { maximum_vitality: 1 }
    })
  );
  assert.equal(player.stats.current.vitality, 14);
  assert.equal(player.stats.current.maximum_vitality, 19);

  const raising_snapshot = finish_raising_with_skip(game);
  enter_battle_from_deck_building(game, raising_snapshot);

  assert.equal(player.stats.current.vitality, 14);
  assert.equal(player.stats.current.maximum_vitality, 19);
  assert.equal(player.stats.battle_base.vitality, 14);
  assert.equal(player.stats.battle_base.maximum_vitality, 19);
});

test('Zero Vitality from Work is preserved into Battle', t => {
  const game = create_raising_game(t);
  const player_id = game.active_player_id;
  const player = game.players[player_id];
  player.stats.current.vitality = 2;

  assert_action_succeeded(apply_deterministic_work_fatigue(game, player_id, 4));
  assert.equal(player.stats.current.vitality, 0);
  const raising_snapshot = finish_raising_with_skip(game);

  enter_battle_from_deck_building(game, raising_snapshot);

  assert.equal(player.stats.current.vitality, 0);
  assert.equal(player.stats.battle_base.vitality, 0);
});

test('Wisp starts Battle with Mana equal to its Work-injured Vitality', t => {
  const game = create_raising_game(t);
  const player_id = game.active_player_id;
  const player = game.players[player_id];
  player.selected_monster = structuredClone(
    game.monster_card_database.find(monster => monster.id === 'M018')
  );
  player.stats.current = structuredClone(player.selected_monster.stats);

  assert_action_succeeded(apply_deterministic_work_fatigue(game, player_id, 4));
  assert.equal(player.stats.current.vitality, 6);
  finish_raising_with_skip(game);

  assert_action_succeeded(submit_heart(game, 'p1'));
  assert_action_succeeded(submit_heart(game, 'p2'));
  assert.equal(player.stats.current.vitality, 6);
  assert.equal(player.stats.battle_base.vitality, 6);

  const battle_start = handle_battle_order_action(
    game,
    game.battle_order_chooser_player_id,
    'CHOOSE_BATTLE_ORDER',
    { go_first: true }
  );
  assert_action_succeeded(battle_start);

  assert.equal(player.stats.current.vitality, 6);
  assert.equal(player.stats.current.mana, 6);
});

test('Ceesoft Raising preserves phase-boundary state into Battle', t => {
  const game = create_secret_raising_game(t);
  complete_secret_raising(game);
  const raising_snapshot = snapshot_players(game);

  enter_battle_from_deck_building(game, raising_snapshot);
});

test('Ceesoft Skip Raising preserves phase-boundary state into Battle', t => {
  const game = create_secret_raising_game(t);
  const active_player_id = game.active_player_id;

  const result = handle_secret_raising_action(
    game,
    active_player_id,
    'SKIP_RAISING'
  );

  assert_action_succeeded(result);
  const raising_snapshot = snapshot_players(game);

  enter_battle_from_deck_building(game, raising_snapshot);
});

test('card-back selection only changes the selected player', () => {
  const game = create_game();
  const opponent_before = game.players.p2.face_down_card_back_image;

  const result = route_action(game, 'p1', {
    action: 'SET_CARD_BACK',
    payload: { color: 'FACEDOWN_PURPLE' }
  });

  assert.equal(result.success, true);
  assert.equal(
    game.players.p1.face_down_card_back_image,
    '/images/facedown/cardback_map_3.webp'
  );
  assert.equal(
    game.players.p2.face_down_card_back_image,
    opponent_before
  );
});