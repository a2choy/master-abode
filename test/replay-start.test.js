const test = require('node:test');
const assert = require('node:assert/strict');

const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { battle_phase } = require('../phases/battle-phase');
const { create_player_state_view } = require('../state-view');
const {
  create_battle_replay_session,
  denormalize_battle_action_payload,
  normalize_battle_action_payload,
  record_battle_replay_event,
  seek_battle_replay,
  create_final_monster_export,
  capture_battle_turn_snapshot,
  undo_battle_turn,
  create_series_replay,
  get_battle_replay_event_count
} = require('../replay');

function prepare_battle_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.players.p1.selected_monster = structuredClone(card_database.monsters[0]);
  game.players.p2.selected_monster = structuredClone(card_database.monsters[1]);
  for (const player of Object.values(game.players)) {
    player.stats.current = structuredClone(player.selected_monster.stats);
    player.stats.battle_base = structuredClone(player.stats.current);
  }
  game.abode_deck = structuredClone(card_database.abodes).map((alignment, index) => ({
    id: `A_test_${index}`,
    base_alignment: alignment,
    geomancy_on_top: null,
    covered_geomancies: [],
    owner_id: null
  }));
  return game;
}

test('Battle phase captures a complete private replay start state', () => {
  const game = prepare_battle_game();

  battle_phase(game);

  assert.equal(game.battle_replay.battle_number, 1);
  assert.deepEqual(game.battle_replay.player_names, {
    p1: game.players.p1.name,
    p2: game.players.p2.name
  });
  assert.equal(game.battle_replay.events.length, 0);
  assert.equal(game.battle_replay.turn_snapshots.length, 1);
  assert.equal(
    game.battle_replay.battle_start_state.current_phase,
    GAME_PHASES.BATTLE
  );
  assert.equal(
    game.battle_replay.battle_start_state.players.p1.selected_monster.id,
    game.players.p1.selected_monster.id
  );
  assert.deepEqual(
    game.battle_replay.battle_start_state.players.p1.stats.current,
    game.players.p1.stats.current
  );
  assert.equal(game.battle_replay.battle_start_state.battle_replay, null);
  assert.equal(
    create_player_state_view(game, 'p1').game.battle_replay,
    null
  );
});

test('Starting another Battle replaces the prior replay start state', () => {
  const game = prepare_battle_game();
  battle_phase(game);
  game.players.p1.stats.current.power += 10;
  game.current_phase = GAME_PHASES.BATTLE_ORDER_SELECTION;
  game.next_battle_first_player_id = 'p2';

  battle_phase(game);

  assert.equal(game.battle_replay.battle_number, 2);
  assert.equal(
    game.battle_replay.battle_start_state.players.p1.stats.current.power,
    game.players.p1.stats.current.power
  );
});

test('Replay action payload uses explicit snake_case indices', () => {
  assert.deepEqual(
    normalize_battle_action_payload({
      cardIndex: 2,
      zoneIndex: 1,
      abodeSlot: 3,
      faceUp: true,
      choice: {
        selectedCardIds: ['a', 'b']
      }
    }),
    {
      hand_card_index: 2,
      field_zone_index: 1,
      abode_slot_index: 3,
      face_up: true,
      choice: {
        selected_card_ids: ['a', 'b']
      }
    }
  );
});

test('Battle replay records canonical player actions', () => {
  const game = prepare_battle_game();
  battle_phase(game);

  record_battle_replay_event(game, 'p1', {
    action: 'PLACE_CARD',
    payload: {
      cardIndex: 2,
      zoneIndex: 1,
      faceUp: true
    }
  });

  assert.deepEqual(game.battle_replay.events, [{
    event_id: 1,
    player_id: 'p1',
    action: 'place_card',
    payload: {
      hand_card_index: 2,
      field_zone_index: 1,
      face_up: true
    }
  }]);
});

test('Replay payload converts back to the live request schema', () => {
  assert.deepEqual(
    denormalize_battle_action_payload({
      hand_card_index: 2,
      field_zone_index: 1,
      face_up: true,
      choice: {
        selected_card_ids: ['a']
      }
    }),
    {
      cardIndex: 2,
      zoneIndex: 1,
      faceUp: true,
      choice: {
        selectedCardIds: ['a']
      }
    }
  );
});

test('Seeking backward reconstructs replay state from the start', () => {
  const game = prepare_battle_game();
  battle_phase(game);
  game.battle_replay.events = [
    {
      event_id: 1,
      player_id: 'p1',
      action: 'test_action',
      payload: { amount: 1 }
    },
    {
      event_id: 2,
      player_id: 'p1',
      action: 'test_action',
      payload: { amount: 2 }
    }
  ];
  const session = create_battle_replay_session(game.battle_replay);
  const dispatch_action = (current_game, player_id, request) => {
    current_game.players[player_id].stats.current.power += request.payload.amount;
    return { success: true, state_changed: true };
  };

  seek_battle_replay(session, 2, dispatch_action);
  const after_second_event =
    session.game.players.p1.stats.current.power;
  seek_battle_replay(session, 1, dispatch_action);

  assert.equal(
    session.game.players.p1.stats.current.power,
    after_second_event - 2
  );
  assert.equal(session.position, 1);
});

