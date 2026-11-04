// Consumable item rules and item-driven pending interactions.
const cardEngine = require('./card_engine');
const { push_log } = require('./logs');

const create_item_effects = ({ healVitality, parseDiceExpression, rollDiceForPlayer }) => {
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
      case 'I001':
        healVitality(player, 6, state);
        break;
      case 'I002':
        if (state.river.length === 0) {
          player.inventory.splice(itemIndex, 1);
          push_log(state, 'itemEmptyRiver', { playerId: player.id, itemName: 'Monster Fan', source: 'River' }, player.id);
          return true;
        }
        begin_item_interaction(state, player, item, 'ITEM_MONSTER_FAN', {
          itemIndex,
          targets: cardEngine.get_card_choices(state.river)
        });
        return true;
      case 'I003': {
        const parsedDice = parseDiceExpression('2d4');
        const healing = rollDiceForPlayer(player, parsedDice.sides, parsedDice.count)
          .reduce((total, roll) => total + roll.value, 0);
        healVitality(player, healing, state);
        if (player.stats.vitality === player.stats.maxVitality) {
          player.rollBonuses = player.rollBonuses || [];
          player.rollBonuses.push({
            id: 'SEAFOOD_MEAL',
            amount: 3,
            remainingUses: 1
          });
          push_log(state, 'seafoodMealBonus', { playerId: player.id }, player.id);
        }
        break;
      }
      case 'I004':
        if (state.phase === 'RAISING') {
          player.actionBonuses = player.actionBonuses || [];
          const extraTurn = player.actionBonuses.find(bonus => bonus.action === 'RAISING_TURN');
          if (extraTurn) extraTurn.remainingUses += 1;
          else player.actionBonuses.push({
            id: 'GOURMET_MEAL',
            action: 'RAISING_TURN',
            remainingUses: 1
          });
          push_log(state, 'extraRaisingTurn', { playerId: player.id }, player.id);
        } else {
          push_log(state, 'gourmetMealNoEffect', { playerId: player.id }, player.id);
        }
        break;
      case 'I005':
        begin_item_interaction(state, player, item, 'ITEM_LEVEL_UP', { itemIndex });
        return true;
      case 'I006':
        if (state.riverDiscard.length === 0) {
          player.inventory.splice(itemIndex, 1);
          push_log(state, 'itemEmptyRiver', { playerId: player.id, itemName: 'Offering Fruit', source: 'River Discard' }, player.id);
          return true;
        }
        begin_item_interaction(state, player, item, 'ITEM_OFFERING_FRUIT', {
          itemIndex,
          targets: cardEngine.get_search_choices(state.riverDiscard)
        });
        return true;
      case 'I007': {
        const targets = cardEngine.get_search_choices(state.riverDeck, { limit: 10 });
        if (targets.length === 0) {
          player.inventory.splice(itemIndex, 1);
          push_log(state, 'itemEmptyRiver', { playerId: player.id, itemName: 'Looking Glass', source: 'River Deck' }, player.id);
          return true;
        }
        begin_item_interaction(state, player, item, 'ITEM_LOOKING_GLASS', { itemIndex, targets });
        return true;
      }
      case 'I014':
        return false;
      case 'I016':
        healVitality(player, player.stats.maxVitality, state);
        begin_item_interaction(state, player, item, 'ITEM_LEVEL_DOWN', { itemIndex });
        return true;
      default:
        push_log(state, 'itemNoUsableEffect', { itemName: item.name }, player.id);
        return false;
    }

    player.inventory.splice(itemIndex, 1);
    push_log(state, 'itemUsed', { playerId: player.id, itemName: item.name }, player.id);
    return true;
  };

  return { begin_item_interaction, use_item };
};

module.exports = create_item_effects;
