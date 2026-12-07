const test = require('node:test');
const assert = require('node:assert/strict');

const card_database = require('../cards');
const { create_game, GAME_PHASES } = require('../game-state');
const { log_action } = require('../log-and-replay');

test('every Tech has display text from the human-readable card rules', () => {
  assert.equal(card_database.techs.length, 64);
  for (const tech of card_database.techs) {
    assert.equal(typeof tech.description, 'string');
    assert.ok(tech.description.length > 0, `${tech.id} is missing description text.`);
  }
});

for (const [monster_id, stat, stat_name] of [
  ['M006', 'power', 'Power'],
  ['M008', 'maximum_vitality', 'Maximum Vitality'],
  ['M013', 'speed', 'Speed']
]) {
  const monster = card_database.monsters.find(card => card.id === monster_id);

  test(`${monster.name} Battle Level Ups identify the chosen stat`, () => {
    const game = create_game();
    game.current_phase = GAME_PHASES.BATTLE;
    const player = game.players.p1;
    player.name = 'Player One';
    player.selected_monster = structuredClone(monster);

    log_action(game, player, 'LEVEL_UP', { stat }, {
      player_id: player.player_id,
      stat,
      in_battle: true
    });

    assert.equal(
      game.combat_log.at(-1).text,
      `Player Player One's ${monster.name} chose ${stat_name} for its Level Up.`
    );
  });
}
