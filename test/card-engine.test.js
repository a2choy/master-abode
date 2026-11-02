const test = require('node:test');
const assert = require('node:assert/strict');
const cardEngine = require('../card_engine');
const decks = require('../decks');

test('generic milling moves up to the requested count into the Reliquary', () => {
  const player = { monsterHeart: [{ id: 'a' }, { id: 'b' }], reliquary: [] };

  assert.equal(decks.mill_cards(player, 1), 1);
  assert.deepEqual(player.monsterHeart, [{ id: 'a' }]);
  assert.deepEqual(player.reliquary, [{ id: 'b' }]);

  assert.equal(decks.mill_cards(player, 3), 1);
  assert.deepEqual(player.monsterHeart, []);
  assert.deepEqual(player.reliquary, [{ id: 'b' }, { id: 'a' }]);
});

test('generic search choices filter cards and take the selected card from its source', () => {
  const attack = { name: 'Slash', subType: 'ATTACK' };
  const spell = { name: 'Mana Bolt', subType: 'SPELL' };
  const heart = [attack, spell];
  const choices = cardEngine.get_search_choices(heart, {
    filter: card => card.subType === 'ATTACK'
  });

  assert.deepEqual(choices, [{ index: 0, name: 'Slash', card: attack }]);
  assert.equal(cardEngine.take_search_choice(heart, 0, choices), attack);
  assert.deepEqual(heart, [spell]);
  assert.equal(cardEngine.take_search_choice(heart, 0, choices), null);
});

test('generic multi-card search removes selected cards safely by original index', () => {
  const cards = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  const choices = cardEngine.get_search_choices(cards);

  assert.deepEqual(cardEngine.take_search_choices(cards, [0, 2], choices), [
    { name: 'C' },
    { name: 'A' }
  ]);
  assert.deepEqual(cards, [{ name: 'B' }]);
});

test('shuffle-and-search completes the shuffle before beginning search', () => {
  const calls = [];
  const state = {};
  const player = {};
  const card = {};
  const target = { index: 2, kind: 'abode' };
  const result = cardEngine.resolve_shuffle_and_search_effect(state, player, card, target, {
    is_valid_shuffle_target: (actualState, actualTarget) => actualState === state && actualTarget === target,
    shuffle_abode: () => { calls.push('shuffle'); return true; },
    shuffle_geomancy: () => false,
    begin_search: () => { calls.push('search'); return true; }
  });

  assert.equal(result, true);
  assert.deepEqual(calls, ['shuffle', 'search']);
});

test('terraform-and-align composes separate Abode and Monster alignment operations', () => {
  const calls = [];
  const state = {};
  const player = { monster: {} };
  const result = cardEngine.resolve_terraform_and_align_effect(state, player, 1, 'WATER', {
    can_terraform_abode: () => true,
    can_align_monster: () => true,
    is_alignment: alignment => alignment === 'WATER',
    set_abode_alignment: () => { calls.push('terraform'); return true; },
    change_monster_alignment: () => { calls.push('align'); return true; }
  });

  assert.equal(result, true);
  assert.deepEqual(calls, ['terraform', 'align']);
});

test('discard-and-damage queues a discard first, then uses damage when no target exists', () => {
  const player = { id: 'p1' };
  const card = { name: 'Mana Bolt' };
  const calls = [];
  const services = {
    get_discard_targets: () => [{ kind: 'field' }],
    queue_discard_choice: (...args) => calls.push(['discard', ...args]),
    resolve_damage: (...args) => { calls.push(['damage', ...args]); return 3; }
  };
  const state = {};

  assert.equal(cardEngine.resolve_discard_and_damage_effect(state, player, card, 'p2', services), null);
  assert.equal(calls[0][0], 'discard');

  services.get_discard_targets = () => [];
  assert.equal(cardEngine.resolve_discard_and_damage_effect(state, player, card, 'p2', services), 3);
  assert.equal(calls[1][0], 'damage');
});
