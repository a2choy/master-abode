const GAME_RULES = require('./constants');
const helpers = require('./helper');
const cardEngine = require('./card_engine');
const {
  roll_dice,
  begin_roll_capture,
  finish_roll_capture,
  roll_dice_for_player,
  roll_dice_for_player_with_details,
  roll_dice_expression,
  shuffle_array,
  create_card_deck,
  modifyStat,
  increase_power,
  decrease_power,
  increase_resolve,
  decrease_resolve,
  increase_speed,
  decrease_speed,
  parse_and_roll_dice
} = helpers;

const GAME_ELEMENTS = ["WATER", "FOREST", "FIRE", "MOUNTAIN", "METAL", "STAR", "MOON", "SUN"];

const SPELL_DAMAGE_LOG_TEMPLATES = {
  rolled: 'Player {playerId} cast {spellName}: {roll}{details}. Player {targetId} took {damage} spell damage; Vitality {before} → {after}{outcome}.',
  flat: 'Player {playerId} cast {spellName}{details}. Player {targetId} took {damage} spell damage; Vitality {before} → {after}{outcome}.',
  damageOnly: 'Player {targetId} took {damage} spell damage; Vitality {before} → {after}{outcome}.',
  windStormDetails: 'destroyed {count} cards',
  spaceShooterDetails: 'displaced {count} field cards'
};

const format_spell_roll = ({ expression, rolls, total }) => {
  if (!expression || rolls.length === 0) return null;
  const formattedRolls = rolls.map(({ raw, bonus, value }) => (
    bonus
      ? `${raw} ${bonus > 0 ? '+' : '-'} ${Math.abs(bonus)} bonus = ${value}`
      : String(raw)
  ));
  const result = rolls.length === 1
    ? formattedRolls[0]
    : `[${formattedRolls.join(', ')}]${Number.isFinite(total) ? ` = ${total}` : ''}`;
  return `${expression} rolled ${result}`;
};

const format_spell_damage_log = ({
  playerId,
  spellName,
  targetId,
  damage,
  before,
  after,
  roll = null,
  details = ''
}) => {
  const outcome = damage > 0 && after === 0 ? ' (knocked out)' : '';
  const template = roll
    ? SPELL_DAMAGE_LOG_TEMPLATES.rolled
    : spellName
      ? SPELL_DAMAGE_LOG_TEMPLATES.flat
      : SPELL_DAMAGE_LOG_TEMPLATES.damageOnly;
  return template
    .replace('{playerId}', playerId || '')
    .replace('{spellName}', spellName || '')
    .replace('{targetId}', targetId)
    .replace('{damage}', damage)
    .replace('{before}', before)
    .replace('{after}', after)
    .replace('{roll}', roll || '')
    .replace('{details}', details ? ` (${details})` : '')
    .replace('{outcome}', outcome);
};

const get_vitality_policy = (player, state) => {
  const isBattle = state?.phase === 'BATTLE';
  return {
    canOverheal: isBattle && ['Banyan', 'Wisp'].includes(player.monster?.name),
    mirrorsMana: isBattle && player.monster?.name === 'Wisp'
  };
};

const sync_monster_resources_after_vitality_change = (player, state) => {
  if (get_vitality_policy(player, state).mirrorsMana) {
    player.stats.mana = player.stats.vitality;
  }
};

const queue_ichor_choice = (player, state, vitalityBefore) => {
  if (vitalityBefore <= 0
      || player.stats.vitality !== 0
      || !player.inventory?.some(item => item.id === 'I013')
      || !state
      || [state.pendingInteraction, ...(state.pendingInteractionStack || [])].some(interaction => (
        interaction?.type === 'ICHOR_CHOICE' && interaction.playerId === player.id
      ))) return;
  queue_pending_interaction(state, 'ICHOR_CHOICE', player.id, {
    reviveVitality: Math.max(1, Math.floor(player.stats.maxVitality / 2))
  });
};

const lose_vitality = (player, amount, state = null) => {
  const vitalityBefore = player.stats.vitality;
  player.stats.vitality = Math.max(0, vitalityBefore - amount);
  const vitalityLost = vitalityBefore - player.stats.vitality;
  sync_monster_resources_after_vitality_change(player, state);
  queue_ichor_choice(player, state, vitalityBefore);
  return vitalityLost;
};

const heal_vitality = (player, amount, state = null) => {
  const vitalityBefore = player.stats.vitality;
  const policy = get_vitality_policy(player, state);
  player.stats.vitality = policy.canOverheal
    ? player.stats.vitality + amount
    : Math.min(player.stats.maxVitality, player.stats.vitality + amount);
  sync_monster_resources_after_vitality_change(player, state);
  return player.stats.vitality - vitalityBefore;
};

const increase_max_vitality = (player, amount, state = null) => {
  player.stats.maxVitality += amount;
  heal_vitality(player, 1, state);
};

// ==========================================
// REWRITTEN STAT GAPS & DAMAGE UTILITIES
// ==========================================

const get_stat = (target, stat) => target.stats[stat] + (target.tempStats?.[stat] || 0);

// Returns signed value (positive if A > B, negative if B > A)
const get_stat_gap = (playerA, playerB, statName) => {
  return get_stat(playerA, statName) - get_stat(playerB, statName);
};

const get_absolute_stat_gap = (playerA, playerB, statName) => (
  Math.abs(get_stat_gap(playerA, playerB, statName))
);

// Returns signed value (positive if A's stat > B's stat)
const get_cross_stat_gap = (playerA, statNameA, playerB, statNameB) => {
  return get_stat(playerA, statNameA) - get_stat(playerB, statNameB);
};

const get_passive_bonus = (player, target) => (player.inventory || [])
  .filter(item => item.effectType === 'PASSIVE_MODIFIER' && item.params?.target === target)
  .reduce((bonus, item) => bonus + (Number(item.params?.value) || 0), 0);

const get_attack_damage_bonus = source => get_passive_bonus(source, 'attack_damage');

const apply_damage_prevention_and_reflection = (state, targetId, type, sourceId, amount) => {
  let finalTargetId = targetId;
  let finalAmount = amount;
  if (state.phase === 'BATTLE'
      && GAME_RULES.BATTLE_FIRST_TURN_DAMAGE_IMMUNITY
      && state.turnNumber === 1) {
    finalAmount = 0;
  }
  if (state.preventNextDamage) {
    finalAmount = 0;
    state.preventNextDamage = false;
  } else if (state.reflectNextSpellDamage && type === 'SPELL') {
    finalTargetId = sourceId || (targetId === 'p1' ? 'p2' : 'p1');
    state.reflectNextSpellDamage = false;
  }
  return { targetId: finalTargetId, amount: finalAmount };
};

const apply_damage_reduction = (target, type, amount) => {
  let reducedAmount = amount;
  if (target.monster?.name === 'Armor' && reducedAmount >= 2) reducedAmount -= 1;
  if (type === 'ATTACK'
      && target.monster?.name === 'Celestial Maiden'
      && reducedAmount > 0) reducedAmount = 1;
  return reducedAmount;
};

const resolve_damage_taken_triggers = (state, target, type, damageTaken) => {
  if (damageTaken > 0 && type === 'SPELL' && target.monster?.name === 'Salamander') {
    queue_monster_stat_choice(state, target.id, 'Salamander gained +1 to a chosen stat after taking Spell damage.');
  }
  if (damageTaken <= 0 || !target?.fieldZones) return;
  const adrenalineSlot = target.fieldZones.findIndex(card => card?.isFaceDown && card.handlerName === 'handle_adrenaline');
  if (adrenalineSlot === -1) return;
  const [adrenaline] = target.fieldZones.splice(adrenalineSlot, 1, null);
  target.reliquary = target.reliquary || [];
  target.reliquary.push(adrenaline);
  queue_pending_interaction(state, 'ADRENALINE_CHOICE', target.id, {
    damageTaken,
    card: adrenaline
  });
};

