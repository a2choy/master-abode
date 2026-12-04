const {
  count_alignment,
  count_abode_alignment
} = require('./battle-alignments');
const {
  apply_mara_dynamic_bonus,
  apply_garuda_dynamic_bonus,
  apply_sylph_dynamic_bonus
} = require('./monster-effects');
const { log_action } = require('../log-and-replay');

function calculate_mara_speed_bonus(game, player_id) {
  const bonus = { speed: 0 };
  apply_mara_dynamic_bonus(game, game.players[player_id], bonus);
  return bonus.speed;
}

function apply_goddess_slate_dynamic_bonus(player, next_bonus) {
  const slate_count = player.treasures.filter(card => card.id === 'T038').length;
  next_bonus.power += player.stats.current.faith * slate_count;
  next_bonus.resolve += player.stats.current.faith * slate_count;
}

function recalculate_dynamic_monster_bonuses(game) {
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    const previous_bonus = player.stats.dynamic_bonus;
    const next_bonus = Object.fromEntries(
      Object.keys(previous_bonus).map(stat => [stat, 0])
    );
    if (game.current_phase === 'BATTLE') {
      apply_mara_dynamic_bonus(game, player, next_bonus);
      apply_garuda_dynamic_bonus(game, player, next_bonus, count_alignment);
      apply_sylph_dynamic_bonus(game, player, next_bonus, count_abode_alignment);
      const monster_bonus = { ...next_bonus };
      apply_goddess_slate_dynamic_bonus(player, next_bonus);
      const monster_messages = {
        M003: `Mara's Desire Field recalculated its Speed bonus to ${monster_bonus.speed}`,
        M009: `Garuda's Majestic Wings recalculated its Speed bonus to ${monster_bonus.speed}`,
        M012: `Sylph's Field Power Bonus recalculated to +${monster_bonus.power} Power and +${monster_bonus.resolve} Resolve`
      };
      const monster_message = monster_messages[player.selected_monster?.id];
      if (monster_message) {
        log_action(game, player, 'MONSTER_ABILITY', {}, {
          ability: monster_message,
          message: `Player ${player.name}'s ${monster_message}.`,
          previous_bonus,
          monster_bonus
        });
      }
    }

    for (const stat of Object.keys(next_bonus)) {
      player.stats.current[stat] += next_bonus[stat] - previous_bonus[stat];
    }
    player.stats.dynamic_bonus = next_bonus;
  }

  if (game.current_phase === 'BATTLE') {
    const current_water_alignment_count = count_alignment(game, ['WATER'], true);
    game.battle_water_alignment_count = current_water_alignment_count;
  }
}

function clear_dynamic_monster_bonuses(game) {
  for (const player_id of ['p1', 'p2']) {
    const player = game.players[player_id];
    const cleared_bonus = { ...player.stats.dynamic_bonus };
    for (const stat of Object.keys(player.stats.dynamic_bonus)) {
      player.stats.current[stat] -= player.stats.dynamic_bonus[stat];
      player.stats.dynamic_bonus[stat] = 0;
    }
    if (Object.values(cleared_bonus).some(value => value !== 0)) {
      log_action(game, player, 'MONSTER_ABILITY', {}, {
        ability: 'DYNAMIC BONUS CLEAR',
        message: `Player ${player.name}'s static Monster bonuses were cleared at Battle end (${Object.entries(cleared_bonus)
          .filter(([, value]) => value !== 0)
          .map(([stat, value]) => `${stat}: ${value}`)
          .join(', ')}).`
      });
    }
  }
  game.battle_water_alignment_count = null;
  game.pending_ayuyu_player_ids = [];
}

module.exports = {
  calculate_mara_speed_bonus,
  recalculate_dynamic_monster_bonuses,
  clear_dynamic_monster_bonuses
};

