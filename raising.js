const GAME_RULES = require('./constants');
const cardDB = require('./cards');
const engine = require('./engine');

const buildRiverDeck = (state) => {
  state.riverDeck = engine.shuffle_array([...cardDB.techs, ...cardDB.techs]);
  state.riverDiscard = [];
  state.river = [];
};

const dealInitialDraftPools = (state) => {
  ['p1', 'p2'].forEach(pId => {
    const initialCards = state.riverDeck.splice(0, GAME_RULES.RAISING_INITIAL_TECHS_DEALT);
    initialCards.forEach(c => c.isPublic = false);
    state.players[pId].draftPool = initialCards;
  });
};

const fillRiver = (state) => {
  const needed = GAME_RULES.RAISING_RIVER_SIZE - state.river.length;
  if (needed > 0 && state.riverDeck.length >= needed) {
    state.river.push(...state.riverDeck.splice(0, needed));
  } else if (needed > 0) {
    state.river.push(...state.riverDeck.splice(0, state.riverDeck.length));
  }
};

const wipeRiverToDiscard = (state) => {
  state.riverDiscard.push(...state.river.splice(0, state.river.length));
};

const reshuffleRiverDiscardIfNeeded = (state) => {
  if (state.riverDeck.length < GAME_RULES.RAISING_RIVER_SIZE) {
    state.riverDeck.push(...engine.shuffle_array(state.riverDiscard.splice(0, state.riverDiscard.length)));
  }
};

const startRaisingPhase = (state) => {
  state.phase = "RAISING";
  state.currentSeason = 1;
  state.currentRound = 1;
  state.activePlayer = 'p1';
  
  buildRiverDeck(state);
  fillRiver(state);
  dealInitialDraftPools(state);
  
  state.combatLog.push({ text: "Raising Phase Begun. Spring, Round 1.", pId: null, important: true });
};

const advanceRaisingTurn = (state) => {
  state.activePlayer = state.activePlayer === 'p1' ? 'p2' : 'p1';
  
  if (state.activePlayer === 'p1') {
    state.currentRound += 1;
  }

  if (state.currentRound > GAME_RULES.RAISING_ROUNDS_PER_SEASON) {
    if (state.currentSeason >= GAME_RULES.RAISING_SEASONS_COUNT) {
      state.phase = "DECK_BUILDING";
      state.combatLog.push({ text: "Winter ended. Construct your Monster Hearts.", pId: null, important: true });
    } else {
      state.currentSeason += 1;
      state.currentRound = 1;
      
      wipeRiverToDiscard(state);
      reshuffleRiverDiscardIfNeeded(state);
      fillRiver(state);
      
      state.combatLog.push({ text: `Season advanced to ${state.currentSeason}. River refreshed.`, pId: null, important: true });
    }
  }
};

const performWork = (state, playerId) => {
  const player = state.players[playerId];
  const d1 = engine.roll_dice(GAME_RULES.DICE_WORK_REWARDS);
  const d2 = engine.roll_dice(GAME_RULES.DICE_WORK_REWARDS);
  const fatigue = engine.roll_dice(GAME_RULES.DICE_WORK_FATIGUE);
  
  const isHealthy = (player.stats.maxVitality - player.stats.vitality) <= GAME_RULES.WORK_D12_NEAR_MAX_HP_THRESHOLD;
  const hpBonus = isHealthy ? GAME_RULES.WORK_D12_NEAR_MAX_HP_BONUS : 0;
  
  let itemBonusGold = 0; 
  let itemBonusXp = 0;   
  
  const totalReward = d1 + d2 + (hpBonus * 2) + (itemBonusGold * 2) + (itemBonusXp * 2);

  player.pendingWork = { totalReward, fatigue, d1, d2, hpBonus };
  state.combatLog.push({ text: `Player ${playerId} rolled for work: ${d1} & ${d2}. Waiting for distribution.`, pId: playerId });
};

const distributeWork = (state, playerId, goldAllocated, xpAllocated) => {
  const player = state.players[playerId];
  if (!player.pendingWork) return false;

  const g = parseInt(goldAllocated, 10) || 0;
  const x = parseInt(xpAllocated, 10) || 0;

  if (g + x !== player.pendingWork.totalReward || g < 0 || x < 0) return false;

  engine.gain_gold(player, g);
  engine.gain_xp(player, x);
  engine.lose_vitality(player, player.pendingWork.fatigue);
  
  state.combatLog.push({ text: `Player ${playerId} took -${player.pendingWork.fatigue} HP and gained ${g}G / ${x}XP.`, pId: playerId });
  player.pendingWork = null;

  // Zero HP Forced Rest Penalty
  if (player.stats.vitality === 0) {
    const healAmount = engine.roll_dice(GAME_RULES.DICE_REST_HEAL);
    engine.heal_vitality(player, healAmount);
    state.combatLog.push({ text: `Player ${playerId} collapsed from exhaustion! Forced to rest for +${healAmount} HP and lost a turn!`, pId: playerId, important: true });
    advanceRaisingTurn(state); // Advances an extra time to consume their penalty turn
  }
  
  advanceRaisingTurn(state);
  return true;
};