const resolve_damage = (state, targetId, amount, type = "ATTACK", options = {}) => {
  let finalAmount = Math.max(0, amount);
  if (type === 'ATTACK' && options.sourceId) {
    const attacker = state.players[options.sourceId];
    finalAmount += get_attack_damage_bonus(attacker || {});
  }

  const damage = apply_damage_prevention_and_reflection(
    state, targetId, type, options.sourceId, finalAmount
  );
  const target = state.players[damage.targetId];
  finalAmount = apply_damage_reduction(target, type, damage.amount);
  const vitalityBefore = target.stats.vitality;
  const damageTaken = lose_vitality(target, finalAmount, state);
  const result = {
    targetId: damage.targetId,
    finalAmount,
    damageTaken,
    vitalityBefore,
    vitalityAfter: target.stats.vitality
  };
  if (!options.suppressLog) {
    const text = type === 'SPELL'
      ? format_spell_damage_log({
        targetId: result.targetId,
        damage: result.damageTaken,
        before: result.vitalityBefore,
        after: result.vitalityAfter
      })
      : `Player ${result.targetId} took ${result.finalAmount} ${type} damage.`;
    state.combatLog.push({ text, pId: result.targetId });
  }
  resolve_damage_taken_triggers(state, target, type, damageTaken);
  return result;
};

const deal_damage = (state, targetId, amount, type = "ATTACK", options = {}) => (
  resolve_damage(state, targetId, amount, type, options).finalAmount
);

const deal_spell_damage = (state, player, card, targetId, amount, options = {}) => {
  const result = resolve_damage(state, targetId, amount, 'SPELL', {
    sourceId: player.id,
    suppressLog: true
  });
  state.combatLog.push({
    text: format_spell_damage_log({
      playerId: player.id,
      spellName: card.name,
      targetId: result.targetId,
      damage: result.damageTaken,
      before: result.vitalityBefore,
      after: result.vitalityAfter,
      roll: options.roll || null,
      details: options.details || ''
    }),
    pId: player.id
  });
  return result.finalAmount;
};

const resolve_mana_bolt_damage = (state, player, card, opponentId) => {
  const damageRoll = roll_dice_expression(card.params.damageDice, player);
  return deal_spell_damage(state, player, card, opponentId, damageRoll.total, {
    roll: format_spell_roll(damageRoll)
  });
};

// ==========================================
// DECK & DRAW UTILITIES
// ==========================================

const reshuffle_deck = (state, player) => {
  if (player.reliquary.length === 0) return false;
  player.monsterHeart = shuffle_array([...player.reliquary]);
  player.reliquary = [];
  lose_vitality(player, GAME_RULES.DECKOUT_RESHUFFLE_VITALITY_PENALTY, state);
  state.combatLog.push({ text: `Player ${player.id} reshuffled their Reliquary and took ${GAME_RULES.DECKOUT_RESHUFFLE_VITALITY_PENALTY} vitality fatigue penalty.`, pId: player.id });
  return true;
};

const draw_cards = (state, player, count) => {
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (player.monsterHeart.length === 0) {
      const success = reshuffle_deck(state, player);
      if (!success) break;
    }
    const drawnCard = player.monsterHeart.pop();
    player.hand.push(drawnCard);
    drawn += 1;
    if (resolve_card_draw_triggers(state, player)) break;
  }
  return drawn;
};

const resolve_card_draw_triggers = (state, player) => {
  if (state.phase === 'BATTLE' && player.monster?.name === 'Automobile') {
    gain_mana(player, 1, state);
    return Boolean(state.forceEndTurn);
  }
  return false;
};

const fill_river = (state) => {
  const needed = GAME_RULES.RAISING_RIVER_SIZE - state.river.length;
  if (needed > 0) state.river.push(...state.riverDeck.splice(0, needed));
};

const get_turn_start_draw_count = (player) => {
  let drawCount = GAME_RULES.BATTLE_STARTING_DRAW_COUNT; // Default 2

  // Check card-specific flags or modifiers affecting turn start draws
  if (player.flags?.accumulationActive) {
    // Accumulation sets target hand size to 4
    const needed = Math.max(0, GAME_RULES.ACCUMULATION_DRAW_HAND_TARGET - player.hand.length);
    drawCount = needed;
    player.flags.accumulationActive = false; // Reset for next turn execution
  } else if (player.flags?.latteStonesActive) {
    const needed = Math.max(0, 3 - player.hand.length);
    drawCount = Math.max(drawCount, needed);
  }

  if (player.flags?.drawPenaltyNextTurn) {
    drawCount = Math.max(0, drawCount - player.flags.drawPenaltyNextTurn);
    player.flags.drawPenaltyNextTurn = 0;
  }

  return drawCount;
};

const draw_at_turn_start = (state, player) => {
  const drawCount = get_turn_start_draw_count(player);
  const drawn = draw_cards(state, player, drawCount);
  state.combatLog.push({ text: `Player ${player.id} drew ${drawn} cards at turn start.`, pId: player.id });
  return drawn;
};

const resolve_delayed_spell_damage = (state, player) => {
  const delayedEffects = player.flags?.spellDamageAtTurnStart || [];
  player.flags = player.flags || {};
  player.flags.spellDamageAtTurnStart = [];
  delayedEffects.forEach(effect => {
    const source = state.players[effect.sourcePlayerId];
    if (source && effect.card) {
      deal_spell_damage(state, source, effect.card, player.id, effect.amount);
    }
  });
};

const resolve_turn_start_monster_triggers = state => {
  if (['p1', 'p2'].some(playerId => state.players[playerId].monster?.name === 'Celestial Maiden')) {
    ['p1', 'p2'].forEach(playerId => heal_vitality(state.players[playerId], 1, state));
  }
};

const queue_turn_start_draw_replacement = (state, player) => {
  if (player.monster?.name === 'Djinn'
      && (player.abilityCounters?.djinnWishesUsed || 0) < GAME_RULES.DJINN_MAX_WISHES_PER_BATTLE) {
    player.abilityCounters = player.abilityCounters || { djinnWishesUsed: 0 };
    queue_pending_interaction(state, 'DJINN_DRAW_CHOICE', player.id, {
      message: 'Use Djinn’s Wish instead of drawing, or take the normal turn draw?'
    });
    return true;
  }
  return false;
};

const start_battle_turn = (state, player) => {
  resolve_turn_start_monster_triggers(state);
  resolve_delayed_spell_damage(state, player);
  if (queue_turn_start_draw_replacement(state, player)) return false;
  draw_at_turn_start(state, player);
  return true;
};

const resolve_turn_end_effects = (state, endingPlayer) => {
  const treasureCount = ['p1', 'p2'].reduce((count, playerId) => (
    count + (state.players[playerId].fieldZones || []).filter(card => (
      card && !card.isFaceDown && is_treasure(card)
    )).length
  ), 0);

  (state.centerAbodes || []).forEach(abode => {
    const geomancy = abode.geomancyOnTop;
    if (geomancy?.id !== 'T036'
        || geomancy.controllerId === endingPlayer.id
        || treasureCount <= 0) return;
    const source = state.players[geomancy.ownerId || geomancy.controllerId];
    if (source) deal_spell_damage(state, source, geomancy, endingPlayer.id, treasureCount);
  });
};

const force_player_damage_at_turn_start = (state, player, amount) => {
  lose_vitality(player, amount, state);
  state.combatLog.push({ text: `Player ${player.id} suffered ${amount} forced damage at turn start.`, pId: player.id });
};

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
    state.combatLog.push({ text: `Reaction window opened for Player ${opponentId}.`, pId: opponentId });
  } else {
    callback(false); // Proceed immediately if no responses available
  }
};

// ==========================================
// FIELD & ELEMENT PRESENCE UTILITIES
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

  const waterBefore = get_water_presence_count(state);
  const removed = abode.geomancyOnTop;
  const owner = state.players[removed.controllerId];
  owner?.reliquary.push(removed);
  abode.geomancyOnTop = abode.coveredGeomancies?.pop() || null;
  queue_new_water_presence_choices(state, waterBefore);
  update_dynamic_monster_stats(state);
  return removed;
};

const shuffle_abode = (state, abodeSlot) => {
  const abode = state.centerAbodes?.[abodeSlot];
  if (!abode || abode.geomancyOnTop || !abode.baseElement) return false;
  const waterBefore = get_water_presence_count(state);
  state.abodeDeck = state.abodeDeck || [];
  state.abodeDeck.push(abode.baseElement);
  state.abodeDeck = shuffle_array(state.abodeDeck);
  const replacement = state.abodeDeck.pop();
  if (replacement === undefined) return false;
  abode.baseElement = replacement;
  queue_new_water_presence_choices(state, waterBefore);
  update_dynamic_monster_stats(state);
  return true;
};

