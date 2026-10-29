const GAME_RULES = require('./constants');

const GAME_ELEMENTS = ["WATER", "FOREST", "FIRE", "MOUNTAIN", "METAL", "STAR", "MOON", "SUN"];
let activeRollCapture = null;
const roll_dice = (sides) => {
  const index = activeRollCapture?.rolls.length || 0;
  const replayRoll = activeRollCapture?.replay?.rolls[index];
  const isReroll = activeRollCapture?.replay?.rerollIndex === index;
  const raw = replayRoll && !isReroll
    ? replayRoll.raw
    : Math.floor(Math.random() * sides) + 1;
  activeRollCapture?.rolls.push({ index, sides, raw, value: raw, playerId: activeRollCapture.playerId });
  return raw;
};
const begin_roll_capture = (playerId, replay = null) => {
  activeRollCapture = { playerId, replay, rolls: [] };
};
const finish_roll_capture = () => {
  const rolls = activeRollCapture?.rolls || [];
  activeRollCapture = null;
  return rolls;
};
const roll_dice_for_player = (player, sides, count = 1, applyBonus = true) => {
  const bonus = applyBonus ? player.flags?.nextRollBonus || 0 : 0;
  if (bonus) player.flags.nextRollBonus = 0;
  return Array.from({ length: count }, () => {
    const result = roll_dice(sides);
    const capturedRoll = activeRollCapture?.rolls[activeRollCapture.rolls.length - 1];
    if (capturedRoll) {
      capturedRoll.playerId = player.id;
      capturedRoll.bonus = bonus;
      capturedRoll.value = result + bonus;
    }
    return result + bonus;
  });
};
const shuffle_array = (arr) => [...arr].sort(() => Math.random() - 0.5);

// Creates distinct, deep-cloned instances of cards so mutations never bleed across copies
const create_card_deck = (cardArray, copies = GAME_RULES.DECK_CARD_COPY_LIMIT) => {
  const deck = [];
  cardArray.forEach((card) => {
    for (let i = 1; i <= copies; i++) {
      const clone = JSON.parse(JSON.stringify(card));
      clone.instanceId = `${card.id || card.name}_copy${i}_${Math.random().toString(36).substring(2, 7)}`;
      deck.push(clone);
    }
  });
  return shuffle_array(deck);
};

const modifyStat = (target, stat, amount) => { target.stats[stat] += amount; };
const increase_power = (target, amount) => modifyStat(target, 'power', amount);
const decrease_power = (target, amount) => modifyStat(target, 'power', -amount);
const increase_resolve = (target, amount) => modifyStat(target, 'resolve', amount);
const decrease_resolve = (target, amount) => modifyStat(target, 'resolve', -amount);
const increase_speed = (target, amount) => modifyStat(target, 'speed', amount);
const decrease_speed = (target, amount) => modifyStat(target, 'speed', -amount);

const lose_vitality = (player, amount, state = null) => {
  const vitalityBefore = player.stats.vitality;
  player.stats.vitality = Math.max(0, vitalityBefore - amount);
  const vitalityLost = vitalityBefore - player.stats.vitality;
  const ichorIndex = player.stats.vitality === 0
    ? player.inventory?.findIndex(item => item.id === 'I013') ?? -1
    : -1;

  if (ichorIndex !== -1) {
    player.inventory.splice(ichorIndex, 1);
    player.stats.vitality = Math.max(1, Math.floor(player.stats.maxVitality / 2));
    state?.combatLog.push({ text: `Player ${player.id} used Ichor to revive at ${player.stats.vitality} Vitality.`, pId: player.id, important: true });
  }
  if (state?.phase === 'BATTLE' && player.monster?.name === 'Wisp') {
    player.stats.mana = player.stats.vitality;
  }
  return vitalityLost;
};

const heal_vitality = (player, amount, state = null) => {
  const vitalityBefore = player.stats.vitality;
  const canOverheal = state?.phase === 'BATTLE'
    && ['Banyan', 'Wisp'].includes(player.monster?.name);
  player.stats.vitality = canOverheal
    ? player.stats.vitality + amount
    : Math.min(player.stats.maxVitality, player.stats.vitality + amount);
  if (state?.phase === 'BATTLE' && player.monster?.name === 'Wisp') {
    player.stats.mana = player.stats.vitality;
  }
  return player.stats.vitality - vitalityBefore;
};

const increase_max_vitality = (player, amount, state = null) => {
  player.stats.maxVitality += amount;
  heal_vitality(player, 1, state);
};

// ==========================================
// REWRITTEN STAT GAPS & DAMAGE UTILITIES
// ==========================================

