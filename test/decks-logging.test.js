const test = require('node:test');
const assert = require('node:assert/strict');

const { draw_from_heart } = require('../decks');

test('draw_from_heart refills from the reliquary and applies the configured vitality penalty', () => {
  const player = {
    player_id: 'p1',
    stats: { current: { vitality: 10 } },
    monster_heart_cards: [{ id: 'A' }],
    reliquary_cards: [{ id: 'C' }, { id: 'D' }],
    hand_cards: []
  };

  const drawn = draw_from_heart(player, 2);

  assert.equal(drawn.length, 2);
  assert.ok(drawn.some(card => card.id === 'A'));
  assert.ok(['C', 'D'].includes(drawn[1]?.id));
  assert.equal(player.stats.current.vitality, 9);
  assert.deepEqual(player.reliquary_cards, []);
});

test('draw_from_heart logs a reshuffle penalty when the player is attached to a game', () => {
  const game = { combat_log: [] };
  const player = {
    player_id: 'p1',
    name: 'Alice',
    game,
    stats: { current: { vitality: 10 } },
    monster_heart_cards: [{ id: 'A' }],
    reliquary_cards: [{ id: 'C' }, { id: 'D' }],
    hand_cards: []
  };

  draw_from_heart(player, 2);

  assert.equal(game.combat_log.length, 1);
  assert.equal(game.combat_log[0].text, 'Player Alice reshuffled their heart and took 1 damage.');
});
