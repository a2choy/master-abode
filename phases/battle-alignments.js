const GAME_RULES = require('../constants');
const { get_world_turtle_alignment_count } = require('./monster-effects');
const { log_action } = require('../log-and-replay');

function get_active_abode_alignment(abode) {
  if (abode === null) return null;
  return abode.geomancy_on_top === null
    ? abode.base_alignment
    : abode.geomancy_on_top.params?.alignment ?? null;
}

function get_field_alignments(game) {
  const alignments = [];
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    const monster = player.selected_monster;
    if (monster !== null) {
      const monster_alignments = monster.alignment === 'ALL'
        ? GAME_RULES.ALIGNMENTS
        : [monster.alignment];
      const count = game.current_phase === 'BATTLE'
        ? get_world_turtle_alignment_count(monster)
        : 1;
      for (let index = 0; index < count; index += 1) {
        alignments.push(...monster_alignments);
      }
    }

    for (const treasure of player.treasures) {
      if (treasure.effect_type === 'TREASURE_ALIGNMENT_CHOICE') {
        if (!GAME_RULES.ALIGNMENTS.includes(treasure.chosen_alignment)) {
          throw new Error('Crystal Terrarium requires a chosen alignment.');
        }
        alignments.push(treasure.chosen_alignment);
      }
    }
  }

  for (const abode of game.center_abode_slots) {
    const alignment = get_active_abode_alignment(abode);
    if (alignment !== null) alignments.push(alignment);
  }
  return alignments;
}

function count_alignment(game, alignments, log_world_turtle = false) {
  const requested_alignments = new Set(alignments);
  if (log_world_turtle && game.current_phase === 'BATTLE') {
    for (const player of Object.values(game.players)) {
      if (player.selected_monster?.id !== 'M011') continue;
      log_action(game, player, 'MONSTER_ABILITY', {}, {
        ability: 'TURTLE ISLAND',
        message: `Player ${player.name}'s World Turtle activated Turtle Island and counted as 3 of its Alignment.`
      });
    }
  }
  return get_field_alignments(game)
    .filter(alignment => requested_alignments.has(alignment))
    .length;
}

function count_unique_alignment(game) {
  return new Set(get_field_alignments(game)).size;
}

function count_abode_alignment(game, alignment) {
  return game.center_abode_slots.filter(abode => (
    get_active_abode_alignment(abode) === alignment
      || alignment === 'ALL' && get_active_abode_alignment(abode) !== null
  )).length;
}

module.exports = {
  get_active_abode_alignment,
  get_field_alignments,
  count_alignment,
  count_unique_alignment,
  count_abode_alignment
};
