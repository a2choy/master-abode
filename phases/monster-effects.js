const GAME_RULES = require('../constants');
const { log_action } = require('../log-and-replay');

function apply_banyan_battle_heal(player, total_heal, game = null) {
  if (player.selected_monster?.id !== 'M002') return false;
  const vitality_before = player.stats.current.vitality;
  player.stats.current.vitality += Math.max(0, total_heal);
  if (game) {
    log_action(game, player, 'MONSTER_ABILITY', {}, {
      ability: 'TAOTAOMO\'NA',
      message: `Player ${player.name}'s Banyan activated Taotaomo'na: Vitality ${vitality_before} -> ${player.stats.current.vitality}.`
    });
  }
  return true;
}

function sync_wisp_life_and_mana(player, changed_stat, game = null) {
  if (game?.current_phase !== 'BATTLE' || player.selected_monster?.id !== 'M018') return;
  const before = {
    mana: player.stats.current.mana,
    vitality: player.stats.current.vitality
  };
  if (changed_stat === 'mana') player.stats.current.vitality = player.stats.current.mana;
  if (changed_stat === 'vitality') player.stats.current.mana = player.stats.current.vitality;
  if (before.mana !== player.stats.current.mana
      || before.vitality !== player.stats.current.vitality) {
    log_action(game, player, 'MONSTER_ABILITY', {}, {
      ability: 'MANA AS LIFE',
      message: `Player ${player.name}'s Wisp activated Mana as Life: Mana ${before.mana} -> ${player.stats.current.mana}, Vitality ${before.vitality} -> ${player.stats.current.vitality}.`
    });
  }
}

function resolve_wisp_battle_start_effect(game) {
  for (const player of Object.values(game.players)) {
    if (player.selected_monster?.id === 'M018') {
      const mana_before = player.stats.current.mana;
      player.stats.current.mana = player.stats.battle_base.vitality;
      log_action(game, player, 'MONSTER_ABILITY', {}, {
        ability: 'MANA AS LIFE',
        message: `Player ${player.name}'s Wisp activated Mana as Life at Battle Start: Mana ${mana_before} -> ${player.stats.current.mana}.`
      });
    }
  }
}

function reset_mushroomin_turn_counter(player) {
  if (player.selected_monster?.id === 'M017') {
    player.ability_counters.mushroomin_toxic_spores_uses = 1;
  }
}

function consume_mushroomin_turn_counter(player) {
  if (player.selected_monster?.id !== 'M017'
      || (player.ability_counters.mushroomin_toxic_spores_uses || 0) < 1) return false;
  player.ability_counters.mushroomin_toxic_spores_uses -= 1;
  return true;
}

function reset_laddy_turn_counter(player) {
  if (player.selected_monster?.id === 'M019') {
    player.ability_counters.laddy_monolith_guard_uses = 1;
  }
}

function apply_mara_dynamic_bonus(game, player, next_bonus) {
  if (player.selected_monster?.id !== 'M003') return;
  const opponent_id = player.player_id === 'p1' ? 'p2' : 'p1';
  next_bonus.speed += Math.abs(
    player.stats.current.faith - game.players[opponent_id].stats.current.faith
  );
}

function apply_garuda_dynamic_bonus(game, player, next_bonus, count_alignment) {
  if (player.selected_monster?.id !== 'M009') return;
  next_bonus.speed += count_alignment(game, ['STAR', 'MOON', 'SUN'], true);
}

function apply_sylph_dynamic_bonus(game, player, next_bonus, count_abode_alignment) {
  if (player.selected_monster?.id !== 'M012') return;
  const amount = count_abode_alignment(game, player.selected_monster.alignment);
  next_bonus.power += amount;
  next_bonus.resolve += amount;
}

function record_alignment_created(game, alignment) {
  if (game.current_phase !== 'BATTLE' || alignment !== 'WATER') return;
  for (const player of Object.values(game.players)) {
    apply_ayuyu_alignment_created(game, player);
  }
}

function apply_ayuyu_alignment_created(game, player) {
  if (player.selected_monster?.id !== 'M006'
      || player.ability_counters.ayuyu_last_trigger_turn
        === game.current_battle_turn_number) return;
  player.ability_counters.ayuyu_last_trigger_turn = game.current_battle_turn_number;
  game.pending_ayuyu_player_ids.push(player.player_id);
  log_action(game, player, 'MONSTER_ABILITY', {}, {
    ability: 'GO FISH',
    message: `Player ${player.name}'s Ayuyu activated Go Fish and will gain one stat increase.`
  });
}

function get_world_turtle_alignment_count(monster) {
  return monster.id === 'M011' ? 3 : 1;
}

function apply_armor_battle_effect(player) {
  if (player.selected_monster?.id !== 'M010') return;
  for (const key of ['attack_damage', 'spell_damage']) {
    player.bonuses[key].push({
      id: 'M010', amount: -1, remaining_uses: null, direction: 'INCOMING',
      minimum_damage: 2, scope: 'BATTLE'
    });
  }
}

function apply_armor_battle_start(game, player) {
  apply_armor_battle_effect(player);
  if (player.selected_monster?.id !== 'M010') return;
  log_action(game, player, 'MONSTER_ABILITY', {}, {
    ability: 'ARMOR',
    message: `Player ${player.name}'s Armor activated: damage events of 2 or more are reduced by 1.`
  });
}

