// Game-master overrides for controlled changes to game state.
const GAME_RULES = require('./constants');
const { push_log } = require('./logs');

/**
 * Resolves a string path (e.g., "players.p1.hand") to the actual array in the state object.
 */
const resolveStatePath = (state, path) => {
  return path.split('.').reduce((obj, key) => obj && obj[key], state);
};

const handleGMOverride = (state, payload, sourceLabel = 'GM') => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const { overrideType } = payload;

  if (overrideType === 'SET_STAT') {
    const { targetPlayerId, stat, value } = payload;
    const target = state.players[targetPlayerId];
    if (!target || !Number.isInteger(value)) return false;
    if (['mana', 'faith'].includes(stat) && value < 0) return false;

    if (['vitality', 'maxVitality', 'power', 'resolve', 'speed', 'mana', 'faith'].includes(stat)) {
      if (!target.stats) return false;
      target.stats[stat] = value;
    } else if (['gold', 'xp'].includes(stat)) {
      target[stat] = value;
    } else {
      return false;
    }
    push_log(state, 'gmStatOverride', { sourceLabel, playerId: targetPlayerId, stat, value });
    return true;
  }

  if (overrideType === 'MOVE_CARD') {
    const { sourcePath, sourceIndex, targetPath, targetIndex } = payload;
    const playerPaths = ['p1', 'p2'].flatMap(playerId => [
      `players.${playerId}.hand`,
      `players.${playerId}.reliquary`,
      `players.${playerId}.fieldZones`,
      `players.${playerId}.draftPool`,
      `players.${playerId}.sideboard`
    ]);
    const allowedSources = ['river', 'itemMarket', 'riverDiscard', ...playerPaths];
    const allowedTargets = [
      'river',
      'itemMarket',
      ...['p1', 'p2'].flatMap(playerId => [
        `players.${playerId}.hand`,
        `players.${playerId}.reliquary`
      ])
    ];
    if (!allowedSources.includes(sourcePath)
        || !allowedTargets.includes(targetPath)
        || !Number.isInteger(sourceIndex)
        || (targetIndex !== undefined && targetIndex !== null && !Number.isInteger(targetIndex))) return false;

    const sourceArray = resolveStatePath(state, sourcePath);
    const targetArray = resolveStatePath(state, targetPath);
    if (!Array.isArray(sourceArray)
        || !Array.isArray(targetArray)
        || sourceIndex < 0
        || sourceIndex >= sourceArray.length
        || sourceArray[sourceIndex] === undefined
        || sourceArray[sourceIndex] === null
        || (targetIndex !== undefined && targetIndex !== null && (targetIndex < 0 || targetIndex > targetArray.length))) return false;

    const sourceIsField = sourcePath.endsWith('.fieldZones');
    const card = sourceIsField ? sourceArray[sourceIndex] : sourceArray.splice(sourceIndex, 1)[0];
    if (sourceIsField) sourceArray[sourceIndex] = null;
    if (targetIndex !== undefined && targetIndex !== null) targetArray.splice(targetIndex, 0, card);
    else targetArray.push(card);

    push_log(state, 'gmMovedCard', { sourceLabel, cardName: card.name, sourcePath, targetPath });
    return true;
  }
  return false;
};

module.exports = { handleGMOverride };