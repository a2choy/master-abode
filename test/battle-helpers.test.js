const test = require('node:test');
const assert = require('node:assert/strict');
const { create_game, GAME_PHASES } = require('../game-state');
const { create_player_state_view } = require('../state-view');
const { deck_building_phase, handle_deck_building_action } = require('../phases/deck-building-phase');
const { handle_battle_order_action } = require('../phases/battle-order-phase');
const { handle_battle_results_action } = require('../phases/battle-results-phase');
const { gain_faith, spend_faith, pay_card_cost } = require('../player-statistics');
const {
  terraform_abode,
  shuffle_geomancy_into_heart,
  get_discard_targets,
  count_active_treasures,
  calculate_temporary_state,
  attack,
  resolve_damage,
  request_choice,
  check_battle_end,
  handle_battle_action,
  draw_at_battle_turn_start
} = require('../phases/battle-phase');
const { draw_from_heart } = require('../decks');
const card_database = require('../cards');
const GAME_RULES = require('../constants');

function battle_game() {
  const game = create_game();
  game.current_phase = GAME_PHASES.BATTLE;
  game.current_battle_turn_number = 2;
  game.active_player_id = 'p1';
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    player.stats.battle_base.vitality = 10;
    player.stats.battle_base.maximum_vitality = 10;
    player.stats.current = { ...player.stats.battle_base };
    player.selected_monster = card_database.monsters[0];
  }
  return game;
}

function basic_attack_card() {
  const card = structuredClone(card_database.techs.find(candidate => candidate.id === 'T003'));
  card.params.attack.on_crit.modifiers = [];
  return card;
}

test('faith and resource costs only consume applicable bonuses on successful payment', () => {
  const player = create_game().players.p1;
  gain_faith(player, 4);
  assert.equal(spend_faith(player, 5), false);
  assert.equal(spend_faith(player, 1), true);
  player.bonuses.faith.push(
    { id: 'cost', type: 'cost', amount: -1, remaining_uses: 1 },
    { id: 'gain', type: 'gain', amount: 2, remaining_uses: 1 }
  );
  assert.equal(pay_card_cost(player, 'faith', 5), false);
  assert.equal(player.bonuses.faith[0].remaining_uses, 1);
  assert.equal(pay_card_cost(player, 'faith', 4), true);
  assert.equal(player.stats.current.faith, 0);
  assert.deepEqual(player.bonuses.faith.map(bonus => bonus.id), ['gain']);
  player.stats.current.vitality = 2;
  assert.equal(pay_card_cost(player, 'vitality', 1), true);
  assert.equal(player.stats.current.vitality, 1);
});

test('terraform requires an uncovered Abode and an available replacement', () => {
  const game = create_game();
  game.center_abode_slots[0] = { base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: [] };
  game.abode_deck = ['FIRE', 'STAR'];
  assert.equal(terraform_abode(game, 0, 'METAL').success, false);
  assert.equal(game.center_abode_slots[0].base_alignment, 'WATER');
  game.center_abode_slots[0].geomancy_on_top = { id: 'T049' };
  assert.equal(terraform_abode(game, 0, 'FIRE').error_code, 'ABODE_COVERED');
  game.center_abode_slots[0].geomancy_on_top = null;
  assert.equal(terraform_abode(game, 0, 'FIRE').success, true);
  assert.equal(game.center_abode_slots[0].base_alignment, 'FIRE');
  assert.deepEqual(new Set(game.abode_deck), new Set(['WATER', 'STAR']));
});

test('Sleyeme changes Alignment repeatedly during its turn through the shared choice', () => {
  let game = battle_game();
  game.players.p1.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M001'));
  assert.equal(handle_battle_action(game, 'p2', 'ACTIVATE_MONSTER_ABILITY').error_code, 'INVALID_ACTIVE_PLAYER');
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').success, true);
  assert.equal(create_player_state_view(game, 'p1').game.pending_interaction.title, 'Change Alignment');
  assert.equal(
    create_player_state_view(game, 'p1').game.pending_interaction.presentation,
    'ALIGNMENT_CHOICE'
  );
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'FIRE' }).error_code, 'INVALID_PLAYER');
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'INVALID' }).error_code, 'INVALID_CHOICE');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'FIRE' }).success, true);
  assert.equal(game.players.p1.selected_monster.alignment, 'FIRE');
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').success, true);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'STAR' }).success, true);
  assert.equal(game.players.p1.selected_monster.alignment, 'STAR');
  assert.equal(game.combat_log.filter(entry => entry.action === 'MONSTER_ABILITY').length, 2);
});

