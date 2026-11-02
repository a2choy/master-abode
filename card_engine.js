// Generic non-attack card-effect resolution helpers.
const attacks = require('./attacks');

const resolve_resource_effect = (card, player, services, selectedResource = null) => {
  const params = card.params || {};
  const conditionAlignment = params.conditionAlignment || params.conditionElement;
  const hasCondition = conditionAlignment;
  if (hasCondition && services.count_alignment(player, conditionAlignment) <= 0) {
    return null;
  }

  const resourceChoices = params.choices || [];
  if (resourceChoices.length > 0 && !resourceChoices.includes(selectedResource)) {
    return { choices: resourceChoices };
  }

  const resource = selectedResource || params.type || params.resource || 'mana';
  let amount = params.amount ?? 1;
  if (params.dice) {
    const parsedDice = services.parse_dice_expression(params.dice);
    amount = parsedDice.fixedValue ?? services.roll_dice_for_player(
      player,
      parsedDice.sides,
      parsedDice.count
    ).reduce((total, roll) => total + roll.value, 0);
  }
  else if (params.scalingAlignment || params.scalingElement) {
    amount = services.count_alignment(player, params.scalingAlignment || params.scalingElement)
      * (params.amountPer ?? 1);
  }

  return { resource, amount };
};

const resolve_stat_effect = (card, player, services) => {
  const params = card.params || {};
  const stats = params.stats || [params.stat || 'power'];
  const scalingAlignment = params.scalingAlignment || params.scalingElement;
  const amount = scalingAlignment
    ? services.count_alignment(player, scalingAlignment) * (params.amountPer ?? 1)
    : params.amount ?? 0;
  const duration = params.duration || 'turn_calculation';

  return {
    amount,
    choices: params.choices || [],
    changes: stats.map(stat => ({
      stat,
      amount,
      duration
    }))
  };
};

const get_terraform_and_align_options = (card, services) => ({
  alignments: card.params?.alignments || card.params?.elements || services.alignments,
  targets: services.get_abode_targets()
});

const get_shuffle_and_search_targets = (card, services) => ({
  targets: services.get_shuffle_search_targets(card.params?.targetAlignment)
});

const get_card_choices = (cards, { filter = () => true, limit = Infinity } = {}) => (
  cards.flatMap((card, index) => (
    index < limit && filter(card, index)
      ? [{ index, name: card.name, card }]
      : []
  ))
);

const get_search_choices = (cards, options) => get_card_choices(cards, options);

const take_card_choice = (cards, index, choices) => {
  const choice = choices.find(candidate => candidate.index === index);
  if (!Number.isInteger(index) || !choice || cards[index] !== choice.card) return null;
  return cards.splice(index, 1)[0];
};

const take_search_choice = (cards, index, choices) => take_card_choice(cards, index, choices);

const take_card_choices = (cards, indices, choices) => {
  if (!Array.isArray(indices)
      || new Set(indices).size !== indices.length
      || indices.some(index => !Number.isInteger(index)
        || !choices.some(choice => choice.index === index)
        || cards[index] !== choices.find(choice => choice.index === index)?.card)) {
    return null;
  }
  return [...indices]
    .sort((left, right) => right - left)
    .map(index => cards.splice(index, 1)[0]);
};

const take_search_choices = (cards, indices, choices) => take_card_choices(cards, indices, choices);

const shuffle_target = (state, target, services) => {
  if (!target
      || !Number.isInteger(target.index)
      || !services.is_valid_shuffle_target(state, target)) return false;
  if (target.kind === 'abode') return services.shuffle_abode(state, target.index, target);
  if (target.kind === 'geomancy') return services.shuffle_geomancy(state, target.index, target);
  return false;
};

const resolve_shuffle_and_search_effect = (state, player, card, target, services) => {
  if (!shuffle_target(state, target, services)) return false;
  services.begin_search(state, player, card);
  return true;
};

const change_abode_alignment = (state, abodeSlot, alignment, services) => (
  services.can_terraform_abode(state, abodeSlot)
  && services.is_alignment(alignment)
  && services.set_abode_alignment(state, abodeSlot, alignment)
);

const change_monster_alignment = (player, alignment, state, services) => (
  Boolean(player?.monster)
  && services.is_alignment(alignment)
  && services.change_monster_alignment(player, alignment, state)
);

const resolve_terraform_and_align_effect = (state, player, abodeSlot, alignment, services) => {
  if (!services.can_terraform_abode(state, abodeSlot)
      || !player?.monster
      || !services.is_alignment(alignment)
      || !services.can_align_monster(player, alignment, state)) return false;
  return change_abode_alignment(state, abodeSlot, alignment, services)
    && change_monster_alignment(player, alignment, state, services);
};

const resolve_discard_choice = (
  state, target, currentTargets, continuation, services, declinedPlayers = []
) => {
  if (!target
      || !currentTargets.some(current => (
        current.kind === target.kind
        && current.playerId === target.playerId
        && current.index === target.index
      ))) return false;
  return services.attempt_discard(state, target, continuation, declinedPlayers);
};

const resolve_discard_and_damage_effect = (
  state, player, card, opponentId, services, discardAlreadyResolved = false
) => {
  if (discardAlreadyResolved) return services.resolve_damage(state, player, card, opponentId);
  const targets = services.get_discard_targets(state);
  if (targets.length === 0) {
    return services.resolve_damage(state, player, card, opponentId);
  }
  services.queue_discard_choice(state, player, card, targets, {
    type: 'MANA_BOLT_DAMAGE',
    playerId: player.id,
    opponentId,
    card
  });
  return null;
};

const resolve_healing_effect = (card, player, services) => {
  const params = card.params || {};
  const conditionAlignment = params.conditionAlignment || params.conditionElement;
  if (conditionAlignment
      && services.count_alignment(player, conditionAlignment) <= 0) {
    return null;
  }
  if (params.dice) {
    const parsedDice = services.parse_dice_expression(params.dice);
    return parsedDice.fixedValue ?? services.roll_dice_for_player(
      player,
      parsedDice.sides,
      parsedDice.count
    ).reduce((total, roll) => total + roll.value, 0);
  }
  return params.flat || 0;
};

const count_unique_alignments = (alignments, count_alignment) => (
  [...new Set(alignments)].filter(alignment => count_alignment(alignment) > 0).length
);

module.exports = {
  ...attacks,
  resolve_resource_effect,
  resolve_stat_effect,
  get_terraform_and_align_options,
  get_shuffle_and_search_targets,
  change_abode_alignment,
  change_monster_alignment,
  resolve_terraform_and_align_effect,
  get_search_choices,
  get_card_choices,
  take_card_choice,
  take_card_choices,
  take_search_choice,
  take_search_choices,
  shuffle_target,
  resolve_shuffle_and_search_effect,
  resolve_discard_choice,
  resolve_discard_and_damage_effect,
  resolve_healing_effect,
  count_unique_alignments
};
