// Mulligan Cube eligibility and interaction helpers.

const MULLIGAN_ITEM_ID = 'I014';

const has_mulligan_cube = player => (
  Array.isArray(player?.inventory)
  && player.inventory.some(item => item.id === MULLIGAN_ITEM_ID)
);

const get_mulligan_rolls = (rolls, playerId) => rolls
  .filter(roll => roll.playerId === playerId)
  .map(({ index, sides, value, bonus = 0, playerId }) => ({
    index, sides, value, bonus, playerId
  }));

const get_mulligan_eligible_player = (state, rolls, skippedPlayerIds = []) => {
  const skipped = new Set(skippedPlayerIds);
  return ['p1', 'p2'].find(playerId => (
    !skipped.has(playerId)
    && has_mulligan_cube(state.players[playerId])
    && get_mulligan_rolls(rolls, playerId).length > 0
  )) || null;
};

const create_mulligan_interaction = (playerId, rolls) => ({
  type: 'MULLIGAN_ROLL',
  playerId,
  rolls: get_mulligan_rolls(rolls, playerId)
});

const is_valid_mulligan_roll = (interaction, rollIndex) => (
  rollIndex === null
  || (
    Number.isInteger(rollIndex)
    && interaction?.rolls?.some(roll => roll.index === rollIndex)
  )
);

module.exports = {
  MULLIGAN_ITEM_ID,
  has_mulligan_cube,
  get_mulligan_rolls,
  get_mulligan_eligible_player,
  create_mulligan_interaction,
  is_valid_mulligan_roll
};