test('Undo restores the latest turn snapshot and truncates replay events', () => {
  const game = prepare_battle_game();
  battle_phase(game);
  const initial_power = game.players.p1.stats.current.power;
  const initial_rng_state = game.rng_state;

  record_battle_replay_event(game, 'p1', {
    action: 'END_TURN',
    payload: {}
  });
  game.players.p1.stats.current.power += 10;
  game.rng_state = (game.rng_state + 1234) >>> 0;
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p2';
  capture_battle_turn_snapshot(game);

  record_battle_replay_event(game, 'p2', {
    action: 'ACTIVATE_FIELD_CARD',
    payload: { zoneIndex: 0 }
  });
  game.players.p2.stats.current.resolve += 8;
  const result = undo_battle_turn(game);

  assert.equal(result.success, true);
  assert.equal(game.current_battle_turn_number, 2);
  assert.equal(game.active_player_id, 'p2');
  assert.equal(game.players.p1.stats.current.power, initial_power + 10);
  assert.equal(game.battle_replay.events.length, 1);
  assert.notEqual(game.rng_state, initial_rng_state);
  assert.equal(game.players.p2.stats.current.resolve, game.battle_replay.turn_snapshots.at(-1).state.players.p2.stats.current.resolve);
});

test('Final Monster export uses battle base stats and selected Heart', () => {
  const game = prepare_battle_game();
  const player = game.players.p1;
  player.stats.battle_base.power = 9;
  player.stats.battle_base.maximum_vitality = 22;
  const slash = structuredClone(card_database.techs.find(card => card.id === 'T002'));
  slash.instance_id = 'slash_final';
  slash.owner_id = 'p1';
  const impact = structuredClone(card_database.techs.find(card => card.id === 'T003'));
  impact.instance_id = 'impact_sideboard';
  impact.owner_id = 'p1';
  player.selected_heart_ids = [slash.instance_id];
  player.draft_pool_cards = [slash, impact];

  const monster_export = create_final_monster_export(game, 'p1');

  assert.equal(monster_export.final_base_stats.power, 9);
  assert.equal(monster_export.final_base_stats.maximum_vitality, 22);
  assert.deepEqual(
    monster_export.final_locked_heart.map(card => card.instance_id),
    ['slash_final']
  );
});

test('Series replay preserves every completed Battle', () => {
  const game = prepare_battle_game();
  battle_phase(game);
  record_battle_replay_event(game, 'p1', {
    action: 'END_TURN',
    payload: {}
  });
  game.current_phase = GAME_PHASES.BATTLE;
  battle_phase(game);
  record_battle_replay_event(game, 'p2', {
    action: 'END_TURN',
    payload: {}
  });

  const series = create_series_replay(game);

  assert.equal(series.battles.length, 2);
  assert.equal(get_battle_replay_event_count(series), 2);
  assert.equal(series.battles[0].battle_number, 1);
  assert.equal(series.battles[1].battle_number, 2);
});

test('Series replay download trims undo data and remains seekable', () => {
  const game = prepare_battle_game();
  battle_phase(game);
  capture_battle_turn_snapshot(game);
  record_battle_replay_event(game, 'p1', {
    action: 'TEST_ACTION',
    payload: { amount: 2 }
  });
  capture_battle_turn_snapshot(game);
  game.battle_replay.battle_start_state.battle_replay_series = [
    { duplicated: true }
  ];

  const original_size = JSON.stringify(game.battle_replay).length;
  const series = create_series_replay(game);
  const downloaded_size = JSON.stringify(series).length;
  const [battle] = series.battles;

  assert.equal('turn_snapshots' in battle, false);
  assert.equal(battle.battle_start_state.battle_replay, null);
  assert.deepEqual(battle.battle_start_state.battle_replay_series, []);
  assert.ok(downloaded_size < original_size);

  const session = create_battle_replay_session(series);
  const dispatch_action = (current_game, player_id, request) => {
    current_game.players[player_id].stats.current.speed += request.payload.amount;
    return { success: true, state_changed: true };
  };
  seek_battle_replay(session, 1, dispatch_action);
  assert.equal(
    session.game.players.p1.stats.current.speed,
    battle.battle_start_state.players.p1.stats.current.speed + 2
  );
});

test('Series replay seeks across Battle boundaries', () => {
  const game = prepare_battle_game();
  battle_phase(game);
  game.battle_replay.events = [{
    event_id: 1,
    player_id: 'p1',
    action: 'test_action',
    payload: { amount: 1 }
  }];
  game.current_phase = GAME_PHASES.BATTLE;
  battle_phase(game);
  game.battle_replay.events = [{
    event_id: 1,
    player_id: 'p2',
    action: 'test_action',
    payload: { amount: 2 }
  }];
  const session = create_battle_replay_session(create_series_replay(game));
  const dispatch_action = (current_game, player_id, request) => {
    current_game.players[player_id].stats.current.speed += request.payload.amount;
    return { success: true, state_changed: true };
  };

  seek_battle_replay(session, 2, dispatch_action);

  assert.equal(session.position, 2);
  assert.equal(session.game.battle_number, 2);
});
