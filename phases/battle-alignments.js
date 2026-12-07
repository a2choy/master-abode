const GAME_RULES = require('../constants');
const { get_world_turtle_alignment_count } = require('./monster-effects');
const { log_action } = require('../log-and-replay');
const { record_alignment_created } = require('./monster-effects');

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

function create_battle_alignment_handlers(dependencies) {
  const {
    failure, recalculate_dynamic_monster_bonuses, abode_discard,
    advance_card_effects, discard_tech, shuffle_array, spend_faith
  } = dependencies;

  function clear_abode_geomancies(game, abode_index) {
    const abode = game.center_abode_slots[abode_index];
    if (!abode) return failure('INVALID_ABODE_SLOT', 'Select an occupied Abode.');
    while (abode.geomancy_on_top !== null) {
      const discarded = discard_tech(game, { zone: 'GEOMANCY', index: abode_index });
      if (!discarded.success) return discarded;
    }
    return { success: true, state_changed: true };
  }

  function get_uncovered_abodes(game) {
    return game.center_abode_slots.flatMap((abode, index) => (
      abode && abode.geomancy_on_top === null && abode.covered_geomancies.length === 0 ? [index] : []
    ));
  }

  function get_terraform_target_indices(game, effect) {
    if (effect.target === 'UNCOVERED_ABODE') {
      if (effect.alignment === 'CHOOSE' && game.abode_deck.length === 0) return [];
      return get_uncovered_abodes(game).filter(index => (
        game.abode_deck.includes(effect.alignment)
          || (effect.skip_replacement_if_matching
            && game.center_abode_slots[index].base_alignment === effect.alignment)
          || effect.alignment === 'CHOOSE'
      ));
    }
    if (effect.target === 'ANY_ABODE') {
      return game.center_abode_slots.flatMap((abode, index) => (
        abode && (abode.base_alignment === effect.alignment
          || game.abode_deck.includes(effect.alignment))
          ? [index] : []
      ));
    }
    throw new Error(`Unsupported Terraform target: ${effect.target}`);
  }

  function get_alignment_targets(game, alignment) {
    return game.center_abode_slots.flatMap((abode, index) => {
      if (!abode) return [];
      if (abode.geomancy_on_top !== null) {
        return abode.geomancy_on_top.params.alignment === alignment ? [{ zone: 'GEOMANCY', index }] : [];
      }
      return abode.base_alignment === alignment ? [{ zone: 'ABODE', index }] : [];
    });
  }

  function get_matching_alignment_targets(game, alignments) {
    return alignments.flatMap(alignment => get_alignment_targets(game, alignment));
  }

  function shuffle_alignment(game, alignment, target) {
    const valid_target = get_alignment_targets(game, alignment).some(candidate => (
      candidate.zone === target.zone && candidate.index === target.index
    ));
    if (!valid_target) return failure('INVALID_ALIGNMENT_TARGET', 'Select a matching exposed Alignment.');
    return target.zone === 'ABODE'
      ? abode_discard(game, target.index)
      : discard_tech(game, target);
  }

  function finish_terraform_effect(game, context, effect, alignment) {
    const player = game.players[context.player_id];
    if (effect.cost?.faith && player.stats.current.faith < effect.cost.faith) {
      throw new Error('Terraform cost became unaffordable.');
    }
    const abode = game.center_abode_slots[effect.abode_index];
    if (effect.clear_geomancies) {
      context.values.returned_geomancies = abode.covered_geomancies.length
        + Number(abode.geomancy_on_top !== null);
      const cleared = clear_abode_geomancies(game, effect.abode_index);
      if (!cleared.success) throw new Error(cleared.message);
    }
    if (effect.skip_replacement_if_matching && abode.base_alignment === alignment) {
      record_alignment_created(game, alignment);
      recalculate_dynamic_monster_bonuses(game);
    } else {
      const result = terraform_abode(game, effect.abode_index, alignment);
      if (!result.success) throw new Error(result.message);
    }
    if (effect.cost?.faith && !spend_faith(player, effect.cost.faith, game)) {
      throw new Error('Terraform cost became unaffordable.');
    }
    context.result.effects.push({ type: 'TERRAFORM', index: effect.abode_index, alignment });
    return advance_card_effects(game, context);
  }

  function terraform_abode(game, abode_index, alignment) {
    if (!Number.isInteger(abode_index) || abode_index < 0 || abode_index >= game.center_abode_slots.length) {
      return failure('INVALID_ABODE_SLOT', 'Select a valid Abode.');
    }
    const abode = game.center_abode_slots[abode_index];
    if (!abode) return failure('INVALID_ABODE_SLOT', 'Select an occupied Abode.');
    if (abode.geomancy_on_top !== null || abode.covered_geomancies.length !== 0) {
      return failure('ABODE_COVERED', 'A covered Abode cannot be terraformed.');
    }
    if (!GAME_RULES.ALIGNMENTS.includes(alignment)) {
      return failure('INVALID_ALIGNMENT', 'Select a valid Alignment.');
    }
    const replacement_index = game.abode_deck.indexOf(alignment);
    if (replacement_index === -1) {
      return failure('ALIGNMENT_UNAVAILABLE', 'The selected Alignment is not in the Abode deck.');
    }
    game.abode_deck.splice(replacement_index, 1);
    game.abode_deck = shuffle_array([...game.abode_deck, abode.base_alignment]);
    abode.base_alignment = alignment;
    record_alignment_created(game, alignment);
    recalculate_dynamic_monster_bonuses(game);
    return { success: true, state_changed: true };
  }

  return {
    clear_abode_geomancies,
    get_uncovered_abodes,
    get_terraform_target_indices,
    get_alignment_targets,
    get_matching_alignment_targets,
    shuffle_alignment,
    finish_terraform_effect,
    terraform_abode
  };
}

module.exports = {
  get_active_abode_alignment,
  get_field_alignments,
  count_alignment,
  count_unique_alignment,
  count_abode_alignment,
  create_battle_alignment_handlers
};