const get_stat = (target, stat, state = null) => {
  let bonus = 0;
  if (state?.phase === 'BATTLE' && target.monster) {
    if (target.monster.name === 'Mara' && stat === 'speed') {
      const opponentId = target.id === 'p1' ? 'p2' : 'p1';
      bonus += Math.abs(get_stat_gap(target, state.players[opponentId], 'faith'));
    }
    if (target.monster.name === 'Garuda' && stat === 'speed') {
      bonus += get_celestial_presence_count(state);
    }
    if (target.monster.name === 'Sylph' && ['power', 'resolve'].includes(stat)) {
      bonus += count_matching_exposed_fields(state, target.monster.alignment);
    }
  }
  return target.stats[stat] + (target.tempStats?.[stat] || 0) + bonus;
};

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

const deal_damage = (state, targetId, amount, type = "ATTACK", options = {}) => {
  let finalTargetId = targetId;
  let finalAmount = Math.max(0, amount);

  if (type === 'ATTACK' && options.sourceId) {
    const attacker = state.players[options.sourceId];
    const slingstoneCount = attacker?.inventory?.filter(item => item.id === 'I012').length || 0;
    finalAmount += slingstoneCount;
  }

  if (state.phase === 'BATTLE'
      && GAME_RULES.BATTLE_FIRST_TURN_DAMAGE_IMMUNITY
      && state.turnNumber === 1) {
    finalAmount = 0;
  }

  if (state.preventNextDamage) {
    finalAmount = 0;
    state.preventNextDamage = false;
  } else if (state.reflectNextSpellDamage && type === "SPELL") {
    finalTargetId = options.sourceId || (targetId === 'p1' ? 'p2' : 'p1');
    state.reflectNextSpellDamage = false;
  }

  const target = state.players[finalTargetId];
  if (target.monster?.name === 'Armor' && finalAmount >= 2) finalAmount -= 1;
  if (type === 'ATTACK' && target.monster?.name === 'Celestial Maiden' && finalAmount > 0) {
    finalAmount = 1;
  }
  const vitalityBefore = target.stats.vitality;
  const damageTaken = lose_vitality(target, finalAmount, state);
  state.combatLog.push({ text: `Player ${finalTargetId} took ${finalAmount} ${type} damage.`, pId: finalTargetId });

  if (damageTaken > 0 && type === 'SPELL' && target.monster?.name === 'Salamander') {
    queue_monster_stat_choice(state, target.id, 'Salamander gained +1 to a chosen stat after taking Spell damage.');
  }

  if (damageTaken > 0) {
    const adrenalineSlot = target.fieldZones.findIndex(card => card?.isFaceDown && card.handlerName === 'handle_adrenaline');
    if (adrenalineSlot !== -1) {
      const [adrenaline] = target.fieldZones.splice(adrenalineSlot, 1, null);
      target.reliquary.push(adrenaline);
      queue_pending_interaction(state, 'ADRENALINE_CHOICE', finalTargetId, {
        damageTaken,
        card: adrenaline
      });
    }
  }
  return finalAmount;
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
    if (state.phase === 'BATTLE' && player.monster?.name === 'Automobile') {
      gain_mana(player, 1, state);
      if (state.forceEndTurn) break;
    }
  }
  return drawn;
};

const fill_river = (state) => {
  const needed = GAME_RULES.RAISING_RIVER_SIZE - state.river.length;
  if (needed > 0) state.river.push(...state.riverDeck.splice(0, needed));
};

const draw_at_turn_start = (state, player) => {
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

  const drawn = draw_cards(state, player, drawCount);
  state.combatLog.push({ text: `Player ${player.id} drew ${drawn} cards at turn start.`, pId: player.id });
};

const start_battle_turn = (state, player) => {
  if (['p1', 'p2'].some(playerId => state.players[playerId].monster?.name === 'Celestial Maiden')) {
    ['p1', 'p2'].forEach(playerId => heal_vitality(state.players[playerId], 1, state));
  }
  if (player.monster?.name === 'Djinn'
      && (player.abilityCounters?.djinnWishesUsed || 0) < GAME_RULES.DJINN_MAX_WISHES_PER_BATTLE) {
    player.abilityCounters = player.abilityCounters || { djinnWishesUsed: 0 };
    queue_pending_interaction(state, 'DJINN_DRAW_CHOICE', player.id, {
      message: 'Use Djinn’s Wish instead of drawing, or take the normal turn draw?'
    });
    return false;
  }
  draw_at_turn_start(state, player);
  return true;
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
  return removed;
};

