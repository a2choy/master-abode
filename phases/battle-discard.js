const { validate_tech_discard, discard_tech } = require('../decks');
const { log_action } = require('../log-and-replay');

function create_discard_handlers(dependencies) {
  const {
    failure, validate_card_effects, request_choice, advance_card_effects,
    request_moai_reliquary_choice, resume_attack_declaration, request_card_step
  } = dependencies;

  function get_discard_targets(game) {
    const targets = [];
    for (const player_id of ['p1', 'p2']) {
      game.players[player_id].field_card_slots.forEach((card, index) => {
        if (card !== null) targets.push({ zone: 'FIELD', player_id, index });
      });
    }
    game.center_abode_slots.forEach((abode, index) => {
      if (abode && abode.geomancy_on_top !== null) targets.push({ zone: 'GEOMANCY', index });
    });
    return targets;
  }

  function get_effect_discard_targets(game, player_id, source, effect) {
    const source_player_id = source.player_id || player_id;
    const targets = get_discard_targets(game).filter(target => (
      !effect.exclude_source || source.from_hand || target.zone !== 'FIELD'
        || target.player_id !== source_player_id || target.index !== source.zone_index
    ));
    if (!effect.exclude_source && source.from_hand) {
      targets.push({ zone: 'HAND', player_id, index: source.card_index });
    }
    return targets;
  }

  function validate_available_discard(game, player_id, source, effect) {
    const targets = get_effect_discard_targets(game, player_id, source, effect);
    if (targets.length < effect.count) return failure('NO_DISCARD_TARGET', 'There are not enough cards to discard.');
    const validations = targets.map(target => validate_discard_triggers(game, target, player_id));
    if (validations.filter(validation => validation.success).length >= effect.count) return { success: true };
    return validations.find(validation => !validation.success);
  }

  function discard_choice_options(game, context, effect) {
    const source = {
      from_hand: false,
      player_id: context.source_player_id,
      zone_index: context.zone_index
    };
    const options = build_discard_choice_options(
      game,
      context.player_id,
      get_effect_discard_targets(game, context.player_id, source, effect)
    );
    if (effect.skippable) {
      options.push({ id: 'SKIP', label: 'Skip Discard' });
    }
    return options;
  }

  function build_discard_choice_options(game, player_id, targets) {
    return targets
      .filter(target => validate_discard_triggers(game, target, player_id).success)
      .map(target => {
        if (target.zone === 'GEOMANCY') {
          const card = game.center_abode_slots[target.index].geomancy_on_top;
          return {
            id: `GEOMANCY:${target.index}`,
            label: `${card.name} on Abode ${target.index + 1}`,
            target
          };
        }
        const card = game.players[target.player_id].field_card_slots[target.index];
        const label = card.is_face_down ? 'face-down card' : card.name;
        return {
          id: `FIELD:${target.player_id}:${target.index}`,
          label: `Player ${game.players[target.player_id].name} Field ${target.index + 1}: ${label}`,
          target
        };
      });
  }

  function validate_discard_triggers(game, source, caused_by_player_id) {
    if (!['p1', 'p2'].includes(caused_by_player_id)) {
      return failure('INVALID_PLAYER', 'Discard requires a valid causing player.');
    }
    const validation = validate_tech_discard(game, source);
    if (!validation.success) return validation;
    const card = validation.card;
    if (source.zone !== 'FIELD' || !Object.hasOwn(card, 'triggers')) {
      return { success: true, card, triggers: [] };
    }
    if (!Array.isArray(card.triggers)) return failure('INVALID_CARD', 'Card triggers must be an array.');
    for (const trigger of card.triggers) {
      if (!trigger || trigger.event !== 'DISCARDED_FROM_FIELD'
          || !['FACE_UP', 'ANY_POSITION'].includes(trigger.condition)
          || !['ANY', 'OPPONENT'].includes(trigger.caused_by)) {
        return failure('INVALID_CARD', 'Card has an invalid discard trigger.');
      }
    }
    const triggers = card.triggers.filter(trigger => (
      (trigger.condition === 'ANY_POSITION' || !card.is_face_down)
        && (trigger.caused_by === 'ANY' || caused_by_player_id !== source.player_id)
    ));
    for (const trigger of triggers) {
      const effect_validation = validate_card_effects(trigger.effects);
      if (!effect_validation.success) return effect_validation;
    }
    return { success: true, card, triggers };
  }

  function get_laddy_for_discard(game, source) {
    return Object.values(game.players).find(player => (
      player.selected_monster?.id === 'M019'
      && (player.ability_counters.laddy_monolith_guard_uses || 0) > 0
      && (source.zone === 'GEOMANCY'
        || (source.zone === 'FIELD' && source.player_id === player.player_id))
    ));
  }

  function validate_discard_request(request) {
    if (!request || !['EFFECT', 'VOLUNTARY', 'CLEANUP'].includes(request.cause)) {
      throw new Error('Discard resolution requires an explicit cause.');
    }
    return request;
  }

  function resolve_discard(game, source, caused_by_player_id, request) {
    const discard_request = validate_discard_request(request);
    const validation = validate_discard_triggers(game, source, caused_by_player_id);
    if (!validation.success) return validation;
    const laddy = discard_request.cause === 'EFFECT' && !discard_request.laddy_response_resolved
      ? get_laddy_for_discard(game, source)
      : null;
    if (laddy) {
      request_choice(game, laddy.player_id, [
        { id: 'CANCEL_DISCARD', label: 'Cancel Discard' },
        { id: 'PASS', label: 'Pass' }
      ], {
        type: 'MONSTER_ABILITY',
        step: 'LADDY_DISCARD_RESPONSE',
        discard_request: {
          ...discard_request,
          source,
          caused_by_player_id
        }
      });
      return { success: true, state_changed: true, pending: true };
    }
    return perform_discard(game, source, caused_by_player_id, discard_request);
  }

  function perform_discard(game, source, caused_by_player_id, discard_request) {
    const validation = validate_discard_triggers(game, source, caused_by_player_id);
    if (!validation.success) return validation;
    const { card, triggers } = validation;
    const discarded = discard_tech(game, source);
    if (!discarded.success) return discarded;
    if (triggers.length === 0) {
      return discard_request.continuation
        ? resume_discard_continuation(game, discard_request.continuation, true)
        : discarded;
    }
    const context = {
      player_id: source.player_id, caused_by_player_id, card_id: card.id, trigger: true,
      source_card: card,
      parent_context: discard_request.continuation,
      remaining_effects: JSON.parse(JSON.stringify(triggers.flatMap(trigger => trigger.effects))),
      values: {}, result: { effects: [], dice_rolls: [] }
    };
    return advance_card_effects(game, context);
  }

  function resume_discard_continuation(game, continuation, discarded = true) {
    if (!continuation) return { success: true, state_changed: true };
    if (continuation.type === 'MOAI_AFTER_DISCARD') {
      if (!discarded) return { success: true, state_changed: true };
      return request_moai_reliquary_choice(game, continuation.player_id);
    }
    if (continuation.type === 'ATTACK_DECLARATION') {
      log_action(
        game,
        game.players[continuation.player_id],
        'HORANGI_DISCARD',
        {},
        { skipped: false, cancelled: !discarded }
      );
      return resume_attack_declaration(game, continuation);
    }
    if (continuation.type === 'CARD_DISCARD') {
      const { context, effect, label, target, mode } = continuation;
      if (discarded) {
        if (target.zone === 'FIELD' && target.player_id === context.player_id
            && target.index === context.zone_index) {
          context.source_discarded = true;
        }
        context.result.effects.push({ type: 'DISCARD', target: label });
        if (mode === 'ALL') context.values[effect.store] += 1;
      } else {
        context.result.effects.push({ type: 'DISCARD_CANCELLED', card_id: 'M019' });
      }
      if (mode === 'SINGLE') {
        effect.remaining -= 1;
        if (effect.remaining > 0) {
          context.remaining_effects.unshift({ ...effect, count: effect.remaining });
        }
      }
      return advance_card_effects(game, context);
    }
    return advance_card_effects(game, continuation);
  }

  function resume_discard_effect(game, context, effect) {
    if (effect.type === 'DISCARD') {
      effect.remaining = effect.count;
      const result = request_card_step(
        game,
        context,
        'DISCARD_TARGET',
        discard_choice_options(game, context, effect)
      );
      return { success: true, state_changed: true, ...result };
    }
    if (!Object.hasOwn(effect, 'targets')) {
      effect.targets = get_effect_discard_targets(
        game,
        context.player_id,
        { from_hand: false, zone_index: context.zone_index },
        effect
      );
      context.values[effect.store] = 0;
    }
    if (effect.targets.length === 0) return advance_card_effects(game, context);
    const target = effect.targets.shift();
    const validation = validate_discard_triggers(game, target, context.player_id);
    if (!validation.success) throw new Error(validation.message);
    const label = target.zone === 'GEOMANCY'
      ? `${validation.card.name} on Abode ${target.index + 1}`
      : `Player ${game.players[target.player_id].name} Field ${target.index + 1}: ${validation.card.is_face_down ? 'face-down card' : validation.card.name}`;
    context.remaining_effects.unshift(effect);
    return resolve_discard(game, target, context.player_id, {
      cause: 'EFFECT',
      continuation: {
        type: 'CARD_DISCARD',
        context,
        effect,
        target,
        label,
        mode: 'ALL'
      }
    });
  }

  function finish_laddy_discard_cancel(game, continuation) {
    return resume_discard_continuation(
      game,
      continuation.discard_request.continuation,
      false
    );
  }

  return {
    get_discard_targets,
    get_effect_discard_targets,
    validate_available_discard,
    discard_choice_options,
    build_discard_choice_options,
    validate_discard_triggers,
    get_laddy_for_discard,
    validate_discard_request,
    resolve_discard,
    perform_discard,
    resume_discard_continuation,
    resume_discard_effect,
    finish_laddy_discard_cancel
  };
}

module.exports = { create_discard_handlers };
