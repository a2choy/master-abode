// Deck creation, randomization, drawing, and battle turn-flow operations.
const GAME_RULES = require('./constants');
const { push_log } = require('./logs');
const shuffle_array = arr => {
  const shuffled = [...arr];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
};

const mill_cards = (player, count) => {
  let milled = 0;
  for (let i = 0; i < count; i++) {
    if (player.monsterHeart.length === 0) break;
    player.reliquary.push(player.monsterHeart.pop());
    milled++;
  }
  return milled;
};

const create_card_deck = (cardArray, copies = GAME_RULES.DECK_CARD_COPY_LIMIT) => {
  const deck = [];
  cardArray.forEach(card => {
    for (let i = 1; i <= copies; i++) {
      const clone = JSON.parse(JSON.stringify(card));
      clone.instanceId = `${card.id || card.name}_copy${i}_${Math.random().toString(36).substring(2, 7)}`;
      deck.push(clone);
    }
  });
  return shuffle_array(deck);
};

const createDeckOperations = ({
  loseVitality,
  gainMana,
  gainFaith,
  dealSpellDamage,
  queuePendingInteraction,
  healVitality,
  isTreasure
}) => {
  const reshuffle_deck = (state, player) => {
    if (player.reliquary.length === 0) return false;
    player.monsterHeart = shuffle_array([...player.reliquary]);
    player.reliquary = [];
    loseVitality(player, GAME_RULES.DECKOUT_RESHUFFLE_VITALITY_PENALTY, state);
    push_log(state, 'reliquaryReshuffled', {
      playerId: player.id,
      penalty: GAME_RULES.DECKOUT_RESHUFFLE_VITALITY_PENALTY
    }, player.id);
    return true;
  };

  const resolve_card_draw_triggers = (state, player) => {
    if (state.phase === 'BATTLE' && player.monster?.id === 'M020') {
      gainMana(player, 1, state);
      return Boolean(state.forceEndTurn);
    }
    return false;
  };

  const draw_cards = (state, player, count) => {
    let drawn = 0;
    for (let i = 0; i < count; i++) {
      if (player.monsterHeart.length === 0 && !reshuffle_deck(state, player)) break;
      const drawnCard = player.monsterHeart.pop();
      player.hand.push(drawnCard);
      drawn += 1;
      if (resolve_card_draw_triggers(state, player)) break;
    }
    return drawn;
  };

  const fill_river = state => {
    const needed = GAME_RULES.RAISING_RIVER_SIZE - state.river.length;
    if (needed > 0) state.river.push(...state.riverDeck.splice(0, needed));
  };

  const get_turn_start_treasures = player => (player.fieldZones || []).filter(card => (
    card && !card.isFaceDown && isTreasure(card)
    && card.effectType === 'TURN_START_RESOURCE_CHOICE'
  ));

  const has_turn_start_draw_baseline = player => (
    (player.drawModifiers || []).some(modifier => (
      modifier.target === 'TURN_START_DRAW'
      && modifier.operation === 'SET_BASELINE'
      && modifier.remainingUses !== 0
    ))
    || (player.fieldZones || []).some(card => (
      card && !card.isFaceDown && isTreasure(card)
      && card.effectType === 'TURN_START_DRAW_BASELINE'
    ))
  );

  const get_turn_start_draw_count = player => {
    let drawCount = Math.max(
      GAME_RULES.BATTLE_STARTING_DRAW_COUNT,
      has_turn_start_draw_baseline(player) ? 3 : 0
    );
    const drawModifiers = player.drawModifiers || [];
    const handTargetModifier = drawModifiers.find(modifier => (
      modifier.target === 'TURN_START_DRAW'
      && modifier.operation === 'SET_HAND_TARGET'
      && modifier.remainingUses > 0
    ));
    if (handTargetModifier) {
      const needed = Math.max(0, handTargetModifier.value - player.hand.length);
      drawCount = needed;
      handTargetModifier.remainingUses -= 1;
    }

    const penalties = drawModifiers.filter(modifier => (
      modifier.target === 'TURN_START_DRAW'
      && modifier.operation === 'SUBTRACT'
      && modifier.remainingUses > 0
    ));
    drawCount = Math.max(0, drawCount - penalties.reduce((total, modifier) => total + modifier.value, 0));
    penalties.forEach(modifier => { modifier.remainingUses -= 1; });
    player.drawModifiers = drawModifiers.filter(modifier => modifier.remainingUses !== 0);
    return drawCount;
  };

  const draw_at_turn_start = (state, player) => {
    const drawn = draw_cards(state, player, get_turn_start_draw_count(player));
    push_log(state, 'cardsDrawn', { playerId: player.id, count: drawn }, player.id);
    return drawn;
  };

  const continue_turn_start = (state, player, treasures, index) => {
    if (index < treasures.length) {
      const treasure = treasures[index];
      queuePendingInteraction(state, 'RESOURCE_CHOICE', player.id, {
        card: treasure,
        choices: treasure.params?.choices || ['mana', 'faith'],
        amount: treasure.params?.amount ?? 1,
        turnStartTreasure: true,
        turnStartTreasureIndex: index,
        turnStartTreasureCount: treasures.length
      });
      return false;
    }
    if (queue_turn_start_draw_replacement(state, player)) return false;
    draw_at_turn_start(state, player);
    return true;
  };

  const resolve_delayed_spell_damage = (state, player) => {
    const delayedEffects = player.flags?.spellDamageAtTurnStart || [];
    player.flags = player.flags || {};
    player.flags.spellDamageAtTurnStart = [];
    delayedEffects.forEach(effect => {
      const source = state.players[effect.sourcePlayerId];
      if (source && effect.card) {
        dealSpellDamage(state, source, effect.card, player.id, effect.amount);
      }
    });
  };

  const resolve_turn_start_monster_triggers = state => {
    if (['p1', 'p2'].some(playerId => state.players[playerId].monster?.id === 'M021')) {
      ['p1', 'p2'].forEach(playerId => healVitality(state.players[playerId], 1, state));
    }
  };

  const queue_turn_start_draw_replacement = (state, player) => {
    if (player.monster?.id === 'M008'
        && (player.abilityCounters?.djinnWishesUsed || 0) < GAME_RULES.DJINN_MAX_WISHES_PER_BATTLE) {
      player.abilityCounters = player.abilityCounters || { djinnWishesUsed: 0 };
      queuePendingInteraction(state, 'DJINN_DRAW_CHOICE', player.id, {
        message: 'Use Djinn’s Wish instead of drawing, or take the normal turn draw?'
      });
      return true;
    }
    return false;
  };

  const start_battle_turn = (state, player) => {
    resolve_turn_start_monster_triggers(state);
    resolve_delayed_spell_damage(state, player);
    return continue_turn_start(state, player, get_turn_start_treasures(player), 0);
  };

  const resolve_turn_end_effects = (state, endingPlayer) => {
    (state.centerAbodes || []).forEach(abode => {
      const geomancy = abode.geomancyOnTop;
      const scaling = geomancy?.params?.endTurnDamageScaling;
      if (!scaling || geomancy.controllerId === endingPlayer.id) return;
      let amount = 0;
      if (scaling === 'face_up_treasures') {
        amount = ['p1', 'p2'].reduce((count, playerId) => (
          count + (state.players[playerId].fieldZones || []).filter(card => (
            card && !card.isFaceDown && isTreasure(card)
          )).length
        ), 0);
      }
      if (amount <= 0) return;
      const source = state.players[geomancy.ownerId || geomancy.controllerId];
      if (source) dealSpellDamage(state, source, geomancy, endingPlayer.id, amount);
    });
  };

  const force_player_damage_at_turn_start = (state, player, amount) => {
    loseVitality(player, amount, state);
    push_log(state, 'forcedDamage', { playerId: player.id, amount }, player.id);
  };

  return {
    reshuffle_deck,
    draw_cards,
    fill_river,
    draw_at_turn_start,
    continue_turn_start,
    start_battle_turn,
    resolve_turn_end_effects,
    force_player_damage_at_turn_start
  };
};

module.exports = { shuffle_array, mill_cards, create_card_deck, createDeckOperations };
