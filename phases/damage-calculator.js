const GAME_RULES = require('../constants');
const { GAME_PHASES } = require('../game-state');
const { discard_tech } = require('../decks');
const { log_action } = require('../log-and-replay');
const { consume_bonus_details, decrease_vitality, spend_mana } = require('../player-statistics');
const { apply_celestial_maiden_attack_damage } = require('./monster-effects');

function calculate_damage_bonuses(game, source, target, key, amount, damage_bonuses) {
  const outgoing = { [key]: source.bonuses[key].filter(bonus => bonus.direction !== 'INCOMING') };
  const { bonus_amount, bonus_sources } = consume_bonus_details(source, key, outgoing);
  damage_bonuses.push(...bonus_sources);
  let damage = Math.max(0, amount + bonus_amount);
  if ((GAME_RULES.BATTLE_FIRST_TURN_DAMAGE_IMMUNITY && game.current_battle_turn_number === 1)
      || target.flags.damage_blocked_turn === game.current_battle_turn_number) {
    damage = 0;
  }
  const incoming = { [key]: target.bonuses[key].filter(bonus => (
    bonus.direction === 'INCOMING' && damage >= bonus.minimum_damage
  )) };
  const reduction = consume_bonus_details(target, key, incoming);
  damage_bonuses.push(...reduction.bonus_sources);
  damage = Math.max(0, damage + reduction.bonus_amount);
  const armor_reduction = reduction.bonus_sources.find(source => source.id === 'M010');
  if (armor_reduction) {
    log_action(game, target, 'MONSTER_ABILITY', {}, {
      ability: 'ARMOR',
      message: `Player ${target.name}'s Armor reduced an incoming ${key === 'attack_damage' ? 'Attack' : 'Spell'} damage event by ${Math.abs(armor_reduction.amount)}.`
    });
  }
  if (key === 'attack_damage') {
    const damage_before_cap = damage;
    damage = apply_celestial_maiden_attack_damage(target, damage);
    if (target.selected_monster?.id === 'M021' && damage_before_cap > 1) {
      log_action(game, target, 'MONSTER_ABILITY', {}, {
        ability: 'INFINITE MERCY',
        message: `Player ${target.name}'s Celestial Maiden reduced Attack damage from ${damage_before_cap} to 1.`
      });
    }
  }
  for (const player of new Set([source, target])) {
    player.bonuses[key] = player.bonuses[key].filter(bonus => (
      bonus.remaining_uses === null || bonus.remaining_uses > 0
    ));
  }
  return damage;
}

function apply_calculated_damage(game, target, damage) {
  if (damage > 0) target.flags.damage_taken_turn = game.current_battle_turn_number;
  return apply_labyrinth_illusion_damage(game, target, damage);
}

function apply_damage_bonuses(game, source, target, key, amount, damage_bonuses) {
  const damage = calculate_damage_bonuses(
    game, source, target, key, amount, damage_bonuses
  );
  return apply_calculated_damage(game, target, damage);
}

function apply_labyrinth_illusion_damage(game, target, damage) {
  if (target.selected_monster?.id === 'M018' || damage <= 0) {
    decrease_vitality(target, damage, game);
    return damage;
  }
  const treasures = target.treasures.filter(card => card.id === 'T040');
  if (treasures.length === 0) {
    decrease_vitality(target, damage, game);
    return damage;
  }
  let remaining_damage = damage;
  let discarded_count = 0;
  const mana_before = target.stats.current.mana;
  let mana_absorbed = 0;
  for (const treasure of treasures) {
    if (remaining_damage <= 0) break;
    const absorbed = Math.min(target.stats.current.mana, remaining_damage);
    if (absorbed > 0) {
      spend_mana(target, absorbed, game);
      mana_absorbed += absorbed;
      remaining_damage -= absorbed;
    }
    if (target.stats.current.mana === 0) {
      const field_index = target.field_card_slots.findIndex(card => (
        card?.instance_id === treasure.instance_id
      ));
      if (field_index < 0) {
        throw new Error('Active Labyrinth Illusion is missing from its Field slot.');
      }
      const discarded = discard_tech(game, {
        zone: 'FIELD', player_id: target.player_id, index: field_index
      });
      if (!discarded.success) throw new Error(discarded.message);
      discarded_count += 1;
    }
  }
  decrease_vitality(target, remaining_damage, game);
  log_action(game, target, 'LABYRINTH_ILLUSION_DAMAGE', {}, {
    card_id: 'T040',
    absorbed: mana_absorbed,
    mana_before,
    mana_after: target.stats.current.mana,
    vitality_damage: remaining_damage,
    discarded_count
  });
  return damage;
}