const shuffle_top_geomancy_into_heart = (state, abodeSlot) => {
  const abode = state.centerAbodes?.[abodeSlot];
  const geomancy = abode?.geomancyOnTop;
  const ownerId = geomancy?.ownerId || geomancy?.controllerId;
  const owner = state.players?.[ownerId];
  if (!geomancy || !owner) return false;
  const waterBefore = get_water_presence_count(state);
  abode.geomancyOnTop = abode.coveredGeomancies?.pop() || null;
  owner.monsterHeart.push(geomancy);
  owner.monsterHeart = shuffle_array(owner.monsterHeart);
  queue_new_water_presence_choices(state, waterBefore);
  update_dynamic_monster_stats(state);
  return true;
};

const calculate_effective_element_presence = (state, player, element) => {
  const monsterPresence = ['p1', 'p2'].reduce((count, playerId) => (
    count + get_monster_element_presence(state.players[playerId]?.monster, element)
  ), 0);
  const abodePresence = (state.centerAbodes || []).filter(abode => get_active_element(abode) === element).length;
  const fieldPresence = (player.fieldZones || []).filter(card => (
    card?.name === 'Crystal Terrarium' && card.chosenElement === element
  )).length;
  return monsterPresence + abodePresence + fieldPresence;
};

const get_monster_element_presence = (monster, element) => {
  if (!monster || !element) return 0;
  if (monster.alignment !== element && monster.alignment !== 'ALL') return 0;
  return monster.name === 'World Turtle' ? 3 : 1;
};

const get_active_element = abode => abode?.geomancyOnTop
  ? (abode.geomancyOnTop.element || abode.geomancyOnTop.params?.element)
  : abode?.baseElement;

const get_water_presence_count = state => {
  let count = ['p1', 'p2'].reduce((presence, playerId) => (
    presence + get_monster_element_presence(state.players[playerId]?.monster, 'WATER')
  ), 0);
  (state.centerAbodes || []).forEach(abode => {
    if (get_active_element(abode) === 'WATER') count += 1;
  });
  return count;
};

const get_celestial_presence_count = state => {
  const celestialAlignments = ['STAR', 'MOON', 'SUN'];
  const monsterPresence = ['p1', 'p2'].reduce((count, playerId) => (
    count + celestialAlignments.reduce((subtotal, element) => (
      subtotal + get_monster_element_presence(state.players[playerId]?.monster, element)
    ), 0)
  ), 0);
  const abodePresence = (state.centerAbodes || []).filter(abode => (
    celestialAlignments.includes(get_active_element(abode))
  )).length;
  return monsterPresence + abodePresence;
};

const count_matching_exposed_fields = (state, alignment) => (
  (state.centerAbodes || []).filter(abode => get_active_element(abode) === alignment).length
);

const update_dynamic_monster_stats = state => {
  if (!state?.players) return;

  ['p1', 'p2'].forEach(playerId => {
    const player = state.players[playerId];
    if (!player?.stats) return;

    const previousBonuses = player.dynamicMonsterStatBonuses || {};
    const nextBonuses = { power: 0, resolve: 0, speed: 0 };
    const monsterName = player.monster?.name;

    if (state.phase === 'BATTLE' && monsterName === 'Mara') {
      const opponentId = playerId === 'p1' ? 'p2' : 'p1';
      nextBonuses.speed = Math.abs(player.stats.faith - (state.players[opponentId]?.stats?.faith || 0));
    } else if (state.phase === 'BATTLE' && monsterName === 'Garuda') {
      nextBonuses.speed = get_celestial_presence_count(state);
    } else if (state.phase === 'BATTLE' && monsterName === 'Sylph') {
      const matchingAbodes = count_matching_exposed_fields(state, player.monster.alignment);
      nextBonuses.power = matchingAbodes;
      nextBonuses.resolve = matchingAbodes;
    }
    if (state.phase === 'BATTLE') {
      const exposedSanctuaries = (state.centerAbodes || []).filter(
        abode => abode.geomancyOnTop?.id === 'T037'
      ).length;
      nextBonuses.resolve += exposedSanctuaries * 3;
    }

    Object.keys(nextBonuses).forEach(stat => {
      player.stats[stat] = Math.max(
        0,
        player.stats[stat] + nextBonuses[stat] - (previousBonuses[stat] || 0)
      );
    });
    player.dynamicMonsterStatBonuses = nextBonuses;
  });
};

