// Raising-phase setup, resource actions, and card/item drafting.
const GAME_RULES = require('./constants');
const cardDB = require('./cards');
const random = require('./random');
const decks = require('./decks');
const engine = require('./engine');
const { push_log } = require('./logs');

const build_river_deck = (state) => {
  state.riverDeck = decks.create_card_deck(cardDB.techs);
  state.riverDiscard = [];
  state.river = [];
};

const deal_initial_draft_pools = (state) => {
  ['p1', 'p2'].forEach(pId => {
    const initialCards = state.riverDeck.splice(0, GAME_RULES.RAISING_INITIAL_TECHS_DEALT);
    initialCards.forEach(c => c.isPublic = false);
    state.players[pId].draftPool = initialCards;
  });
};

const fill_river = (state) => engine.fill_river(state);

const fill_item_market = (state) => {
  while (state.itemMarket.length < GAME_RULES.RAISING_MARKET_SIZE) {
    if (state.itemDeck.length === 0 && state.itemDiscard.length > 0) {
      state.itemDeck.push(...decks.shuffle_array(state.itemDiscard.splice(0)));
    }
    if (state.itemDeck.length === 0) break;
    state.itemMarket.push(state.itemDeck.pop());
  }
};

const refresh_item_market = (state) => {
  state.itemDiscard.push(...state.itemMarket.splice(0));
  fill_item_market(state);
};

const is_final_raising_round = state => (
  state.currentSeason === GAME_RULES.RAISING_SEASONS_COUNT
  && state.currentRound === GAME_RULES.RAISING_ROUNDS_PER_SEASON
);

const wipe_river_to_discard = (state) => {
  state.riverDiscard.push(...state.river.splice(0, state.river.length));
};

const reshuffle_river_discard_if_needed = (state) => {
  if (state.riverDeck.length < GAME_RULES.RAISING_RIVER_SIZE) {
    state.riverDeck.push(...decks.shuffle_array(state.riverDiscard.splice(0, state.riverDiscard.length)));
  }
};

const start_raising_phase = (state) => {
  state.phase = "RAISING";
  state.currentSeason = 1;
  state.currentRound = 1;
  state.activePlayer = 'p1';
  ['p1', 'p2'].forEach(playerId => {
    state.players[playerId].draftedThisTurn = false;
    state.players[playerId].mainActionTaken = false;
  });
  
  build_river_deck(state);
  fill_river(state);
  deal_initial_draft_pools(state);
  state.itemDeck = decks.create_card_deck(cardDB.items, GAME_RULES.ITEM_CARD_COPY_LIMIT);
  state.itemDiscard = [];
  state.itemMarket = state.itemDeck.splice(0, GAME_RULES.RAISING_MARKET_SIZE);
  
  push_log(state, 'raisingStarted', {}, null, true);
};

const advance_raising_turn = (state) => {
  const endingPlayer = state.players[state.activePlayer];
  const extraTurn = (endingPlayer.actionBonuses || []).find(bonus => (
    bonus.action === 'RAISING_TURN' && bonus.remainingUses > 0
  ));
  if (extraTurn) {
    extraTurn.remainingUses -= 1;
    endingPlayer.actionBonuses = endingPlayer.actionBonuses.filter(bonus => bonus.remainingUses > 0);
    endingPlayer.draftedThisTurn = false;
    endingPlayer.mainActionTaken = false;
    push_log(state, 'extraRaisingTurn', { playerId: endingPlayer.id }, endingPlayer.id, true);
    return;
  }

  state.activePlayer = state.activePlayer === 'p1' ? 'p2' : 'p1';
  state.players[state.activePlayer].draftedThisTurn = false;
  state.players[state.activePlayer].mainActionTaken = false;
  
  if (state.activePlayer === 'p1') {
    state.currentRound += 1;
  }

  if (state.currentRound > GAME_RULES.RAISING_ROUNDS_PER_SEASON) {
    if (state.currentSeason >= GAME_RULES.RAISING_SEASONS_COUNT) {
      state.phase = "DECK_BUILDING";
      push_log(state, 'winterEnded', {}, null, true);
    } else {
      state.currentSeason += 1;
      state.currentRound = 1;
      
      wipe_river_to_discard(state);
      reshuffle_river_discard_if_needed(state);
      fill_river(state);
      refresh_item_market(state);
      ['p1', 'p2'].forEach(playerId => {
        const player = state.players[playerId];
        const fragranceCount = player.inventory.filter(item => item.id === 'I015').length;
        if (fragranceCount > 0) {
          engine.heal_vitality(player, fragranceCount * 8);
          engine.gain_xp(player, fragranceCount * 8);
          push_log(state, 'fragrance', { playerId, amount: fragranceCount * 8 }, playerId);
        }
      });
      
      push_log(state, 'seasonAdvanced', { season: state.currentSeason }, null, true);
    }
  }
};

