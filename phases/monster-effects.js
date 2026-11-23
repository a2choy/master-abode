const GAME_RULES = require('../constants');

function apply_banyan_battle_heal(player, total_heal) {
  if (player.selected_monster?.id !== 'M002') return false;
  player.stats.current.vitality += Math.max(0, total_heal);
  return true;
}

function sync_wisp_life_and_mana(player, changed_stat, game = null) {
  if (game?.current_phase !== 'BATTLE' || player.selected_monster?.id !== 'M018') return;
  if (changed_stat === 'mana') player.stats.current.vitality = player.stats.current.mana;
  if (changed_stat === 'vitality') player.stats.current.mana = player.stats.current.vitality;
}

function resolve_wisp_battle_start_effect(game) {
  for (const player of Object.values(game.players)) {
    if (player.selected_monster?.id === 'M018') {
      player.stats.current.vitality = player.stats.current.mana;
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
  next_bonus.speed += count_alignment(game, ['STAR', 'MOON', 'SUN']);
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

function apply_celestial_maiden_attack_damage(target, damage) {
  return target.selected_monster?.id === 'M021' && damage > 0 ? 1 : damage;
}

function apply_celestial_maiden_turn_start(game, battle_heal) {
  if (!Object.values(game.players).some(player => player.selected_monster?.id === 'M021')) return;
  battle_heal(game.players.p1, 1);
  battle_heal(game.players.p2, 1);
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

function apply_sleyeme_alignment(player, alignment, game, transmute_alignment) {
  if (player.selected_monster?.id !== 'M001') return false;
  transmute_alignment(player, alignment, game);
  return true;
}

function apply_deva_terraform(game, player, abode_index, alignment, terraform_abode, spend_faith) {
  if (player.selected_monster?.id !== 'M005') return false;
  const result = terraform_abode(game, abode_index, alignment);
  if (!result.success) return result;
  if (!spend_faith(player, 2, game)) throw new Error('Deva could not pay 2 Faith.');
  return result;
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

function apply_horangi_attack_discard(game, player, target, continuation, discard_with_triggers) {
  if (player.selected_monster?.id !== 'M007') return false;
  discard_with_triggers(game, target, player.player_id, continuation);
  return true;
}

function apply_sea_creature_terraform(game, player, abode_index, clear_geomancies, terraform_abode) {
  if (player.selected_monster?.id !== 'M016') return false;
  const result = clear_geomancies(game, abode_index);
  if (!result.success) return result;
  if (game.center_abode_slots[abode_index].base_alignment === 'WATER') {
    return { success: true, state_changed: true };
  }
  return terraform_abode(game, abode_index, 'WATER');
}

function apply_salamander_spell_damage_trigger(
  game, player, damage_type, damage, continuation, request_monster_stat_choices
) {
  if (player.selected_monster?.id !== 'M013' || damage_type !== 'SPELL' || damage <= 0) return false;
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
  apply_celestial_maiden_attack_damage,
  apply_celestial_maiden_turn_start,
  reset_mahoraga_spell_counter,
  consume_mahoraga_spell_counter,
  apply_sleyeme_alignment,
  apply_deva_terraform,
  consume_djinn_wish,
  consume_moai_activation,
  apply_mimic_battle_start,
  apply_horangi_attack_discard,
  apply_sea_creature_terraform,
  apply_salamander_spell_damage_trigger
};