test('Deva pays Faith only after selecting an uncovered Abode and available Alignment', () => {
  let game = battle_game();
  game.players.p1.selected_monster = structuredClone(card_database.monsters.find(monster => monster.id === 'M005'));
  game.players.p1.stats.current.faith = 4;
  game.center_abode_slots[0] = { base_alignment: 'WATER', geomancy_on_top: null, covered_geomancies: [] };
  game.center_abode_slots[1] = { base_alignment: 'SUN', geomancy_on_top: { id: 'T049' }, covered_geomancies: [] };
  game.abode_deck = ['FIRE', 'STAR'];
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').success, true);
  assert.equal(game.pending_interaction.continuation.type, 'CARD_EFFECT');
  assert.equal(game.pending_interaction.continuation.context.step, 'TERRAFORM_TARGET');
  const view = create_player_state_view(game, 'p1').game.pending_interaction;
  assert.equal(view.presentation, 'BOARD_TARGETS');
  assert.deepEqual(view.options.map(option => option.id), ['ABODE:0']);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'ABODE:1' }).error_code, 'INVALID_CHOICE');
  assert.equal(game.players.p1.stats.current.faith, 4);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'ABODE:0' }).success, true);
  assert.equal(game.pending_interaction.continuation.type, 'CARD_EFFECT');
  assert.equal(game.pending_interaction.continuation.context.step, 'TERRAFORM_ALIGNMENT');
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'METAL' }).error_code, 'INVALID_CHOICE');
  assert.equal(game.players.p1.stats.current.faith, 4);
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'FIRE' }).success, true);
  assert.equal(game.center_abode_slots[0].base_alignment, 'FIRE');
  assert.equal(game.players.p1.stats.current.faith, 2);
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').success, true);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'ABODE:0' }).success, true);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'STAR' }).success, true);
  assert.equal(game.players.p1.stats.current.faith, 0);
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').error_code, 'INSUFFICIENT_RESOURCE');
  assert.equal(game.pending_interaction, null);
  game.players.p1.stats.current.faith = 2;
  game.center_abode_slots[0].geomancy_on_top = { id: 'T049' };
  assert.equal(handle_battle_action(game, 'p1', 'ACTIVATE_MONSTER_ABILITY').error_code, 'NO_TERRAFORM_TARGET');
  assert.equal(game.players.p1.stats.current.faith, 2);
  assert.equal(game.pending_interaction, null);
});

test('shuffle exposed Geomancy into its owner Heart and expose its underlying layer', () => {
  const game = create_game();
  const covered = { id: 'T050' };
  const exposed = { id: 'T049', owner_id: 'p2', controller_id: 'p1' };
  game.center_abode_slots[0] = { base_alignment: 'WATER', geomancy_on_top: exposed, covered_geomancies: [covered] };
  game.players.p2.stats.current.vitality = 5;
  assert.equal(shuffle_geomancy_into_heart(game, 0).success, true);
  assert.equal(game.center_abode_slots[0].geomancy_on_top, covered);
  assert.equal(game.players.p2.monster_heart_cards[0], exposed);
  assert.equal(game.players.p2.stats.current.vitality, 5);
  assert.equal(game.players.p2.reliquary_cards.length, 0);
});

test('discard targets identify slots without revealing face-down cards; count both Treasure collections', () => {
  const game = create_game();
  game.players.p1.field_card_slots[1] = { id: 'secret', is_face_down: true };
  game.players.p2.field_card_slots[0] = { id: 'visible', is_face_down: false };
  game.center_abode_slots[2] = { base_alignment: 'WATER', geomancy_on_top: { id: 'T049' }, covered_geomancies: [] };
  assert.deepEqual(get_discard_targets(game), [
    { zone: 'FIELD', player_id: 'p1', index: 1 },
    { zone: 'FIELD', player_id: 'p2', index: 0 },
    { zone: 'GEOMANCY', index: 2 }
  ]);
  game.players.p1.treasures.push({ id: 'T033' });
  game.players.p2.treasures.push({ id: 'T034' }, { id: 'T035' });
  assert.equal(count_active_treasures(game), 3);
});

test('attack uses selected and temporary stat values without storing them', t => {
  const game = battle_game();
  game.players.p1.stats.current.resolve = 6;
  game.players.p2.stats.current.resolve = 3;
  t.mock.method(Math, 'random', () => 0.99);
  const card = basic_attack_card();
  card.params.attack.on_hit.damage.attack_stat = 'resolve';
  card.params.attack.on_hit.modifiers = [
    { target: 'attacker', stat: 'resolve', type: 'FLAT', amount: 2 },
    { target: 'defender', stat: 'resolve', type: 'FLAT', amount: 1 }
  ];
  const result = attack(game, 'p1', card);
  assert.equal(result.damage, 4);
  assert.equal(game.players.p2.stats.current.vitality, 6);
  assert.equal(game.players.p1.stats.current.resolve, 6);
  assert.equal(game.players.p2.stats.current.resolve, 3);
  game.players.p1.bonuses.stats.resolve.push({ id: 'temporary', amount: 2, remaining_uses: 1 });
  assert.equal(calculate_temporary_state(game, game.players.p1, 'resolve',
    [{ stat: 'resolve', type: 'FLAT', amount: -1 }]), 7);
  assert.equal(game.players.p1.bonuses.stats.resolve[0].remaining_uses, 1);
});