const skip_raising_phase = (state) => {
  state.phase = 'DECK_BUILDING';
  state.activePlayer = null;
  ['p1', 'p2'].forEach(playerId => {
    state.players[playerId].ready = false;
    state.players[playerId].pendingWork = null;
  });
  push_log(state, 'raisingSkipped', {}, null, true);
};

const perform_work = (state, playerId) => {
  const player = state.players[playerId];
  if (player.mainActionTaken) return false;
  const [d1Roll, d2Roll] = random.roll_work_dice(player, GAME_RULES.DICE_WORK_REWARDS);
  const d1 = d1Roll.value;
  const d2 = d2Roll.value;
  const rolledFatigue = random.roll_dice(GAME_RULES.DICE_WORK_FATIGUE);
  const fatigueModifier = engine.get_passive_modifiers(player, 'work_fatigue')[0];
  const fatigue = fatigueModifier?.operation === 'SET_RESULT'
    ? fatigueModifier.value
    : rolledFatigue + (Number(fatigueModifier?.value) || 0);
  
  const isHealthy = (player.stats.maxVitality - player.stats.vitality) <= GAME_RULES.WORK_D12_NEAR_MAX_HP_THRESHOLD;
  const hpBonus = isHealthy ? GAME_RULES.WORK_D12_NEAR_MAX_HP_BONUS : 0;
  
  let itemBonusGold = 0; 
  let itemBonusXp = 0;   
  
  const totalReward = d1 + d2 + (hpBonus * 2) + (itemBonusGold * 2) + (itemBonusXp * 2);

  player.pendingWork = { totalReward, fatigue, d1, d2, hpBonus };
  player.mainActionTaken = true;
  push_log(state, 'workRolled', { playerId, first: d1, second: d2 }, playerId);
  return true;
};

const distribute_work = (state, playerId, goldAllocated, xpAllocated) => {
  const player = state.players[playerId];
  if (!player.pendingWork) return false;

  const g = Number.isInteger(goldAllocated) ? goldAllocated : Number.NaN;
  const x = Number.isInteger(xpAllocated) ? xpAllocated : Number.NaN;

  if (!Number.isInteger(g)
      || !Number.isInteger(x)
      || g + x !== player.pendingWork.totalReward
      || g < 0
      || x < 0) return false;

  const goldBefore = player.gold;
  const xpBefore = player.xp;
  engine.gain_gold(player, g);
  engine.gain_gold(player, 0);
  engine.gain_xp(player, x);
  engine.gain_xp(player, 0);
  const goldGained = player.gold - goldBefore;
  const xpGained = player.xp - xpBefore;
  const xpBonus = xpGained - x;
  const wellRestedBonus = player.pendingWork.hpBonus * 2;
  engine.lose_vitality(player, player.pendingWork.fatigue, state);
  player.mainActionTaken = true;
  
  push_log(state, 'workCompleted', {
    playerId,
    fatigue: player.pendingWork.fatigue,
    gold: goldGained,
    xp: xpGained,
    xpBonus,
    wellRestedBonus
  }, playerId);
  player.pendingWork = null;

  // Zero HP Forced Rest Penalty
  if (player.stats.vitality === 0) {
    const healAmount = random.roll_dice_for_player(player, GAME_RULES.DICE_REST_HEAL)[0].value;
    engine.heal_vitality(player, healAmount);
    push_log(state, 'forcedRest', { playerId, healAmount }, playerId, true);
  }
  
  return true;
};

const perform_rest = (state, playerId) => {
  const player = state.players[playerId];
  if (player.mainActionTaken) return false;
  const healAmount = random.roll_dice_for_player(player, GAME_RULES.DICE_REST_HEAL)[0].value;
  
  engine.heal_vitality(player, healAmount);
  player.mainActionTaken = true;
  push_log(state, 'rested', { playerId, healAmount }, playerId);
  return true;
};

const draft_river = (state, playerId, cardIndex) => {
  const player = state.players[playerId];
  if (state.phase !== 'RAISING' || state.activePlayer !== playerId) return false;
  if (player.draftedThisTurn || player.mainActionTaken) {
    push_log(state, 'mainRaisingActionTaken', { playerId }, playerId);
    return false;
  }
  if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= state.river.length) return false;
  const card = state.river.splice(cardIndex, 1)[0];
  
  card.isPublic = true;
  player.draftPool.push(card);
  player.draftedThisTurn = true;
  player.mainActionTaken = true;
  
  if (!is_final_raising_round(state)) fill_river(state);
  
  push_log(state, 'draftedRiver', { playerId, cardName: card.name }, playerId);
  return true;
};

