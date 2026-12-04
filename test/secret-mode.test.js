const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { io: connect } = require('socket.io-client');
const GAME_RULES = require('../constants');
const card_database = require('../cards');
const { create_game, deal_monster_selection_options, GAME_PHASES } = require('../game-state');
const { server, io, rooms, get_or_create_room, route_action } = require('../server');

function action(socket, action_name, payload = {}) {
  return new Promise((resolve, reject) => {
    socket.timeout(5000).emit('player_action', { action: action_name, payload }, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

function wait_for_state(socket, predicate) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('game_state_update', listener);
      reject(new Error('Timed out waiting for game state.'));
    }, 5000);
    function listener(state) {
      if (!predicate(state)) return;
      clearTimeout(timer);
      socket.off('game_state_update', listener);
      resolve(state);
    }
    socket.on('game_state_update', listener);
  });
}

test('secret room supports mirror selection, custom Raising, and regular deck building and Battle', async t => {
  server.listen(0);
  await once(server, 'listening');
  const url = `http://localhost:${server.address().port}`;
  const p1 = connect(url);
  const p2 = connect(url);
  t.after(() => {
    p1.disconnect();
    p2.disconnect();
    io.close();
  });
  await Promise.all([once(p1, 'connect'), once(p2, 'connect')]);
  const waiting = wait_for_state(p1, state => state.room_status === 'WAITING_FOR_OTHER_PLAYER');
  p1.emit('join_room', { room_code: GAME_RULES.SECRET_LEVEL, player_id: 'p1' });
  await waiting;
  const started_p1 = wait_for_state(p1, state => state.room_status === 'GAME_STARTED');
  const started_p2 = wait_for_state(p2, state => state.room_status === 'GAME_STARTED');
  p2.emit('join_room', { room_code: GAME_RULES.SECRET_LEVEL, player_id: 'p2' });
  const [view_p1, view_p2] = await Promise.all([started_p1, started_p2]);
  assert.equal(view_p1.is_secret, true);
  assert.equal(view_p2.is_secret, true);
  assert.equal(view_p1.game.players.p1.offered_monster_cards.length, card_database.monsters.length);
  assert.equal(view_p2.game.players.p2.offered_monster_cards.length, card_database.monsters.length);

  assert.equal((await action(p1, 'SELECT_MONSTER', { index: 0 })).success, true);
  assert.equal((await action(p2, 'SELECT_MONSTER', { index: 0 })).success, true);
  const game = rooms.get(GAME_RULES.SECRET_LEVEL).game;
  assert.equal(game.current_phase, GAME_PHASES.RAISING);
  assert.equal(game.players.p1.selected_monster.id, game.players.p2.selected_monster.id);
  assert.notStrictEqual(game.players.p1.selected_monster, game.players.p2.selected_monster);
  game.active_player_id = 'p1';
  for (const player_id of ['p1', 'p2']) {
    assert.equal(game.players[player_id].stats.current.mana, 99);
    assert.equal(game.players[player_id].stats.current.faith, 99);
  }
  assert.equal(game.river_cards.length, card_database.techs.length);
  assert.equal(game.item_market_cards.length, card_database.items.length);

  const p1_state = game.players.p1;
  p1_state.gold_amount = 0;
  const original_tech_count = p1_state.draft_pool_cards.length;
  const tech_index = game.river_cards.findIndex(card => card.id === 'T003');
  const item_index = game.item_market_cards.length - 1;
  for (let count = 0; count < 9; count += 1) {
    assert.equal((await action(p1, 'DRAFT_RIVER', { index: tech_index })).success, true);
    assert.equal((await action(p1, 'BUY_ITEM', { index: item_index })).success, true);
  }
  const drafted = p1_state.draft_pool_cards.slice(original_tech_count);
  assert.equal(drafted.length, 9);
  assert.equal(new Set(drafted.map(card => card.instance_id)).size, 9);
  assert.equal(new Set(p1_state.inventory_items.map(item => item.instance_id)).size, 9);
  assert.equal(p1_state.gold_amount, 0);
  assert.equal(game.river_cards[tech_index].id, 'T003');

  assert.equal((await action(p2, 'SET_TEST_STAT', { stat: 'power', value: 20 })).error_code, 'INVALID_ACTIVE_PLAYER');
  assert.equal((await action(p1, 'SET_TEST_STAT', { stat: 'power', value: 20 })).success, true);
  assert.equal((await action(p1, 'SET_TEST_STAT', { stat: 'maximum_vitality', value: 40 })).success, true);
  assert.equal((await action(p1, 'SET_TEST_STAT', { stat: 'vitality', value: 35 })).success, true);
  assert.equal((await action(p1, 'SET_TEST_STAT', { stat: 'power', value: 'bad' })).error_code, 'INVALID_STAT');
  for (let count = 0; count < 2; count += 1) {
    assert.equal((await action(p1, 'WORK')).success, true);
    assert.equal((await action(p1, 'DISTRIBUTE_WORK', { allocations: ['XP', 'GOLD'] })).success, true);
  }
  assert.equal(p1_state.stats.current.vitality, 35);
  assert.equal((await action(p1, 'END_TURN')).success, true);
  assert.equal(game.active_player_id, 'p2');
  assert.equal((await action(p2, 'SET_TEST_STAT', { stat: 'power', value: 11 })).success, true);
  assert.equal((await action(p2, 'SKIP_RAISING')).success, true);
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);
  assert.equal(p1_state.stats.battle_base.power, 20);
  assert.equal(p1_state.stats.battle_base.vitality, 35);
  assert.equal(p1_state.stats.battle_base.maximum_vitality, 40);
  assert.equal(game.players.p2.stats.battle_base.power, 11);
  assert.notEqual(card_database.monsters[0].stats.power, 20);
  for (const [socket, id] of [[p1, 'p1'], [p2, 'p2']]) {
    const pool = game.players[id].draft_pool_cards;
    assert.equal((await action(socket, 'SUBMIT_DECK', {
      heart: pool.slice(0, GAME_RULES.MIN_MONSTER_HEART_SIZE),
      sideboard: pool.slice(GAME_RULES.MIN_MONSTER_HEART_SIZE)
    })).success, true);
  }
  const chooser_socket = game.battle_order_chooser_player_id === 'p1' ? p1 : p2;
  assert.equal((await action(chooser_socket, 'CHOOSE_BATTLE_ORDER', {
    go_first: true
  })).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(game.players.p1.stats.current.power, 20);
  assert.equal(game.players.p2.stats.current.power, 11);

  const active_id = game.active_player_id;
  const active_socket = active_id === 'p1' ? p1 : p2;
  const other_socket = active_id === 'p1' ? p2 : p1;
  const active_player = game.players[active_id];
  const faith_before = active_player.stats.current.faith;
  active_player.hand_cards.unshift({
    ...structuredClone(card_database.techs.find(card => card.id === 'T014')),
    owner_id: active_id, instance_id: 'socket-ritual'
  });
  const active_choice = wait_for_state(active_socket, state => state.game.pending_interaction?.type === 'BATTLE_CHOICE');
  const other_choice = wait_for_state(other_socket, state => state.game.pending_interaction?.type === 'BATTLE_CHOICE');
  assert.equal((await action(active_socket, 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  })).success, true);
  const [active_view, other_view] = await Promise.all([active_choice, other_choice]);
  assert.deepEqual(active_view.game.pending_interaction.options.map(option => option.id), ['mana', 'faith']);
  assert.equal(other_view.game.pending_interaction.options, undefined);
  const finished_choice = wait_for_state(active_socket, state => (
    state.game.pending_interaction === null
      && state.game.players[active_id].reliquary_cards.some(card => card.instance_id === 'socket-ritual')
  ));
  assert.equal((await action(active_socket, 'RESOLVE_INTERACTION', { choice: 'faith' })).success, true);
  await finished_choice;
  assert.equal(active_player.stats.current.faith, faith_before + 1);
});