const calculate_effective_element_presence = (state, player, element) => {
  let count = 0;

  // Check player monsters and passives (e.g., World Turtle counts as 3)
  ['p1', 'p2'].forEach(pId => {
    const p = state.players[pId];
    if (p.monster.alignment === element || p.monster.alignment === "ALL") {
      const multiplier = (p.monster.name === "World Turtle") ? 3 : 1;
      count += multiplier;
    }
  });

  // Check Center Abodes and Geomancies
  state.centerAbodes.forEach(abode => {
    const activeElem = abode.geomancyOnTop
      ? (abode.geomancyOnTop.element || abode.geomancyOnTop.params?.element)
      : abode.baseElement;
    if (activeElem === element) count++;
  });

  // Check Crystal Terrarium treasure presence on player field
  player.fieldZones.forEach(card => {
    if (card && card.name === "Crystal Terrarium" && card.chosenElement === element) {
      count += 1;
    }
  });

  return count;
};

const get_active_element = abode => abode?.geomancyOnTop
  ? (abode.geomancyOnTop.element || abode.geomancyOnTop.params?.element)
  : abode?.baseElement;

const get_water_presence_count = state => {
  let count = 0;
  ['p1', 'p2'].forEach(playerId => {
    const monster = state.players[playerId].monster;
    if (monster?.alignment === 'WATER' || monster?.alignment === 'ALL') {
      count += monster.name === 'World Turtle' ? 3 : 1;
    }
  });
  (state.centerAbodes || []).forEach(abode => {
    if (get_active_element(abode) === 'WATER') count += 1;
  });
  return count;
};

const get_celestial_presence_count = state => {
  let count = 0;
  const celestialAlignments = ['STAR', 'MOON', 'SUN'];
  ['p1', 'p2'].forEach(playerId => {
    const monster = state.players[playerId].monster;
    if (!monster) return;
    if (celestialAlignments.includes(monster.alignment) || monster.alignment === 'ALL') {
      count += (monster.name === 'World Turtle' ? 3 : 1)
        * (monster.alignment === 'ALL' ? celestialAlignments.length : 1);
    }
  });
  (state.centerAbodes || []).forEach(abode => {
    if (celestialAlignments.includes(get_active_element(abode))) count += 1;
  });
  return count;
};