const buy_item = (state, playerId, itemIndex) => {
  const player = state.players[playerId];
  const item = state.itemMarket[itemIndex];
  if (!item) return false;

  if (player.inventory.length >= GAME_RULES.MAX_INVENTORY_ITEMS) {
    push_log(state, 'inventoryFull', { playerId, maxItems: GAME_RULES.MAX_INVENTORY_ITEMS }, playerId);
    return false;
  }

  const cost = Number.parseInt(item.cost, 10);
  if (!Number.isFinite(cost) || cost < 0) {
    push_log(state, 'invalidPurchaseCost', { itemName: item.name }, playerId);
    return false;
  }

  if (player.gold < cost) {
    push_log(state, 'cannotAfford', { playerId, itemName: item.name, cost: item.cost }, playerId);
    return false;
  }

  engine.spend_gold(player, cost);
  player.inventory.push(item);
  state.itemMarket.splice(itemIndex, 1);
  fill_item_market(state);

  push_log(state, 'boughtItem', { playerId, itemName: item.name, cost: item.cost }, playerId);
  return true;
};

const level_up_stat = (state, playerId, stat) => {
  const player = state.players[playerId];
  if (!['power', 'resolve', 'speed', 'mana', 'faith', 'maxVitality'].includes(stat)
      || player.xp < GAME_RULES.XP_COST_LEVEL_UP) return false;
  engine.spend_xp(player, GAME_RULES.XP_COST_LEVEL_UP);
  if (stat === 'maxVitality') engine.increase_max_vitality(player, 1);
  else player.stats[stat] += 1;
  push_log(state, 'leveledUp', { playerId, stat }, playerId);
  return true;
};

const transmute_alignment_during_raising = (state, playerId, newAlignment) => {
  const player = state.players[playerId];
  if (player.xp < GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT
      || !['FIRE', 'WATER', 'FOREST', 'MOUNTAIN', 'STAR', 'MOON', 'SUN', 'METAL'].includes(newAlignment)) return false;
  engine.spend_xp(player, GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT);
  engine.change_monster_alignment(player, newAlignment, state);
  push_log(state, 'transmutedAlignment', { playerId, alignment: newAlignment }, playerId);
  return true;
};

const draft_discard = (state, playerId, cardIndex) => {
  const player = state.players[playerId];
  if (state.phase !== 'RAISING' || state.activePlayer !== playerId) return false;
  if (player.draftedThisTurn || player.mainActionTaken) {
    push_log(state, 'mainRaisingActionTaken', { playerId }, playerId);
    return false;
  }
  if (player.xp < GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD
      || !Number.isInteger(cardIndex)
      || cardIndex < 0
      || cardIndex >= state.riverDiscard.length) return false;
  engine.spend_xp(player, GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD);
  const card = state.riverDiscard.splice(cardIndex, 1)[0];
  card.isPublic = true;
  player.draftPool.push(card);
  player.draftedThisTurn = true;
  player.mainActionTaken = true;
  push_log(state, 'draftedDiscard', { playerId, cardName: card.name }, playerId);
  return true;
};

const transmute_monster_during_raising = (state, playerId, monsterId) => {
  const player = state.players[playerId];
  const monsterIsInUse = ['p1', 'p2'].some(currentPlayerId => (
    state.players[currentPlayerId].monster?.id === monsterId
  ));
  if (player.xp >= GAME_RULES.XP_COST_TRANSMUTATION_FULL && monsterId) {
    const newMonster = cardDB.monsters.find(m => m.id === monsterId);
    if (newMonster && !monsterIsInUse) {
      engine.spend_xp(player, GAME_RULES.XP_COST_TRANSMUTATION_FULL);
      
      // Calculate accumulated bonuses
      const bonuses = {
        power: player.stats.power - player.monster.stats.power,
        resolve: player.stats.resolve - player.monster.stats.resolve,
        speed: player.stats.speed - player.monster.stats.speed,
        mana: player.stats.mana - player.monster.stats.mana,
        faith: player.stats.faith - player.monster.stats.faith,
        maxVitality: player.stats.maxVitality - player.monster.stats.maxVitality
      };

      player.monster = JSON.parse(JSON.stringify(newMonster));
      player.stats = JSON.parse(JSON.stringify(newMonster.stats));
      
      // Transfer bonuses to new base
      player.stats.power += bonuses.power;
      player.stats.resolve += bonuses.resolve;
      player.stats.speed += bonuses.speed;
      player.stats.mana = Math.max(0, player.stats.mana + bonuses.mana);
      player.stats.faith = Math.max(0, player.stats.faith + bonuses.faith);
      player.stats.maxVitality += bonuses.maxVitality;
      engine.heal_vitality(player, bonuses.maxVitality);

      push_log(state, 'transmutedMonster', { playerId, monsterName: player.monster.name }, playerId, true);
      return true;
    }
  }
  return false;
};

module.exports = {
  start_raising_phase, advance_raising_turn, skip_raising_phase, perform_work, distribute_work, perform_rest, draft_river, buy_item,
  level_up_stat, transmute_alignment_during_raising, draft_discard, transmute_monster_during_raising, fill_river, fill_item_market
};