test('missed attacks do not consume attack damage bonuses', t => {
  const game = battle_game();
  game.players.p1.bonuses.attack_damage.push({ id: 'bonus', amount: 2, remaining_uses: 1 });
  t.mock.method(Math, 'random', () => 0);
  const result = attack(game, 'p1', basic_attack_card());
  assert.equal(result.outcome, 'MISS');
  assert.equal(result.damage, 0);
  assert.equal(game.players.p1.bonuses.attack_damage[0].remaining_uses, 1);
});

test('choices validate player and option, hide choices from the opponent, and resume after serialization', () => {
  let game = battle_game();
  request_choice(game, 'p2', [{ id: 'one', label: 'One' }], { type: 'COMPLETE' });
  assert.deepEqual(create_player_state_view(game, 'p1').game.pending_interaction, {
    type: 'BATTLE_CHOICE', player_id: 'p2'
  });
  assert.deepEqual(create_player_state_view(game, 'p2').game.pending_interaction.options, [
    { id: 'one', label: 'One' }
  ]);
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'one' }).success, false);
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'invalid' }).success, false);
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'one' }).choice, 'one');
  assert.equal(game.pending_interaction, null);
});

test('damage pauses for a response and resumes with pass, prevention, or redirection', () => {
  for (const effect of ['PASS', 'PREVENT', 'REDIRECT']) {
    let game = battle_game();
    const options = [{ id: 'response', label: 'Response', effect, target_player_id: 'p1' }];
    assert.deepEqual(resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 3 }, options), { pending: true });
    assert.equal(game.players.p2.stats.current.vitality, 10);
    game = JSON.parse(JSON.stringify(game));
    const choice = effect === 'PASS' ? 'PASS' : 'response';
    const result = handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice });
    assert.equal(result.success, true);
    assert.equal(game.players.p1.stats.current.vitality, effect === 'REDIRECT' ? 7 : 10);
    assert.equal(game.players.p2.stats.current.vitality, effect === 'PASS' ? 7 : 10);
  }
});

test('unsupported responses fail without clearing the pending interaction', () => {
  const game = battle_game();
  resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 3 }, [
    { id: 'response', label: 'Response', effect: 'UNIMPLEMENTED' }
  ]);
  const result = handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'response' });
  assert.equal(result.error_code, 'RESPONSE_NOT_IMPLEMENTED');
  assert.equal(game.pending_interaction.type, 'BATTLE_CHOICE');
  assert.equal(game.players.p2.stats.current.vitality, 10);
});

test('direct Vitality loss bypasses first-turn damage immunity', () => {
  const game = battle_game();
  game.current_battle_turn_number = 1;
  assert.equal(resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 3 }), 0);
  assert.equal(resolve_damage(game, 'VITALITY_LOSS', 'p1', 'p2', { amount: 3 }), 3);
  assert.equal(game.players.p2.stats.current.vitality, 7);
});

test('Ichor pauses a lethal Attack before subsequent effects and resumes both players in order', t => {
  let game = battle_game();
  for (const player_id of ['p1', 'p2']) {
    game.players[player_id].inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
    game.players[player_id].stats.current.vitality = 1;
  }
  game.players.p1.stats.current.maximum_vitality = 9;
  game.players.p2.stats.current.maximum_vitality = 11;
  game.players.p1.stats.current.power = 10;
  game.players.p1.stats.current.speed = 2;
  game.players.p2.stats.current.resolve = 0;
  game.players.p2.stats.current.speed = 0;
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T049')),
    instance_id: 'ichor-attack', owner_id: 'p1'
  });
  t.mock.method(Math, 'random', () => 0.99);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.equal(game.players.p1.stats.current.vitality, 1);
  assert.ok(game.players.p2.stats.current.vitality < 0);
  const prompt = create_player_state_view(game, 'p2').game.pending_interaction;
  assert.equal(prompt.title, 'Use Ichor?');
  assert.equal(prompt.presentation, 'YES_NO');
  assert.deepEqual(prompt.options.map(option => option.label), ['Yes', 'No']);
  assert.deepEqual(create_player_state_view(game, 'p1').game.pending_interaction, {
    type: 'BATTLE_CHOICE', player_id: 'p2'
  });
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'YES' }).error_code, 'INVALID_PLAYER');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p2.stats.current.vitality, 6);
  assert.equal(game.players.p1.stats.current.vitality, 0);
  assert.equal(game.pending_interaction.player_id, 'p1');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p1.stats.current.vitality, 5);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T049');
  assert.deepEqual(game.item_discard_pile.map(item => item.id), ['I013', 'I013']);
});

test('declining Ichor retains it and completes the Battle without re-prompting', () => {
  const game = battle_game();
  const player = game.players.p2;
  player.inventory_items.push(...Array.from({ length: 2 }, () => (
    structuredClone(card_database.items.find(item => item.id === 'I013'))
  )));
  player.stats.current.vitality = 1;
  assert.deepEqual(resolve_damage(game, 'VITALITY_LOSS', 'p1', 'p2', { amount: 3 }), { pending: true });
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'NO' }).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(game.match_wins_by_player_id.p1, 1);
  assert.equal(player.inventory_items.length, 2);
  assert.equal(game.item_discard_pile.length, 0);
  assert.equal(game.pending_interaction, null);
});