function deal_attack_damage(game, attacker, defender, amount, damage_bonuses = []) {
  return apply_damage_bonuses(
    game, attacker, defender, 'attack_damage', amount, damage_bonuses
  );
}

function deal_spell_damage(game, caster, target, amount, damage_bonuses = []) {
  return apply_damage_bonuses(
    game, caster, target, 'spell_damage', amount, damage_bonuses
  );
}

function expire_battle_damage_bonuses(game) {
  for (const player of Object.values(game.players)) {
    for (const key of ['attack_damage', 'spell_damage']) {
      player.bonuses[key] = player.bonuses[key].filter(bonus => bonus.scope !== 'BATTLE');
    }
  }
}

function calculate_resolved_damage(game, kind, source_id, target_id, details) {
  const source = game.players[source_id];
  const target = game.players[target_id];
  if (kind === 'VITALITY_LOSS') {
    return details.amount;
  } else if (kind === 'ATTACK') {
    return calculate_damage_bonuses(
      game, source, target, 'attack_damage', details.amount, details.damage_bonuses
    );
  } else if (kind === 'SPELL') {
    return calculate_damage_bonuses(
      game, source, target, 'spell_damage', details.amount, details.damage_bonuses
    );
  }
  throw new Error(`Unknown damage kind: ${kind}`);
}