const count_matching_exposed_fields = (state, alignment) => (
  (state.centerAbodes || []).filter(abode => get_active_element(abode) === alignment).length
);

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
    if (player.monster?.name === 'Wisp') player.stats.mana = player.stats.vitality;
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
    [stat, get_stat(player, stat, state)]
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
  if (state?.phase === 'BATTLE' && target.monster?.name === 'Wisp') {
    const gained = target.stats.mana - manaBefore;
    if (gained > 0) heal_vitality(target, gained, state);
  }
  resolve_automobile_overload(target, state);
  return target.stats.mana;
};
const spend_mana = (target, amount, state = null) => {
  if (!Number.isFinite(amount) || amount < 0 || target.stats.mana < amount) return false;
  if (state?.phase === 'BATTLE' && target.monster?.name === 'Wisp') {
    lose_vitality(target, amount, state);
  } else {
    target.stats.mana -= amount;
  }
  return true;
};
const gain_faith = (target, amount) => target.stats.faith = Math.max(0, target.stats.faith + amount);
const spend_faith = (target, amount) => {
  if (!Number.isFinite(amount) || amount < 0 || target.stats.faith < amount) return false;
  target.stats.faith -= amount;
  return true;
};
const gain_gold = (target, amount) => {
  const bonus = amount > 0 ? (target.inventory?.filter(item => item.id === 'I011').length || 0) * 2 : 0;
  target.gold += amount + bonus;
  return target.gold;
};
const spend_gold = (target, amount) => target.gold -= amount;
const gain_xp = (target, amount) => {
  const bonus = amount > 0 ? (target.inventory?.filter(item => item.id === 'I010').length || 0) * 2 : 0;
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
  const riverDraftItem = item.id === 'I006' || item.id === 'I007';
  if (state.phase === 'RAISING'
      && riverDraftItem
      && (player.draftedThisTurn || player.mainActionTaken)) {
    state.combatLog.push({ text: `Player ${player.id} has already taken their main Raising action this turn.`, pId: player.id });
    return false;
  }

  if (item.id === 'I001') {
    heal_vitality(player, 6, state);
  } else if (item.id === 'I002') {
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
  } else if (item.id === 'I003') {
    const vitalityBefore = player.stats.vitality;
    const healing = parse_and_roll_dice('2d4', player);
    heal_vitality(player, healing, state);
    if (vitalityBefore < player.stats.maxVitality && player.stats.vitality === player.stats.maxVitality) {
      player.flags.nextRollBonus = (player.flags.nextRollBonus || 0) + 3;
      state.combatLog.push({ text: `Player ${player.id} healed to maximum Vitality and gained +3 to each die on their next roll/check.`, pId: player.id });
    }
  } else if (item.id === 'I004') {
    if (state.phase === 'RAISING') {
      player.flags.extraRaisingTurns = (player.flags.extraRaisingTurns || 0) + 1;
      state.combatLog.push({ text: `Player ${player.id} will take an extra Raising turn.`, pId: player.id });
    } else {
      state.combatLog.push({ text: `Player ${player.id} used Gourmet Meal outside the Raising phase; it had no effect.`, pId: player.id });
    }
  } else if (item.id === 'I005') {
    begin_item_interaction(state, player, item, 'ITEM_LEVEL_UP', { itemIndex });
    return true;
  } else if (item.id === 'I006') {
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
  } else if (item.id === 'I007') {
    const targets = state.riverDeck.slice(0, 10).map((card, index) => ({ index, name: card.name }));
    if (targets.length === 0) {
      player.inventory.splice(itemIndex, 1);
      state.combatLog.push({ text: `Player ${player.id} used Looking Glass, but the River Deck was empty.`, pId: player.id });
      return true;
    }
    begin_item_interaction(state, player, item, 'ITEM_LOOKING_GLASS', { itemIndex, targets });
    return true;
  } else if (item.id === 'I014') {
    return false;
  } else if (item.id === 'I016') {
    heal_vitality(player, player.stats.maxVitality, state);
    begin_item_interaction(state, player, item, 'ITEM_LEVEL_DOWN', { itemIndex });
    return true;
  } else {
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
  if (state) queue_new_water_presence_choices(state, waterBefore);
  return true;
};

const set_abode_element = (state, abodeSlot, element, exposedCard = false) => {
  const abode = state.centerAbodes?.[abodeSlot];
  if (!abode || !GAME_ELEMENTS.includes(element)) return false;
  const waterBefore = get_water_presence_count(state);
  if (exposedCard && abode.geomancyOnTop) abode.geomancyOnTop.element = element;
  else abode.baseElement = element;
  queue_new_water_presence_choices(state, waterBefore);
  return true;
};

const apply_temp_stat = (target, stat, amount) => {
  target.tempStats = target.tempStats || {};
  target.tempStats[stat] = (target.tempStats[stat] || 0) + amount;
};

const clear_temp_stats = (target) => { target.tempStats = {}; };

const perform_accuracy_check = (attacker, defender, card, state = null) => {
  const roll = roll_dice_for_player(attacker, GAME_RULES.DICE_ACCURACY_CHECK)[0];
  const attSpd = get_stat(attacker, 'speed', state);
  const defSpd = get_stat(defender, 'speed', state);
  const finalResult = roll + attSpd - defSpd;

  if (finalResult >= card.critThreshold) return "CRIT";
  if (finalResult >= card.hitThreshold) return "HIT";
  return "MISS";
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

  // Spell cost reductions (Crystal Orb reduces spell costs by 1 per copy)
  if (cardSubType === 'SPELL' && (resourceType === 'mana' || resourceType === 'faith')) {
    const crystalOrbCount = player.inventory?.filter(item => item.name === "Crystal Orb").length || 0;
    discount += crystalOrbCount;
  }

  // Future modifiers can be added here

  return Math.max(0, baseCost - discount);
};

const can_pay_card_cost = (player, card) => {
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
    gain_faith(player, amount);
  } else {
    player.stats[stat] += amount;
  }
  return true;
};

const apply_discard_target = (state, target) => {
  if (target.kind === 'field') {
    const owner = state.players[target.playerId];
    const card = owner?.fieldZones?.[target.index];
    if (!card) return false;
    owner.fieldZones[target.index] = null;
    owner.reliquary.push(card);
    return true;
  }
  if (target.kind === 'geomancy') {
    const topCard = state.centerAbodes?.[target.index]?.geomancyOnTop;
    if (!topCard) return false;
    return Boolean(remove_top_geomancy(state, target.index));
  }
  return false;
};