test('normal rooms do not use secret routing and the secret mode can be disabled', t => {
  const original = GAME_RULES.SECRET_LEVEL_ENABLED;
  t.after(() => { GAME_RULES.SECRET_LEVEL_ENABLED = original; });
  GAME_RULES.SECRET_LEVEL_ENABLED = false;
  rooms.delete(GAME_RULES.SECRET_LEVEL);
  assert.equal(get_or_create_room(GAME_RULES.SECRET_LEVEL).is_secret, false);
  rooms.delete(GAME_RULES.SECRET_LEVEL);
  const game = create_game();
  deal_monster_selection_options(game);
  assert.equal(game.players.p1.offered_monster_cards.length, 3);
  assert.equal(game.players.p2.offered_monster_cards.length, 3);
  assert.equal(route_action(game, 'p1', { action: 'SELECT_MONSTER', payload: { index: 0 } }).success, true);
  assert.equal(route_action(game, 'p2', { action: 'SELECT_MONSTER', payload: { index: 0 } }).success, true);
  assert.notEqual(game.players.p1.selected_monster.id, game.players.p2.selected_monster.id);
  game.active_player_id = 'p1';
  assert.equal(route_action(game, 'p1', { action: 'SET_TEST_STAT', payload: { stat: 'power', value: 12 } }).error_code, 'RAISING_ACTION_NOT_IMPLEMENTED');
  assert.equal(route_action(game, 'p1', { action: 'WORK' }).success, true);
  assert.equal(route_action(game, 'p1', { action: 'DISTRIBUTE_WORK', payload: { allocations: ['XP', 'GOLD'] } }).success, true);
  assert.equal(route_action(game, 'p1', { action: 'WORK' }).error_code, 'MAIN_ACTION_ALREADY_TAKEN');
});