function create_damage_handlers(dependencies) {
  const {
    open_response_window, begin_counter_response_window, request_ichor,
    apply_attack_effects, apply_salamander_spell_damage_trigger,
    apply_mushroomin_damage_trigger, request_monster_stat_choices,
    check_battle_end, finalize_battle_turn, resolve_spiral_storms,
    resolve_counter_damage_followup, resume_spell_after_mahoraga,
    finish_laddy_discard_cancel, resume_card_damage, finish_attack_play,
    finish_card_play, resume_mushroomin_damage
  } = dependencies;

  function finish_resumed_damage(game, continuation, target_id, damage, details) {
    const overloaded_player = game.players[target_id];
    if (overloaded_player.flags.automobile_overload_turn === game.current_battle_turn_number
        && game.pending_interaction === null) {
      overloaded_player.flags.automobile_overload_turn = null;
      return finalize_battle_turn(game, target_id);
    }
    if (continuation.mushroomin_resume) {
      return resume_mushroomin_damage(
        game,
        continuation.mushroomin_resume,
        continuation
      );
    }
    if (continuation.counter_followups?.length) {
      return resolve_counter_damage_followup(
        game,
        continuation,
        target_id,
        damage,
        details
      );
    }
    if (continuation.end_turn_continuation) {
      const end_turn = continuation.end_turn_continuation;
      log_action(game, game.players[end_turn.source_id], 'SPIRAL_STORM_DAMAGE', {}, {
        target_id,
        damage,
        card_instance_id: end_turn.card_instance_id,
        damage_bonuses: details.damage_bonuses
      });
      check_battle_end(game);
      if (game.current_phase !== GAME_PHASES.BATTLE) {
        return { success: true, state_changed: true, battle_ended: true };
      }
      return resolve_spiral_storms(
        game,
        end_turn.ending_player_id,
        end_turn.storms,
        end_turn.next_index
      );
    }
    if (continuation.mahoraga_spell) {
      return resume_spell_after_mahoraga(game, continuation.mahoraga_spell);
    }
    if (continuation.laddy_discard_cancel) {
      return finish_laddy_discard_cancel(game, continuation.laddy_discard_cancel);
    }
    if (continuation.card_effect) {
      return resume_card_damage(game, continuation.card_effect, target_id, damage, details.damage_bonuses);
    }
    if (continuation.played_attack) {
      const { player_id, zone_index, attack_result } = continuation.played_attack;
      finish_attack_play(game, player_id, zone_index, {
        ...attack_result,
        damage,
        damage_target_vitality: {
          target_id,
          before: attack_result.damage_target_vitality?.before
            ?? game.players[target_id].stats.current.vitality + damage,
          after: game.players[target_id].stats.current.vitality
        },
        effect_changes: details.effect_changes,
        damage_bonuses: details.damage_bonuses
      });
      check_battle_end(game);
    }
    if (continuation.played_effect) {
      const { player_id, zone_index, effect_result } = continuation.played_effect;
      finish_card_play(game, player_id, zone_index, 'PLAY_EFFECT', {
        ...effect_result,
        damage,
        target_id,
        damage_bonuses: details.damage_bonuses
      });
      check_battle_end(game);
    }
    return { success: true, state_changed: true, damage };
  }

  function finish_prevented_damage(game, continuation) {
    if (continuation.end_turn_continuation || continuation.counter_followups?.length) {
      return finish_resumed_damage(
        game,
        continuation,
        continuation.target_id,
        0,
        continuation.details
      );
    }
    if (continuation.kind === 'ATTACK' && !continuation.attack_after_damage_resolved) {
      const resume = {
        type: 'DAMAGE',
        kind: 'ATTACK',
        source_id: continuation.source_id,
        target_id: continuation.target_id,
        details: continuation.details,
        damage: 0,
        next_effect: 0,
        monster_effect_resolved: true
      };
      const damage = continue_resolved_damage(game, resume);
      if (damage?.pending) {
        game.pending_interaction.continuation.prevented_damage_continuation = continuation;
        return damage;
      }
    }
    if (continuation.played_attack) {
      const { player_id: attacker_id, zone_index, attack_result } = continuation.played_attack;
      finish_attack_play(game, attacker_id, zone_index, {
        ...attack_result,
        damage: 0,
        damage_target_vitality: {
          target_id: continuation.target_id,
          before: game.players[continuation.target_id].stats.current.vitality,
          after: game.players[continuation.target_id].stats.current.vitality
        },
        effect_changes: continuation.details.effect_changes
      });
    }
    if (continuation.played_effect) {
      const { player_id: source_id, zone_index, effect_result } = continuation.played_effect;
      finish_card_play(game, source_id, zone_index, 'PLAY_EFFECT', { ...effect_result, damage: 0 });
    }
    if (continuation.mahoraga_spell) {
      return resume_spell_after_mahoraga(game, continuation.mahoraga_spell);
    }
    if (continuation.card_effect) {
      return resume_card_damage(game, continuation.card_effect, continuation.target_id, 0);
    }
    check_battle_end(game);
    return { success: true, state_changed: true, damage: 0 };
  }

  function resolve_damage(
    game,
    kind,
    source_id,
    target_id,
    details,
    source_card = null,
    eligible_responses = []
  ) {
    if (game.current_phase !== GAME_PHASES.BATTLE) {
      throw new Error('Damage resolution requires the Battle phase.');
    }
    if (!['p1', 'p2'].includes(source_id) || !['p1', 'p2'].includes(target_id)) {
      throw new Error('Damage requires valid source and target players.');
    }
    if (!['VITALITY_LOSS', 'ATTACK', 'SPELL'].includes(kind)) {
      throw new Error(`Unknown damage kind: ${kind}`);
    }
    if (!Object.hasOwn(details, 'damage_bonuses')) details.damage_bonuses = [];
    if (!Object.hasOwn(details, 'after_damage')) details.after_damage = [];
    if (!Object.hasOwn(details, 'effect_changes')) details.effect_changes = [];
    if (kind !== 'VITALITY_LOSS' && (!source_card || typeof source_card.id !== 'string')) {
      throw new Error(`${kind} damage requires a source card.`);
    }
    if (kind !== 'VITALITY_LOSS') {
      const response = open_response_window(game, target_id, eligible_responses, {
        type: 'APPLY_DAMAGE', kind, source_id, target_id, details, source_card
      });
      if (response.pending) return response;
    }
    return begin_damage_resolution(
      game,
      kind,
      source_id,
      target_id,
      details,
      source_card
    );
  }

  function begin_damage_resolution(
    game,
    kind,
    source_id,
    target_id,
    details,
    source_card = null
  ) {
    const calculated_damage = calculate_resolved_damage(
      game, kind, source_id, target_id, details
    );
    if (kind !== 'VITALITY_LOSS' && calculated_damage > 0) {
      if (begin_counter_response_window(game, source_id, 'DAMAGE', {
        type: 'RESUME_DAMAGE',
        kind,
        source_id,
        target_id,
        details,
        source_card,
        calculated_damage,
        card_id: source_card.id
      })) {
        return { pending: true };
      }
    }
    return apply_resolved_damage(
      game, kind, source_id, target_id, details, calculated_damage
    );
  }

  function apply_resolved_damage(
    game, kind, source_id, target_id, details, calculated_damage = null
  ) {
    const target = game.players[target_id];
    const vitality_before = target.stats.current.vitality;
    const damage = calculated_damage === null
      ? calculate_resolved_damage(game, kind, source_id, target_id, details)
      : calculated_damage;
    if (kind === 'VITALITY_LOSS') {
      decrease_vitality(target, damage, game);
    } else {
      apply_calculated_damage(game, target, damage);
    }
    const resume = { type: 'DAMAGE', kind, source_id, target_id, details, damage, next_effect: 0 };
    if (vitality_before > 0 && request_ichor(game, target_id, resume)) return { pending: true };
    return continue_resolved_damage(game, resume);
  }

  function continue_resolved_damage(game, resume) {
    const { kind, source_id, details, damage } = resume;
    if (!resume.monster_effect_resolved) {
      resume.monster_effect_resolved = true;
      const target = game.players[resume.target_id];
      if (kind !== 'VITALITY_LOSS' && apply_salamander_spell_damage_trigger(
        game,
        target,
        kind,
        damage,
        { type: 'DAMAGE_RESUME', resume },
        request_monster_stat_choices
      )) return { pending: true };
      if (kind !== 'VITALITY_LOSS'
          && apply_mushroomin_damage_trigger(game, resume)) return { pending: true };
    }
    if (kind === 'ATTACK') {
      while (resume.next_effect < details.after_damage.length) {
        const effect = details.after_damage[resume.next_effect];
        resume.next_effect += 1;
        const player_id = effect.target === 'attacker' ? source_id : details.defender_id;
        const vitality_before = game.players[player_id].stats.current.vitality;
        if (effect.type === 'VITALITY_LOSS') {
          const vitality_loss = resolve_damage(
            game,
            'VITALITY_LOSS',
            player_id,
            player_id,
            {
              amount: effect.amount,
              defer_battle_end: true,
              damage_bonuses: []
            }
          );
          details.effect_changes.push({
            type: effect.type,
            player_id,
            timing: 'after_damage',
            stat: 'vitality',
            before: vitality_before,
            after: game.players[player_id].stats.current.vitality,
            amount: game.players[player_id].stats.current.vitality - vitality_before
          });
          if (vitality_loss?.pending) {
            game.pending_interaction.continuation.parent_attack_resume = resume;
            return vitality_loss;
          }
          continue;
        }
        apply_attack_effects(game, source_id, details.defender_id, [effect], damage, details.effect_changes, 'after_damage');
        if (vitality_before > 0 && request_ichor(game, player_id, resume)) return { pending: true };
      }
    }
    if (!details.defer_battle_end) check_battle_end(game);
    return damage;
  }

  return {
    finish_resumed_damage,
    finish_prevented_damage,
    resolve_damage,
    begin_damage_resolution,
    apply_resolved_damage,
    continue_resolved_damage
  };
}

module.exports = {
  calculate_damage_bonuses,
  apply_calculated_damage,
  apply_damage_bonuses,
  apply_labyrinth_illusion_damage,
  deal_attack_damage,
  deal_spell_damage,
  expire_battle_damage_bonuses,
  calculate_resolved_damage,
  create_damage_handlers
};