test('declining Ichor finalizes the interrupted Attack before the match ends', t => {
  const game = battle_game();
  game.match_wins_by_player_id.p1 = GAME_RULES.MATCH_ROUNDS_TO_WIN - 1;
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.stats.current.power = 10;
  game.players.p1.stats.current.speed = 2;
  game.players.p2.stats.current.vitality = 1;
  game.players.p2.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T049')),
    instance_id: 'declined-attack', owner_id: 'p1'
  });
  t.mock.method(Math, 'random', () => 0.99);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'NO' }).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(game.players.p1.stats.current.vitality, 1);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T049');
  assert.equal(game.combat_log.some(entry => entry.action === 'PLAY_ATTACK'), true);
  assert.equal(game.combat_log.at(-1).action, 'MATCH_RESULT');
});

test('Ichor pauses a configured pre-damage Vitality loss before the Attack damage', t => {
  let game = battle_game();
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.stats.current.power = 4;
  game.players.p2.stats.current.resolve = 0;
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  const card = basic_attack_card();
  card.instance_id = 'ichor-before-damage';
  card.owner_id = 'p1';
  card.params.attack.on_hit.before_damage.push({ type: 'VITALITY_LOSS', target: 'attacker', amount: 1 });
  game.players.p1.hand_cards.push(card);
  t.mock.method(Math, 'random', () => 0.5);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.equal(game.players.p2.stats.current.vitality, 10);
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p1.stats.current.vitality, 5);
  assert.equal(game.players.p2.stats.current.vitality, 6);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T003');
  assert.equal(game.pending_interaction, null);
});

test('Ichor follows the configured rounding and can only prompt in Battle', t => {
  const original_rounding = GAME_RULES.ROUND_UP;
  t.after(() => { GAME_RULES.ROUND_UP = original_rounding; });
  for (const round_up of [true, false]) {
    GAME_RULES.ROUND_UP = round_up;
    const game = battle_game();
    const player = game.players.p2;
    player.stats.current.vitality = 1;
    player.stats.current.maximum_vitality = 9;
    player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
    assert.deepEqual(resolve_damage(game, 'VITALITY_LOSS', 'p1', 'p2', { amount: 1 }), { pending: true });
    assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
    assert.equal(player.stats.current.vitality, round_up ? 5 : 4);
    assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  }
  const game = battle_game();
  game.current_phase = GAME_PHASES.RAISING;
  game.players.p1.stats.current.vitality = 0;
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  assert.equal(check_battle_end(game).status, 'ongoing');
  assert.equal(game.pending_interaction, null);
});

test('Ichor pauses a deck-out draw before drawing and resumes its remaining cards', () => {
  let game = battle_game();
  const player = game.players.p1;
  player.stats.current.vitality = 1;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  player.monster_heart_cards = [{ id: 'T002', instance_id: 'first', owner_id: 'p1' }];
  player.reliquary_cards = [{ id: 'T003', instance_id: 'second', owner_id: 'p1' }];
  const drawn = draw_at_battle_turn_start(game, 'p1');
  assert.equal(drawn.length, 1);
  assert.equal(player.hand_cards.length, 1);
  assert.equal(player.monster_heart_cards.length, 1);
  assert.equal(player.stats.current.vitality, 0);
  assert.equal(game.pending_interaction.player_id, 'p1');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p1.hand_cards.length, 2);
  assert.equal(game.players.p1.stats.current.vitality, 5);
  assert.equal(game.combat_log.filter(entry => entry.action === 'DRAW').at(-1).result.count, 2);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
});

test('Ichor resumes later damage events in the same card effect', () => {
  let game = battle_game();
  game.players.p1.stats.current.mana = 5;
  game.players.p2.stats.current.vitality = 1;
  game.players.p2.stats.current.maximum_vitality = 8;
  game.players.p2.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  const card = structuredClone(card_database.techs.find(candidate => candidate.id === 'T028'));
  card.instance_id = 'ichor-multiple-damage';
  card.owner_id = 'p1';
  card.params.effects = Array.from({ length: 2 }, () => ({
    type: 'DAMAGE', target: 'OPPONENT', damage_type: 'VITALITY_LOSS', amount: 2
  }));
  game.players.p1.hand_cards.push(card);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.players.p2.stats.current.vitality, -1);
  assert.equal(game.players.p1.field_card_slots[0].id, 'T028');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p2.stats.current.vitality, 2);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T028');
  assert.equal(game.pending_interaction, null);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
});

test('separate lethal damage events can use separate Ichor copies', () => {
  const game = battle_game();
  game.players.p1.stats.current.mana = 5;
  game.players.p2.stats.current.vitality = 1;
  game.players.p2.stats.current.maximum_vitality = 2;
  game.players.p2.inventory_items.push(...Array.from({ length: 2 }, () => (
    structuredClone(card_database.items.find(item => item.id === 'I013'))
  )));
  const card = structuredClone(card_database.techs.find(candidate => candidate.id === 'T028'));
  card.instance_id = 'ichor-repeated';
  card.owner_id = 'p1';
  card.params.effects = Array.from({ length: 2 }, () => ({
    type: 'DAMAGE', target: 'OPPONENT', damage_type: 'VITALITY_LOSS', amount: 2
  }));
  game.players.p1.hand_cards.push(card);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.equal(game.players.p2.stats.current.vitality, -1);
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p2.stats.current.vitality, 1);
  assert.equal(game.item_discard_pile.length, 2);
  assert.equal(game.pending_interaction, null);
});