const continue_after_discard = (state, continuation, discarded) => {
  if (!continuation) return;
  if (continuation.type === 'CONTINUE_CARD_RESOLUTION') {
    queue_card_continuation(
      state,
      state.players[continuation.playerId],
      continuation.card,
      continuation.options || {}
    );
  } else if (continuation.type === 'MOAI_AFTER_DISCARD' && discarded) {
    const player = state.players[continuation.playerId];
    const fieldSlots = player.fieldZones.flatMap((card, index) => card ? [] : [index]);
    if (player.reliquary.length > 0 && fieldSlots.length > 0) {
      queue_after_current_triggers(state, 'MOAI_SET_CHOICE', player.id, {
        cards: player.reliquary.map((card, index) => ({ index, name: card.name })),
        fieldSlots
      }, continuation.stackDepth);
    }
  } else if (continuation.type === 'RESUME_ATTACK_EFFECT') {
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
  } else if (continuation.type === 'WIND_STORM_NEXT') {
    resolve_wind_storm_targets(state, continuation, discarded);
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
  const dealt = deal_damage(state, targetPlayerId, damage, 'SPELL', { sourceId: playerId });
  state.combatLog.push({ text: `${playerId}'s Wind Storm destroyed ${currentDestroyed} cards for ${dealt} damage.`, pId: playerId });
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

  if (!spend_mana(player, costs.mana, state) || !spend_faith(player, costs.faith)) {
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
    case "handle_pure_field":
    case "handle_nazaar":
    case "handle_abjuration_field":
    case "handle_bomb_trap":
    case "handle_bait_trap":
    case "handle_counter_attack":
      state.combatLog.push({ text: `${card.name} can only be activated during its response window.`, pId: player.id });
      break;
    case "handle_adrenaline":
      state.combatLog.push({ text: `${card.name} activates when its owner takes damage.`, pId: player.id });
      break;
    case "handle_mana_burn": {
      const amountPaid = options.paidMana || 0;
      const drained = Math.max(0, amountPaid - 2);
      const manaDrained = Math.min(opponent.stats.mana, drained);
      spend_mana(opponent, manaDrained, state);
      const faithDrained = Math.min(opponent.stats.faith, drained - manaDrained);
      opponent.stats.faith -= faithDrained;
      state.combatLog.push({ text: `${player.id} drained ${manaDrained + faithDrained} resources from ${opponentId}.`, pId: player.id });
      return manaDrained + faithDrained;
    }
    case "handle_venus_light": {
      const damage = deal_damage(state, opponentId, 5, "SPELL", { sourceId: player.id });
      [player, opponent].forEach(target => {
        const milled = target.monsterHeart.pop();
        if (milled) target.reliquary.push(milled);
      });
      return damage;
    }
    case "handle_space_shooter": {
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
        targets: state.centerAbodes.map((abode, index) => ({
          index,
          name: abode.geomancyOnTop?.name || abode.baseElement,
          kind: abode.geomancyOnTop ? 'geomancy' : 'abode'
        }))
      });
      return null;
    }
    case "handle_extinguish_life": {
      const damage = Math.floor((options.paidMana || 0) / 2);
      return deal_damage(state, opponentId, damage, "SPELL", { sourceId: player.id });
    }
    case "handle_necromancy": {
      const reliquaryCount = player.reliquary.length;
      return deal_damage(state, opponentId, reliquaryCount, "SPELL", { sourceId: player.id });
    }
    case "handle_thunder_storm": {
      let damage = 0;
      const fieldElements = ['p1', 'p2'].flatMap(playerId => {
        const alignment = state.players[playerId].monster?.alignment;
        if (!alignment) return [];
        return alignment === 'ALL' ? GAME_ELEMENTS : [alignment];
      });
      state.centerAbodes.forEach(abode => {
        fieldElements.push(abode.geomancyOnTop
          ? (abode.geomancyOnTop.element || abode.geomancyOnTop.params?.element)
          : abode.baseElement);
      });
      state.players.p1.fieldZones.concat(state.players.p2.fieldZones).forEach(card => {
        const element = card?.element || card?.params?.element;
        if (element) fieldElements.push(element);
      });
      const stormRolls = roll_dice_for_player(player, 4, fieldElements.length);
      damage = stormRolls.filter(roll => roll === 4).length;
      return deal_damage(state, opponentId, damage, "SPELL", { sourceId: player.id });
    }
    case "handle_wind_storm": {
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

    case "ATTACK":
      // STEP 1: DECLARATION
      // Trigger abilities like Horangi's "Hunting Eyes" or Counters like "Bomb Trap"
      // (In an async flow, trigger_reaction_window would pause here before continuing)

      // STEP 2: ACCURACY CHECK
      const accuracyResult = perform_accuracy_check(player, opponent, card, state);

      if (accuracyResult === "MISS") {
        resolvedValue = 0;
        state.combatLog.push({ text: `${player.id}'s attack with ${card.name} MISSED!`, pId: player.id });
        break; // Stop calculation completely
      }

      // STEP 3: CALCULATION (HIT or CRIT)
      // Apply any "before calculation" permanent effects here...

      let attackerPower = get_stat(player, 'power', state);
      let defenderDefense = get_stat(opponent, 'resolve', state);

      // Special HIT Modifiers (e.g., Overwhelm: defend with Power)
      if (card.params?.hitModifier === "defend_with_power") {
        defenderDefense = get_stat(opponent, 'power', state);
      }

      // Base Damage Calculation
      let damage = attackerPower - defenderDefense;

      // Special CRIT Modifiers
      if (accuracyResult === "CRIT") {
        if (card.params?.critMultiplier) {
          damage *= card.params.critMultiplier;
        }
        if (card.params?.critOverrideDamage) {
           // E.g., Stinger overriding standard damage calculation with dice
           damage = parse_and_roll_dice(card.params.critOverrideDamage, player);
        }

        // Permanent stat adjustments "after calculation" (e.g., Jab gaining +2 Power)
        if (card.params?.critPermanentStatBuff) {
           modifyStat(player, card.params.critPermanentStatBuff.stat, card.params.critPermanentStatBuff.amount);
        }
      }

      // Floor damage at 0
      damage = Math.max(0, damage);
      resolvedValue = deal_damage(state, opponentId, damage, "ATTACK", { sourceId: player.id });

      // Revert temporary stats applied "during calculation only"
      clear_temp_stats(player);
      clear_temp_stats(opponent);
      break;

    case "DEAL_SPELL_DAMAGE":
      if (card.params?.dice) {
        resolvedValue = parse_and_roll_dice(card.params.dice, player);
      } else if (card.params?.flat) {
        resolvedValue = card.params.flat;
      } else if (card.params?.scaling === "stat_gap") {
        // Automatically floors negative gaps to 0 for damage
        resolvedValue = get_absolute_stat_gap(player, opponent, card.params.stat || 'power');
      } else if (card.params?.scaling === "unique_elements") {
        let uniqueCount = 0;
        GAME_ELEMENTS.forEach(el => {
          if (calculate_effective_element_presence(state, player, el) > 0) uniqueCount++;
        });
        resolvedValue = uniqueCount;
      } else if (card.params?.scaling === "fire_presence") {
        resolvedValue = calculate_effective_element_presence(state, player, "FIRE");
      }
      resolvedValue = deal_damage(state, opponentId, resolvedValue, "SPELL", { sourceId: player.id });
      break;

    case "HEAL":
      resolvedValue = card.params?.dice ? parse_and_roll_dice(card.params.dice, player) : (card.params?.flat || 0);
      heal_vitality(player, resolvedValue, state);
      break;

    case "DRAW":
      resolvedValue = card.params?.count || 1;
      draw_cards(state, player, resolvedValue);
      break;

    case "DRAW_PENALTY":
      // Properly accumulates penalties (e.g., Psychic Damage stacking)
      resolvedValue = card.params?.amount || 1;
      opponent.flags = opponent.flags || {};
      opponent.flags.drawPenaltyNextTurn = (opponent.flags.drawPenaltyNextTurn || 0) + resolvedValue;
      break;

    case "GAIN_RESOURCE":
      resolvedValue = card.params?.amount || 1;
      if (card.params?.resource === "faith") gain_faith(player, resolvedValue);
      else gain_mana(player, resolvedValue, state);
      break;

    case "MODIFY_STAT":
      resolvedValue = card.params?.amount || 0;
      apply_temp_stat(player, card.params?.stat || 'power', resolvedValue);
      break;

    case "CUSTOM_HANDLER":
      // Route complex cards to the exception handler
      resolvedValue = resolve_custom_card_effect(state, player, card, opponent, opponentId, options) ?? 0;
      break;

    default:
      state.combatLog.push({ text: `Card ${card.name} executed standard custom/fallback pipeline.` });
      break;
  }

  // Prevents generic logging if a custom handler wants to handle its own specific log message
  if (card.effectType !== "CUSTOM_HANDLER") {
    log_card_effect(state, player, card, target, resolvedValue);
  } else if (!state.pendingInteraction) {
    log_card_effect(state, player, card, target, resolvedValue);
  }
};