function activate_pending_ayuyu_choice(
  game,
  request_monster_stat_choices
) {
  if (game.pending_ayuyu_player_ids.length === 0
      || game.pending_interaction?.continuation?.type === 'MONSTER_STAT_CHOICE') {
    return;
  }
  if (game.pending_interaction !== null) {
    game.pending_interaction_stack.push(game.pending_interaction);
    game.pending_interaction = null;
  }
  const player_id = game.pending_ayuyu_player_ids.shift();
  request_monster_stat_choices(game, player_id, 2, null);
}

function apply_celestial_maiden_attack_damage(target, damage) {
  return target.selected_monster?.id === 'M021' && damage > 0 ? 1 : damage;
}

function apply_celestial_maiden_turn_start(game, battle_heal) {
  if (!Object.values(game.players).some(player => player.selected_monster?.id === 'M021')) return;
  for (const player of Object.values(game.players)) {
    const healing = battle_heal(player, 1, game);
    log_action(game, player, 'MONSTER_ABILITY', {}, {
      ability: 'INFINITE MERCY',
      message: `Celestial Maiden's Infinite Mercy activated for Player ${player.name} and healed ${healing.total_healed} Vitality.`
    });
  }
}

function reset_mahoraga_spell_counter(player) {
  if (player.selected_monster?.id === 'M004') {
    player.ability_counters.mahoraga_spell_counter = 1;
  }
}

function consume_mahoraga_spell_counter(player) {
  if (player.selected_monster?.id !== 'M004'
      || player.ability_counters.mahoraga_spell_counter < 1) return false;
  player.ability_counters.mahoraga_spell_counter -= 1;
  return true;
}

function apply_mahoraga_spell_ruler(
  game,
  player,
  card,
  resolve_damage
) {
  if (card.sub_type !== 'SPELL' || !consume_mahoraga_spell_counter(player)) {
    return null;
  }
  log_action(game, player, 'MONSTER_ABILITY', {}, {
    ability: 'SPELL RULER',
    message: `Player ${player.name}'s Mahoraga activated Spell Ruler for ${card.name}.`
  });
  const opponent_id = player.player_id === 'p1' ? 'p2' : 'p1';
  return resolve_damage(game, 'SPELL', player.player_id, opponent_id, {
    amount: 1,
    defer_battle_end: true,
    damage_bonuses: []
  }, player.selected_monster);
}

function apply_sleyeme_alignment(player, alignment, game, transmute_alignment) {
  if (player.selected_monster?.id !== 'M001') return false;
  transmute_alignment(player, alignment, game);
  return true;
}

function consume_djinn_wish(player) {
  if (player.selected_monster?.id !== 'M008') return false;
  player.ability_counters.djinn_wishes_used = (player.ability_counters.djinn_wishes_used || 0) + 1;
  player.ability_counters.djinn_last_used_own_turn = player.ability_counters.own_turn_number || 1;
  return true;
}

function consume_moai_activation(player) {
  if (player.selected_monster?.id !== 'M014') return false;
  player.ability_counters.moai_activations = (player.ability_counters.moai_activations || 0) + 1;
  player.ability_counters.moai_last_used_own_turn = player.ability_counters.own_turn_number || 1;
  return true;
}

function apply_mimic_battle_start(game, player, card_index, field_index, search_card_into_field) {
  if (player.selected_monster?.id !== 'M015') return false;
  search_card_into_field(game, player.player_id, player.monster_heart_cards, card_index, field_index);
  return true;
}

function apply_horangi_attack_discard(game, player, target, continuation, resolve_discard) {
  if (player.selected_monster?.id !== 'M007') return false;
  return resolve_discard(game, target, player.player_id, {
    cause: 'EFFECT',
    continuation
  });
}

function apply_salamander_spell_damage_trigger(
  game, player, damage_type, damage, continuation, request_monster_stat_choices
) {
  if (player.selected_monster?.id !== 'M013' || damage_type !== 'SPELL' || damage <= 0) return false;
  log_action(game, player, 'MONSTER_ABILITY', {}, {
    ability: 'FEASTS-ON-FLAMES',
    message: `Player ${player.name}'s Salamander activated Feasts-on-Flames after taking Spell damage.`
  });
  request_monster_stat_choices(
    game,
    player.player_id,
    GAME_RULES.SALAMANDER_LEVEL_UPS_PER_SPELL_DAMAGE,
    continuation
  );
  return true;
}

module.exports = {
  apply_banyan_battle_heal,
  sync_wisp_life_and_mana,
  resolve_wisp_battle_start_effect,
  reset_mushroomin_turn_counter,
  consume_mushroomin_turn_counter,
  reset_laddy_turn_counter,
  apply_mara_dynamic_bonus,
  apply_garuda_dynamic_bonus,
  apply_sylph_dynamic_bonus,
  record_alignment_created,
  apply_ayuyu_alignment_created,
  get_world_turtle_alignment_count,
  apply_armor_battle_effect,
  apply_armor_battle_start,
  activate_pending_ayuyu_choice,
  apply_celestial_maiden_attack_damage,
  apply_celestial_maiden_turn_start,
  reset_mahoraga_spell_counter,
  consume_mahoraga_spell_counter,
  apply_mahoraga_spell_ruler,
  apply_sleyeme_alignment,
  consume_djinn_wish,
  consume_moai_activation,
  apply_mimic_battle_start,
  apply_horangi_attack_discard,
  apply_salamander_spell_damage_trigger
};