const performRest = (state, playerId) => {
  const player = state.players[playerId];
  const healAmount = engine.roll_dice(GAME_RULES.DICE_REST_HEAL);
  
  engine.heal_vitality(player, healAmount);
  state.combatLog.push({ text: `Player ${playerId} rested for +${healAmount} HP.`, pId: playerId });
  advanceRaisingTurn(state);
};

const draftRiver = (state, playerId, cardIndex) => {
  const player = state.players[playerId];
  const card = state.river.splice(cardIndex, 1)[0];
  
  card.isPublic = true;
  player.draftPool.push(card);
  
  fillRiver(state);
  
  state.combatLog.push({ text: `Player ${playerId} drafted ${card.name} from the River.`, pId: playerId });
  advanceRaisingTurn(state);
};

const levelUpStat = (state, playerId, stat) => {
  const player = state.players[playerId];
  if (player.xp >= GAME_RULES.XP_COST_LEVEL_UP) {
    engine.spend_xp(player, GAME_RULES.XP_COST_LEVEL_UP);
    if (stat === 'maxVitality') {
      engine.increase_max_vitality(player, 1);
    } else {
      player.stats[stat] += 1;
    }
    state.combatLog.push({ text: `Player ${playerId} leveled up ${stat.toUpperCase()}.`, pId: playerId });
  }
};

const transmuteAlignment = (state, playerId, newElement) => {
  const player = state.players[playerId];
  if (player.xp >= GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT && newElement) {
    engine.spend_xp(player, GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT);
    engine.change_monster_alignment(player, newElement);
    state.combatLog.push({ text: `Player ${playerId} transmuted alignment to ${newElement}.`, pId: playerId });
  }
};

const draftDiscard = (state, playerId, cardIndex) => {
  const player = state.players[playerId];
  if (player.xp >= GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD && state.riverDiscard.length > 0) {
    engine.spend_xp(player, GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD);
    const card = state.riverDiscard.splice(cardIndex, 1)[0];
    card.isPublic = true;
    player.draftPool.push(card);
    state.combatLog.push({ text: `Player ${playerId} drafted ${card.name} from Discard.`, pId: playerId });
  }
};

const transmuteMonster = (state, playerId, monsterId) => {
  const player = state.players[playerId];
  if (player.xp >= GAME_RULES.XP_COST_TRANSMUTATION_FULL && monsterId) {
    const newMonster = cardDB.monsters.find(m => m.id === monsterId);
    if (newMonster) {
      engine.spend_xp(player, GAME_RULES.XP_COST_TRANSMUTATION_FULL);
      
      // Calculate accumulated bonuses
      const bonuses = {
        power: player.stats.power - player.monster.baseStats.power,
        resolve: player.stats.resolve - player.monster.baseStats.resolve,
        speed: player.stats.speed - player.monster.baseStats.speed,
        mana: player.stats.mana - player.monster.baseStats.mana,
        faith: player.stats.faith - player.monster.baseStats.faith,
        maxVitality: player.stats.maxVitality - player.monster.baseStats.maxVitality
      };

      player.monster = newMonster;
      player.stats = JSON.parse(JSON.stringify(newMonster.baseStats));
      
      // Transfer bonuses to new base
      player.stats.power += bonuses.power;
      player.stats.resolve += bonuses.resolve;
      player.stats.speed += bonuses.speed;
      player.stats.mana += bonuses.mana;
      player.stats.faith += bonuses.faith;
      player.stats.maxVitality += bonuses.maxVitality;
      engine.heal_vitality(player, bonuses.maxVitality);

      state.combatLog.push({ text: `Player ${playerId} transmuted into ${player.monster.name}!`, pId: playerId, important: true });
    }
  }
};

module.exports = {
  startRaisingPhase, advanceRaisingTurn, performWork, distributeWork, performRest, draftRiver, 
  levelUpStat, transmuteAlignment, draftDiscard, transmuteMonster
};