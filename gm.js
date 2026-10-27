/**
 * Resolves a string path (e.g., "players.p1.hand") to the actual array in the state object.
 */
const resolveStatePath = (state, path) => {
  return path.split('.').reduce((obj, key) => obj && obj[key], state);
};

const handleGMOverride = (state, payload) => {
  const { overrideType } = payload;

  // 1. STAT OVERRIDE (Force value of HP, Gold, POW, etc.)
  if (overrideType === 'SET_STAT') {
    const { targetPlayerId, stat, value } = payload;
    const target = state.players[targetPlayerId];
    
    if (!target) return;

    if (['vitality', 'maxVitality', 'power', 'resolve', 'speed'].includes(stat)) {
      target.stats[stat] = parseInt(value);
    } else {
      // Economy or resources (mana, faith, gold, xp)
      target[stat] = parseInt(value);
    }
    state.combatLog.push(`[GM] Player ${targetPlayerId}'s ${stat} forcefully set to ${value}.`);
  }

  // 2. UNIVERSAL CARD MOVER (Move any card from any array to any other array)
  if (overrideType === 'MOVE_CARD') {
    const { sourcePath, sourceIndex, targetPath, targetIndex } = payload;
    
    const sourceArray = resolveStatePath(state, sourcePath);
    const targetArray = resolveStatePath(state, targetPath);

    if (sourceArray && targetArray && sourceArray[sourceIndex] !== undefined) {
      // Splice from source
      const card = sourceArray.splice(sourceIndex, 1)[0];
      
      // Push to target (or insert at specific index if provided)
      if (targetIndex !== undefined && targetIndex !== null) {
        targetArray.splice(targetIndex, 0, card);
      } else {
        targetArray.push(card);
      }

      state.combatLog.push(`[GM] Moved card ${card.name} from ${sourcePath} to ${targetPath}.`);
    } else {
      console.log("[GM] Move failed: Invalid source or target path/index.");
    }
  }
};

module.exports = { handleGMOverride };