const begin_card_resolution = (state, player, card) => {
  const handlerName = card.handlerName;
  if (handlerName === 'handle_mana_burn' || handlerName === 'handle_extinguish_life') {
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
  if (handlerName === 'handle_pure_field') {
    state.preventNextDamage = true;
    resolve_card_effect(state, source, interaction.card, null, {
      costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
    });
    state.preventNextDamage = false;
  } else if (handlerName === 'handle_nazaar') {
    state.reflectNextSpellDamage = true;
    resolve_card_effect(state, source, interaction.card, null, {
      costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
    });
    state.reflectNextSpellDamage = false;
  } else if (handlerName === 'handle_bomb_trap') {
    const result = roll_dice_for_player(player, GAME_RULES.DICE_ACCURACY_CHECK)[0] - get_stat(source, 'resolve', state);
    const damage = Math.max(0, result);
    state.combatLog.push({ text: `${playerId}'s Bomb Trap rolled d20 - ${source.id}'s Resolve: ${result}.`, pId: playerId });
    deal_damage(state, source.id, damage, 'SPELL', { sourceId: playerId });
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
  } else if (handlerName === 'handle_abjuration_field') {
    const resource = interaction.card.cost?.mana !== undefined ? 'mana' : 'faith';
    const baseCost = interaction.card.cost?.[resource];
    const paidCost = typeof baseCost === 'number'
      ? get_effective_cost(source, baseCost, resource, interaction.card.cost?.discountScaling, interaction.card.subType)
      : (resource === 'mana' ? interaction.paidMana : interaction.paidFaith) || 0;
    const required = paidCost * 2;
    if (player.stats[resource] >= required) {
      if (resource === 'mana') spend_mana(player, required, state);
      else spend_faith(player, required);
      state.combatLog.push({ text: `${playerId} paid ${required} ${resource} to negate ${interaction.card.name}.`, pId: playerId });
    } else {
      state.combatLog.push({ text: `${playerId} could not pay ${required} ${resource}; ${interaction.card.name} resolves.`, pId: playerId });
      resolve_card_effect(state, source, interaction.card, null, {
        costPaid: true, paidMana: interaction.paidMana, paidFaith: interaction.paidFaith
      });
    }
  } else if (handlerName === 'handle_counter_attack') {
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
  } else if (handlerName === 'handle_bait_trap') {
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

  if (interaction.type === 'MIMIC_BATTLE_START') {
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
  } else if (interaction.type === 'DJINN_DRAW_CHOICE') {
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
  } else if (interaction.type === 'DJINN_WISH_CHOICE') {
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
  } else if (interaction.type === 'DJINN_STAT_CHOICE') {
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
  } else if (interaction.type === 'WATER_STAT_CHOICE') {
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
  } else if (interaction.type === 'MONSTER_STAT_CHOICE') {
    if (!apply_monster_stat_bonus(player, payload.stat, 1, state)) {
      state.pendingInteraction = interaction;
      return false;
    }
    state.combatLog.push({ text: `${playerId} increased ${payload.stat} with a Monster Ability.`, pId: playerId });
    if (interaction.resume?.type === 'RESUME_ATTACK_EFFECT') {
      const resume = interaction.resume;
      resolve_card_effect(state, state.players[resume.playerId], resume.card, null, resume.options || {});
    }
  } else if (interaction.type === 'DEVA_TERRAFORM') {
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
    spend_faith(player, 2);
    set_abode_element(state, abodeSlot, element);
    state.combatLog.push({ text: `${playerId} paid 2 Faith to Terraform an Abode to ${element}.`, pId: playerId });
  } else if (interaction.type === 'HORANGI_DISCARD_CHOICE'
      || interaction.type === 'MOAI_DISCARD_CHOICE') {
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
  } else if (interaction.type === 'CARD_FIELD_DISCARD_CHOICE') {
    const target = interaction.targets[payload.targetIndex];
    if (!Number.isInteger(payload.targetIndex) || !target) {
      state.pendingInteraction = interaction;
      return false;
    }
    const discarded = attempt_effect_discard(state, target, null);
    if (discarded === null) return true;
    if (!discarded) {
      state.pendingInteraction = interaction;
      return false;
    }
    state.combatLog.push({ text: `${playerId} discarded ${target.name} from the Field with ${interaction.card.name}.`, pId: playerId });
  } else if (interaction.type === 'LADDY_DISCARD_CHOICE') {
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
  } else if (interaction.type === 'MOAI_SET_CHOICE') {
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
  } else if (interaction.type === 'SEA_CREATURE_TERRAFORM') {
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
  } else if (interaction.type === 'MUSHROOMIN_TOXIC_SPORES') {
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
  } else if (interaction.type === 'CONTINUE_CARD_RESOLUTION') {
    continue_card_resolution(state, player, interaction.card, interaction.options || {});
  } else if (interaction.type === 'RESUME_ATTACK_EFFECT') {
    continue_after_discard(state, interaction, true);
  } else if (interaction.type === 'WIND_STORM_NEXT') {
    resolve_wind_storm_targets(state, interaction, payload.discarded);
  } else if (interaction.type === 'VARIABLE_MANA_COST') {
    const amount = payload.amount;
    if (!Number.isInteger(amount) || amount < 0 || amount > player.stats.mana) {
      state.pendingInteraction = interaction;
      return false;
    }
    spend_mana(player, amount, state);
    continue_card_resolution(state, player, interaction.card, { costPaid: true, paidMana: amount });
  } else if (interaction.type === 'ITEM_MONSTER_FAN') {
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
  } else if (interaction.type === 'ITEM_OFFERING_FRUIT' || interaction.type === 'ITEM_LOOKING_GLASS') {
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
    if (state.phase === 'RAISING') {
      player.draftedThisTurn = true;
      player.mainActionTaken = true;
    }
    state.combatLog.push({ text: `${playerId} drafted ${card.name} with ${interaction.item.name}.`, pId: playerId });
  } else if (interaction.type === 'ITEM_LEVEL_UP' || interaction.type === 'ITEM_LEVEL_DOWN') {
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
      if (state.phase === 'BATTLE' && player.monster?.name === 'Wisp') {
        player.stats.mana = player.stats.vitality;
      }
    } else if (payload.stat === 'mana') {
      spend_mana(player, 1, state);
    } else if (payload.stat === 'faith') {
      spend_faith(player, 1);
    } else {
      player.stats[payload.stat] = Math.max(0, player.stats[payload.stat] - 1);
      if (state.phase === 'BATTLE' && payload.stat === 'vitality' && player.monster?.name === 'Wisp') {
        player.stats.mana = player.stats.vitality;
      }
    }
    state.combatLog.push({ text: `${playerId} ${interaction.type === 'ITEM_LEVEL_UP' ? 'increased' : 'decreased'} ${payload.stat} with ${interaction.item.name}.`, pId: playerId });
  } else if (interaction.type === 'ADRENALINE_CHOICE') {
    if (!['power', 'resolve', 'speed'].includes(payload.stat)) {
      state.pendingInteraction = interaction;
      return false;
    }
    player.stats[payload.stat] += interaction.damageTaken;
    state.combatLog.push({ text: `${playerId}'s Adrenaline granted +${interaction.damageTaken} ${payload.stat}.`, pId: playerId });
    if (interaction.resumeCard) {
      resolve_card_effect(state, state.players[interaction.resumePlayerId], interaction.resumeCard, null, interaction.resumeOptions || {});
    }
  } else if (interaction.type === 'SPACE_SHOOTER_TARGETS') {
    if (!Array.isArray(payload.indices)
        || payload.indices.some(index => !Number.isInteger(index) || !state.centerAbodes[index])) {
      state.pendingInteraction = interaction;
      return false;
    }
    const indices = [...new Set(payload.indices)];
    let destroyed = 0;
    const waterBefore = get_water_presence_count(state);
    indices.forEach(index => {
      const abode = state.centerAbodes[index];
      if (abode.geomancyOnTop) {
        remove_top_geomancy(state, index);
      } else {
        state.abodeDeck.push(abode.baseElement);
        state.abodeDeck = shuffle_array(state.abodeDeck);
        const replacement = state.abodeDeck.pop();
        if (replacement !== undefined) abode.baseElement = replacement;
      }
      destroyed++;
    });
    queue_new_water_presence_choices(state, waterBefore);
    const damage = interaction.preventDamage ? 0 : destroyed;
    if (interaction.reflectDamage) state.reflectNextSpellDamage = true;
    const dealt = deal_damage(state, opponentId, damage, 'SPELL', { sourceId: playerId });
    state.combatLog.push({ text: `${playerId}'s Space Shooter displaced ${destroyed} field cards for ${dealt} damage.`, pId: playerId });
  } else if (interaction.type === 'WIND_STORM_TARGETS') {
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
      playerId,
      targetPlayerId: opponentId,
      preventDamage: interaction.preventDamage,
      reflectDamage: interaction.reflectDamage,
      stackDepth: interaction.stackDepth
    });
  } else if (interaction.type === 'COUNTER_ATTACK_SEARCH') {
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

const parse_and_roll_dice = (diceString, player = null) => {
  const parts = diceString.toLowerCase().split('d');
  if (parts.length === 2) {
    const count = parseInt(parts[0]) || 1;
    const sides = parseInt(parts[1]) || 6;
    return player
      ? roll_dice_for_player(player, sides, count).reduce((total, result) => total + result, 0)
      : Array.from({ length: count }, () => roll_dice(sides)).reduce((total, result) => total + result, 0);
  }
  return parseInt(diceString) || 0;
};

module.exports = {
  roll_dice, roll_dice_for_player, begin_roll_capture, finish_roll_capture, shuffle_array, create_card_deck,
  increase_power, decrease_power, increase_resolve, decrease_resolve, increase_speed, decrease_speed,
  lose_vitality, heal_vitality, increase_max_vitality, deal_damage,
  gain_mana, spend_mana, gain_faith, spend_faith, gain_gold, spend_gold, gain_xp, spend_xp,
  use_item,
  draw_cards, draw_at_turn_start, start_battle_turn, initialize_battle_abilities,
  reshuffle_deck, force_player_damage_at_turn_start,
  fill_river,
  trigger_reaction_window, generic_destroy_to_reliquary, calculate_effective_element_presence,
  get_stat_gap, get_absolute_stat_gap, get_cross_stat_gap, get_effective_stats,
  mill_cards, discard_from_hand, set_card_face_down,
  discard_from_field, get_battle_card_options, place_card_on_field, can_activate_field_card, activate_field_card,
  play_geomancy, discard_geomancy, change_monster_alignment, apply_temp_stat, clear_temp_stats,
  get_stat, perform_accuracy_check, resolve_card_effect, begin_card_resolution, can_pay_card_cost,
  activate_monster_ability, activate_moai_from_reaction,
  play_interrupt_card, resolve_pending_interaction, resolve_reaction
};