test('Ichor resumes and finalizes an ordinary lethal Spell', () => {
  const game = battle_game();
  game.players.p1.stats.current.mana = 5;
  game.players.p2.stats.current.vitality = 1;
  game.players.p2.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  game.center_abode_slots[0] = { base_alignment: 'FIRE', geomancy_on_top: null, covered_geomancies: [] };
  game.players.p1.hand_cards.push({
    ...structuredClone(card_database.techs.find(card => card.id === 'T046')),
    instance_id: 'ichor-spell', owner_id: 'p1'
  });
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(game.pending_interaction.player_id, 'p2');
  assert.equal(game.players.p1.field_card_slots[0].id, 'T046');
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p2.stats.current.vitality, 5);
  assert.equal(game.players.p1.field_card_slots[0], null);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T046');
  assert.equal(game.combat_log.at(-1).action, 'PLAY_EFFECT');
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
});

test('Ichor resumes a card draw and its remaining effects after deck-out', () => {
  let game = battle_game();
  const player = game.players.p1;
  player.stats.current.vitality = 1;
  player.stats.current.mana = 5;
  player.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  player.monster_heart_cards.push({ id: 'T002', instance_id: 'first', owner_id: 'p1' });
  player.reliquary_cards.push({ id: 'T003', instance_id: 'second', owner_id: 'p1' });
  const card = structuredClone(card_database.techs.find(candidate => candidate.id === 'T028'));
  card.instance_id = 'ichor-draw-effect';
  card.owner_id = 'p1';
  card.params.effects = [
    { type: 'DRAW', target: 'SELF', count: 2 },
    { type: 'DAMAGE', target: 'OPPONENT', damage_type: 'VITALITY_LOSS', amount: 2 }
  ];
  player.hand_cards.push(card);
  assert.equal(handle_battle_action(game, 'p1', 'PLACE_CARD', {
    cardIndex: 0, zoneIndex: 0, faceUp: true
  }).success, true);
  assert.equal(player.hand_cards.length, 1);
  assert.equal(game.players.p2.stats.current.vitality, 10);
  assert.equal(game.pending_interaction.player_id, 'p1');
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p1.hand_cards.length, 2);
  assert.equal(game.players.p2.stats.current.vitality, 8);
  assert.equal(game.players.p1.reliquary_cards[0].id, 'T028');
  assert.equal(game.combat_log.filter(entry => entry.action === 'DRAW').at(-1).result.count, 2);
  assert.equal(game.pending_interaction, null);
});

test('Ichor follows lethal damage after a serialized response window', () => {
  let game = battle_game();
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.inventory_items.push(structuredClone(card_database.items.find(item => item.id === 'I013')));
  assert.deepEqual(resolve_damage(game, 'SPELL', 'p1', 'p2', { amount: 3 }, [
    { id: 'redirect', label: 'Redirect', effect: 'REDIRECT', target_player_id: 'p1' }
  ]), { pending: true });
  game = JSON.parse(JSON.stringify(game));
  assert.equal(handle_battle_action(game, 'p2', 'RESOLVE_INTERACTION', { choice: 'redirect' }).success, true);
  assert.equal(game.pending_interaction.player_id, 'p1');
  assert.equal(game.players.p1.stats.current.vitality, -2);
  assert.equal(handle_battle_action(game, 'p1', 'RESOLVE_INTERACTION', { choice: 'YES' }).success, true);
  assert.equal(game.players.p1.stats.current.vitality, 5);
  assert.equal(game.pending_interaction, null);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
});

test('simultaneous defeat restores base stats and returns every card to its owner for deck building', () => {
  const game = battle_game();
  game.players.p1.selected_monster = structuredClone(game.players.p1.selected_monster);
  game.players.p2.selected_monster = structuredClone(game.players.p2.selected_monster);
  const p1_card = { id: 'T002', instance_id: 'p1-card', owner_id: 'p1', is_face_down: true };
  const p2_card = { id: 'T049', instance_id: 'p2-card', owner_id: 'p2' };
  game.players.p1.field_card_slots[0] = p1_card;
  game.players.p1.treasures.push({ ...p1_card });
  game.players.p1.inventory_items.push({ id: 'I001' });
  game.players.p2.inventory_items = [];
  game.center_abode_slots[0] = { base_alignment: 'WATER', geomancy_on_top: p2_card, covered_geomancies: [] };
  game.players.p1.battle_base_alignment = 'WATER';
  game.players.p1.selected_monster.alignment = 'FIRE';
  game.players.p2.battle_base_alignment = 'FOREST';
  game.players.p2.selected_monster.alignment = 'MOON';
  game.players.p1.stats.current.vitality = -1;
  game.players.p2.stats.current.vitality = 0;
  assert.deepEqual(check_battle_end(game), { status: 'draw', winner_id: null });
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.deepEqual(game.match_wins_by_player_id, { p1: 0, p2: 0 });
  assert.equal(game.players.p1.stats.current.vitality, 10);
  assert.equal(game.players.p2.stats.current.vitality, 10);
  assert.equal(game.players.p1.selected_monster.alignment, 'WATER');
  assert.equal(game.players.p2.selected_monster.alignment, 'FOREST');
  assert.deepEqual(game.players.p1.draft_pool_cards.map(card => card.instance_id), ['p1-card']);
  assert.deepEqual(game.players.p2.draft_pool_cards.map(card => card.instance_id), ['p2-card']);
  assert.equal(game.players.p1.draft_pool_cards[0].is_face_down, false);
  assert.deepEqual(create_player_state_view(game, 'p2').game.players.p1.draft_pool_cards, [{ hidden: true }]);
  assert.deepEqual(game.players.p1.inventory_items, [{ id: 'I001' }]);
  assert.deepEqual(game.players.p2.inventory_items, []);
});

