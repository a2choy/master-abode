const test = require('node:test');
const assert = require('node:assert/strict');
const { create_game, GAME_PHASES } = require('../game-state');
const { create_player_state_view } = require('../state-view');
const { handle_deck_building_action } = require('../phases/deck-building-phase');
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

test('simultaneous defeat restores base stats and returns every card to its owner for deck building', () => {
  const game = battle_game();
  const p1_card = { id: 'T002', instance_id: 'p1-card', owner_id: 'p1', is_face_down: true };
  const p2_card = { id: 'T049', instance_id: 'p2-card', owner_id: 'p2' };
  game.players.p1.field_card_slots[0] = p1_card;
  game.players.p1.treasures.push({ ...p1_card });
  game.players.p1.inventory_items.push({ id: 'I001' });
  game.players.p2.inventory_items = [];
  game.center_abode_slots[0] = { base_alignment: 'WATER', geomancy_on_top: p2_card, covered_geomancies: [] };
  game.players.p1.stats.current.vitality = -1;
  game.players.p2.stats.current.vitality = 0;
  assert.deepEqual(check_battle_end(game), { status: 'draw', winner_id: null });
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);
  assert.deepEqual(game.match_wins_by_player_id, { p1: 0, p2: 0 });
  assert.equal(game.players.p1.stats.current.vitality, 10);
  assert.equal(game.players.p2.stats.current.vitality, 10);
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
  for (const player_id of ['p1', 'p2']) {
    const heart = game.players[player_id].draft_pool_cards;
    assert.equal(handle_deck_building_action(game, player_id, 'SUBMIT_DECK', { heart, sideboard: [] }).success, true);
  }
  assert.equal(game.current_phase, GAME_PHASES.BATTLE);
  assert.equal(game.current_battle_turn_number, 1);
  assert.equal(game.battle_number, 2);
  assert.equal(game.players.p1.stats.current.vitality, 10);
  assert.equal(game.players.p2.stats.current.vitality, 10);
  assert.equal(game.players.p1.hand_cards.length, 2);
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
  assert.equal(game.current_phase, GAME_PHASES.DECK_BUILDING);
  assert.equal(game.match_wins_by_player_id.p2, 1);
});

test('defeat records wins and ends the match at the required number', () => {
  const game = battle_game();
  game.match_wins_by_player_id.p1 = 1;
  game.players.p2.stats.current.vitality = 0;
  assert.deepEqual(check_battle_end(game), { status: 'match_complete', winner_id: 'p1' });
  assert.equal(game.current_phase, GAME_PHASES.MATCH_COMPLETE);
  assert.equal(game.match_winner_player_id, 'p1');
  assert.equal(game.match_wins_by_player_id.p1, 2);
});

test('a Battle win does not silently skip the loser inter-Battle choices', () => {
  const game = battle_game();
  game.players.p2.stats.current.vitality = 0;
  assert.deepEqual(check_battle_end(game), { status: 'battle_complete', winner_id: 'p1' });
  assert.equal(game.match_wins_by_player_id.p1, 1);
  assert.equal(game.bonus_draft_player_id, 'p2');
  assert.equal(handle_deck_building_action(game, 'p1', 'SUBMIT_DECK', {
    heart: [], sideboard: []
  }).error_code, 'INTER_BATTLE_CHOICES_NOT_IMPLEMENTED');
});
