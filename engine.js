// Core game-state rules, card resolution, player actions, and pending interactions.
const GAME_RULES = require('./constants');
const random = require('./random');
const decks = require('./decks');
const createStats = require('./stats');
const cardEngine = require('./card_engine');
const logs = require('./logs');
const {
  roll_dice,
  begin_roll_capture,
  finish_roll_capture,
  roll_dice_for_player,
  parse_dice_expression,
  roll_work_dice
} = random;
const { shuffle_array, create_card_deck } = decks;

const {
  format_spell_roll,
  format_spell_damage_log,
  log_card_effect,
  push_log,
  SPELL_DAMAGE_LOG_TEMPLATES
} = logs;
const createMonsterEffects = require('./monster_effects');
const createSpellEffects = require('./spell_effects');
const stats = createStats({
  queuePendingInteraction: (...args) => queue_pending_interaction(...args),
  rollDiceForPlayer: (...args) => roll_dice_for_player(...args),
  updateDynamicMonsterStats: state => update_dynamic_monster_stats(state),
  resolveAutomobileOverload: (...args) => resolve_automobile_overload(...args)
});
const {
  modifyStat,
  increase_power,
  decrease_power,
  increase_resolve,
  decrease_resolve,
  increase_speed,
  decrease_speed,
  get_stat,
  get_absolute_stat_gap,
  get_cross_stat_gap,
  lose_vitality,
  heal_vitality,
  increase_max_vitality,
  sync_monster_resources_after_vitality_change,
  get_passive_modifiers,
  get_passive_bonus,
  get_attack_damage_bonus,
  get_treasure_stat_bonus,
  get_effective_stats,
  gain_mana,
  spend_mana,
  gain_faith,
  spend_faith,
  gain_gold,
  spend_gold,
  gain_xp,
  spend_xp,
  get_active_alignment,
  get_monster_alignment_count,
  count_exposed_abode_alignments,
  count_abode_field_alignments,
  count_total_field_alignments,
  count_effective_alignment,
  apply_temp_stat,
  clear_temp_stats,
  MONSTER_BONUS_STATS,
  apply_monster_stat_bonus
} = stats;
const monsterEffects = createMonsterEffects({
  countTotalFieldAlignments: (...args) => count_total_field_alignments(...args),
  countAbodeFieldAlignments: (...args) => count_abode_field_alignments(...args),
  queuePendingInteraction: (...args) => queue_pending_interaction(...args),
  setPendingInteraction: (...args) => set_pending_interaction(...args),
  beginMoaiAbility: (...args) => begin_moai_ability(...args),
  getActiveAlignment: abode => get_active_alignment(abode),
  getAvailableAbodeAlignments: (...args) => get_available_abode_alignments(...args),
  bonusStats: MONSTER_BONUS_STATS,
  alignments: ['WATER', 'FOREST', 'FIRE', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN']
});
const {
  update_dynamic_monster_stats,
  queue_monster_stat_choice,
  resolve_alignment_created_triggers,
  change_alignment_with_ability,
  activate_monster_ability
} = monsterEffects;
const damage = require('./damage')({
  getAttackDamageBonus: source => get_attack_damage_bonus(source),
  loseVitality: (...args) => lose_vitality(...args),
  spendMana: (...args) => spend_mana(...args),
  queueMonsterStatChoice: (...args) => queue_monster_stat_choice(...args),
  queuePendingInteraction: (...args) => queue_pending_interaction(...args),
  formatSpellRoll: result => format_spell_roll(result),
  formatSpellDamageLog: (...args) => format_spell_damage_log(...args),
  parseDiceExpression: (...args) => parse_dice_expression(...args),
  rollDiceForPlayer: (...args) => roll_dice_for_player(...args)
});
const {
  resolve_damage,
  deal_damage,
  deal_spell_damage
} = damage;
const deckOperations = decks.createDeckOperations({
  loseVitality: (...args) => lose_vitality(...args),
  gainMana: (...args) => gain_mana(...args),
  dealSpellDamage: (...args) => deal_spell_damage(...args),
  queuePendingInteraction: (...args) => queue_pending_interaction(...args),
  healVitality: (...args) => heal_vitality(...args),
  isTreasure: card => is_treasure(card)
});
const {
  reshuffle_deck,
  draw_cards,
  fill_river,
  draw_at_turn_start,
  continue_turn_start,
  start_battle_turn,
  resolve_turn_end_effects,
  force_player_damage_at_turn_start
} = deckOperations;
const itemEffects = require('./item_effects')({
  healVitality: (...args) => heal_vitality(...args),
  parseDiceExpression: (...args) => parse_dice_expression(...args),
  rollDiceForPlayer: (...args) => roll_dice_for_player(...args)
});
const { use_item } = itemEffects;
const spellEffects = createSpellEffects({
  parseDiceExpression: (...args) => parse_dice_expression(...args),
  rollDiceForPlayer: (...args) => roll_dice_for_player(...args),
  formatSpellRoll: result => format_spell_roll(result),
  getAbsoluteStatGap: (...args) => get_absolute_stat_gap(...args),
  countUniqueAlignments: (...args) => cardEngine.count_unique_alignments(...args),
  countEffectiveAlignment: (...args) => count_effective_alignment(...args),
  alignments: ['WATER', 'FOREST', 'FIRE', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN'],
  dealSpellDamage: (...args) => deal_spell_damage(...args)
});
const { resolve_scaled_spell_damage } = spellEffects;

const GAME_ALIGNMENTS = ["WATER", "FOREST", "FIRE", "MOUNTAIN", "METAL", "STAR", "MOON", "SUN"];
const get_alignment_counts = state => Object.fromEntries(
  GAME_ALIGNMENTS.map(alignment => [
    alignment,
    count_total_field_alignments(state, alignment)
  ])
);

// ==========================================
// DECK & DRAW UTILITIES
// ==========================================

// ==========================================
// REACTION / YUGIOH-STYLE INTERRUPT WINDOW
// ==========================================

const trigger_reaction_window = (state, actingPlayerId, actionDescription, callback) => {
  const opponentId = actingPlayerId === 'p1' ? 'p2' : 'p1';
  const opponent = state.players[opponentId];

  // Check if opponent has face-down counters or valid quick plays in hand/field
  const hasValidResponses = opponent.fieldZones.some(z => z && z.isFaceDown) || opponent.hand.length > 0;

  if (hasValidResponses) {
    // In actual UI/Socket implementation, this emits a prompt to client expecting response
    state.pendingReaction = {
      targetPlayerId: opponentId,
      prompt: `Opponent is performing: ${actionDescription}. Do you want to react?`,
      callback: callback
    };
    push_log(state, 'reactionWindow', { playerId: opponentId }, opponentId);
  } else {
    callback(false); // Proceed immediately if no responses available
  }
};

// ==========================================
// FIELD & ALIGNMENT PRESENCE UTILITIES
// ==========================================

const generic_destroy_to_reliquary = (state, cardInstanceId, ownerPlayer) => {
  for (let i = 0; i < ownerPlayer.fieldZones.length; i++) {
    if (ownerPlayer.fieldZones[i]?.instanceId === cardInstanceId) {
      ownerPlayer.reliquary.push(ownerPlayer.fieldZones[i]);
      ownerPlayer.fieldZones[i] = null;
      return true;
    }
  }
  for (let i = 0; i < state.centerAbodes.length; i++) {
    if (state.centerAbodes[i].geomancyOnTop?.instanceId === cardInstanceId) {
      remove_top_geomancy(state, i);
      return true;
    }
  }
  return false;
};

const remove_top_geomancy = (state, abodeSlot) => {
  const abode = state.centerAbodes[abodeSlot];
  if (!abode?.geomancyOnTop) return null;

  const priorCounts = get_alignment_counts(state);
  const removed = abode.geomancyOnTop;
  const owner = state.players[removed.controllerId];
  owner?.reliquary.push(removed);
  abode.geomancyOnTop = abode.coveredGeomancies?.pop() || null;
  resolve_alignment_created_triggers(state, priorCounts);
  update_dynamic_monster_stats(state);
  return removed;
};

const shuffle_abode = (state, abodeSlot) => {
  const abode = state.centerAbodes?.[abodeSlot];
  if (!abode || abode.geomancyOnTop || !abode.baseAlignment) return false;
  const priorCounts = get_alignment_counts(state);
  state.abodeDeck = state.abodeDeck || [];
  state.abodeDeck.push(abode.baseAlignment);
  state.abodeDeck = shuffle_array(state.abodeDeck);
  const replacement = state.abodeDeck.pop();
  if (replacement === undefined) return false;
  abode.baseAlignment = replacement;
  resolve_alignment_created_triggers(state, priorCounts);
  update_dynamic_monster_stats(state);
  return true;
};

const shuffle_top_geomancy_into_heart = (state, abodeSlot) => {
  const abode = state.centerAbodes?.[abodeSlot];
  const geomancy = abode?.geomancyOnTop;
  const ownerId = geomancy?.ownerId || geomancy?.controllerId;
  const owner = state.players?.[ownerId];
  if (!geomancy || !owner) return false;
  const priorCounts = get_alignment_counts(state);
  abode.geomancyOnTop = abode.coveredGeomancies?.pop() || null;
  owner.monsterHeart.push(geomancy);
  owner.monsterHeart = shuffle_array(owner.monsterHeart);
  resolve_alignment_created_triggers(state, priorCounts);
  update_dynamic_monster_stats(state);
  return true;
};

const get_field_discard_targets = state => {
  const targets = ['p1', 'p2'].flatMap(playerId => (
    state.players[playerId].fieldZones.flatMap((card, index) => (
      card ? {
        kind: 'field',
        playerId,
        index,
        name: card.name || 'Field card',
        faceDown: Boolean(card.isFaceDown)
      } : []
    ))
  ));
  (state.centerAbodes || []).forEach((abode, index) => {
    if (abode.geomancyOnTop) {
      targets.push({
        kind: 'geomancy',
        playerId: abode.geomancyOnTop.controllerId,
        index,
        name: abode.geomancyOnTop.name
      });
    }
  });
  return targets;
};

const get_shuffle_search_targets = (state, targetAlignment) => (
  (state.centerAbodes || []).flatMap((abode, index) => {
    const activeAlignment = get_active_alignment(abode);
    if (activeAlignment !== targetAlignment) return [];
    if (abode.geomancyOnTop) {
      return [{
        kind: 'geomancy',
        index,
        name: abode.geomancyOnTop.name,
        alignment: activeAlignment
      }];
    }
    return [{
      kind: 'abode',
      index,
      name: activeAlignment,
      alignment: activeAlignment
    }];
  })
);

const get_space_shooter_targets = state => (
  (state.centerAbodes || []).flatMap((abode, index) => {
    const alignment = get_active_alignment(abode);
    if (!['STAR', 'MOON', 'SUN'].includes(alignment)) return [];
    return [{
      index,
      alignment,
      kind: abode.geomancyOnTop ? 'geomancy' : 'abode',
      name: abode.geomancyOnTop?.name || alignment
    }];
  })
);

const get_typhoon_targets = state => (
  (state.centerAbodes || []).map((abode, index) => ({
    index,
    kind: abode.geomancyOnTop ? 'geomancy' : 'abode',
    name: abode.geomancyOnTop?.name || get_active_alignment(abode)
  }))
);

const can_use_moai = (state, playerId) => {
  const player = state.players[playerId];
  const counters = player?.abilityCounters;
  return state.phase === 'BATTLE'
    && player?.monster?.id === 'M014'
    && (counters?.moaiActivations || 0) < GAME_RULES.MOAI_MAX_ACTIVATIONS_PER_BATTLE
    && counters?.moaiLastUsedTurn !== state.turnNumber
    && counters?.moaiLastUsedTurn !== state.turnNumber - 1
    && get_moai_discard_targets(state, playerId).length > 0;
};

const begin_moai_ability = (state, playerId) => {
  if (!can_use_moai(state, playerId)) return false;
  const player = state.players[playerId];
  player.abilityCounters = player.abilityCounters || { moaiActivations: 0, moaiLastUsedTurn: null };
  player.abilityCounters.moaiActivations = player.abilityCounters.moaiActivations || 0;
  player.abilityCounters.moaiActivations += 1;
  player.abilityCounters.moaiLastUsedTurn = state.turnNumber;
  set_pending_interaction(state, 'MOAI_DISCARD_CHOICE', playerId, {
    targets: get_moai_discard_targets(state, playerId),
    stackDepth: state.pendingInteractionStack?.length || 0
  });
  push_log(state, 'moaiActivated', {
    playerId,
    count: player.abilityCounters.moaiActivations,
    max: GAME_RULES.MOAI_MAX_ACTIVATIONS_PER_BATTLE
  }, playerId);
  return true;
};

const initialize_battle_abilities = state => {
  ['p1', 'p2'].forEach(playerId => {
    const player = state.players[playerId];
    player.abilityCounters = {
      djinnWishesUsed: 0,
      moaiActivations: 0,
      moaiLastUsedTurn: null
    };
    sync_monster_resources_after_vitality_change(player, state);
  });
  ['p1', 'p2'].forEach(playerId => {
    const player = state.players[playerId];
    if (player.monster?.id === 'M015' && player.monsterHeart.length > 0) {
      queue_pending_interaction(state, 'MIMIC_BATTLE_START', playerId, {
        cards: cardEngine.get_search_choices(player.monsterHeart),
        fieldSlots: player.fieldZones.flatMap((card, index) => card ? [] : [index])
      });
    }
  });
};

// ==========================================
// GENERAL UTILITIES & ACCURACY
// ==========================================

const resolve_automobile_overload = (target, state) => {
  if (state?.phase !== 'BATTLE'
      || target.monster?.id !== 'M020'
      || target.stats.mana < GAME_RULES.AUTOMOBILE_MAX_DRAW_LIMIT) return false;
  const lostMana = target.stats.mana;
  target.stats.mana = 0;
  lose_vitality(target, lostMana, state);
  push_log(state, 'automobileOverload', {
    mana: lostMana,
    threshold: GAME_RULES.AUTOMOBILE_MAX_DRAW_LIMIT
  }, target.id, true);
  state.forceEndTurn = true;
  return true;
};

const mill_cards = decks.mill_cards;

const discard_from_hand = (player, cardIndex) => {
  if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= player.hand.length) return false;
  player.reliquary.push(player.hand.splice(cardIndex, 1)[0]);
  return true;
};

const set_card_face_down = (player, cardIndex, fieldSlot) => {
  const card = player.hand.splice(cardIndex, 1)[0];
  card.isFaceDown = true;
  player.fieldZones[fieldSlot] = card;
};

const queue_geoglyph_choice = (state, ownerId, card) => {
  queue_after_current_triggers(state, 'GEOGlyph_DISCARD_CHOICE', ownerId, {
    card,
    choices: ['increase', 'decrease'],
    amount: card.params?.amount ?? 2
  });
};

const discard_from_field = (player, fieldSlot, state = null) => {
  if (!Number.isInteger(fieldSlot) || !player.fieldZones[fieldSlot]) return false;
  const card = player.fieldZones[fieldSlot];
  player.reliquary.push(card);
  player.fieldZones[fieldSlot] = null;
  if (state && card.effectType === 'TREASURE_DISCARD_SPELL_MODIFIER') {
    queue_geoglyph_choice(state, player.id, card);
  }
  return true;
};

const get_battle_card_options = (state, playerId, cardIndex) => {
  const player = state.players[playerId];
  const card = player?.hand?.[cardIndex];
  const isPlayersTurn = state.phase === 'BATTLE'
    && state.activePlayer === playerId
    && !state.pendingInteraction;
  const canPlay = Boolean(isPlayersTurn && card && can_pay_card_cost(player, card));

  return {
    canPlay,
    canPayCost: Boolean(card && can_pay_card_cost(player, card)),
    canPlace: Boolean(isPlayersTurn && card),
    canPlaceFaceUp: Boolean(isPlayersTurn && card && is_treasure(card)),
    canPlaceFaceDown: Boolean(isPlayersTurn && card),
    fieldSlots: isPlayersTurn
      ? player.fieldZones.flatMap((fieldCard, index) => fieldCard ? [] : [index])
      : [],
    canPlayGeomancy: Boolean(canPlay && card?.subType === 'GEOMANCY'),
    abodeSlots: card?.subType === 'GEOMANCY' && isPlayersTurn
      ? (state.centerAbodes || []).map((_, index) => index)
      : []
  };
};

const place_card_on_field = (state, player, cardIndex, fieldSlot, faceUp) => {
  const options = get_battle_card_options(state, player.id, cardIndex);
  const card = player.hand[cardIndex];
  if (!options.canPlace
      || !options.fieldSlots.includes(fieldSlot)
      || typeof faceUp !== 'boolean'
      || (faceUp && !is_treasure(card))) return false;
  player.hand.splice(cardIndex, 1);
  card.isFaceDown = !faceUp;
  card.setByPlayerId = player.id;
  card.setOnTurnNumber = state.turnNumber;
  player.fieldZones[fieldSlot] = card;
  push_log(state, 'cardPlaced', {
    playerId: player.id,
    cardName: card.name,
    fieldSlot: fieldSlot + 1,
    faceDown: !faceUp
  }, player.id);
  if (faceUp && !activate_field_card(state, player.id, fieldSlot)) {
    player.fieldZones[fieldSlot] = null;
    player.hand.splice(cardIndex, 0, card);
    return false;
  }
  return true;
};

const is_treasure = card => card?.subType?.toUpperCase() === 'TREASURE'
  || card?.type?.toUpperCase() === 'TREASURE';

const can_activate_field_card = (state, playerId, fieldSlot) => {
  const player = state.players[playerId];
  const card = player?.fieldZones?.[fieldSlot];
  if (state.phase !== 'BATTLE'
      || state.activePlayer !== playerId
      || state.pendingInteraction
      || !card
      || card.setByPlayerId !== playerId
      || card.subType === 'COUNTER'
      || !Number.isInteger(card.setOnTurnNumber)) return false;
  if (card.isFaceDown) return state.turnNumber >= card.setOnTurnNumber + 2;
  return is_treasure(card) && card.lastActivatedTurn !== state.turnNumber;
};

const activate_field_card = (state, playerId, fieldSlot) => {
  if (!can_activate_field_card(state, playerId, fieldSlot)) return false;
  const player = state.players[playerId];
  const card = player.fieldZones[fieldSlot];
  const wasFaceDown = card.isFaceDown;
  const staysOnField = is_treasure(card);
  if (!staysOnField) player.fieldZones[fieldSlot] = null;
  card.isFaceDown = false;
  if (!begin_card_resolution(state, player, card)) {
    card.isFaceDown = wasFaceDown;
    if (!staysOnField) player.fieldZones[fieldSlot] = card;
    return false;
  }
  if (staysOnField) {
    card.lastActivatedTurn = state.turnNumber;
  } else {
    player.reliquary.push(card);
  }
  push_log(state, 'fieldCardActivated', { playerId, cardName: card.name }, playerId);
  return true;
};

const play_geomancy = (player, cardIndex, abodeSlot, state) => {
  const priorCounts = get_alignment_counts(state);
  const geomancy = player.hand.splice(cardIndex, 1)[0];
  const abode = state.centerAbodes[abodeSlot];
  abode.coveredGeomancies = abode.coveredGeomancies || [];
  if (abode.geomancyOnTop) abode.coveredGeomancies.push(abode.geomancyOnTop);
  geomancy.alignment = geomancy.params?.alignment;
  geomancy.controllerId = player.id;
  state.centerAbodes[abodeSlot].geomancyOnTop = geomancy;
  resolve_alignment_created_triggers(state, priorCounts);
  update_dynamic_monster_stats(state);
};

const discard_geomancy = (state, playerId, abodeSlot) => {
  const abode = state.centerAbodes[abodeSlot];
  if (state.phase !== 'BATTLE'
      || state.activePlayer !== playerId
      || state.pendingInteraction
      || !Number.isInteger(abodeSlot)
      || !abode?.geomancyOnTop
      || abode.geomancyOnTop.controllerId !== playerId) return false;
  const removed = remove_top_geomancy(state, abodeSlot);
  push_log(state, 'fieldCardDiscarded', { playerId, cardName: removed.name }, playerId);
  return true;
};

const change_monster_alignment = (player, newAlignment, state = null) => {
  if (!player?.monster || !GAME_ALIGNMENTS.includes(newAlignment)) return false;
  const priorCounts = state ? get_alignment_counts(state) : null;
  player.monster.alignment = newAlignment;
  if (state) {
    resolve_alignment_created_triggers(state, priorCounts);
    update_dynamic_monster_stats(state);
  }
  return true;
};

const set_abode_alignment = (state, abodeSlot, alignment, exposedCard = false) => {
  const abode = state.centerAbodes?.[abodeSlot];
  if (!abode || !GAME_ALIGNMENTS.includes(alignment)) return false;
  if (exposedCard && abode.geomancyOnTop) {
    const priorCounts = get_alignment_counts(state);
    abode.geomancyOnTop.alignment = alignment;
    resolve_alignment_created_triggers(state, priorCounts);
    update_dynamic_monster_stats(state);
    return true;
  }
  const deck = state.abodeDeck;
  if (!Array.isArray(deck)) return false;
  const replacementIndex = [...deck, abode.baseAlignment].findIndex(candidateAlignment => candidateAlignment === alignment);
  if (replacementIndex === -1) return false;
  const priorCounts = get_alignment_counts(state);
  deck.push(abode.baseAlignment);
  state.abodeDeck = shuffle_array(deck);
  const selectedIndex = state.abodeDeck.findIndex(candidateAlignment => candidateAlignment === alignment);
  if (selectedIndex === -1) return false;
  state.abodeDeck.splice(selectedIndex, 1);
  abode.baseAlignment = alignment;
  resolve_alignment_created_triggers(state, priorCounts);
  update_dynamic_monster_stats(state);
  return true;
};

const get_available_abode_alignments = (state, abodeSlot) => {
  const abode = state.centerAbodes?.[abodeSlot];
  if (!abode || !Array.isArray(state.abodeDeck)) return [];
  return GAME_ALIGNMENTS.filter(alignment => (
    state.abodeDeck.includes(alignment) || abode.baseAlignment === alignment
  ));
};

const perform_accuracy_check = (attacker, defender, card, state = null) => {
  return cardEngine.get_attack_accuracy_details(attacker, defender, card, {
    accuracyDieSides: GAME_RULES.DICE_ACCURACY_CHECK,
    roll_dice_for_player,
    parse_dice_expression,
    get_stat
  }).outcome;
};

// ==========================================
// CARD EFFECT RESOLVER
// ==========================================

const get_effective_cost = (player, baseCost, resourceType, discountScaling, cardSubType = null) => {
  if (typeof baseCost !== 'number') return baseCost; // Skip "variable" costs

  let discount = 0;
  if (discountScaling === 'reliquary_size') {
    discount += player.reliquary.length;
  }

  if (cardSubType === 'SPELL') {
    const spellCostModifier = get_passive_bonus(
      player,
      'spell_cost',
      params => params.resource === resourceType
    );
    discount -= spellCostModifier;
  }

  // Future modifiers can be added here

  return Math.max(0, baseCost - discount);
};

const can_pay_card_cost = (player, card) => {
  if (card?.id === 'T056') {
    return player.stats.mana > 0 || player.stats.faith > 0 || player.stats.vitality > 1;
  }
  if (card?.handlerName === 'handle_extinguish_life' && player.stats.vitality <= 1) return false;
  const costs = get_card_costs(player, card);
  if (!card.cost || typeof card.cost !== 'object') return true;

  const syncretismActive = (player.fieldZones || []).some(fieldCard => (
    fieldCard && !fieldCard.isFaceDown && fieldCard.effectType === 'ALTERNATE_RESOURCE_PAYMENT'
  ));
  const resourceCost = costs.mana > 0 && costs.faith > 0
    ? costs.mana <= player.stats.mana && costs.faith <= player.stats.faith
    : costs.mana > 0
      ? costs.mana <= player.stats.mana
        || (syncretismActive && costs.mana <= player.stats.faith)
      : costs.faith <= player.stats.faith
        || (syncretismActive && costs.faith <= player.stats.mana);
  return resourceCost && costs.vitality <= player.stats.vitality;
};

const get_card_costs = (player, card) => {
  const costs = { mana: 0, faith: 0, vitality: 0 };
  if (!card.cost || typeof card.cost !== 'object') return costs;
  ['mana', 'faith', 'vitality'].forEach(resource => {
    const baseCost = card.cost[resource];
    if (typeof baseCost === 'number') {
      costs[resource] += get_effective_cost(
        player, baseCost, resource, card.cost.discountScaling, card.subType
      );
    }
  });
  if (Array.isArray(card.cost.multi)) {
    card.cost.multi.forEach(resource => {
      if (Object.prototype.hasOwnProperty.call(costs, resource)) costs[resource] += 1;
    });
  }
  return costs;
};

const get_cost_payment_options = (player, costs) => {
  const syncretismActive = (player.fieldZones || []).some(fieldCard => (
    fieldCard && !fieldCard.isFaceDown && fieldCard.effectType === 'ALTERNATE_RESOURCE_PAYMENT'
  ));
  if (costs.mana > 0 && costs.faith === 0 && syncretismActive) {
    return ['mana', 'faith'].filter(resource => player.stats[resource] >= costs.mana);
  }
  if (costs.faith > 0 && costs.mana === 0 && syncretismActive) {
    return ['faith', 'mana'].filter(resource => player.stats[resource] >= costs.faith);
  }
  return [];
};

const set_pending_interaction = (state, type, playerId, details = {}) => {
  state.pendingInteraction = { type, playerId, ...details };
};

const begin_heart_search = (state, player, sourceCard) => {
  const cards = cardEngine.get_search_choices(player.monsterHeart);
  if (cards.length === 0) {
    push_log(state, 'heartSearchEmpty', { playerId: player.id }, player.id);
    return false;
  }
  queue_pending_interaction(state, 'HEART_SEARCH_CHOICE', player.id, {
    sourceCard,
    cards
  });
  return true;
};

const search_heart_for_card = (player, cardIndex, choices) => {
  const card = cardEngine.take_search_choice(player.monsterHeart, cardIndex, choices);
  if (!card) return null;
  player.hand.push(card);
  return card;
};

const queue_pending_interaction = (state, type, playerId, details = {}) => {
  const interaction = { type, playerId, ...details };
  if (!state.pendingInteraction) {
    state.pendingInteraction = interaction;
  } else {
    state.pendingInteractionStack = state.pendingInteractionStack || [];
    state.pendingInteractionStack.push(interaction);
  }
};

const queue_after_current_triggers = (state, type, playerId, details = {}, stackDepth = null) => {
  const interaction = { type, playerId, ...details };
  if (!state.pendingInteraction) {
    state.pendingInteraction = interaction;
  } else {
    state.pendingInteractionStack = state.pendingInteractionStack || [];
    const insertionIndex = Number.isInteger(stackDepth)
      ? Math.min(Math.max(0, stackDepth), state.pendingInteractionStack.length)
      : state.pendingInteractionStack.length;
    state.pendingInteractionStack.splice(insertionIndex, 0, interaction);
  }
};

const apply_discard_target = (state, target) => {
  switch (target.kind) {
    case 'field': {
      const owner = state.players[target.playerId];
      const card = owner?.fieldZones?.[target.index];
      if (!card) return false;
      owner.fieldZones[target.index] = null;
      owner.reliquary.push(card);
      if (card.effectType === 'TREASURE_DISCARD_SPELL_MODIFIER') {
        queue_geoglyph_choice(state, owner.id, card);
      }
      return true;
    }
    case 'geomancy': {
      const topCard = state.centerAbodes?.[target.index]?.geomancyOnTop;
      if (!topCard) return false;
      return Boolean(remove_top_geomancy(state, target.index));
    }
    default:
      return false;
  }
};

const continue_after_discard = (state, continuation, discarded) => {
  if (!continuation) return;
  switch (continuation.type) {
    case 'CONTINUE_CARD_RESOLUTION':
      queue_card_continuation(
        state,
        state.players[continuation.playerId],
        continuation.card,
        continuation.options || {}
      );
      break;
    case 'MOAI_AFTER_DISCARD': {
      if (!discarded) break;
      const player = state.players[continuation.playerId];
      const fieldSlots = player.fieldZones.flatMap((card, index) => card ? [] : [index]);
      if (player.reliquary.length > 0 && fieldSlots.length > 0) {
        queue_after_current_triggers(state, 'MOAI_SET_CHOICE', player.id, {
          cards: cardEngine.get_search_choices(player.reliquary),
          fieldSlots
        }, continuation.stackDepth);
      }
      break;
    }
    case 'RESUME_ATTACK_EFFECT':
      if (state.pendingInteraction) {
        queue_after_current_triggers(
          state,
          'RESUME_ATTACK_EFFECT',
          continuation.playerId,
          continuation,
          continuation.options?.resumeStackDepth
        );
      } else {
        resolve_card_effect(
          state,
          state.players[continuation.playerId],
          continuation.card,
          null,
          continuation.options || {}
        );
      }
      break;
    case 'WIND_STORM_NEXT':
      resolve_wind_storm_targets(state, continuation, discarded);
      break;
    case 'MANA_BOLT_DAMAGE':
      cardEngine.resolve_discard_and_damage_effect(
        state,
        state.players[continuation.playerId],
        continuation.card,
        continuation.opponentId,
        {
          resolve_damage: (currentState, player, card, opponentId) => (
            resolve_scaled_spell_damage(
              currentState,
              player,
              currentState.players[opponentId],
              opponentId,
              card
            ).resolvedValue
          )
        },
        true
      );
      break;
    default:
      break;
  }
};

const attempt_effect_discard = (state, target, continuation, declinedPlayers = []) => {
  const laddyPlayerId = ['p1', 'p2'].find(playerId => (
    !declinedPlayers.includes(playerId)
      && state.players[playerId].monster?.id === 'M019'
      && state.players[playerId].stats.vitality >= 2
  ));
  if (laddyPlayerId) {
    set_pending_interaction(state, 'LADDY_DISCARD_CHOICE', laddyPlayerId, {
      target,
      continuation,
      declinedPlayers
    });
    return null;
  }
  return apply_discard_target(state, target);
};

const get_moai_discard_targets = (state, playerId) => {
  const player = state.players[playerId];
  const hasOpenField = player.fieldZones.some(card => !card);
  return get_field_discard_targets(state).filter(target => {
    const reliquaryAfterDiscard = player.reliquary.length
      + (target.playerId === playerId ? 1 : 0);
    const fieldAfterDiscard = hasOpenField
      || (target.kind === 'field' && target.playerId === playerId);
    return reliquaryAfterDiscard > 0 && fieldAfterDiscard;
  });
};

const queue_card_continuation = (state, player, card, options) => {
  if (state.pendingInteraction) {
    queue_after_current_triggers(
      state,
      'CONTINUE_CARD_RESOLUTION',
      player.id,
      { card, options },
      options.resumeStackDepth
    );
    return true;
  }
  return continue_card_resolution(state, player, card, options);
};

const resolve_wind_storm_targets = (state, continuation, discarded = false) => {
  const { targets, nextIndex, destroyed, playerId, targetPlayerId, preventDamage, reflectDamage } = continuation;
  const currentDestroyed = destroyed + (discarded ? 1 : 0);
  if (nextIndex < targets.length) {
    const target = targets[nextIndex];
    const discardTarget = target.playerId === 'abode'
      ? {
        kind: 'geomancy',
        playerId: state.centerAbodes[target.index]?.geomancyOnTop?.controllerId,
        index: target.index
      }
      : { kind: 'field', playerId: target.playerId, index: target.index };
    const result = cardEngine.resolve_discard_choice(state, discardTarget,
      get_field_discard_targets(state), {
      type: 'WIND_STORM_NEXT',
      ...continuation,
      nextIndex: nextIndex + 1,
      destroyed: currentDestroyed
      }, {
        attempt_discard: (...args) => attempt_effect_discard(...args)
      });
    if (result === null) return;
    resolve_wind_storm_targets(state, {
      ...continuation,
      nextIndex: nextIndex + 1,
      destroyed: currentDestroyed
    }, result);
    return;
  }
  const damage = preventDamage ? 0 : currentDestroyed;
  if (reflectDamage) state.reflectNextSpellDamage = true;
  deal_spell_damage(
    state,
    state.players[playerId],
    continuation.card,
    targetPlayerId,
    damage,
    {
      details: SPELL_DAMAGE_LOG_TEMPLATES.windStormDetails
        .replace('{count}', currentDestroyed)
    }
  );
};

const pay_card_cost = (state, player, card) => {
  if (!can_pay_card_cost(player, card)) return null;
  const costs = get_card_costs(player, card);
  if (!spend_mana(player, costs.mana, state) || !spend_faith(player, costs.faith, state)) {
    throw new Error('Card cost validation and payment became inconsistent.');
  }
  if (costs.vitality > 0) lose_vitality(player, costs.vitality, state);
  return costs;
};

const pay_card_cost_with_resource = (state, player, card, resource) => {
  if (!can_pay_card_cost(player, card)) return null;
  const costs = get_card_costs(player, card);
  const amount = costs.mana || costs.faith;
  if (!['mana', 'faith'].includes(resource)
      || (costs.mana > 0 && costs.faith > 0)
      || !spend_mana(player, resource === 'mana' ? amount : 0, state)
      || !spend_faith(player, resource === 'faith' ? amount : 0, state)) {
    throw new Error('Card cost validation and selected payment became inconsistent.');
  }
  if (costs.vitality > 0) lose_vitality(player, costs.vitality, state);
  return { mana: resource === 'mana' ? amount : 0, faith: resource === 'faith' ? amount : 0, vitality: costs.vitality };
};

const resume_suspended_interaction = (state) => {
  if (!state.pendingInteraction && state.pendingInteractionStack?.length) {
    state.pendingInteraction = state.pendingInteractionStack.pop();
  }
};

const resolve_custom_card_effect = (state, player, card, opponent, opponentId, options) => {
  switch (card.handlerName) {
    case "handle_pure_field": // Pure Field
    case "handle_nazaar": // Nazaar
    case "handle_abjuration_field": // Abjuration Field
    case "handle_bomb_trap": // Bomb Trap
    case "handle_bait_trap": // Bait Trap G
    case "handle_counter_attack": // Counter Attack
      push_log(state, 'responseWindowOnly', { cardName: card.name }, player.id);
      break;
    case "handle_adrenaline": // Adrenaline
      push_log(state, 'damageResponseOnly', { cardName: card.name }, player.id);
      break;
    case "handle_mana_burn": { // Mana Burn?
      const drainAmount = Math.max(0, (options.paidMana || 0) - 2);
      queue_pending_interaction(state, 'MANA_BURN_STAT_CHOICE', player.id, {
        card,
        targetPlayerId: opponentId,
        amount: drainAmount,
        stats: ['faith', 'mana', 'power', 'resolve', 'speed']
      });
      return null;
    }
    case "handle_venus_light": { // Venus's Light
      options.spellDamageLogged = true;
      const damage = deal_spell_damage(state, player, card, opponentId, 5);
      [player, opponent].forEach(target => mill_cards(target, 1));
      return damage;
    }
    case "handle_space_shooter": { // Space Shooter
      const damageEffects = {
        preventDamage: Boolean(state.preventNextDamage),
        reflectDamage: Boolean(state.reflectNextSpellDamage)
      };
      state.preventNextDamage = false;
      state.reflectNextSpellDamage = false;
      set_pending_interaction(state, 'SPACE_SHOOTER_TARGETS', player.id, {
        card,
        targetPlayerId: opponentId,
        ...damageEffects,
        targets: get_space_shooter_targets(state)
      });
      return null;
    }
    case "handle_extinguish_life": { // Extinguish Life
      set_pending_interaction(state, 'EXTINGUISH_VITALITY_CHOICE', player.id, {
        card,
        maxVitality: Math.max(0, player.stats.vitality - 1)
      });
      return null;
    }
    case "handle_necromancy": { // Necromancy x10
      const reliquaryCount = player.reliquary.length;
      options.spellDamageLogged = true;
      return deal_spell_damage(state, player, card, opponentId, reliquaryCount);
    }
    case "handle_thunder_storm": { // Thunder Storm
      const allowedAlignments = card.params?.alignments
        || ['WATER', 'MOUNTAIN', 'METAL'];
      const fieldAlignments = allowedAlignments.flatMap(alignment => (
        Array(count_effective_alignment(state, { fieldZones: [] }, alignment)).fill(alignment)
      ));
      ['p1', 'p2'].forEach(playerId => {
        state.players[playerId].fieldZones.forEach(card => {
          if (!card || card.isFaceDown) return;
          const alignment = card.alignment || card.params?.alignment || card.chosenAlignment;
          if (allowedAlignments.includes(alignment)) fieldAlignments.push(alignment);
        });
      });
      const stormRolls = roll_dice_for_player(player, 4, fieldAlignments.length);
      const damage = stormRolls.filter(roll => roll.value === 4).length;
      options.spellDamageLogged = true;
      return deal_spell_damage(state, player, card, opponentId, damage, {
        roll: format_spell_roll({
          expression: `${fieldAlignments.length}d4`,
          rolls: stormRolls
        })
      });
    }
    case "handle_offerings": {
      const optionsAvailable = [
        ...(player.stats.mana > 0 ? ['mana'] : []),
        ...(player.stats.faith > 0 ? ['faith'] : []),
        ...(player.stats.vitality > 1 ? ['vitality'] : [])
      ];
      if (optionsAvailable.length === 0) return 0;
      queue_pending_interaction(state, 'RESOURCE_CHOICE', player.id, {
        card,
        choices: optionsAvailable,
        multiple: true
      });
      return null;
    }
    case "handle_wind_storm": { // Wind Storm
      const damageEffects = {
        preventDamage: Boolean(state.preventNextDamage),
        reflectDamage: Boolean(state.reflectNextSpellDamage)
      };
      state.preventNextDamage = false;
      state.reflectNextSpellDamage = false;
      set_pending_interaction(state, 'WIND_STORM_TARGETS', player.id, {
        card,
        targetPlayerId: opponentId,
        stackDepth: options.resumeStackDepth,
        ...damageEffects,
        targets: ['p1', 'p2'].flatMap(playerId => state.players[playerId].fieldZones.flatMap((fieldCard, index) => (
          fieldCard ? [{ playerId, index, name: fieldCard.name }] : []
        ))).concat(state.centerAbodes.flatMap((abode, index) => (
          abode.geomancyOnTop
            ? [{ playerId: 'abode', ownerId: abode.geomancyOnTop.controllerId, index, name: abode.geomancyOnTop.name }]
            : []
        )))
      });
      return null;
    }
    default:
      push_log(state, 'unimplementedHandler', { handlerName: card.handlerName, cardName: card.name });
      return null;
  }
};

const find_card_reactions = (state, player, card) => {
  const opponentId = player.id === 'p1' ? 'p2' : 'p1';
  const event = ['ATTACK', 'INSTANT', 'SPELL'].includes(card.subType) ? card.subType : null;
  const isDamaging = card.subType === 'ATTACK'
    || card.effectType === 'DEAL_SPELL_DAMAGE'
    || card.effectType === 'DISCARD_AND_DAMAGE'
    || [
      'handle_space_shooter',
      'handle_mana_burn',
      'handle_necromancy',
      'handle_extinguish_life',
      'handle_thunder_storm',
      'handle_wind_storm',
      'handle_venus_light',
      'handle_counter_attack'
    ].includes(card.handlerName);
  const causesDiscard = ['DISCARD_AND_DAMAGE', 'DISCARD_FIELD', 'SHUFFLE_AND_DISCARD'].includes(card.effectType)
    || card.handlerName === 'handle_wind_storm';
  const relevantHandlers = [
    ...(event === 'ATTACK' ? ['handle_bomb_trap', 'handle_counter_attack'] : []),
    ...(isDamaging ? ['handle_pure_field'] : []),
    ...(event === 'SPELL' && isDamaging ? ['handle_nazaar'] : []),
    ...(event === 'SPELL' ? ['handle_abjuration_field'] : []),
    ...(causesDiscard ? ['handle_bait_trap'] : [])
  ];
  const opponent = state.players[opponentId];
  const counters = opponent.fieldZones.flatMap((counter, index) => (
    counter?.isFaceDown && relevantHandlers.includes(counter.handlerName)
      ? [{ index, name: counter.name, handlerName: counter.handlerName }]
      : []
  ));
  const fieldInterrupts = opponent.fieldZones.flatMap((fieldCard, index) => (
    fieldCard && !fieldCard.isFaceDown && fieldCard.canInterrupt
      ? [{ index, name: fieldCard.name }]
      : []
  ));
  const hasResponseWindow = (event === 'ATTACK' || event === 'INSTANT')
    && opponent.fieldZones.some(fieldCard => fieldCard?.isFaceDown || fieldCard?.canInterrupt);
  return {
    opponentId,
    event,
    counters,
    fieldInterrupts,
    hasResponseWindow,
    moaiAvailable: can_use_moai(state, opponentId)
  };
};

const count_present_abodes = state => (state.centerAbodes || []).filter(abode => (
  Boolean(abode.geomancyOnTop || abode.baseAlignment)
)).length;

const begin_attack_ability = (state, player, card, options) => {
  if (options.attackAbilityResolved || card.subType !== 'ATTACK') return false;
  const opponentId = player.id === 'p1' ? 'p2' : 'p1';

  if (player.monster?.id === 'M007') {
    const targets = get_field_discard_targets(state);
    if (targets.length > 0) {
      set_pending_interaction(state, 'HORANGI_DISCARD_CHOICE', player.id, {
        targets,
        card,
        options: { ...options, attackAbilityResolved: true }
      });
      return true;
    }
  }

  if (player.monster?.id === 'M016') {
    const targets = (state.centerAbodes || []).map((abode, index) => ({
      index,
      name: get_active_alignment(abode)
    }));
    if (targets.length > 0) {
      set_pending_interaction(state, 'SEA_CREATURE_TERRAFORM', player.id, {
        targets,
        card,
        options: { ...options, attackAbilityResolved: true }
      });
      return true;
    }
    if (count_present_abodes(state) < 2) {
      deal_damage(state, player.id, 3, 'ABILITY', { sourceId: opponentId });
    }
  }
  return false;
};

const continue_card_resolution = (state, player, card, options = {}) => {
  options = {
    ...options,
    resumeStackDepth: options.resumeStackDepth ?? (state.pendingInteractionStack?.length || 0)
  };
  if (card.subType === 'SPELL'
      && player.monster?.id === 'M004'
      && player.abilityCounters?.mahoragaSpellTurn !== state.turnNumber) {
    player.abilityCounters = player.abilityCounters || {};
    player.abilityCounters.mahoragaSpellTurn = state.turnNumber;
    const opponentId = player.id === 'p1' ? 'p2' : 'p1';
    deal_damage(state, opponentId, 1, 'SPELL', { sourceId: player.id });
    push_log(state, 'mahoragaDamage', {}, player.id);
    options = { ...options, mahoragaTriggered: true };
    if (state.pendingInteraction) {
      queue_pending_interaction(state, 'CONTINUE_CARD_RESOLUTION', player.id, { card, options });
      return true;
    }
  }

  if (begin_attack_ability(state, player, card, options)) return true;

  const { opponentId, event, counters, fieldInterrupts, hasResponseWindow, moaiAvailable } = find_card_reactions(state, player, card);
  if (counters.length > 0 || fieldInterrupts.length > 0 || hasResponseWindow || moaiAvailable) {
    set_pending_interaction(state, 'REACTION', opponentId, {
      event,
      sourcePlayerId: player.id,
      card,
      paidMana: options.paidMana,
      paidFaith: options.paidFaith,
      allowInterruptPlays: GAME_RULES.ENABLE_OPPONENT_INTERRUPT_PLAYS,
      counters,
      fieldInterrupts,
      moaiAvailable,
      passOnly: counters.length === 0 && fieldInterrupts.length === 0
    });
    push_log(state, 'cardDeclared', {
      playerId: player.id,
      cardName: card.name,
      opponentId
    }, opponentId);
    return true;
  }
  resolve_card_effect(state, player, card, null, options);
  if (state.preventNextDamage || state.reflectNextSpellDamage) {
    state.preventNextDamage = false;
    state.reflectNextSpellDamage = false;
  }
  return true;
};

const resolve_card_effect = (state, player, card, target = null, options = {}) => {
  const opponentId = player.id === 'p1' ? 'p2' : 'p1';
  const opponent = state.players[opponentId];
  let resolvedValue = 0;
  options = {
    ...options,
    resumeStackDepth: options.resumeStackDepth ?? (state.pendingInteractionStack?.length || 0)
  };

  if (!options.costPaid) {
    const paidCosts = pay_card_cost(state, player, card);
    if (!paidCosts) {
      push_log(state, 'insufficientResources', { playerId: player.id, cardName: card.name }, player.id);
      return false;
    }
    options = {
      ...options,
      costPaid: true,
      paidMana: paidCosts.mana,
      paidFaith: paidCosts.faith,
      paidVitality: paidCosts.vitality
    };
  }

  if (card.subType === 'ATTACK'
      && opponent.monster?.id === 'M017'
      && !options.toxicSporesResolved) {
    set_pending_interaction(state, 'MUSHROOMIN_TOXIC_SPORES', opponentId, {
      attackerId: player.id,
      card,
      options,
      targets: get_field_discard_targets(state)
    });
    return true;
  }

  // 2. Dispatch Effect
  switch (card.effectType) {
    case "DISCARD_FIELD": {
      const targets = get_field_discard_targets(state);
      if (targets.length > 0) {
        set_pending_interaction(state, 'CARD_FIELD_DISCARD_CHOICE', player.id, {
          card,
          targets
        });
      }
      break;
    }

    case "CHOICE_EFFECT": {
      const choices = card.params?.choices || [];
      const count = card.params?.count || 1;
      if (choices.length === 0 || count < 1 || count > choices.length) break;
      queue_pending_interaction(state, 'CHOICE_EFFECT', player.id, {
        card,
        choices,
        count,
        opponentId
      });
      return true;
    }

    case "SHUFFLE_AND_DISCARD": {
      queue_pending_interaction(state, 'TYPHOON_ABODE_CHOICE', player.id, {
        card,
        targets: get_typhoon_targets(state)
      });
      return true;
    }

    case "DISCARD_AND_DAMAGE": {
      resolvedValue = cardEngine.resolve_discard_and_damage_effect(
        state,
        player,
        card,
        opponentId,
        {
          get_discard_targets: currentState => get_field_discard_targets(currentState),
          queue_discard_choice: (currentState, currentPlayer, sourceCard, targets, continuation) => {
            set_pending_interaction(currentState, 'CARD_FIELD_DISCARD_CHOICE', currentPlayer.id, {
              card: sourceCard,
              targets,
              continuation
            });
          },
          resolve_damage: (currentState, currentPlayer, sourceCard, targetId) => (
            resolve_scaled_spell_damage(
              currentState,
              currentPlayer,
              currentState.players[targetId],
              targetId,
              sourceCard
            ).resolvedValue
          )
        }
      );
      if (state.pendingInteraction) return true;
      options.spellDamageLogged = true;
      break;
    }

    case "ATTACK":
      options.attackLogged = true;
      resolvedValue = cardEngine.resolve_attack(state, player, opponent, card, {
        accuracyDieSides: GAME_RULES.DICE_ACCURACY_CHECK,
        roll_dice_for_player,
        parse_dice_expression,
        get_stat,
        count_alignment: (source, alignment) => (
          count_effective_alignment(state, source, alignment)
        ),
        modify_permanent_stat: (currentState, target, stat, amount) => {
          modifyStat(target, stat, amount);
          update_dynamic_monster_stats(currentState);
        },
        resolve_damage,
        heal_vitality,
        clear_calculation_stats: (attacker, defender) => {
          clear_temp_stats(attacker);
          clear_temp_stats(defender);
        }
      });
      break;

    case "DEAL_SPELL_DAMAGE": {
      const spellResolution = resolve_scaled_spell_damage(state, player, opponent, opponentId, card);
      resolvedValue = spellResolution.resolvedValue;
      options.spellDamageLogged = spellResolution.spellDamageLogged;
      break;
    }

    case "HEAL": {
      const healing = cardEngine.resolve_healing_effect(card, player, {
        count_alignment: (source, alignment) => (
          count_effective_alignment(state, source, alignment)
        ),
        parse_dice_expression,
        roll_dice_for_player
      });
      if (healing !== null) {
        resolvedValue = healing;
        heal_vitality(player, resolvedValue, state);
      }
      break;
    }

    case "DRAW":
      resolvedValue = card.params?.count || 1;
      draw_cards(state, player, resolvedValue);
      break;

    case "MODIFY_DRAW":
      if (card.params?.targetPhase === 'next_turn_start'
          && Number.isInteger(card.params?.targetHandSize)) {
          player.drawModifiers = player.drawModifiers || [];
          player.drawModifiers.push({
            id: card.id,
            target: 'TURN_START_DRAW',
            operation: 'SET_HAND_TARGET',
            value: card.params.targetHandSize,
            remainingUses: 1
          });
      }
      break;

    case "DRAW_PENALTY":
      // Properly accumulates penalties (e.g., Psychic Damage stacking)
      resolvedValue = card.params?.amount || 1;
      opponent.drawModifiers = opponent.drawModifiers || [];
      opponent.drawModifiers.push({
        id: card.id,
        target: 'TURN_START_DRAW',
        operation: 'SUBTRACT',
        value: resolvedValue,
        remainingUses: 1
      });
      break;

    case "DEBUFF_OPPONENT": {
      opponent.drawModifiers = opponent.drawModifiers || [];
      if (card.params?.drawReduction) {
        opponent.drawModifiers.push({
          id: card.id,
          target: 'TURN_START_DRAW',
          operation: 'SUBTRACT',
          value: card.params.drawReduction,
          remainingUses: 1
        });
      }
      opponent.flags.spellDamageAtTurnStart = opponent.flags.spellDamageAtTurnStart || [];
      opponent.flags.spellDamageAtTurnStart.push({
        sourcePlayerId: player.id,
        card,
        amount: card.params?.delayedSpellDamage || 0
      });
      break;
    }

    case "TREASURE_ALIGNMENT_CHOICE":
      set_pending_interaction(state, 'TREASURE_ALIGNMENT_CHOICE', player.id, {
        card,
        alignments: GAME_ALIGNMENTS
      });
      return;

    case "GAIN_RESOURCE":
      {
        const resourceEffect = cardEngine.resolve_resource_effect(
          card,
          player,
          {
            count_alignment: (source, alignment) => (
              count_effective_alignment(state, source, alignment)
            ),
            parse_dice_expression,
            roll_dice_for_player
          },
          options.resourceChoice
        );
        if (resourceEffect?.choices) {
          set_pending_interaction(state, 'RESOURCE_CHOICE', player.id, {
            card,
            options,
            choices: resourceEffect.choices
          });
          return true;
        }
        if (resourceEffect) {
          resolvedValue = resourceEffect.amount;
          if (resourceEffect.resource === 'faith') gain_faith(player, resolvedValue, state);
          else gain_mana(player, resolvedValue, state);
        }
      }
      break;

    case "MODIFY_STAT": {
      const statEffect = cardEngine.resolve_stat_effect(card, player, {
        count_alignment: (source, alignment) => (
          count_effective_alignment(state, source, alignment)
        )
      });
      if (statEffect.choices.length > 0) {
        set_pending_interaction(state, 'STAT_CHOICE', player.id, {
          card,
          choices: statEffect.choices,
          amount: statEffect.amount,
          duration: statEffect.changes[0]?.duration || 'turn_calculation'
        });
        return true;
      }
      resolvedValue = statEffect.amount;
      statEffect.changes.forEach(({ stat, amount, duration }) => {
        if (duration === 'permanent') {
          modifyStat(player, stat, amount);
          update_dynamic_monster_stats(state);
        } else {
          apply_temp_stat(player, stat, amount);
        }
      });
      break;
    }

    case "TERRAFORM_AND_ALIGN": {
      const effect = cardEngine.get_terraform_and_align_options(card, {
        alignments: GAME_ALIGNMENTS,
        get_abode_targets: () => (state.centerAbodes || []).flatMap((abode, index) => (
          card.params?.excludeExposedGeomancy && abode.geomancyOnTop
            ? []
            : [{
              index,
              name: abode.baseAlignment,
              availableAlignments: get_available_abode_alignments(state, index)
            }]
        ))
      });
      const availableAlignments = GAME_ALIGNMENTS.filter(alignment => (
        effect.targets.some(target => target.availableAlignments.includes(alignment))
      ));
      set_pending_interaction(state, 'TERRAFORM_AND_ALIGN_CHOICE', player.id, {
        card,
        targets: effect.targets,
        alignments: availableAlignments
      });
      return true;
    }

    case "SHUFFLE_AND_SEARCH": {
      const effect = cardEngine.get_shuffle_and_search_targets(card, {
        get_shuffle_search_targets: targetAlignment => (
          get_shuffle_search_targets(state, targetAlignment)
        )
      });
      if (effect.targets.length > 0) {
        set_pending_interaction(state, 'SHUFFLE_AND_SEARCH_TARGET', player.id, {
          card,
          targets: effect.targets
        });
      }
      break;
    }

    case "CUSTOM_HANDLER":
      // Route complex cards to the exception handler
      resolvedValue = resolve_custom_card_effect(state, player, card, opponent, opponentId, options) ?? 0;
      break;

    default:
      push_log(state, 'fallbackPipeline', { cardName: card.name });
      break;
  }

  // Prevents generic logging if a custom handler wants to handle its own specific log message
  if (!options.spellDamageLogged && !options.attackLogged) {
    if (card.effectType !== "CUSTOM_HANDLER") {
      log_card_effect(state, player, card, target, resolvedValue);
    } else if (!state.pendingInteraction) {
      log_card_effect(state, player, card, target, resolvedValue);
    }
  }
};

const begin_card_resolution = (state, player, card) => {
  state.pendingInteraction ??= null;
  state.pendingInteractionStack ??= [];
  const handlerName = card.handlerName;
  if (handlerName === 'handle_mana_burn') {
    set_pending_interaction(state, 'VARIABLE_MANA_COST', player.id, {
      card,
      maxMana: player.stats.mana
    });
    return true;
  }

  const costs = get_card_costs(player, card);
  const paymentOptions = get_cost_payment_options(player, costs);
  if (paymentOptions.length > 1) {
    set_pending_interaction(state, 'CARD_COST_RESOURCE_CHOICE', player.id, {
      card,
      choices: paymentOptions,
      costs
    });
    return true;
  }
  const paidCosts = paymentOptions.length === 1
    ? pay_card_cost_with_resource(state, player, card, paymentOptions[0])
    : pay_card_cost(state, player, card);
  if (!paidCosts) {
    push_log(state, 'insufficientResources', { playerId: player.id, cardName: card.name }, player.id);
    return false;
  }
  const options = {
    costPaid: true,
    paidMana: paidCosts.mana,
    paidFaith: paidCosts.faith,
    paidVitality: paidCosts.vitality
  };
  return continue_card_resolution(state, player, card, options);
};

const play_interrupt_card = (state, playerId, cardIndex) => {
  const interaction = state.pendingInteraction;
  const player = state.players[playerId];
  if (!GAME_RULES.ENABLE_OPPONENT_INTERRUPT_PLAYS
      || state.phase !== 'BATTLE'
      || !interaction
      || interaction.type !== 'REACTION'
      || interaction.playerId !== playerId
      || state.activePlayer === playerId
      || !Number.isInteger(cardIndex)
      || !player) return false;

  const card = player.hand[cardIndex];
  if (!card?.canInterrupt || !can_pay_card_cost(player, card)) return false;

  state.pendingInteractionStack = state.pendingInteractionStack || [];
  state.pendingInteractionStack.push(interaction);
  state.pendingInteraction = null;
  discard_from_hand(player, cardIndex);
  const resolved = begin_card_resolution(state, player, card);
  if (resolved) resume_suspended_interaction(state);
  return resolved;
};

const pass_reaction = (state, playerId) => {
  const interaction = state.pendingInteraction;
  if (!interaction || interaction.type !== 'REACTION' || interaction.playerId !== playerId) return false;
  state.pendingInteraction = null;
  if (!interaction.card) return true;
  resolve_card_effect(state, state.players[interaction.sourcePlayerId], interaction.card, null, {
    costPaid: true,
    paidMana: interaction.paidMana,
    paidFaith: interaction.paidFaith
  });
  return true;
};

const activate_counter = (state, playerId, counterIndex) => {
  const interaction = state.pendingInteraction;
  if (!interaction || interaction.type !== 'REACTION' || interaction.playerId !== playerId) return false;
  const player = state.players[playerId];
  const counter = player.fieldZones[counterIndex];
  const isSetCounter = interaction.counters.some(candidate => candidate.index === counterIndex)
    && counter?.isFaceDown;
  const isFaceUpInterrupt = interaction.fieldInterrupts?.some(candidate => candidate.index === counterIndex)
    && counter?.canInterrupt
    && !counter.isFaceDown;
  if (!isSetCounter && !isFaceUpInterrupt) return false;
  player.fieldZones[counterIndex] = null;
  state.pendingInteraction = null;

  const source = state.players[interaction.sourcePlayerId];
  if (isFaceUpInterrupt) {
    interaction.fieldInterrupts = interaction.fieldInterrupts.filter(candidate => candidate.index !== counterIndex);
    state.pendingInteractionStack = state.pendingInteractionStack || [];
    state.pendingInteractionStack.push(interaction);
    if (!begin_card_resolution(state, player, counter)) {
      state.pendingInteractionStack.pop();
      player.fieldZones[counterIndex] = counter;
      state.pendingInteraction = interaction;
      return false;
    }
    player.reliquary.push(counter);
    resume_suspended_interaction(state);
    return true;
  }
  player.reliquary.push(counter);
  const handlerName = counter.handlerName;
  switch (handlerName) {
    case 'handle_adrenaline': {
      queue_pending_interaction(state, 'ADRENALINE_CHOICE', player.id, {
        card: counter,
        damageTaken: interaction.damageTaken,
        amount: interaction.damageTaken,
        choices: ['mana', 'resolve', 'speed'],
        counterActivated: true
      });
      break;
    }
    case 'handle_pure_field': // Pure Field
      state.preventNextDamage = true;
      resolve_card_effect(state, source, interaction.card, null, {
        costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
      });
      state.preventNextDamage = false;
      break;
    case 'handle_nazaar': // Nazaar
      state.reflectNextSpellDamage = true;
      resolve_card_effect(state, source, interaction.card, null, {
        costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
      });
      state.reflectNextSpellDamage = false;
      break;
    case 'handle_bomb_trap': { // Bomb Trap
      const result = roll_dice_for_player(player, GAME_RULES.DICE_ACCURACY_CHECK)[0].value
        - get_stat(source, 'resolve');
      const damage = Math.max(0, result);
      push_log(state, 'bombTrapRoll', { playerId, sourceId: source.id, result }, playerId);
      deal_damage(state, source.id, damage, 'SPELL', { sourceId: playerId });
      const targetVitality = player.stats.vitality;
      push_log(state, 'bombTrapMiss', {
        sourceId: source.id,
        cardName: interaction.card.name,
        sourceSpeed: get_stat(source, 'speed'),
        targetSpeed: get_stat(player, 'speed'),
        targetId: player.id,
        vitality: targetVitality
      }, source.id);
      state.pendingInteraction = null;
      return true;
    }
    case 'handle_abjuration_field': { // Abjuration Field
      const resource = interaction.card.cost?.mana !== undefined ? 'mana' : 'faith';
      const baseCost = interaction.card.cost?.[resource];
      const paidCost = typeof baseCost === 'number'
        ? get_effective_cost(source, baseCost, resource, interaction.card.cost?.discountScaling, interaction.card.subType)
        : (resource === 'mana' ? interaction.paidMana : interaction.paidFaith) || 0;
      const required = paidCost * 2;
      if (player.stats[resource] >= required) {
        if (resource === 'mana') spend_mana(player, required, state);
        else spend_faith(player, required, state);
        push_log(state, 'negatedCard', {
          playerId,
          required,
          resource,
          cardName: interaction.card.name
        }, playerId);
      } else {
        push_log(state, 'unpaidNegation', {
          playerId,
          required,
          resource,
          cardName: interaction.card.name
        }, playerId);
        resolve_card_effect(state, source, interaction.card, null, {
          costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
        });
      }
      break;
    }
    case 'handle_counter_attack': { // Counter Attack
      const attacks = cardEngine.get_search_choices(player.monsterHeart, {
        filter: candidate => candidate.subType === 'ATTACK'
      });
      set_pending_interaction(state, 'COUNTER_ATTACK_SEARCH', playerId, {
        attacks,
        sourcePlayerId: interaction.sourcePlayerId,
        sourceCard: interaction.card,
        sourceOptions: {
          costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
        }
      });
      if (attacks.length === 0) {
        push_log(state, 'noAttackCards', { playerId }, playerId);
        state.pendingInteraction = null;
        resolve_card_effect(state, source, interaction.card, null, {
          costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
        });
      }
      break;
    }
    case 'handle_bait_trap': { // Bait Trap G
      const damage = roll_dice_for_player(player, 8, 1)[0].value;
      deal_damage(state, interaction.sourcePlayerId, damage, 'SPELL', { sourceId: playerId });
      push_log(state, 'counterDamage', {
        counterName: counter.name,
        damage,
        targetId: interaction.sourcePlayerId
      }, playerId);
      if (state.pendingInteraction) {
        state.pendingInteraction.resumeCard = interaction.card;
        state.pendingInteraction.resumePlayerId = interaction.sourcePlayerId;
        state.pendingInteraction.resumeOptions = {
          costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
        };
      } else {
        resolve_card_effect(state, source, interaction.card, null, {
          costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
        });
      }
      break;
    }
    default:
      break;
  }
  push_log(state, 'counterActivated', { playerId, counterName: counter.name }, playerId);
  return true;
};

const activate_moai_from_reaction = (state, playerId) => {
  const interaction = state.pendingInteraction;
  if (interaction?.type !== 'REACTION'
      || interaction.playerId !== playerId
      || !interaction.moaiAvailable) return false;
  state.pendingInteractionStack = state.pendingInteractionStack || [];
  state.pendingInteractionStack.push(interaction);
  state.pendingInteraction = null;
  if (begin_moai_ability(state, playerId)) return true;
  state.pendingInteraction = state.pendingInteractionStack.pop();
  return false;
};

const resolve_pending_interaction = (state, playerId, payload = {}) => {
  const interaction = state.pendingInteraction;
  if (!interaction || interaction.playerId !== playerId) return false;
  const player = state.players[playerId];
  const opponentId = playerId === 'p1' ? 'p2' : 'p1';
  state.pendingInteraction = null;

  switch (interaction.type) {
    case 'CARD_COST_RESOURCE_CHOICE': {
      if (!interaction.choices.includes(payload.resource)) {
        state.pendingInteraction = interaction;
        return false;
      }
      const paidCosts = pay_card_cost_with_resource(state, player, interaction.card, payload.resource);
      if (!paidCosts) {
        state.pendingInteraction = interaction;
        return false;
      }
      continue_card_resolution(state, player, interaction.card, {
        costPaid: true,
        paidMana: paidCosts.mana,
        paidFaith: paidCosts.faith,
        paidVitality: paidCosts.vitality
      });
      break;
    }
    case 'HYPER_SPEED_CHOICE': {
      if (!['ROLL', 'PASS'].includes(payload.choice)) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (payload.choice === 'ROLL') {
        const [roll] = roll_dice_for_player(player, 20, 1);
        if (roll.value === 20) {
          push_log(state, 'hyperSpeedNegated', { playerId }, playerId);
          break;
        }
        push_log(state, 'hyperSpeedFailed', { playerId, roll: roll.value }, playerId);
      }
      resolve_damage(
        state,
        interaction.targetId,
        interaction.amount,
        interaction.damageType,
        interaction.options
      );
      break;
    }
    case 'STAT_CHOICE': {
      const change = interaction.choices.includes(payload.stat)
        ? { stat: payload.stat, amount: interaction.amount, duration: interaction.duration }
        : null;
      if (!change) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (change.duration === 'permanent') {
        modifyStat(player, change.stat, change.amount);
        update_dynamic_monster_stats(state);
      } else {
        apply_temp_stat(player, change.stat, change.amount);
      }
      log_card_effect(state, player, interaction.card, null, change.amount);
      break;
    }
    case 'SHUFFLE_AND_SEARCH_TARGET': {
      const target = interaction.targets.find(candidate => (
        candidate.index === payload.targetIndex && candidate.kind === payload.kind
      ));
      const resolved = cardEngine.resolve_shuffle_and_search_effect(
        state,
        player,
        interaction.card,
        target,
        {
          is_valid_shuffle_target: (currentState, selected) => {
            const abode = currentState.centerAbodes?.[selected.index];
            return interaction.targets.includes(selected)
              && get_active_alignment(abode) === selected.alignment
              && (selected.kind === 'geomancy'
                ? Boolean(abode?.geomancyOnTop)
                : Boolean(abode && !abode.geomancyOnTop));
          },
          shuffle_abode: (currentState, abodeSlot) => shuffle_abode(currentState, abodeSlot),
          shuffle_geomancy: (currentState, abodeSlot) => Boolean(remove_top_geomancy(currentState, abodeSlot)),
          begin_search: (currentState, currentPlayer, sourceCard) => (
            begin_heart_search(currentState, currentPlayer, sourceCard)
          )
        }
      );
      if (!resolved) {
        state.pendingInteraction = interaction;
        return false;
      }
      break;
    }
    case 'HEART_SEARCH_CHOICE': {
      const selectedCard = interaction.cards.find(card => card.index === payload.cardIndex);
      if (!selectedCard || !search_heart_for_card(player, payload.cardIndex, interaction.cards)) {
        state.pendingInteraction = interaction;
        return false;
      }
      push_log(state, 'heartCardAdded', {
        playerId,
        cardName: selectedCard.name,
        sourceName: interaction.sourceCard.name
      }, playerId);
      break;
    }
    case 'RESOURCE_CHOICE': {
      const selectedResources = interaction.multiple ? payload.resources : [payload.resource];
      if (!Array.isArray(selectedResources)
          || selectedResources.length < 1
          || new Set(selectedResources).size !== selectedResources.length
          || selectedResources.some(resource => !interaction.choices.includes(resource))) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (interaction.turnStartTreasure) {
        const resource = selectedResources[0];
        if (selectedResources.length !== 1
            || !interaction.choices.includes(resource)
            || !Number.isInteger(interaction.amount)
            || interaction.amount < 0) {
          state.pendingInteraction = interaction;
          return false;
        }
        if (resource === 'mana') gain_mana(player, interaction.amount, state);
        else if (resource === 'faith') gain_faith(player, interaction.amount, state);
        push_log(state, 'resourceGained', {
          playerId,
          amount: interaction.amount,
          resource,
          cardName: interaction.card.name
        }, playerId);
        const treasures = (player.fieldZones || []).filter(card => (
          card && !card.isFaceDown && is_treasure(card)
            && card.effectType === 'TURN_START_RESOURCE_CHOICE'
        ));
        continue_turn_start(state, player, treasures, interaction.turnStartTreasureIndex + 1);
        break;
      }
      if (interaction.multiple) {
        if (selectedResources.some(resource => (
          resource === 'mana' ? player.stats.mana < 1
            : resource === 'faith' ? player.stats.faith < 1
              : player.stats.vitality <= 1
        ))) {
          state.pendingInteraction = interaction;
          return false;
        }
        selectedResources.forEach(resource => {
          if (resource === 'mana') spend_mana(player, 1, state);
          else if (resource === 'faith') spend_faith(player, 1, state);
          else lose_vitality(player, 1, state);
        });
        draw_cards(state, player, selectedResources.length);
        push_log(state, 'resourceDraw', {
          playerId,
          resources: selectedResources.join(', '),
          cardName: interaction.card.name,
          count: selectedResources.length
        }, playerId);
        break;
      }
      resolve_card_effect(state, player, interaction.card, null, {
        ...interaction.options,
        resourceChoice: payload.resource
      });
      break;
    }
    case 'CHOICE_EFFECT': {
      const selected = payload.choices;
      if (!Array.isArray(selected)
          || selected.length !== interaction.count
          || new Set(selected).size !== selected.length
          || selected.some(choice => !interaction.choices.includes(choice))) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (selected.includes('draw')) draw_cards(state, player, 1);
      if (selected.includes('damage')) {
        deal_spell_damage(state, player, interaction.card, interaction.opponentId, 2);
      }
      if (selected.includes('discard')) {
        const targets = get_field_discard_targets(state);
        if (targets.length > 0) {
          queue_pending_interaction(state, 'CARD_FIELD_DISCARD_CHOICE', playerId, {
            card: interaction.card,
            targets
          });
        }
      }
      break;
    }
    case 'TYPHOON_ABODE_CHOICE': {
      const slots = payload.shuffleSlots;
      if (!Array.isArray(slots)
          || slots.length < 1
          || slots.length > 2
          || new Set(slots).size !== slots.length
          || slots.some(index => !Number.isInteger(index)
            || !interaction.targets.some(target => target.index === index))) {
        state.pendingInteraction = interaction;
        return false;
      }
      const targets = slots.map(index => interaction.targets.find(target => target.index === index));
      const stillValid = targets.every(target => {
        const abode = state.centerAbodes[target.index];
        return target.kind === (abode?.geomancyOnTop ? 'geomancy' : 'abode')
          && (target.kind === 'geomancy'
            ? Boolean(abode.geomancyOnTop)
            : Boolean(abode && !abode.geomancyOnTop && abode.baseAlignment));
      });
      if (!stillValid) {
        state.pendingInteraction = interaction;
        return false;
      }
      targets.forEach(target => {
        cardEngine.shuffle_target(state, target, {
          is_valid_shuffle_target: (currentState, selected) => {
            const abode = currentState.centerAbodes?.[selected.index];
            return Boolean(abode)
              && selected.kind === (abode.geomancyOnTop ? 'geomancy' : 'abode')
              && (selected.kind === 'geomancy' || Boolean(abode.baseAlignment));
          },
          shuffle_abode: (currentState, abodeSlot) => shuffle_abode(currentState, abodeSlot),
          shuffle_geomancy: (currentState, abodeSlot) => shuffle_top_geomancy_into_heart(currentState, abodeSlot)
        });
      });
      const discardTargets = get_field_discard_targets(state);
      if (discardTargets.length > 0) {
        queue_pending_interaction(state, 'TYPHOON_DISCARD_CHOICE', playerId, {
          card: interaction.card,
          targets: discardTargets
        });
      }
      break;
    }
    case 'TYPHOON_DISCARD_CHOICE': {
      if (payload.skip === true) break;
      const target = interaction.targets[payload.targetIndex];
      if (!Number.isInteger(payload.targetIndex) || !target) {
        state.pendingInteraction = interaction;
        return false;
      }
      const currentTargets = get_field_discard_targets(state);
      const stillValid = currentTargets.some(current => (
        current.kind === target.kind
        && current.playerId === target.playerId
        && current.index === target.index
      ));
      if (!stillValid) {
        state.pendingInteraction = interaction;
        return false;
      }
      const discarded = cardEngine.resolve_discard_choice(
        state,
        target,
        currentTargets,
        null,
        { attempt_discard: (...args) => attempt_effect_discard(...args) }
      );
      if (discarded === null) return true;
      if (!discarded) {
        state.pendingInteraction = interaction;
        return false;
      }
      push_log(state, 'typhoonDiscard', {
        playerId,
        cardName: target.name,
        faceDown: target.faceDown
      }, playerId);
      break;
    }
    case 'MANA_BURN_STAT_CHOICE': {
      const allowedStats = ['faith', 'mana', 'power', 'resolve', 'speed'];
      if (!interaction.stats.includes(payload.stat)
          || !allowedStats.includes(payload.stat)) {
        state.pendingInteraction = interaction;
        return false;
      }
      const target = state.players[interaction.targetPlayerId];
      const before = target.stats[payload.stat];
      const drained = Math.min(before, interaction.amount);
      if (payload.stat === 'mana') spend_mana(target, drained, state);
      else if (payload.stat === 'faith') spend_faith(target, drained, state);
      else {
        modifyStat(target, payload.stat, -drained);
        update_dynamic_monster_stats(state);
      }
      push_log(state, 'manaBurn', {
        playerId,
        amount: drained,
        stat: payload.stat,
        targetId: interaction.targetPlayerId
      }, playerId);
      break;
    }
    case 'EXTINGUISH_VITALITY_CHOICE': {
      const amount = payload.amount;
      if (!Number.isInteger(amount)
          || amount < 1
          || amount > Math.min(interaction.maxVitality, player.stats.vitality - 1)) {
        state.pendingInteraction = interaction;
        return false;
      }
      lose_vitality(player, amount, state);
      deal_spell_damage(
        state,
        player,
        interaction.card,
        opponentId,
        Math.floor(amount / 2)
      );
      break;
    }
    case 'TERRAFORM_AND_ALIGN_CHOICE': {
      const target = interaction.targets.find(candidate => candidate.index === payload.abodeSlot);
      const alignment = payload.alignment;
      const resolved = target && interaction.alignments.includes(alignment)
        && target.availableAlignments?.includes(alignment)
        && cardEngine.resolve_terraform_and_align_effect(
          state,
          player,
          payload.abodeSlot,
          alignment,
          {
            can_terraform_abode: (currentState, abodeSlot) => (
              Number.isInteger(abodeSlot)
              && interaction.targets.some(candidate => candidate.index === abodeSlot)
              && !(interaction.card.params?.excludeExposedGeomancy
                && currentState.centerAbodes[abodeSlot]?.geomancyOnTop)
            ),
            is_alignment: selectedAlignment => GAME_ALIGNMENTS.includes(selectedAlignment),
            can_align_monster: targetPlayer => Boolean(targetPlayer?.monster),
            set_abode_alignment: (currentState, abodeSlot, selectedAlignment) => (
              set_abode_alignment(currentState, abodeSlot, selectedAlignment)
            ),
            change_monster_alignment: (targetPlayer, selectedAlignment, currentState) => (
              change_monster_alignment(targetPlayer, selectedAlignment, currentState)
            )
          }
        );
      if (!resolved) {
        state.pendingInteraction = interaction;
        return false;
      }
      break;
    }
    case 'TREASURE_ALIGNMENT_CHOICE': {
      if (!GAME_ALIGNMENTS.includes(payload.alignment)
          || !player.fieldZones.includes(interaction.card)
          || interaction.card.isFaceDown) {
        state.pendingInteraction = interaction;
        return false;
      }
      interaction.card.chosenAlignment = payload.alignment;
      push_log(state, 'treasureAlignment', {
        playerId,
        alignment: payload.alignment,
        cardName: interaction.card.name
      }, playerId);
      update_dynamic_monster_stats(state);
      break;
    }
    case 'GEOGlyph_DISCARD_CHOICE': {
      if (!interaction.choices.includes(payload.choice)) {
        state.pendingInteraction = interaction;
        return false;
      }
      state.nextSpellDamageModifier = {
        amount: payload.choice === 'increase' ? interaction.amount : -interaction.amount,
        sourceCard: interaction.card.name
      };
      push_log(state, 'geoglyphChoice', {
        playerId,
        cardName: interaction.card.name,
        choice: payload.choice,
        amount: interaction.amount
      }, playerId);
      break;
    }
    case 'MIMIC_BATTLE_START': {
      const cardIndex = payload.cardIndex;
      const fieldSlot = payload.fieldSlot;
      if (payload.skip === true) {
        push_log(state, 'mimicDeclined', { playerId }, playerId);
      } else {
        const card = interaction.cards.find(candidate => candidate.index === cardIndex)?.card;
        if (!Number.isInteger(cardIndex)
            || !interaction.cards.some(candidate => candidate.index === cardIndex)
            || !Number.isInteger(fieldSlot)
            || !interaction.fieldSlots.includes(fieldSlot)
            || !card) {
          state.pendingInteraction = interaction;
          return false;
        }
        const searchedCard = cardEngine.take_search_choice(player.monsterHeart, cardIndex, interaction.cards);
        if (!searchedCard) {
          state.pendingInteraction = interaction;
          return false;
        }
        searchedCard.isFaceDown = true;
        searchedCard.setByPlayerId = playerId;
        searchedCard.setOnTurnNumber = state.turnNumber;
        player.fieldZones[fieldSlot] = searchedCard;
        push_log(state, 'mimicSearched', { playerId }, playerId);
      }
      break;
    }
    case 'ICHOR_CHOICE': {
      if (typeof payload.useIchor !== 'boolean') {
        state.pendingInteraction = interaction;
        return false;
      }
      if (payload.useIchor) {
        const ichorIndex = player.inventory?.findIndex(item => item.id === 'I013') ?? -1;
        if (player.stats.vitality !== 0 || ichorIndex === -1) {
          state.pendingInteraction = interaction;
          return false;
        }
        player.inventory.splice(ichorIndex, 1);
        player.stats.vitality = interaction.reviveVitality;
        sync_monster_resources_after_vitality_change(player, state);
        push_log(state, 'ichorUsed', { playerId: player.id, vitality: player.stats.vitality }, player.id, true);
      } else {
        push_log(state, 'ichorDeclined', { playerId: player.id }, player.id);
      }
      break;
    }
    case 'DJINN_DRAW_CHOICE': {
      if (!['DRAW', 'WISH'].includes(payload.choice)) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (payload.choice === 'DRAW') {
        draw_at_turn_start(state, player);
      } else {
        player.abilityCounters.djinnWishesUsed += 1;
        set_pending_interaction(state, 'DJINN_WISH_CHOICE', playerId, {
          cards: cardEngine.get_search_choices(player.monsterHeart),
          canSearch: player.monsterHeart.length >= 2
        });
      }
      break;
    }
    case 'DJINN_WISH_CHOICE': {
      if (payload.choice === 'SEARCH') {
        if (!interaction.canSearch
            || !Array.isArray(payload.indices)
            || payload.indices.length !== 2
            || new Set(payload.indices).size !== 2
            || payload.indices.some(index => !Number.isInteger(index))) {
          state.pendingInteraction = interaction;
          return false;
        }
        const searchedCards = cardEngine.take_search_choices(
          player.monsterHeart,
          payload.indices,
          interaction.cards
        );
        if (!searchedCards) {
          state.pendingInteraction = interaction;
          return false;
        }
        player.hand.push(...searchedCards);
        push_log(state, 'djinnSearched', { playerId }, playerId);
      } else if (payload.choice === 'STATS') {
        set_pending_interaction(state, 'DJINN_STAT_CHOICE', playerId, {
          stats: MONSTER_BONUS_STATS,
          remaining: 2
        });
      } else {
        state.pendingInteraction = interaction;
        return false;
      }
      break;
    }
    case 'DJINN_STAT_CHOICE': {
      if (!apply_monster_stat_bonus(player, payload.stat, 1, state)) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (interaction.remaining > 1) {
        set_pending_interaction(state, 'DJINN_STAT_CHOICE', playerId, {
          stats: MONSTER_BONUS_STATS,
          remaining: interaction.remaining - 1
        });
      } else {
        push_log(state, 'djinnStats', { playerId }, playerId);
      }
      break;
    }
    case 'WATER_STAT_CHOICE': {
      if (!apply_monster_stat_bonus(player, payload.stat, 1, state)) {
        state.pendingInteraction = interaction;
        return false;
      }
      const [current, ...remainingChoices] = interaction.choices;
      if (current.remaining > 1) {
        remainingChoices.unshift({ ...current, remaining: current.remaining - 1 });
      }
      if (remainingChoices.length > 0) {
        const next = remainingChoices[0];
        set_pending_interaction(state, 'WATER_STAT_CHOICE', next.playerId, {
          message: interaction.message,
          choices: remainingChoices
        });
      } else {
        push_log(state, 'ayuyuStat', { playerId, stat: payload.stat }, playerId);
      }
      break;
    }
    case 'MONSTER_STAT_CHOICE': {
      if (!apply_monster_stat_bonus(player, payload.stat, 1, state)) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (interaction.remaining > 1) {
        set_pending_interaction(state, 'MONSTER_STAT_CHOICE', playerId, {
          message: interaction.message,
          stats: interaction.stats,
          remaining: interaction.remaining - 1,
          source: interaction.source
        });
      } else {
        push_log(state, 'monsterStatIncreased', {
          playerId,
          stat: payload.stat,
          source: interaction.source || 'a Monster Ability'
        }, playerId);
      }
      if (interaction.resume?.type === 'RESUME_ATTACK_EFFECT' && interaction.remaining <= 1) {
        const resume = interaction.resume;
        resolve_card_effect(state, state.players[resume.playerId], resume.card, null, resume.options || {});
      }
      break;
    }
    case 'DEVA_TERRAFORM': {
      if (payload.cancel === true) return true;
      const abodeSlot = payload.abodeSlot;
      const alignment = payload.alignment;
      if (player.stats.faith < 2
          || !Number.isInteger(abodeSlot)
          || !interaction.targets.some(target => target.index === abodeSlot)
          || !interaction.targets.find(target => target.index === abodeSlot)?.availableAlignments?.includes(alignment)
          || !GAME_ALIGNMENTS.includes(alignment)) {
        state.pendingInteraction = interaction;
        return false;
      }
      spend_faith(player, 2, state);
      set_abode_alignment(state, abodeSlot, alignment);
      push_log(state, 'devaTerraform', { playerId, alignment }, playerId);
      break;
    }
    case 'HORANGI_DISCARD_CHOICE':
    case 'MOAI_DISCARD_CHOICE': {
      const isMoai = interaction.type === 'MOAI_DISCARD_CHOICE';
      const continuation = isMoai
        ? {
          type: 'MOAI_AFTER_DISCARD',
          playerId,
          stackDepth: interaction.stackDepth
        }
        : {
          type: 'CONTINUE_CARD_RESOLUTION',
          playerId,
          card: interaction.card,
          options: interaction.options
        };
      if (payload.skip === true) {
        if (!isMoai) continue_after_discard(state, continuation, false);
      } else {
        const target = interaction.targets[payload.targetIndex];
        if (!Number.isInteger(payload.targetIndex) || !target) {
          state.pendingInteraction = interaction;
          return false;
        }
        const result = cardEngine.resolve_discard_choice(
          state,
          target,
          get_field_discard_targets(state),
          continuation,
          { attempt_discard: (...args) => attempt_effect_discard(...args) }
        );
        if (result === null) return true;
        if (!result) {
          state.pendingInteraction = interaction;
          return false;
        }
        push_log(state, 'monsterAbilityDiscard', {
          playerId,
          cardName: target.name,
          faceDown: target.faceDown
        }, playerId);
        continue_after_discard(state, continuation, true);
      }
      break;
    }
    case 'CARD_FIELD_DISCARD_CHOICE': {
      const target = interaction.targets[payload.targetIndex];
      if (!Number.isInteger(payload.targetIndex) || !target) {
        state.pendingInteraction = interaction;
        return false;
      }
      const discarded = cardEngine.resolve_discard_choice(
        state,
        target,
        get_field_discard_targets(state),
        interaction.continuation || null,
        { attempt_discard: (...args) => attempt_effect_discard(...args) }
      );
      if (discarded === null) return true;
      if (!discarded) {
        state.pendingInteraction = interaction;
        return false;
      }
      push_log(state, 'fieldCardWithEffectDiscarded', {
        playerId,
        cardName: target.name,
        effectName: interaction.card.name,
        faceDown: target.faceDown
      }, playerId);
      continue_after_discard(state, interaction.continuation, true);
      break;
    }
    case 'LADDY_DISCARD_CHOICE': {
      if (typeof payload.prevent !== 'boolean') {
        state.pendingInteraction = interaction;
        return false;
      }
      let discarded = false;
      if (payload.prevent) {
        if (player.stats.vitality < 2) {
          state.pendingInteraction = interaction;
          return false;
        }
        lose_vitality(player, 2, state);
        push_log(state, 'laddyPrevented', { playerId }, playerId);
        continue_after_discard(state, interaction.continuation, false);
      } else {
        const declinedPlayers = [...(interaction.declinedPlayers || []), playerId];
        discarded = cardEngine.resolve_discard_choice(
          state,
          interaction.target,
          get_field_discard_targets(state),
          interaction.continuation,
          { attempt_discard: (...args) => attempt_effect_discard(...args) },
          declinedPlayers
        );
        if (discarded === null) return true;
        if (!discarded) {
          state.pendingInteraction = interaction;
          return false;
        }
        push_log(state, 'laddyDeclined', { playerId }, playerId);
        continue_after_discard(state, interaction.continuation, true);
      }
      break;
    }
    case 'MOAI_SET_CHOICE': {
      const cardIndex = payload.cardIndex;
      const fieldSlot = payload.fieldSlot;
      const card = interaction.cards.find(candidate => candidate.index === cardIndex)?.card;
      if (!Number.isInteger(cardIndex)
          || !interaction.cards.some(candidate => candidate.index === cardIndex)
          || !Number.isInteger(fieldSlot)
          || !interaction.fieldSlots.includes(fieldSlot)
          || !card) {
        state.pendingInteraction = interaction;
        return false;
      }
      const searchedCard = cardEngine.take_search_choice(player.reliquary, cardIndex, interaction.cards);
      if (!searchedCard) {
        state.pendingInteraction = interaction;
        return false;
      }
      searchedCard.isFaceDown = true;
      searchedCard.setByPlayerId = playerId;
      searchedCard.setOnTurnNumber = state.turnNumber;
      player.fieldZones[fieldSlot] = searchedCard;
      push_log(state, 'moaiSet', { playerId, cardName: searchedCard.name }, playerId);
      break;
    }
    case 'SEA_CREATURE_TERRAFORM': {
      const abodeSlot = payload.abodeSlot;
      if (!Number.isInteger(abodeSlot)
          || !interaction.targets.some(target => target.index === abodeSlot)) {
        state.pendingInteraction = interaction;
        return false;
      }
      set_abode_alignment(state, abodeSlot, 'WATER', true);
      if (count_present_abodes(state) < 2) {
        deal_damage(state, playerId, 3, 'ABILITY', { sourceId: playerId });
      }
      queue_card_continuation(
        state,
        player,
        interaction.card,
        interaction.options
      );
      break;
    }
    case 'MUSHROOMIN_TOXIC_SPORES': {
      interaction.targets = get_field_discard_targets(state);
      const resumeAttack = {
        type: 'RESUME_ATTACK_EFFECT',
        playerId: interaction.attackerId,
        card: interaction.card,
        options: { ...interaction.options, toxicSporesResolved: true }
      };
      if (payload.choice === 'DISCARD') {
        const target = interaction.targets?.[payload.targetIndex];
        if (!target) {
          state.pendingInteraction = interaction;
          return false;
        }
        const discarded = cardEngine.resolve_discard_choice(
          state,
          target,
          interaction.targets,
          resumeAttack,
          { attempt_discard: (...args) => attempt_effect_discard(...args) }
        );
        if (discarded === null) return true;
        if (!discarded) {
          state.pendingInteraction = interaction;
          return false;
        }
      } else if (payload.choice === 'DRAW_PENALTY') {
        const attacker = state.players[interaction.attackerId];
        attacker.drawModifiers = attacker.drawModifiers || [];
        attacker.drawModifiers.push({
          id: interaction.card?.id || 'MUSHROOMIN_TOXIC_SPORES',
          target: 'TURN_START_DRAW',
          operation: 'SUBTRACT',
          value: 1,
          remainingUses: 1
        });
      } else if (payload.choice === 'DAMAGE') {
        const parsedDice = parse_dice_expression('1d4');
        const damage = roll_dice_for_player(player, parsedDice.sides, parsedDice.count)
          .reduce((total, roll) => total + roll.value, 0);
        deal_damage(state, interaction.attackerId, damage, 'ABILITY', { sourceId: playerId });
      } else {
        state.pendingInteraction = interaction;
        return false;
      }
      push_log(state, 'toxicSpores', { playerId }, playerId);
      if (state.pendingInteraction) {
        queue_pending_interaction(state, 'RESUME_ATTACK_EFFECT', playerId, resumeAttack);
        return true;
      }
      continue_after_discard(state, resumeAttack, true);
      break;
    }
    case 'CONTINUE_CARD_RESOLUTION': {
      continue_card_resolution(state, player, interaction.card, interaction.options || {});
      break;
    }
    case 'RESUME_ATTACK_EFFECT': {
      continue_after_discard(state, interaction, true);
      break;
    }
    case 'WIND_STORM_NEXT': {
      resolve_wind_storm_targets(state, interaction, payload.discarded);
      break;
    }
    case 'VARIABLE_MANA_COST': {
      const amount = payload.amount;
      if (!Number.isInteger(amount) || amount < 0 || amount > player.stats.mana) {
        state.pendingInteraction = interaction;
        return false;
      }
      spend_mana(player, amount, state);
      continue_card_resolution(state, player, interaction.card, { costPaid: true, paidMana: amount });
      break;
    }
    case 'ITEM_MONSTER_FAN': {
      if (!Array.isArray(payload.indices)
          || payload.indices.some(index => !Number.isInteger(index)
            || !interaction.targets.some(target => target.index === index))) {
        state.pendingInteraction = interaction;
        return false;
      }
      const indices = [...new Set(payload.indices)];
      const discardedCards = cardEngine.take_card_choices(state.river, indices, interaction.targets);
      if (!discardedCards) {
        state.pendingInteraction = interaction;
        return false;
      }
      state.riverDiscard.push(...discardedCards);
      fill_river(state);
      push_log(state, 'monsterFanDiscard', { playerId, count: indices.length }, playerId);
      break;
    }
    case 'ITEM_OFFERING_FRUIT':
    case 'ITEM_LOOKING_GLASS': {
      const index = payload.index;
      if (!Number.isInteger(index) || !interaction.targets.some(target => target.index === index)) {
        state.pendingInteraction = interaction;
        return false;
      }
      const source = interaction.type === 'ITEM_OFFERING_FRUIT' ? state.riverDiscard : state.riverDeck;
      const card = cardEngine.take_search_choice(source, index, interaction.targets);
      if (!card) {
        state.pendingInteraction = interaction;
        return false;
      }
      card.isPublic = true;
      player.draftPool.push(card);
      push_log(state, 'itemDrafted', {
        playerId,
        cardName: card.name,
        itemName: interaction.item.name
      }, playerId);
      break;
    }
    case 'ITEM_LEVEL_UP':
    case 'ITEM_LEVEL_DOWN': {
      const validStats = ['power', 'resolve', 'speed', 'mana', 'faith', 'maxVitality', 'vitality'];
      if (!validStats.includes(payload.stat)) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (interaction.type === 'ITEM_LEVEL_UP') {
        if (payload.stat === 'maxVitality') increase_max_vitality(player, 1, state);
        else apply_monster_stat_bonus(player, payload.stat, 1, state);
      } else if (payload.stat === 'maxVitality') {
        player.stats.maxVitality = Math.max(1, player.stats.maxVitality - 1);
        player.stats.vitality = Math.min(player.stats.vitality, player.stats.maxVitality);
        sync_monster_resources_after_vitality_change(player, state);
      } else if (payload.stat === 'mana') {
        spend_mana(player, 1, state);
      } else if (payload.stat === 'faith') {
        spend_faith(player, 1, state);
      } else {
        player.stats[payload.stat] = Math.max(0, player.stats[payload.stat] - 1);
        if (state.phase === 'BATTLE' && payload.stat === 'vitality') {
          sync_monster_resources_after_vitality_change(player, state);
        }
      }
      push_log(state, 'itemStatChanged', {
        playerId,
        direction: interaction.type === 'ITEM_LEVEL_UP' ? 'increased' : 'decreased',
        stat: payload.stat,
        itemName: interaction.item.name
      }, playerId);
      break;
    }
    case 'ADRENALINE_CHOICE': {
      if (!['mana', 'resolve', 'speed'].includes(payload.stat)) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (!interaction.counterActivated || interaction.card?.handlerName !== 'handle_adrenaline') {
        state.pendingInteraction = interaction;
        return false;
      }
      if (payload.stat === 'mana') gain_mana(player, interaction.damageTaken, state);
      else modifyStat(player, payload.stat, interaction.damageTaken);
      push_log(state, 'adrenaline', {
        playerId,
        amount: interaction.damageTaken,
        stat: payload.stat
      }, playerId);
      if (interaction.resumeCard) {
        resolve_card_effect(state, state.players[interaction.resumePlayerId], interaction.resumeCard, null, interaction.resumeOptions || {});
      }
      break;
    }
    case 'SPACE_SHOOTER_TARGETS': {
      if (!Array.isArray(payload.indices)
          || new Set(payload.indices).size !== payload.indices.length
          || payload.indices.some(index => !Number.isInteger(index)
            || !interaction.targets.some(target => target.index === index)
            || !get_space_shooter_targets(state).some(target => target.index === index))) {
        state.pendingInteraction = interaction;
        return false;
      }
      const indices = [...payload.indices];
      let destroyed = 0;
      indices.forEach(index => {
        const activeTarget = get_space_shooter_targets(state).find(target => target.index === index);
        if (!activeTarget) return;
        const shuffled = cardEngine.shuffle_target(state, activeTarget, {
          is_valid_shuffle_target: (currentState, selected) => (
            get_space_shooter_targets(currentState).some(current => (
              current.index === selected.index && current.kind === selected.kind
            ))
          ),
          shuffle_abode: (currentState, abodeSlot) => shuffle_abode(currentState, abodeSlot),
          shuffle_geomancy: (currentState, abodeSlot) => (
            shuffle_top_geomancy_into_heart(currentState, abodeSlot)
          )
        });
        if (shuffled) destroyed++;
      });
      const damage = interaction.preventDamage ? 0 : destroyed;
      if (interaction.reflectDamage) state.reflectNextSpellDamage = true;
      deal_spell_damage(
        state,
        state.players[playerId],
        interaction.card,
        opponentId,
        damage,
        {
          details: SPELL_DAMAGE_LOG_TEMPLATES.spaceShooterDetails
            .replace('{count}', destroyed)
        }
      );
      break;
    }
    case 'WIND_STORM_TARGETS': {
      if (!Array.isArray(payload.targets)
          || payload.targets.some(target => !target
            || !interaction.targets.some(available => (
              available.playerId === target.playerId && available.index === target.index
            )))) {
        state.pendingInteraction = interaction;
        return false;
      }
      const targets = payload.targets.map(target => ({ ...target }));
      resolve_wind_storm_targets(state, {
        targets,
        nextIndex: 0,
        destroyed: 0,
        card: interaction.card,
        playerId,
        targetPlayerId: opponentId,
        preventDamage: interaction.preventDamage,
        reflectDamage: interaction.reflectDamage,
        stackDepth: interaction.stackDepth
      });
      break;
    }
    case 'COUNTER_ATTACK_SEARCH': {
      const index = payload.index;
      const attack = cardEngine.take_search_choice(player.monsterHeart, index, interaction.attacks);
      if (attack?.subType !== 'ATTACK') {
        state.pendingInteraction = interaction;
        return false;
      }
      player.reliquary.push(attack);
      push_log(state, 'counterAttack', { playerId, attackName: attack.name }, playerId);
      resolve_card_effect(state, player, attack);
      if (state.pendingInteraction) {
        state.pendingInteraction.resumeCard = interaction.sourceCard;
        state.pendingInteraction.resumePlayerId = interaction.sourcePlayerId;
        state.pendingInteraction.resumeOptions = interaction.sourceOptions;
      } else {
        resolve_card_effect(state, state.players[interaction.sourcePlayerId], interaction.sourceCard, null, interaction.sourceOptions || {});
      }
      break;
    }
    default:
      break;
  }
  resume_suspended_interaction(state);
  return true;
};

const can_pass_reaction = (state, playerId) => state.pendingInteraction?.type === 'REACTION'
  && state.pendingInteraction.playerId === playerId;

const resolve_reaction = (state, playerId, counterIndex) => {
  const resolved = counterIndex === null || counterIndex === undefined
    ? pass_reaction(state, playerId)
    : activate_counter(state, playerId, counterIndex);
  if (resolved) resume_suspended_interaction(state);
  return resolved;
};

const respond_to_reaction = (state, playerId, payload = {}) => (
  payload.counterIndex === undefined || payload.counterIndex === null
    ? pass_reaction(state, playerId)
    : activate_counter(state, playerId, payload.counterIndex)
);

module.exports = {
  roll_dice, roll_dice_for_player, roll_work_dice,
  parse_dice_expression, begin_roll_capture, finish_roll_capture, shuffle_array, create_card_deck,
  increase_power, decrease_power, increase_resolve, decrease_resolve, increase_speed, decrease_speed,
  lose_vitality, heal_vitality, increase_max_vitality, resolve_damage, deal_damage,
  gain_mana, spend_mana, gain_faith, spend_faith, gain_gold, spend_gold, gain_xp, spend_xp,
  use_item,
  draw_cards, draw_at_turn_start, start_battle_turn, initialize_battle_abilities,
  resolve_turn_end_effects,
  reshuffle_deck, force_player_damage_at_turn_start,
  fill_river,
  trigger_reaction_window, generic_destroy_to_reliquary, count_effective_alignment,
  get_monster_alignment_count, count_exposed_abode_alignments,
  count_abode_field_alignments, count_total_field_alignments,
  get_absolute_stat_gap, get_cross_stat_gap, get_treasure_stat_bonus, get_effective_stats,
  get_passive_modifiers,
  update_dynamic_monster_stats,
  mill_cards, discard_from_hand, set_card_face_down,
  discard_from_field, get_battle_card_options, place_card_on_field, can_activate_field_card, activate_field_card,
  play_geomancy, discard_geomancy, change_monster_alignment, set_abode_alignment, get_available_abode_alignments, apply_temp_stat, clear_temp_stats,
  get_stat, perform_accuracy_check, resolve_card_effect, begin_card_resolution, can_pay_card_cost,
  activate_monster_ability, activate_moai_from_reaction,
  play_interrupt_card, resolve_pending_interaction, resolve_reaction
};