test('a drawn Battle returns both players to deck building and starts a fresh Battle', () => {
  const game = battle_game();
  game.battle_number = 1;
  game.abode_deck = ['FIRE', 'FOREST', 'METAL', 'STAR', 'MOON'];
  for (const player_id of ['p1', 'p2']) {
    game.players[player_id].stats.current.vitality = 0;
    game.players[player_id].monster_heart_cards = card_database.techs.slice(0, 8).map((card, index) => ({
      ...card, instance_id: `${player_id}-${index}`, owner_id: player_id
    }));
  }
  check_battle_end(game);
  assert.equal(handle_battle_results_action(game, 'p1', 'CONTINUE').success, true);
  for (const player_id of ['p1', 'p2']) {
    const heart = game.players[player_id].draft_pool_cards;
    assert.equal(handle_deck_building_action(game, player_id, 'SUBMIT_DECK', { heart, sideboard: [] }).success, true);
  }
  assert.equal(handle_battle_order_action(
    game,
    game.battle_order_chooser_player_id,
    'CHOOSE_BATTLE_ORDER',
    { go_first: true }
  ).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(game.current_battle_turn_number, 1);
  assert.equal(game.battle_number, 2);
  assert.equal(game.players.p1.stats.current.vitality, 10);
  assert.equal(game.players.p2.stats.current.vitality, 10);
  assert.equal(game.players[game.active_player_id].hand_cards.length, 2);
});

test('deck-out Vitality loss is not clamped and a lethal turn-start draw ends the Battle', () => {
  const direct_game = battle_game();
  direct_game.players.p1.stats.current.vitality = 0;
  direct_game.players.p1.reliquary_cards = [{ id: 'T002', instance_id: 'p1-card', owner_id: 'p1' }];
  draw_from_heart(direct_game, 'p1', 1);
  assert.equal(direct_game.players.p1.stats.current.vitality, -1);

  const game = battle_game();
  game.players.p1.stats.current.vitality = 1;
  game.players.p1.reliquary_cards = [{ id: 'T002', instance_id: 'p1-card', owner_id: 'p1' }];
  draw_at_battle_turn_start(game, 'p1');
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(game.match_wins_by_player_id.p2, 1);
});

test('defeat records wins and ends the match at the required number', () => {
  const game = battle_game();
  game.match_wins_by_player_id.p1 = 1;
  game.players.p2.stats.current.vitality = 0;
  assert.deepEqual(check_battle_end(game), { status: 'match_complete', winner_id: 'p1' });
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(game.match_winner_player_id, 'p1');
  assert.equal(game.match_wins_by_player_id.p1, 2);
});

test('a Battle win does not silently skip the loser inter-Battle choices', () => {
  const game = battle_game();
  game.players.p2.stats.current.vitality = 0;
  assert.deepEqual(check_battle_end(game), { status: 'battle_complete', winner_id: 'p1' });
  assert.equal(game.match_wins_by_player_id.p1, 1);
  assert.equal(game.bonus_draft_player_id, 'p2');
  assert.equal(handle_battle_results_action(game, 'p1', 'CONTINUE').success, true);
  assert.equal(handle_deck_building_action(game, 'p1', 'SUBMIT_DECK', {
    heart: [], sideboard: []
  }).error_code, 'INTER_BATTLE_CHOICES_INCOMPLETE');
});

test('the Battle loser drafts, levels up, and may sideboard the bonus card', () => {
  const game = battle_game();
  const loser = game.players.p2;
  game.players.p2.stats.current.vitality = 0;
  game.river_cards = [{
    ...structuredClone(card_database.techs.find(card => card.id === 'T013')),
    instance_id: 'bonus-card', owner_id: 'p1'
  }];
  check_battle_end(game);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE_RESULTS);
  assert.equal(game.last_battle_winner_player_id, 'p1');
  assert.equal(game.last_battle_loser_player_id, 'p2');
  assert.deepEqual(game.match_wins_by_player_id, { p1: 1, p2: 0 });
  assert.equal(handle_battle_results_action(game, 'p1', 'CONTINUE').success, true);

  assert.equal(handle_deck_building_action(game, 'p1', 'DRAFT_BONUS_CARD', {
    source: 'river', index: 0
  }).error_code, 'INVALID_BONUS_DRAFT_PLAYER');
  assert.equal(handle_deck_building_action(game, 'p2', 'DRAFT_BONUS_CARD', {
    source: 'river', index: 0
  }).success, true);
  assert.equal(game.combat_log.at(-1).text, `Player ${loser.name} got a consolation prize!`);
  assert.doesNotMatch(game.combat_log.at(-1).text, /T013|Alchemical/);
  assert.equal(handle_deck_building_action(game, 'p2', 'DRAFT_BONUS_CARD', {
    source: 'riverDeck', index: 0
  }).error_code, 'BONUS_DRAFT_COMPLETED');
  assert.equal(handle_deck_building_action(game, 'p2', 'LEVEL_UP', {
    stat: 'speed'
  }).success, true);
  assert.equal(handle_deck_building_action(game, 'p2', 'LEVEL_UP', {
    stat: 'power'
  }).error_code, 'BONUS_LEVEL_UP_COMPLETED');
  assert.equal(loser.inter_battle_level_up_completed, true);

  for (const [player_id, player] of Object.entries(game.players)) {
    const required_size = player_id === 'p2'
      ? GAME_RULES.MIN_MONSTER_HEART_SIZE + 1
      : GAME_RULES.MIN_MONSTER_HEART_SIZE;
    while (player.draft_pool_cards.length < required_size) {
      const index = player.draft_pool_cards.length;
      player.draft_pool_cards.push({
        ...structuredClone(card_database.techs[index]),
        instance_id: `${player_id}-heart-${index}`,
        owner_id: player_id
      });
    }
  }
  assert.equal(handle_deck_building_action(game, 'p2', 'SUBMIT_DECK', {
    heart: game.players.p2.draft_pool_cards.filter(card => card.instance_id !== 'bonus-card'),
    sideboard: game.players.p2.draft_pool_cards.filter(card => card.instance_id === 'bonus-card')
  }).success, true);
  assert.equal(handle_deck_building_action(game, 'p1', 'SUBMIT_DECK', {
    heart: game.players.p1.draft_pool_cards,
    sideboard: []
  }).success, true);
  const chooser = game.battle_order_chooser_player_id;
  const opponent = chooser === 'p1' ? 'p2' : 'p1';
  assert.equal(handle_battle_order_action(
    game, opponent, 'CHOOSE_BATTLE_ORDER', { go_first: true }
  ).error_code, 'INVALID_BATTLE_ORDER_PLAYER');
  assert.equal(handle_battle_order_action(
    game, chooser, 'CHOOSE_BATTLE_ORDER', { go_first: true }
  ).success, true);
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(game.active_player_id, chooser);
  assert.equal(game.players.p2.stats.battle_base.speed, 1);
});

