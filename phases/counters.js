const GAME_RULES = require('../constants');
const { discard_tech } = require('../decks');
const { log_action, get_card_name } = require('../log-and-replay');
const {
  decrease_vitality, gain_mana, increase_resolve, increase_speed,
  spend_mana, spend_faith
} = require('../player-statistics');
const { roll_dice_for_player } = require('../dice-helper');

function create_counter_handlers(dependencies) {
  const {
    failure,
    request_choice,
    attack,
    check_battle_end,
    apply_resolved_damage,
    finish_resumed_damage,
    finish_prevented_damage,
    resolve_damage
  } = dependencies;

  function begin_counter_response_window(game, source_player_id, timing, continuation) {
    const opponent_id = source_player_id === 'p1' ? 'p2' : 'p1';
    const opponent = game.players[opponent_id];
    const face_down_cards = opponent.field_card_slots.flatMap((card, index) => (
      card?.is_face_down ? [{ card, index }] : []
    ));
    const eligible_card_ids = GAME_RULES.COUNTER_RESPONSE_CARD_IDS[timing];
    if (!Array.isArray(eligible_card_ids)) {
      throw new Error(`Unknown Counter response timing: ${timing}`);
    }
    const options = face_down_cards
      .filter(({ card }) => eligible_card_ids.includes(card.id)
        && can_use_counter_card(opponent, card, timing, continuation))
      .map(({ card, index }) => ({
        id: `COUNTER:${index}`,
        label: `Field ${index + 1}`,
        effect: 'USE_COUNTER',
        response_type: 'COUNTER',
        field_index: index,
        card_id: card.id,
        card_name: card.name,
        source_card_id: continuation.card_id,
        source_card_name: get_card_name(continuation.card_id),
        ...(timing === 'DAMAGE' && {
          damage_amount: continuation.calculated_damage,
          damage_kind: continuation.kind,
          damage_source_id: continuation.source_id
        })
      }));
    if (timing === 'DAMAGE') {
      options.push(...opponent.treasures
        .filter(card => card.id === 'T043' && (card.uses_remaining_this_turn || 0) > 0)
        .map(card => ({
          id: `TREASURE:${card.instance_id}`,
          label: card.name,
          effect: 'USE_COUNTER',
          response_type: 'TREASURE',
          treasure_instance_id: card.instance_id,
          card_id: card.id,
          card_name: card.name,
          source_card_id: continuation.card_id,
          source_card_name: get_card_name(continuation.card_id),
          damage_amount: continuation.calculated_damage,
          damage_kind: continuation.kind,
          damage_source_id: continuation.source_id
        })));
    }
    if (face_down_cards.length === 0 && options.length === 0) return false;
    options.push({ id: 'PASS', label: 'Pass', effect: 'PASS' });
    request_choice(game, opponent_id, options, {
      type: 'COUNTER_RESPONSE',
      timing,
      continuation
    });
    return true;
  }

  function can_use_counter_card(player, card, timing, continuation) {
    if (timing === 'CARD_PLAY' && card.id === 'T010') {
      return continuation.from_declaration === 'ATTACK';
    }
    if (timing === 'CARD_PLAY' && card.id === 'T053') {
      return continuation.from_declaration === 'ATTACK'
        && player.monster_heart_cards.some(heart_card => heart_card.sub_type === 'ATTACK');
    }
    if (timing === 'CARD_PLAY' && card.id === 'T054') {
      return continuation.from_declaration === 'SPELL'
        && can_pay_exact_counter_cost(player, get_counter_payment_entries(continuation.payment));
    }
    if (timing === 'DAMAGE' && card.id === 'T012') {
      return continuation.kind === 'SPELL';
    }
    return true;
  }

  function consume_counter(game, player_id, field_index) {
    const player = game.players[player_id];
    const counter = player.field_card_slots[field_index];
    if (!counter?.is_face_down) {
      throw new Error('Counter response requires a face-down Field card.');
    }
    const discarded = discard_tech(game, {
      zone: 'FIELD',
      player_id,
      index: field_index
    });
    if (!discarded.success) throw new Error(discarded.message);
    log_action(game, player, 'COUNTER_USE', {}, { card_id: counter.id });
    return counter;
  }

  function merge_counter_continuation(inner, outer) {
    return {
      ...inner,
      ...(outer.counter_followups?.length
        ? { counter_followups: [...outer.counter_followups] } : {}),
      ...(outer.end_turn_continuation
        ? { end_turn_continuation: outer.end_turn_continuation } : {}),
      ...(outer.card_effect ? { card_effect: outer.card_effect } : {}),
      ...(outer.played_attack ? { played_attack: outer.played_attack } : {}),
      ...(outer.played_effect ? { played_effect: outer.played_effect } : {}),
      ...(outer.mahoraga_spell ? { mahoraga_spell: outer.mahoraga_spell } : {})
    };
  }

  function push_counter_followup(continuation, followup) {
    continuation.counter_followups ??= [];
    continuation.counter_followups.push(followup);
  }

  function get_counter_payment_entries(payment) {
    if (payment === null || payment === undefined) return [];
    return Array.isArray(payment) ? payment : [payment];
  }

  function can_pay_exact_counter_cost(player, payments) {
    return payments.every(payment => (
      ['mana', 'faith', 'vitality'].includes(payment.resource)
      && Number.isInteger(payment.amount) && payment.amount >= 0
      && player.stats.current[payment.resource] >= payment.amount
    ));
  }

  function pay_exact_counter_cost(game, player, payments) {
    for (const payment of payments) {
      if (payment.resource === 'mana') {
        if (!spend_mana(player, payment.amount, game)) {
          throw new Error('Validated Counter Mana payment became unaffordable.');
        }
      } else if (payment.resource === 'faith') {
        if (!spend_faith(player, payment.amount, game)) {
          throw new Error('Validated Counter Faith payment became unaffordable.');
        }
      } else {
        decrease_vitality(player, payment.amount, game);
      }
    }
  }

  function discard_declared_card(game, declaration, action, result) {
    const player = game.players[declaration.player_id];
    const card = player.field_card_slots[declaration.zone_index];
    if (!card) throw new Error('Declared card is no longer on the Field.');
    const discarded = discard_tech(game, {
      zone: 'FIELD',
      player_id: declaration.player_id,
      index: declaration.zone_index
    });
    if (!discarded.success) throw new Error(discarded.message);
    log_action(game, player, action, {}, { card_id: card.id, ...result });
  }

  function resolve_abjuration_field(game, responder_id, field_index, interaction) {
    if (interaction.timing !== 'CARD_PLAY'
        || interaction.continuation.type !== 'RESUME_CARD_PLAY'
        || interaction.continuation.from_declaration !== 'SPELL') {
      return failure(
        'INVALID_COUNTER_RESPONSE',
        'Abjuration Field can only negate Spells after payment.'
      );
    }
    const declaration = interaction.continuation;
    const responder = game.players[responder_id];
    const payments = get_counter_payment_entries(declaration.payment);
    if (!can_pay_exact_counter_cost(responder, payments)) {
      return failure(
        'INSUFFICIENT_RESOURCE',
        'Not enough resources to match the Spell cost.'
      );
    }
    consume_counter(game, responder_id, field_index);
    pay_exact_counter_cost(game, responder, payments);
    discard_declared_card(game, declaration, 'COUNTER_NEGATE', {
      counter_id: 'T054',
      payments
    });
    game.players[declaration.player_id].flags.spell_play_blocked_turn =
      game.current_battle_turn_number;
    check_battle_end(game);
    return { success: true, state_changed: true, negated: true };
  }

  function resolve_bomb_trap(game, responder_id, field_index, interaction) {
    if (interaction.timing !== 'CARD_PLAY'
        || interaction.continuation.type !== 'RESUME_CARD_PLAY'
        || interaction.continuation.from_declaration !== 'ATTACK') {
      return failure(
        'INVALID_COUNTER_RESPONSE',
        'Bomb Trap can only respond to an Attack declaration.'
      );
    }
    const declaration = interaction.continuation;
    const responder = game.players[responder_id];
    const attacker = game.players[declaration.player_id];
    const source_card = consume_counter(game, responder_id, field_index);
    const [roll] = roll_dice_for_player(responder, 20);
    const amount = Math.max(0, roll.value - attacker.stats.current.resolve);
    log_action(game, responder, 'BOMB_TRAP_ROLL', {}, {
      roll: roll.value,
      resolve: attacker.stats.current.resolve,
      amount
    });
    if (amount === 0) {
      return resume_counter_continuation(game, declaration, interaction);
    }
    const details = {
      amount,
      defer_battle_end: true,
      damage_bonuses: []
    };
    const damage = resolve_damage(
      game,
      'SPELL',
      responder_id,
      declaration.player_id,
      details,
      source_card
    );
    const followup = {
      type: 'BOMB_TRAP_CANCEL',
      successful_roll: true,
      declaration
    };
    if (damage?.pending) {
      push_counter_followup(game.pending_interaction.continuation, followup);
      return { success: true, state_changed: true };
    }
    return finish_resumed_damage(
      game,
      { counter_followups: [followup] },
      declaration.player_id,
      damage,
      details
    );
  }

  function resume_counter_continuation(game, continuation, interaction_continuation = {}) {
    if (continuation.type === 'RESUME_CARD_PLAY') {
      return {
        success: true,
        state_changed: true,
        counter_continuation: continuation
      };
    }
    if (continuation.type === 'RESUME_DAMAGE') {
      const target_id =
        interaction_continuation.redirected_target_id || continuation.target_id;
      const damage = apply_resolved_damage(
        game,
        continuation.kind,
        continuation.source_id,
        target_id,
        continuation.details,
        continuation.calculated_damage
      );
      if (damage?.pending) {
        for (const key of [
          'counter_followups',
          'end_turn_continuation',
          'card_effect',
          'played_attack',
          'played_effect',
          'mahoraga_spell'
        ]) {
          if (interaction_continuation[key]) {
            game.pending_interaction.continuation[key] = interaction_continuation[key];
          }
        }
        return { success: true, state_changed: true };
      }
      return finish_resumed_damage(
        game,
        interaction_continuation,
        target_id,
        damage,
        continuation.details
      );
    }
    throw new Error(`Unsupported Counter continuation: ${continuation.type}`);
  }

  function resolve_adrenaline_followup(game, player_id, option, continuation) {
    if (player_id !== continuation.player_id
        || !['mana', 'resolve', 'speed'].includes(option.id)) {
      return failure('INVALID_CHOICE', 'Choose a valid Adrenaline stat.');
    }
    const player = game.players[player_id];
    const functions = {
      mana: gain_mana,
      resolve: increase_resolve,
      speed: increase_speed
    };
    const before = player.stats.current[option.id];
    functions[option.id](player, continuation.amount, game);
    log_action(game, player, 'COUNTER_STAT', {}, {
      card_id: 'T041',
      stat: option.id,
      amount: player.stats.current[option.id] - before
    });
    game.pending_interaction = null;
    return finish_resumed_damage(
      game,
      continuation.final_context,
      continuation.target_id,
      continuation.damage,
      continuation.details
    );
  }

  function resolve_counter_attack_followup(game, player_id, options, continuation) {
    const counter_player = game.players[player_id];
    const [selected] = options;
    const card = counter_player.monster_heart_cards[selected.index];
    if (!card || card.sub_type !== 'ATTACK') {
      return failure(
        'INVALID_CHOICE',
        'Counter Attack must select an Attack from the Heart.'
      );
    }
    game.pending_interaction = null;
    counter_player.monster_heart_cards.splice(selected.index, 1);
    card.is_face_down = false;
    counter_player.reliquary_cards.push(card);
    const attack_result = attack(game, player_id, card, [], true);
    if (attack_result.damage?.pending) {
      push_counter_followup(game.pending_interaction.continuation, {
        type: 'COUNTER_ATTACK',
        player_id,
        card_id: card.id,
        attack_result,
        declaration: continuation.attack_declaration
      });
      return { success: true, state_changed: true };
    }
    log_action(game, counter_player, 'COUNTER_ATTACK', {}, {
      card_id: card.id,
      attack_result,
      damage: attack_result.damage
    });
    check_battle_end(game);
    return {
      success: true,
      state_changed: true,
      attack_result,
      ...(game.current_phase === 'BATTLE'
        ? { counter_continuation: continuation.attack_declaration }
        : {})
    };
  }

  function resolve_counter_damage_followup(
    game,
    continuation,
    target_id,
    damage,
    details
  ) {
    const final_context = {
      ...continuation,
      counter_followups: [...continuation.counter_followups]
    };
    const followup = final_context.counter_followups.pop();
    if (followup.type === 'NAZAAR') {
      return finish_resumed_damage(
        game,
        followup.original_continuation,
        target_id,
        damage,
        followup.original_details
      );
    }
    if (followup.type === 'BOMB_TRAP_CANCEL' && followup.successful_roll) {
      discard_declared_card(game, followup.declaration, 'COUNTER_NEGATE', {
        counter_id: 'T010'
      });
      check_battle_end(game);
      return { success: true, state_changed: true, damage };
    }
    if (followup.type === 'ADRENALINE' && damage > 0) {
      request_choice(game, followup.player_id, [
        { id: 'mana', label: 'Mana' },
        { id: 'resolve', label: 'Resolve' },
        { id: 'speed', label: 'Speed' }
      ], {
        type: 'COUNTER_FOLLOWUP',
        step: 'ADRENALINE_STAT',
        player_id: followup.player_id,
        amount: damage,
        damage,
        target_id,
        details,
        final_context
      });
      return { success: true, state_changed: true, pending: true };
    }
    if (followup.type === 'COUNTER_ATTACK') {
      log_action(game, game.players[followup.player_id], 'COUNTER_ATTACK', {}, {
        card_id: followup.card_id,
        attack_result: followup.attack_result,
        damage
      });
      check_battle_end(game);
      return {
        success: true,
        state_changed: true,
        damage,
        ...(game.current_phase === 'BATTLE'
          ? { counter_continuation: followup.declaration }
          : {})
      };
    }
    throw new Error(`Unsupported Counter damage followup: ${followup.type}`);
  }

  function resolve_counter_response(game, player_id, option, interaction) {
    const continuation = interaction.continuation;
    if (option.effect === 'PASS') {
      game.pending_interaction = null;
      log_action(game, game.players[player_id], 'COUNTER_PASS', {}, {
        timing: continuation.timing
      });
      return resume_counter_continuation(
        game,
        continuation.continuation,
        continuation
      );
    }
    const player = game.players[player_id];
    if (option.response_type === 'TREASURE') {
      const treasure = player.treasures.find(card => (
        card.instance_id === option.treasure_instance_id
        && card.id === 'T043'
        && (card.uses_remaining_this_turn || 0) > 0
      ));
      if (!treasure || continuation.timing !== 'DAMAGE') {
        return failure(
          'INVALID_COUNTER_RESPONSE',
          'Hyper-Speed is not available for this response.'
        );
      }
      game.pending_interaction = null;
      treasure.uses_remaining_this_turn -= 1;
      const opponent_id = player_id === 'p1' ? 'p2' : 'p1';
      const [roll] = roll_dice_for_player(player, 20);
      const score = roll.value + player.stats.current.speed
        - game.players[opponent_id].stats.current.speed;
      log_action(game, player, 'HYPER_SPEED_ROLL', {}, {
        card_id: treasure.id,
        roll: roll.value,
        own_speed: player.stats.current.speed,
        opponent_speed: game.players[opponent_id].stats.current.speed,
        score,
        prevented: score >= 20
      });
      if (score >= 20) {
        return finish_prevented_damage(
          game,
          merge_counter_continuation(continuation.continuation, continuation)
        );
      }
      return resume_counter_continuation(
        game,
        continuation.continuation,
        continuation
      );
    }
    const counter = player.field_card_slots[option.field_index];
    if (!counter?.is_face_down
        || !GAME_RULES.COUNTER_RESPONSE_CARD_IDS[continuation.timing].includes(counter.id)) {
      return failure(
        'INVALID_COUNTER_RESPONSE',
        'That Field card cannot respond at this timing.'
      );
    }
    game.pending_interaction = null;
    if (counter.id === 'T001') {
      if (continuation.timing !== 'DAMAGE') {
        return failure(
          'INVALID_COUNTER_RESPONSE',
          'Pure Field can only respond to damage.'
        );
      }
      consume_counter(game, player_id, option.field_index);
      return finish_prevented_damage(
        game,
        merge_counter_continuation(continuation.continuation, continuation)
      );
    }
    if (counter.id === 'T012') {
      if (continuation.timing !== 'DAMAGE'
          || continuation.continuation.kind !== 'SPELL') {
        return failure(
          'INVALID_COUNTER_RESPONSE',
          'Nazaar can only reflect Spell damage.'
        );
      }
      const source_card = consume_counter(game, player_id, option.field_index);
      continuation.redirected_target_id = continuation.continuation.source_id;
      log_action(game, player, 'NAZAAR_REFLECT', {}, {
        damage: continuation.continuation.calculated_damage,
        damage_kind: continuation.continuation.kind,
        source_card_id: continuation.continuation.card_id,
        target_player_id: continuation.redirected_target_id
      });
      const reflected_details = {
        amount: continuation.continuation.calculated_damage,
        defer_battle_end: true,
        damage_bonuses: []
      };
      const reflected_damage = resolve_damage(
        game,
        'SPELL',
        player_id,
        continuation.redirected_target_id,
        reflected_details,
        source_card
      );
      const followup = {
        type: 'NAZAAR',
        original_continuation: continuation,
        original_details: continuation.continuation.details
      };
      if (reflected_damage?.pending) {
        push_counter_followup(game.pending_interaction.continuation, followup);
        return { success: true, state_changed: true, pending: true };
      }
      return finish_resumed_damage(
        game,
        { counter_followups: [followup] },
        continuation.redirected_target_id,
        reflected_damage,
        reflected_details
      );
    }
    if (counter.id === 'T054') {
      return resolve_abjuration_field(
        game,
        player_id,
        option.field_index,
        continuation
      );
    }
    if (counter.id === 'T010') {
      return resolve_bomb_trap(
        game,
        player_id,
        option.field_index,
        continuation
      );
    }
    if (counter.id === 'T041') {
      if (continuation.timing !== 'DAMAGE') {
        return failure(
          'INVALID_COUNTER_RESPONSE',
          'Adrenaline can only respond after damage is taken.'
        );
      }
      consume_counter(game, player_id, option.field_index);
      push_counter_followup(continuation, {
        type: 'ADRENALINE',
        player_id
      });
      return resume_counter_continuation(
        game,
        continuation.continuation,
        continuation
      );
    }
    if (counter.id === 'T053') {
      const attacks = game.players[player_id].monster_heart_cards.flatMap((card, index) => (
        card.sub_type === 'ATTACK'
          ? [{ id: `HEART:${index}`, label: card.name, index }]
          : []
      ));
      if (attacks.length === 0) {
        return failure(
          'NO_COUNTER_ATTACK',
          'Counter Attack requires an Attack in the Monster Heart.'
        );
      }
      consume_counter(game, player_id, option.field_index);
      request_choice(game, player_id, attacks, {
        type: 'COUNTER_FOLLOWUP',
        step: 'COUNTER_ATTACK_SEARCH',
        attack_declaration: continuation.continuation
      });
      return { success: true, state_changed: true, pending: true };
    }
    return failure(
      'COUNTER_EFFECT_NOT_IMPLEMENTED',
      `${counter.name}'s response effect is not implemented yet.`
    );
  }

  function resolve_counter_choice(game, player_id, option, options, interaction) {
    const continuation = interaction.continuation;
    if (continuation.type === 'COUNTER_FOLLOWUP'
        && continuation.step === 'ADRENALINE_STAT') {
      return resolve_adrenaline_followup(game, player_id, option, continuation);
    }
    if (continuation.type === 'COUNTER_FOLLOWUP'
        && continuation.step === 'COUNTER_ATTACK_SEARCH') {
      return resolve_counter_attack_followup(game, player_id, options, continuation);
    }
    if (continuation.type === 'COUNTER_RESPONSE') {
      return resolve_counter_response(game, player_id, option, interaction);
    }
    return failure(
      'COUNTER_EFFECT_NOT_IMPLEMENTED',
      'Unsupported Counter continuation.'
    );
  }

  return {
    begin_counter_response_window,
    resume_counter_continuation,
    resolve_counter_choice,
    resolve_counter_damage_followup
  };
}

module.exports = { create_counter_handlers };