const get_field_discard_targets = state => {
  const targets = ['p1', 'p2'].flatMap(playerId => (
    state.players[playerId].fieldZones.flatMap((card, index) => (
      card ? [{ kind: 'field', playerId, index, name: card.name || 'Field card' }] : []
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

const get_shuffle_search_targets = (state, targetElement) => (
  (state.centerAbodes || []).flatMap((abode, index) => {
    const activeElement = get_active_element(abode);
    if (activeElement !== targetElement) return [];
    if (abode.geomancyOnTop) {
      return [{
        kind: 'geomancy',
        index,
        name: abode.geomancyOnTop.name,
        element: activeElement
      }];
    }
    return [{
      kind: 'abode',
      index,
      name: activeElement,
      element: activeElement
    }];
  })
);

const get_space_shooter_targets = state => (
  (state.centerAbodes || []).flatMap((abode, index) => {
    const element = get_active_element(abode);
    if (!['STAR', 'MOON', 'SUN'].includes(element)) return [];
    return [{
      index,
      element,
      kind: abode.geomancyOnTop ? 'geomancy' : 'abode',
      name: abode.geomancyOnTop?.name || element
    }];
  })
);

const get_typhoon_targets = state => (
  (state.centerAbodes || []).map((abode, index) => ({
    index,
    kind: abode.geomancyOnTop ? 'geomancy' : 'abode',
    name: abode.geomancyOnTop?.name || get_active_element(abode)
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
  state.combatLog.push({
    text: `${playerId} activated Mo’ai’s Secrets of Mo’ai (${player.abilityCounters.moaiActivations}/${GAME_RULES.MOAI_MAX_ACTIVATIONS_PER_BATTLE}).`,
    pId: playerId
  });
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
    if (player.monster?.name === 'Mimic' && player.monsterHeart.length > 0) {
      queue_pending_interaction(state, 'MIMIC_BATTLE_START', playerId, {
        cards: player.monsterHeart.map((card, index) => ({ index, name: card.name })),
        fieldSlots: player.fieldZones.flatMap((card, index) => card ? [] : [index])
      });
    }
  });
};

const get_effective_stats = (state, playerId) => {
  const player = state.players[playerId];
  if (!player?.stats) return null;
  return Object.fromEntries(Object.keys(player.stats).map(stat => (
    [stat, get_stat(player, stat)]
  )));
};

// ==========================================
// GENERAL UTILITIES & ACCURACY
// ==========================================

const resolve_automobile_overload = (target, state) => {
  if (state?.phase !== 'BATTLE'
      || target.monster?.name !== 'Automobile'
      || target.stats.mana < GAME_RULES.AUTOMOBILE_MAX_DRAW_LIMIT) return false;
  const lostMana = target.stats.mana;
  target.stats.mana = 0;
  lose_vitality(target, lostMana, state);
  state.combatLog.push({
    text: `Automobile lost ${lostMana} Mana and Vitality after reaching ${GAME_RULES.AUTOMOBILE_MAX_DRAW_LIMIT} Mana; its turn ends.`,
    pId: target.id,
    important: true
  });
  state.forceEndTurn = true;
  return true;
};

const gain_mana = (target, amount, state = null) => {
  const manaBefore = target.stats.mana;
  target.stats.mana = Math.max(0, manaBefore + amount);
  resolve_mana_change_triggers(target, state, target.stats.mana - manaBefore);
  resolve_automobile_overload(target, state);
  return target.stats.mana;
};

const resolve_mana_change_triggers = (target, state, manaChange) => {
  if (state?.phase !== 'BATTLE' || target.monster?.name !== 'Wisp' || manaChange === 0) return;
  if (manaChange > 0) heal_vitality(target, manaChange, state);
  else lose_vitality(target, -manaChange, state);
};

const spend_mana = (target, amount, state = null) => {
  if (!Number.isFinite(amount) || amount < 0 || target.stats.mana < amount) return false;
  target.stats.mana -= amount;
  resolve_mana_change_triggers(target, state, -amount);
  return true;
};
const gain_faith = (target, amount, state = null) => {
  target.stats.faith = Math.max(0, target.stats.faith + amount);
  if (state) update_dynamic_monster_stats(state);
  return target.stats.faith;
};
const spend_faith = (target, amount, state = null) => {
  if (!Number.isFinite(amount) || amount < 0 || target.stats.faith < amount) return false;
  target.stats.faith -= amount;
  if (state) update_dynamic_monster_stats(state);
  return true;
};
const gain_gold = (target, amount) => {
  const bonus = get_passive_bonus(target, 'gold_gain');
  target.gold += amount + bonus;
  return target.gold;
};
const spend_gold = (target, amount) => target.gold -= amount;
const gain_xp = (target, amount) => {
  const bonus = get_passive_bonus(target, 'xp_gain');
  target.xp += amount + bonus;
  return target.xp;
};
const spend_xp = (target, amount) => target.xp -= amount;

const begin_item_interaction = (state, player, item, type, details = {}) => {
  player.inventory.splice(details.itemIndex, 1);
  const { itemIndex, ...interactionDetails } = details;
  state.pendingInteraction = {
    type,
    playerId: player.id,
    item,
    ...interactionDetails
  };
};

const use_item = (state, player, itemIndex) => {
  if (!Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= player.inventory.length) return false;
  const item = player.inventory[itemIndex];
  if (item.type !== 'Consumable') return false;
  switch (item.id) {
    case 'I001': // Green Tea
      heal_vitality(player, 6, state);
      break;
    case 'I002': // Monster Fan
      if (state.river.length === 0) {
        player.inventory.splice(itemIndex, 1);
        state.combatLog.push({ text: `Player ${player.id} used Monster Fan, but the River was empty.`, pId: player.id });
        return true;
      }
      begin_item_interaction(state, player, item, 'ITEM_MONSTER_FAN', {
        itemIndex,
        targets: state.river.map((card, index) => ({ index, name: card.name }))
      });
      return true;
    case 'I003': { // Seafood Meal
      const healing = parse_and_roll_dice('2d4', player);
      heal_vitality(player, healing, state);
      if (player.stats.vitality === player.stats.maxVitality) {
        player.flags.nextRollBonus = (player.flags.nextRollBonus || 0) + 3;
        state.combatLog.push({ text: `Player ${player.id} healed to maximum Vitality and gained +3 to each die on their next roll/check.`, pId: player.id });
      }
      break;
    }
    case 'I004': // Gourmet Meal
      if (state.phase === 'RAISING') {
        player.flags.extraRaisingTurns = (player.flags.extraRaisingTurns || 0) + 1;
        state.combatLog.push({ text: `Player ${player.id} will take an extra Raising turn.`, pId: player.id });
      } else {
        state.combatLog.push({ text: `Player ${player.id} used Gourmet Meal outside the Raising phase; it had no effect.`, pId: player.id });
      }
      break;
    case 'I005': // Magic Mango
      begin_item_interaction(state, player, item, 'ITEM_LEVEL_UP', { itemIndex });
      return true;
    case 'I006': // Offering Fruit
      if (state.riverDiscard.length === 0) {
        player.inventory.splice(itemIndex, 1);
        state.combatLog.push({ text: `Player ${player.id} used Offering Fruit, but the River Discard was empty.`, pId: player.id });
        return true;
      }
      begin_item_interaction(state, player, item, 'ITEM_OFFERING_FRUIT', {
        itemIndex,
        targets: state.riverDiscard.map((card, index) => ({ index, name: card.name }))
      });
      return true;
    case 'I007': { // Looking Glass
      const targets = state.riverDeck.slice(0, 10).map((card, index) => ({ index, name: card.name }));
      if (targets.length === 0) {
        player.inventory.splice(itemIndex, 1);
        state.combatLog.push({ text: `Player ${player.id} used Looking Glass, but the River Deck was empty.`, pId: player.id });
        return true;
      }
      begin_item_interaction(state, player, item, 'ITEM_LOOKING_GLASS', { itemIndex, targets });
      return true;
    }
    case 'I014': // Mulligan Cube
      return false;
    case 'I016': // Funny Flower
      heal_vitality(player, player.stats.maxVitality, state);
      begin_item_interaction(state, player, item, 'ITEM_LEVEL_DOWN', { itemIndex });
      return true;
    default:
      state.combatLog.push({ text: `${item.name} does not have a usable effect yet.`, pId: player.id });
      return false;
  }

  player.inventory.splice(itemIndex, 1);
  state.combatLog.push({ text: `Player ${player.id} used ${item.name}.`, pId: player.id });
  return true;
};

const mill_cards = (player, count) => {
  for(let i=0; i<count; i++) {
    if(player.monsterHeart.length > 0) player.reliquary.push(player.monsterHeart.pop());
  }
};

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

const discard_from_field = (player, fieldSlot) => {
  if (!Number.isInteger(fieldSlot) || !player.fieldZones[fieldSlot]) return false;
  player.reliquary.push(player.fieldZones[fieldSlot]);
  player.fieldZones[fieldSlot] = null;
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
  state.combatLog.push({
    text: `${player.id} placed ${faceUp ? card.name : 'a face-down card'} in field zone ${fieldSlot + 1}.`,
    pId: player.id
  });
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
  state.combatLog.push({ text: `${playerId} activated ${card.name} from the field.`, pId: playerId });
  return true;
};

const play_geomancy = (player, cardIndex, abodeSlot, state) => {
  const waterBefore = get_water_presence_count(state);
  const geomancy = player.hand.splice(cardIndex, 1)[0];
  const abode = state.centerAbodes[abodeSlot];
  abode.coveredGeomancies = abode.coveredGeomancies || [];
  if (abode.geomancyOnTop) abode.coveredGeomancies.push(abode.geomancyOnTop);
  geomancy.element = geomancy.params?.element;
  geomancy.controllerId = player.id;
  state.centerAbodes[abodeSlot].geomancyOnTop = geomancy;
  queue_new_water_presence_choices(state, waterBefore);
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
  state.combatLog.push({ text: `Player ${playerId} discarded their ${removed.name} from the Field.`, pId: playerId });
  return true;
};

const change_monster_alignment = (player, newElement, state = null) => {
  if (!player?.monster) return false;
  const waterBefore = state ? get_water_presence_count(state) : 0;
  player.monster.alignment = newElement;
  if (state) {
    queue_new_water_presence_choices(state, waterBefore);
    update_dynamic_monster_stats(state);
  }
  return true;
};

const set_abode_element = (state, abodeSlot, element, exposedCard = false) => {
  const abode = state.centerAbodes?.[abodeSlot];
  if (!abode || !GAME_ELEMENTS.includes(element)) return false;
  const waterBefore = get_water_presence_count(state);
  if (exposedCard && abode.geomancyOnTop) abode.geomancyOnTop.element = element;
  else abode.baseElement = element;
  queue_new_water_presence_choices(state, waterBefore);
  update_dynamic_monster_stats(state);
  return true;
};

const apply_temp_stat = (target, stat, amount) => {
  target.tempStats = target.tempStats || {};
  target.tempStats[stat] = (target.tempStats[stat] || 0) + amount;
};

const clear_temp_stats = (target) => {
  target.tempStats = target.tempStats || {};
  Object.keys(target.tempStats).forEach(stat => delete target.tempStats[stat]);
};

const perform_accuracy_check = (attacker, defender, card, state = null) => {
  return cardEngine.get_attack_accuracy_details(attacker, defender, card, {
    accuracyDieSides: GAME_RULES.DICE_ACCURACY_CHECK,
    roll_dice_for_player_with_details,
    get_stat
  }).outcome;
};

// ==========================================
// CARD EFFECT RESOLVER
// ==========================================

const log_card_effect = (state, player, card, target, resolvedValue) => {
  let message = card.logTemplate || `${player.name} resolved ${card.name}.`;
  message = message
    .replace("{playerName}", player.id)
    .replace("{targetName}", target ? target.id : "opponent")
    .replace("{value}", resolvedValue);

  state.combatLog.push({ text: message, pId: player.id });
};

const get_effective_cost = (player, baseCost, resourceType, discountScaling, cardSubType = null) => {
  if (typeof baseCost !== 'number') return baseCost; // Skip "variable" costs

  let discount = 0;
  if (discountScaling === 'reliquary_size') {
    discount += player.reliquary.length;
  }

  if (cardSubType === 'SPELL') {
    const spellCostModifier = (player.inventory || [])
      .filter(item => item.effectType === 'PASSIVE_MODIFIER'
        && item.params?.target === 'spell_cost'
        && item.params?.resource === resourceType)
      .reduce((total, item) => total + (Number(item.params?.value) || 0), 0);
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
  if (!card.cost || typeof card.cost !== 'object') return true;

  const costs = { mana: 0, faith: 0, vitality: 0 };
  ['mana', 'faith', 'vitality'].forEach(resource => {
    const baseCost = card.cost[resource];
    if (typeof baseCost === 'number') {
      costs[resource] += get_effective_cost(
        player,
        baseCost,
        resource,
        card.cost.discountScaling,
        card.subType
      );
    }
  });
  if (Array.isArray(card.cost.multi)) {
    card.cost.multi.forEach(resource => {
      if (Object.prototype.hasOwnProperty.call(costs, resource)) costs[resource] += 1;
    });
  }

  return costs.mana <= player.stats.mana
    && costs.faith <= player.stats.faith
    && costs.vitality <= player.stats.vitality;
};

const set_pending_interaction = (state, type, playerId, details = {}) => {
  state.pendingInteraction = { type, playerId, ...details };
};

const begin_heart_search = (state, player, sourceCard) => {
  const cards = player.monsterHeart.map((card, index) => ({ index, name: card.name }));
  if (cards.length === 0) {
    state.combatLog.push({ text: `${player.id} had no cards in their Heart to search.`, pId: player.id });
    return false;
  }
  queue_pending_interaction(state, 'HEART_SEARCH_CHOICE', player.id, {
    sourceCard,
    cards
  });
  return true;
};

const search_heart_for_card = (player, cardIndex) => {
  if (!Number.isInteger(cardIndex) || !player.monsterHeart[cardIndex]) return null;
  const [card] = player.monsterHeart.splice(cardIndex, 1);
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

const MONSTER_BONUS_STATS = ['power', 'resolve', 'speed', 'mana', 'faith', 'vitality', 'maxVitality'];

const apply_monster_stat_bonus = (player, stat, amount = 1, state = null) => {
  if (!MONSTER_BONUS_STATS.includes(stat)) return false;
  if (stat === 'vitality') {
    heal_vitality(player, amount, state);
  } else if (stat === 'maxVitality') {
    player.stats.maxVitality += amount;
    heal_vitality(player, amount, state);
  } else if (stat === 'mana') {
    gain_mana(player, amount, state);
  } else if (stat === 'faith') {
    gain_faith(player, amount, state);
  } else {
    player.stats[stat] += amount;
  }
  return true;
};

const apply_discard_target = (state, target) => {
  switch (target.kind) {
    case 'field': {
      const owner = state.players[target.playerId];
      const card = owner?.fieldZones?.[target.index];
      if (!card) return false;
      owner.fieldZones[target.index] = null;
      owner.reliquary.push(card);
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
          cards: player.reliquary.map((card, index) => ({ index, name: card.name })),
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
      resolve_mana_bolt_damage(
        state,
        state.players[continuation.playerId],
        continuation.card,
        continuation.opponentId
      );
      break;
    default:
      break;
  }
};

const attempt_effect_discard = (state, target, continuation, declinedPlayers = []) => {
  const laddyPlayerId = ['p1', 'p2'].find(playerId => (
    !declinedPlayers.includes(playerId)
      && state.players[playerId].monster?.name === 'Laddy'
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
    const result = attempt_effect_discard(state, discardTarget, {
      type: 'WIND_STORM_NEXT',
      ...continuation,
      nextIndex: nextIndex + 1,
      destroyed: currentDestroyed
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

const queue_monster_stat_choice = (state, playerId, message, resume = null) => {
  queue_pending_interaction(state, 'MONSTER_STAT_CHOICE', playerId, {
    message,
    stats: MONSTER_BONUS_STATS,
    resume
  });
};

const queue_new_water_presence_choices = (state, priorCount) => {
  if (state.phase !== 'BATTLE') return;
  const newPresences = Math.max(0, get_water_presence_count(state) - priorCount);
  if (newPresences === 0) return;
  const choices = ['p1', 'p2']
    .filter(playerId => state.players[playerId].monster?.name === 'Ayuyu')
    .map(playerId => ({ playerId, remaining: newPresences }));
  if (choices.length === 0) return;
  queue_pending_interaction(state, 'WATER_STAT_CHOICE', choices[0].playerId, {
    message: 'Ayuyu gained +1 to a chosen stat because a Water presence was created.',
    choices
  });
};

const change_alignment_with_ability = (state, playerId, element) => {
  const player = state.players[playerId];
  if (state.phase !== 'BATTLE'
      || !player
      || !['WATER', 'FOREST', 'FIRE', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN'].includes(element)
      || player.monster?.name !== 'Sleyeme') return false;
  const waterBefore = get_water_presence_count(state);
  player.monster.alignment = element;
  queue_new_water_presence_choices(state, waterBefore);
  state.combatLog.push({ text: `Player ${playerId} changed Sleyeme’s Alignment to ${element}.`, pId: playerId });
  return true;
};

const activate_monster_ability = (state, playerId, payload = {}) => {
  const player = state.players[playerId];
  if (state.phase !== 'BATTLE'
      || state.activePlayer !== playerId
      || state.pendingInteraction
      || !player?.monster) return false;

  if (player.monster.name === 'Sleyeme' && payload.ability === 'CHANGE_ALIGNMENT') {
    return change_alignment_with_ability(state, playerId, payload.element);
  }

  if (player.monster.name === 'Deva' && payload.ability === 'TERRAFORM') {
    if (player.stats.faith < 2 || !state.centerAbodes?.length) return false;
    set_pending_interaction(state, 'DEVA_TERRAFORM', playerId, {
      targets: state.centerAbodes.map((abode, index) => ({
        index,
        name: get_active_element(abode)
      })),
      elements: GAME_ELEMENTS
    });
    return true;
  }

  if (player.monster.id === 'M014' && payload.ability === 'MOAI') {
    return begin_moai_ability(state, playerId);
  }

  return false;
};

const pay_card_cost = (state, player, card) => {
  if (!can_pay_card_cost(player, card)) return null;
  const costs = { mana: 0, faith: 0, vitality: 0 };
  if (card.cost && typeof card.cost === 'object') {
    ['mana', 'faith', 'vitality'].forEach(resource => {
      const baseCost = card.cost[resource];
      if (typeof baseCost === 'number') {
        costs[resource] += get_effective_cost(
          player,
          baseCost,
          resource,
          card.cost.discountScaling,
          card.subType
        );
      }
    });
    if (Array.isArray(card.cost.multi)) {
      card.cost.multi.forEach(resource => {
        if (Object.prototype.hasOwnProperty.call(costs, resource)) costs[resource] += 1;
      });
    }
  }

  if (!spend_mana(player, costs.mana, state) || !spend_faith(player, costs.faith, state)) {
    throw new Error('Card cost validation and payment became inconsistent.');
  }
  if (costs.vitality > 0) lose_vitality(player, costs.vitality, state);
  return costs;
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
      state.combatLog.push({ text: `${card.name} can only be activated during its response window.`, pId: player.id });
      break;
    case "handle_adrenaline": // Adrenaline
      state.combatLog.push({ text: `${card.name} activates when its owner takes damage.`, pId: player.id });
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
      [player, opponent].forEach(target => {
        const milled = target.monsterHeart.pop();
        if (milled) target.reliquary.push(milled);
      });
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
      const allowedElements = card.params?.elements || ['WATER', 'MOUNTAIN', 'METAL'];
      const fieldElements = allowedElements.flatMap(element => (
        Array(calculate_effective_element_presence(state, { fieldZones: [] }, element)).fill(element)
      ));
      ['p1', 'p2'].forEach(playerId => {
        state.players[playerId].fieldZones.forEach(card => {
          if (!card || card.isFaceDown) return;
          const element = card.element || card.params?.element || card.chosenElement;
          if (allowedElements.includes(element)) fieldElements.push(element);
        });
      });
      const stormRolls = roll_dice_for_player_with_details(player, 4, fieldElements.length);
      const damage = stormRolls.filter(roll => roll.value === 4).length;
      options.spellDamageLogged = true;
      return deal_spell_damage(state, player, card, opponentId, damage, {
        roll: format_spell_roll({
          expression: `${fieldElements.length}d4`,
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
      queue_pending_interaction(state, 'OFFERINGS_CHOICE', player.id, {
        card,
        resources: optionsAvailable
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
      state.combatLog.push({ text: `WARNING: Custom handler '${card.handlerName}' for ${card.name} is not implemented yet.` });
      return null;
  }
};

const find_card_reactions = (state, player, card) => {
  const opponentId = player.id === 'p1' ? 'p2' : 'p1';
  const event = ['ATTACK', 'INSTANT', 'SPELL'].includes(card.subType) ? card.subType : null;
  const isDamaging = card.subType === 'ATTACK'
    || card.effectType === 'DEAL_SPELL_DAMAGE'
    || card.effectType === 'DISCARD_AND_DAMAGE'
    || /damage/i.test(card.logTemplate || '');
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
  Boolean(abode.geomancyOnTop || abode.baseElement)
)).length;

const begin_attack_ability = (state, player, card, options) => {
  if (options.attackAbilityResolved || card.subType !== 'ATTACK') return false;
  const opponentId = player.id === 'p1' ? 'p2' : 'p1';

  if (player.monster?.name === 'Horangi') {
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

  if (player.monster?.name === 'Sea Creature') {
    const targets = (state.centerAbodes || []).map((abode, index) => ({
      index,
      name: get_active_element(abode)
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
      && player.monster?.name === 'Mahoraga'
      && player.abilityCounters?.mahoragaSpellTurn !== state.turnNumber) {
    player.abilityCounters = player.abilityCounters || {};
    player.abilityCounters.mahoragaSpellTurn = state.turnNumber;
    const opponentId = player.id === 'p1' ? 'p2' : 'p1';
    deal_damage(state, opponentId, 1, 'SPELL', { sourceId: player.id });
    state.combatLog.push({ text: `Mahoraga dealt 1 Spell damage for casting its first Spell this turn.`, pId: player.id });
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
    state.combatLog.push({ text: `${player.id} declared ${card.name}. ${opponentId} may respond.`, pId: opponentId });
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
      state.combatLog.push({ text: `${player.id} does not have enough resources to play ${card.name}.`, pId: player.id });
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
      && opponent.monster?.name === 'Mushroomin'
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
      const targets = get_field_discard_targets(state);
      if (targets.length > 0) {
        set_pending_interaction(state, 'CARD_FIELD_DISCARD_CHOICE', player.id, {
          card,
          targets,
          continuation: {
            type: 'MANA_BOLT_DAMAGE',
            playerId: player.id,
            opponentId,
            card
          }
        });
        return true;
      }
      resolvedValue = resolve_mana_bolt_damage(state, player, card, opponentId);
      options.spellDamageLogged = true;
      break;
    }

    case "ATTACK":
      options.attackLogged = true;
      resolvedValue = cardEngine.resolve_attack(state, player, opponent, card, {
        accuracyDieSides: GAME_RULES.DICE_ACCURACY_CHECK,
        roll_dice_for_player_with_details,
        roll_dice_expression,
        get_stat,
        get_element_presence: (source, element) => (
          calculate_effective_element_presence(state, source, element)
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

    case "DEAL_SPELL_DAMAGE":
      let spellDamageRoll = null;
      if (card.params?.dice) {
        const diceRoll = roll_dice_expression(card.params.dice, player);
        resolvedValue = diceRoll.total;
        spellDamageRoll = format_spell_roll(diceRoll);
      } else if (card.params?.flat) {
        resolvedValue = card.params.flat;
      } else if (card.params?.scaling === "stat_gap") {
        // Automatically floors negative gaps to 0 for damage
        resolvedValue = get_absolute_stat_gap(player, opponent, card.params.stat || 'power');
      } else if (card.params?.scaling === "unique_elements") {
        resolvedValue = cardEngine.count_unique_elements(
          GAME_ELEMENTS,
          element => calculate_effective_element_presence(state, player, element)
        );
      } else if (card.params?.scaling === "fire_presence") {
        resolvedValue = calculate_effective_element_presence(state, player, "FIRE");
      } else if (card.params?.scaling === "element_presence") {
        resolvedValue = calculate_effective_element_presence(state, player, card.params.element);
      }
      resolvedValue = deal_spell_damage(state, player, card, opponentId, resolvedValue, {
        roll: spellDamageRoll
      });
      options.spellDamageLogged = true;
      break;

    case "HEAL": {
      const healing = cardEngine.resolve_healing_effect(card, player, {
        get_element_presence: (source, element) => (
          calculate_effective_element_presence(state, source, element)
        ),
        roll_dice_expression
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
        player.flags = player.flags || {};
        player.flags.accumulationActive = true;
      }
      break;

    case "DRAW_PENALTY":
      // Properly accumulates penalties (e.g., Psychic Damage stacking)
      resolvedValue = card.params?.amount || 1;
      opponent.flags = opponent.flags || {};
      opponent.flags.drawPenaltyNextTurn = (opponent.flags.drawPenaltyNextTurn || 0) + resolvedValue;
      break;

    case "DEBUFF_OPPONENT": {
      opponent.flags = opponent.flags || {};
      opponent.flags.drawPenaltyNextTurn = (opponent.flags.drawPenaltyNextTurn || 0)
        + (card.params?.drawReduction || 0);
      opponent.flags.spellDamageAtTurnStart = opponent.flags.spellDamageAtTurnStart || [];
      opponent.flags.spellDamageAtTurnStart.push({
        sourcePlayerId: player.id,
        card,
        amount: card.params?.delayedSpellDamage || 0
      });
      break;
    }

    case "GAIN_RESOURCE":
      {
        const resourceEffect = cardEngine.resolve_resource_effect(
          card,
          player,
          {
            get_element_presence: (source, element) => (
              calculate_effective_element_presence(state, source, element)
            ),
            roll_dice_expression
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
        get_element_presence: (source, element) => (
          calculate_effective_element_presence(state, source, element)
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
      const effect = cardEngine.resolve_terraform_and_align_effect(card, {
        elements: GAME_ELEMENTS,
        get_abode_targets: () => (state.centerAbodes || []).flatMap((abode, index) => (
          card.params?.excludeExposedGeomancy && abode.geomancyOnTop
            ? []
            : [{ index, name: abode.baseElement }]
        ))
      });
      set_pending_interaction(state, 'TERRAFORM_AND_ALIGN_CHOICE', player.id, {
        card,
        options,
        targets: effect.targets,
        elements: effect.elements
      });
      return true;
    }

    case "SHUFFLE_AND_SEARCH": {
      const effect = cardEngine.resolve_shuffle_and_search_effect(card, {
        get_shuffle_search_targets: targetElement => (
          get_shuffle_search_targets(state, targetElement)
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
      state.combatLog.push({ text: `Card ${card.name} executed standard custom/fallback pipeline.` });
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

  const paidCosts = pay_card_cost(state, player, card);
  if (!paidCosts) {
    state.combatLog.push({ text: `${player.id} does not have enough resources to play ${card.name}.`, pId: player.id });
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
      const result = roll_dice_for_player(player, GAME_RULES.DICE_ACCURACY_CHECK)[0] - get_stat(source, 'resolve');
      const damage = Math.max(0, result);
      state.combatLog.push({ text: `${playerId}'s Bomb Trap rolled d20 - ${source.id}'s Resolve: ${result}.`, pId: playerId });
      deal_damage(state, source.id, damage, 'SPELL', { sourceId: playerId });
      const targetVitality = player.stats.vitality;
      state.combatLog.push({
        text: `Player ${source.id} used ${interaction.card.name}: d20 rolled 0 + Speed ${get_stat(source, 'speed')} − Speed ${get_stat(player, 'speed')} = 0 (MISS). Player ${player.id} took 0 attack damage; Vitality ${targetVitality} → ${targetVitality}.`,
        pId: source.id
      });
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
        state.combatLog.push({ text: `${playerId} paid ${required} ${resource} to negate ${interaction.card.name}.`, pId: playerId });
      } else {
        state.combatLog.push({ text: `${playerId} could not pay ${required} ${resource}; ${interaction.card.name} resolves.`, pId: playerId });
        resolve_card_effect(state, source, interaction.card, null, {
          costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
        });
      }
      break;
    }
    case 'handle_counter_attack': { // Counter Attack
      const attacks = player.monsterHeart.flatMap((candidate, index) => (
        candidate.subType === 'ATTACK' ? [{ index, name: candidate.name }] : []
      ));
      set_pending_interaction(state, 'COUNTER_ATTACK_SEARCH', playerId, {
        attacks,
        sourcePlayerId: interaction.sourcePlayerId,
        sourceCard: interaction.card,
        sourceOptions: {
          costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
        }
      });
      if (attacks.length === 0) {
        state.combatLog.push({ text: `${playerId} had no Attack cards in their Monster Heart.`, pId: playerId });
        state.pendingInteraction = null;
        resolve_card_effect(state, source, interaction.card, null, {
          costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
        });
      }
      break;
    }
    case 'handle_bait_trap': { // Bait Trap G
      const damage = roll_dice_for_player(player, 8)[0];
      deal_damage(state, interaction.sourcePlayerId, damage, 'SPELL', { sourceId: playerId });
      state.combatLog.push({ text: `${counter.name} dealt ${damage} Spell Damage to ${interaction.sourcePlayerId}.`, pId: playerId });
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
  state.combatLog.push({ text: `${playerId} activated ${counter.name}.`, pId: playerId });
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
      const abode = Number.isInteger(payload.targetIndex)
        ? state.centerAbodes?.[payload.targetIndex]
        : null;
      let shuffled = false;
      if (target?.kind === 'abode'
          && abode
          && !abode.geomancyOnTop
          && abode.baseElement === target.element) {
        state.abodeDeck = state.abodeDeck || [];
        state.abodeDeck.push(abode.baseElement);
        state.abodeDeck = shuffle_array(state.abodeDeck);
        const replacement = state.abodeDeck.pop();
        shuffled = replacement !== undefined
          && set_abode_element(state, payload.targetIndex, replacement);
      } else if (target?.kind === 'geomancy'
          && abode?.geomancyOnTop
          && get_active_element(abode) === target.element) {
        shuffled = Boolean(remove_top_geomancy(state, payload.targetIndex));
      }

      if (!shuffled) {
        state.pendingInteraction = interaction;
        return false;
      }
      begin_heart_search(state, player, interaction.card);
      break;
    }
    case 'HEART_SEARCH_CHOICE': {
      const selectedCard = interaction.cards.find(card => card.index === payload.cardIndex);
      if (!selectedCard || !search_heart_for_card(player, payload.cardIndex)) {
        state.pendingInteraction = interaction;
        return false;
      }
      state.combatLog.push({
        text: `${playerId} searched their Heart and added ${selectedCard.name} to their hand with ${interaction.sourceCard.name}.`,
        pId: playerId
      });
      break;
    }
    case 'RESOURCE_CHOICE': {
      if (!interaction.choices.includes(payload.resource)) {
        state.pendingInteraction = interaction;
        return false;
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
            : Boolean(abode && !abode.geomancyOnTop && abode.baseElement));
      });
      if (!stillValid) {
        state.pendingInteraction = interaction;
        return false;
      }
      targets.forEach(target => {
        if (target.kind === 'geomancy') shuffle_top_geomancy_into_heart(state, target.index);
        else shuffle_abode(state, target.index);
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
      const discarded = attempt_effect_discard(state, target, null);
      if (discarded === null) return true;
      if (!discarded) {
        state.pendingInteraction = interaction;
        return false;
      }
      state.combatLog.push({ text: `${playerId} discarded ${target.name} with Typhoon.`, pId: playerId });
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
      state.combatLog.push({
        text: `${playerId} drained ${drained} ${payload.stat} from ${interaction.targetPlayerId} with Mana Burn.`,
        pId: playerId
      });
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
    case 'OFFERINGS_CHOICE': {
      const resources = payload.resources;
      if (!Array.isArray(resources)
          || resources.length < 1
          || new Set(resources).size !== resources.length
          || resources.some(resource => !interaction.resources.includes(resource)
            || !['mana', 'faith', 'vitality'].includes(resource))
          || resources.some(resource => (
            resource === 'mana' ? player.stats.mana < 1
              : resource === 'faith' ? player.stats.faith < 1
                : player.stats.vitality <= 1
          ))) {
        state.pendingInteraction = interaction;
        return false;
      }
      resources.forEach(resource => {
        if (resource === 'mana') spend_mana(player, 1, state);
        else if (resource === 'faith') spend_faith(player, 1, state);
        else lose_vitality(player, 1, state);
      });
      draw_cards(state, player, resources.length);
      state.combatLog.push({
        text: `${playerId} paid ${resources.join(', ')} to Offerings and drew ${resources.length} card(s).`,
        pId: playerId
      });
      break;
    }
    case 'TERRAFORM_AND_ALIGN_CHOICE': {
      const target = interaction.targets.find(candidate => candidate.index === payload.abodeSlot);
      if (!Number.isInteger(payload.abodeSlot)
          || !target
          || (interaction.card.params?.excludeExposedGeomancy
            && state.centerAbodes[payload.abodeSlot]?.geomancyOnTop)
          || !player.monster
          || !interaction.elements.includes(payload.element)
          || !set_abode_element(state, payload.abodeSlot, payload.element)
          || !change_monster_alignment(player, payload.element, state)) {
        state.pendingInteraction = interaction;
        return false;
      }
      break;
    }
    case 'MIMIC_BATTLE_START': {
      const cardIndex = payload.cardIndex;
      const fieldSlot = payload.fieldSlot;
      if (payload.skip === true) {
        state.combatLog.push({ text: `${playerId} declined Mimic’s Battle-start search.`, pId: playerId });
      } else {
        const card = player.monsterHeart[cardIndex];
        if (!Number.isInteger(cardIndex)
            || !interaction.cards.some(candidate => candidate.index === cardIndex)
            || !Number.isInteger(fieldSlot)
            || !interaction.fieldSlots.includes(fieldSlot)
            || !card) {
          state.pendingInteraction = interaction;
          return false;
        }
        player.monsterHeart.splice(cardIndex, 1);
        card.isFaceDown = true;
        card.setByPlayerId = playerId;
        card.setOnTurnNumber = state.turnNumber;
        player.fieldZones[fieldSlot] = card;
        state.combatLog.push({ text: `${playerId} searched Mimic’s Heart and set a card face down.`, pId: playerId });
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
        state.combatLog.push({
          text: `Player ${player.id} used Ichor to revive at ${player.stats.vitality} Vitality.`,
          pId: player.id,
          important: true
        });
      } else {
        state.combatLog.push({
          text: `Player ${player.id} declined to use Ichor.`,
          pId: player.id
        });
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
          cards: player.monsterHeart.map((card, index) => ({ index, name: card.name })),
          canSearch: player.monsterHeart.length >= 2
        });
      }
      break;
    }
    case 'DJINN_WISH_CHOICE': {
      if (payload.choice === 'SEARCH') {
        if (!Array.isArray(payload.indices)
            || payload.indices.length !== 2
            || new Set(payload.indices).size !== 2
            || payload.indices.some(index => !Number.isInteger(index)
              || !interaction.cards.some(card => card.index === index))) {
          state.pendingInteraction = interaction;
          return false;
        }
        payload.indices.sort((a, b) => b - a).forEach(index => {
          player.hand.push(player.monsterHeart.splice(index, 1)[0]);
        });
        state.combatLog.push({ text: `${playerId} searched Djinn’s Heart for two cards instead of drawing.`, pId: playerId });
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
        state.combatLog.push({ text: `${playerId} used Djinn’s Wish to gain two stat increases.`, pId: playerId });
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
        state.combatLog.push({ text: `${playerId} increased ${payload.stat} with Ayuyu’s Go Fish.`, pId: playerId });
      }
      break;
    }
    case 'MONSTER_STAT_CHOICE': {
      if (!apply_monster_stat_bonus(player, payload.stat, 1, state)) {
        state.pendingInteraction = interaction;
        return false;
      }
      state.combatLog.push({ text: `${playerId} increased ${payload.stat} with a Monster Ability.`, pId: playerId });
      if (interaction.resume?.type === 'RESUME_ATTACK_EFFECT') {
        const resume = interaction.resume;
        resolve_card_effect(state, state.players[resume.playerId], resume.card, null, resume.options || {});
      }
      break;
    }
    case 'DEVA_TERRAFORM': {
      if (payload.cancel === true) return true;
      const abodeSlot = payload.abodeSlot;
      const element = payload.element;
      if (player.stats.faith < 2
          || !Number.isInteger(abodeSlot)
          || !interaction.targets.some(target => target.index === abodeSlot)
          || !GAME_ELEMENTS.includes(element)) {
        state.pendingInteraction = interaction;
        return false;
      }
      spend_faith(player, 2, state);
      set_abode_element(state, abodeSlot, element);
      state.combatLog.push({ text: `${playerId} paid 2 Faith to Terraform an Abode to ${element}.`, pId: playerId });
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
        const result = attempt_effect_discard(state, target, continuation);
        if (result === null) return true;
        if (!result) {
          state.pendingInteraction = interaction;
          return false;
        }
        state.combatLog.push({ text: `${playerId} discarded ${target.name} with a Monster Ability.`, pId: playerId });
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
      const discarded = attempt_effect_discard(state, target, interaction.continuation || null);
      if (discarded === null) return true;
      if (!discarded) {
        state.pendingInteraction = interaction;
        return false;
      }
      state.combatLog.push({ text: `${playerId} discarded ${target.name} from the Field with ${interaction.card.name}.`, pId: playerId });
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
        state.combatLog.push({ text: `${playerId} paid 2 Vitality with Monolith Guard to prevent a discard.`, pId: playerId });
        continue_after_discard(state, interaction.continuation, false);
      } else {
        const declinedPlayers = [...(interaction.declinedPlayers || []), playerId];
        discarded = attempt_effect_discard(
          state,
          interaction.target,
          interaction.continuation,
          declinedPlayers
        );
        if (discarded === null) return true;
        if (!discarded) {
          state.pendingInteraction = interaction;
          return false;
        }
        state.combatLog.push({ text: `${playerId} declined Monolith Guard; the discard resolved.`, pId: playerId });
        continue_after_discard(state, interaction.continuation, true);
      }
      break;
    }
    case 'MOAI_SET_CHOICE': {
      const cardIndex = payload.cardIndex;
      const fieldSlot = payload.fieldSlot;
      const card = player.reliquary[cardIndex];
      if (!Number.isInteger(cardIndex)
          || !interaction.cards.some(candidate => candidate.index === cardIndex)
          || !Number.isInteger(fieldSlot)
          || !interaction.fieldSlots.includes(fieldSlot)
          || !card) {
        state.pendingInteraction = interaction;
        return false;
      }
      player.reliquary.splice(cardIndex, 1);
      card.isFaceDown = true;
      card.setByPlayerId = playerId;
      card.setOnTurnNumber = state.turnNumber;
      player.fieldZones[fieldSlot] = card;
      state.combatLog.push({ text: `${playerId} set ${card.name} face down from Mo’ai’s Reliquary.`, pId: playerId });
      break;
    }
    case 'SEA_CREATURE_TERRAFORM': {
      const abodeSlot = payload.abodeSlot;
      if (!Number.isInteger(abodeSlot)
          || !interaction.targets.some(target => target.index === abodeSlot)) {
        state.pendingInteraction = interaction;
        return false;
      }
      set_abode_element(state, abodeSlot, 'WATER', true);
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
        const discarded = attempt_effect_discard(state, target, resumeAttack);
        if (discarded === null) return true;
        if (!discarded) {
          state.pendingInteraction = interaction;
          return false;
        }
      } else if (payload.choice === 'DRAW_PENALTY') {
        const attacker = state.players[interaction.attackerId];
        attacker.flags.drawPenaltyNextTurn = (attacker.flags.drawPenaltyNextTurn || 0) + 1;
      } else if (payload.choice === 'DAMAGE') {
        const damage = parse_and_roll_dice('1d4', player);
        deal_damage(state, interaction.attackerId, damage, 'ABILITY', { sourceId: playerId });
      } else {
        state.pendingInteraction = interaction;
        return false;
      }
      state.combatLog.push({ text: `${playerId} triggered Toxic Spores.`, pId: playerId });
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
      const indices = [...new Set(payload.indices)].sort((a, b) => b - a);
      indices.forEach(index => {
        const card = state.river.splice(index, 1)[0];
        if (card) state.riverDiscard.push(card);
      });
      fill_river(state);
      state.combatLog.push({ text: `${playerId} discarded ${indices.length} card(s) from the River with Monster Fan.`, pId: playerId });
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
      const card = source.splice(index, 1)[0];
      if (!card) {
        state.pendingInteraction = interaction;
        return false;
      }
      card.isPublic = true;
      player.draftPool.push(card);
      state.combatLog.push({ text: `${playerId} drafted ${card.name} with ${interaction.item.name}.`, pId: playerId });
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
      state.combatLog.push({ text: `${playerId} ${interaction.type === 'ITEM_LEVEL_UP' ? 'increased' : 'decreased'} ${payload.stat} with ${interaction.item.name}.`, pId: playerId });
      break;
    }
    case 'ADRENALINE_CHOICE': {
      if (!['mana', 'resolve', 'speed'].includes(payload.stat)) {
        state.pendingInteraction = interaction;
        return false;
      }
      if (payload.stat === 'mana') gain_mana(player, interaction.damageTaken, state);
      else modifyStat(player, payload.stat, interaction.damageTaken);
      state.combatLog.push({ text: `${playerId}'s Adrenaline granted +${interaction.damageTaken} ${payload.stat}.`, pId: playerId });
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
        const abode = state.centerAbodes[index];
        const activeTarget = get_space_shooter_targets(state).find(target => target.index === index);
        if (!activeTarget) return;
        const shuffled = activeTarget.kind === 'geomancy'
          ? shuffle_top_geomancy_into_heart(state, index)
          : shuffle_abode(state, index);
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
      const attack = player.monsterHeart[index];
      if (!interaction.attacks.some(candidate => candidate.index === index) || attack?.subType !== 'ATTACK') {
        state.pendingInteraction = interaction;
        return false;
      }
      player.monsterHeart.splice(index, 1);
      player.reliquary.push(attack);
      state.combatLog.push({ text: `${playerId} performed ${attack.name} off-turn with Counter Attack.`, pId: playerId });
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
  roll_dice, roll_dice_for_player, begin_roll_capture, finish_roll_capture, shuffle_array, create_card_deck,
  increase_power, decrease_power, increase_resolve, decrease_resolve, increase_speed, decrease_speed,
  lose_vitality, heal_vitality, increase_max_vitality, resolve_damage, deal_damage,
  gain_mana, spend_mana, gain_faith, spend_faith, gain_gold, spend_gold, gain_xp, spend_xp,
  use_item,
  draw_cards, draw_at_turn_start, start_battle_turn, initialize_battle_abilities,
  resolve_turn_end_effects,
  reshuffle_deck, force_player_damage_at_turn_start,
  fill_river,
  trigger_reaction_window, generic_destroy_to_reliquary, calculate_effective_element_presence,
  get_stat_gap, get_absolute_stat_gap, get_cross_stat_gap, get_effective_stats,
  update_dynamic_monster_stats,
  mill_cards, discard_from_hand, set_card_face_down,
  discard_from_field, get_battle_card_options, place_card_on_field, can_activate_field_card, activate_field_card,
  play_geomancy, discard_geomancy, change_monster_alignment, set_abode_element, apply_temp_stat, clear_temp_stats,
  get_stat, perform_accuracy_check, resolve_card_effect, begin_card_resolution, can_pay_card_cost,
  activate_monster_ability, activate_moai_from_reaction,
  play_interrupt_card, resolve_pending_interaction, resolve_reaction
};