test('inter-Battle River consolation replacement preserves its position', () => {
  const game = battle_game();
  game.current_phase = GAME_PHASES.DECK_BUILDING;
  game.deck_building_mode = 'INTER_BATTLE';
  game.bonus_draft_player_id = 'p1';
  game.river_cards = card_database.techs.slice(0, 5).map((card, index) => ({
    ...structuredClone(card), instance_id: `river-${index}`
  }));
  game.river_deck = [{
    ...structuredClone(card_database.techs[5]),
    instance_id: 'river-replacement'
  }];
  const unaffected_cards = game.river_cards.filter((_, index) => index !== 3);

  const result = handle_deck_building_action(game, 'p1', 'DRAFT_BONUS_CARD', {
    source: 'river', index: 3
  });

  assert.equal(result.success, true);
  assert.equal(game.river_cards[3].instance_id, 'river-replacement');
  assert.deepEqual(
    game.river_cards.filter((_, index) => index !== 3).map(card => card.instance_id),
    unaffected_cards.map(card => card.instance_id)
  );
});

test('Deck Building restores saved card order and appends the bonus card', () => {
  const game = battle_game();
  game.battle_number = 1;
  const original_cards = ['first', 'second', 'third'].map((instance_id, index) => ({
    ...structuredClone(card_database.techs[index]),
    instance_id,
    owner_id: 'p1'
  }));
  const second_player_cards = original_cards.map(card => ({
    ...card,
    instance_id: `p2-${card.instance_id}`,
    owner_id: 'p2'
  }));
  game.players.p1.draft_pool_cards = [...original_cards];
  game.players.p2.draft_pool_cards = [...second_player_cards];
  game.players.p1.deck_building_card_order = original_cards.map(card => card.instance_id);
  game.players.p2.deck_building_card_order = second_player_cards.map(card => card.instance_id);
  game.players.p1.stats.current.vitality = 0;

  check_battle_end(game);

  assert.deepEqual(
    game.players.p1.draft_pool_cards.map(card => card.instance_id),
    ['first', 'second', 'third']
  );

  handle_battle_results_action(game, 'p1', 'CONTINUE');
  const bonus_card = {
    ...structuredClone(card_database.techs[4]),
    instance_id: 'bonus-card-order',
    owner_id: 'p1'
  };
  game.river_cards = [bonus_card];
  handle_deck_building_action(game, 'p1', 'DRAFT_BONUS_CARD', {
    source: 'river', index: 0
  });

  assert.deepEqual(
    game.players.p1.draft_pool_cards.map(card => card.instance_id),
    ['first', 'second', 'third', 'bonus-card-order']
  );
  assert.deepEqual(game.players.p1.deck_building_card_order, [
    'first', 'second', 'third', 'bonus-card-order'
  ]);
});

test('Deck Building preselects the previous Heart plus the bonus card', () => {
  const game = battle_game();
  game.current_phase = GAME_PHASES.DECK_BUILDING;
  game.deck_building_mode = 'INTER_BATTLE';
  game.bonus_draft_player_id = 'p1';
  const previous_heart = card_database.techs.slice(0, GAME_RULES.MIN_MONSTER_HEART_SIZE)
    .map((card, index) => ({
      ...structuredClone(card), instance_id: `heart-${index}`, owner_id: 'p1'
    }));
  game.players.p1.draft_pool_cards = [...previous_heart];
  game.players.p1.selected_heart_ids = previous_heart.map(card => card.instance_id);

  game.river_cards = [{
    ...structuredClone(card_database.techs[20]),
    instance_id: 'bonus-preselected'
  }];
  game.river_deck = [...game.river_deck];
  assert.equal(handle_deck_building_action(game, 'p1', 'DRAFT_BONUS_CARD', {
    source: 'river', index: 0
  }).success, true);

  assert.deepEqual(game.players.p1.selected_heart_ids, [
    ...previous_heart.map(card => card.instance_id),
    'bonus-preselected'
  ]);
  game.players.p1.inter_battle_level_up_completed = true;
  const submitted_heart = previous_heart.slice(0, GAME_RULES.MIN_MONSTER_HEART_SIZE);
  assert.equal(handle_deck_building_action(game, 'p1', 'SUBMIT_DECK', {
    heart: submitted_heart,
    sideboard: game.players.p1.draft_pool_cards.filter(
      card => card.instance_id === 'bonus-preselected'
    )
  }).success, true);
  assert.deepEqual(game.players.p1.selected_heart_ids, submitted_heart.map(card => card.instance_id));
});

test('Deck Building reuses paid Raising actions and preserves experience', () => {
  const game = create_game();
  game.current_phase = GAME_PHASES.DECK_BUILDING;
  const player = game.players.p1;
  const opponent = game.players.p2;
  player.selected_monster = structuredClone(card_database.monsters[0]);
  opponent.selected_monster = structuredClone(card_database.monsters[1]);
  player.experience_points = 100;
  deck_building_phase(game);
  assert.equal(player.experience_points, 100);

  assert.equal(handle_deck_building_action(game, 'p1', 'LEVEL_UP', {
    stat: 'power'
  }).success, true);
  assert.equal(handle_deck_building_action(game, 'p1', 'TRANSMUTE_ALIGNMENT_DURING_RAISING', {
    alignment: 'FIRE'
  }).success, true);

  const discarded_card = structuredClone(card_database.techs[0]);
  discarded_card.instance_id = 'deck-building-discard';
  game.river_discard_pile.push(discarded_card);
  assert.equal(handle_deck_building_action(game, 'p1', 'DRAFT_DISCARD', {
    selected_indices: [0]
  }).success, true);

  const replacement_monster = card_database.monsters.find(monster => (
    monster.id !== player.selected_monster.id && monster.id !== opponent.selected_monster.id
  ));
  assert.equal(handle_deck_building_action(game, 'p1', 'TRANSMUTE_MONSTER_DURING_RAISING', {
    monster_id: replacement_monster.id
  }).success, true);
  assert.equal(player.experience_points, 100
    - GAME_RULES.XP_COST_LEVEL_UP
    - GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT
    - GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD
    - GAME_RULES.XP_COST_TRANSMUTATION_FULL);
});

test('ending a completed match resets the game and preserves player names', () => {
  const game = battle_game();
  game.players.p1.name = 'Kai';
  game.players.p2.name = 'Eureka';
  game.match_wins_by_player_id.p1 = 1;
  game.players.p2.stats.current.vitality = 0;
  check_battle_end(game);

  assert.equal(handle_battle_results_action(game, 'p1', 'CONTINUE').error_code, 'MATCH_COMPLETE');
  assert.equal(handle_battle_results_action(game, 'p1', 'END_GAME').success, true);
  assert.equal(game.current_phase, GAME_PHASES.MONSTER_SELECTION);
  assert.deepEqual(game.match_wins_by_player_id, { p1: 0, p2: 0 });
  assert.equal(game.players.p1.name, 'Kai');
  assert.equal(game.players.p2.name, 'Eureka');
  assert.equal(game.players.p1.offered_monster_cards.length, 3);
  assert.equal(game.players.p2.offered_monster_cards.length, 3);
});
