// Test-mode game actions for setting up and manipulating test games.
const cardDB = require('./cards');
const engine = require('./engine');
const { handleGMOverride } = require('./gm');
const raising = require('./raising');
const { push_log } = require('./logs');

function handleTestModeAction({
  state,
  roomCode,
  role,
  action,
  payload,
  acknowledge,
  emitRoomState,
  canAddCard = () => true
}) {
  const reject = message => {
    if (typeof acknowledge === 'function') acknowledge({ success: false, message });
  };
  const acknowledgeSuccess = () => {
    if (typeof acknowledge === 'function') acknowledge({ success: true });
  };

  if (action === 'TEST_ADD_CARD') {
    if (!state.testMode) {
      reject('Test card injection is only available in the test room.');
      return true;
    }
    if (state.phase !== 'BATTLE' || state.activePlayer !== role || state.pendingInteraction) {
      reject('Only the active player may add a test card during their Battle turn.');
      return true;
    }
    const card = cardDB.techs.find(candidate => candidate.id === payload.cardId);
    if (!card || !['ATTACK', 'SPELL', 'INSTANT', 'TREASURE', 'GEOMANCY'].includes(card.subType)) {
      reject('Choose a playable card from the test card library.');
      return true;
    }
    if (!canAddCard(card)) {
      reject('That Tech card already has the maximum number of copies in the game.');
      return true;
    }
    const testCard = JSON.parse(JSON.stringify(card));
    testCard.instanceId = `test_${card.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    testCard.isFaceDown = false;
    testCard.setByPlayerId = role;
    state.players[role].hand.push(testCard);
    push_log(state, 'testCardAdded', { playerId: role, cardName: testCard.name }, role);
    emitRoomState(roomCode);
    acknowledgeSuccess();
    return true;
  }

  if (action === 'TEST_START_BATTLE') {
    if (!state.testMode) {
      reject('Starting a test Battle is only available in the test room.');
      return true;
    }
    if (state.phase !== 'RAISING'
        || !['p1', 'p2'].every(playerId => state.players[playerId].monster && state.players[playerId].stats)) {
      reject('Select a Monster for both players before starting test deck drafting.');
      return true;
    }

    ['p1', 'p2'].forEach(playerId => {
      state.players[playerId].battleBaseStats = JSON.parse(JSON.stringify(state.players[playerId].stats));
    });
    raising.skip_raising_phase(state);
    emitRoomState(roomCode);
    acknowledgeSuccess();
    return true;
  }

  if (action === 'TEST_SET_ABODE') {
    if (!state.testMode) {
      reject('Abode editing is only available in the test room.');
      return true;
    }
    const { abodeSlot, element } = payload;
    if (!Number.isInteger(abodeSlot)
        || !state.centerAbodes?.[abodeSlot]
        || !engine.set_abode_alignment(state, abodeSlot, element, true)) {
      reject('Choose a valid Abode and Element.');
      return true;
    }
    push_log(state, 'testAbodeSet', { slot: abodeSlot + 1, element }, role);
    emitRoomState(roomCode);
    acknowledgeSuccess();
    return true;
  }

  if (action === 'TEST_MOVE_ITEM') {
    if (!state.testMode) {
      reject('Test item controls are only available in the test room.');
      return true;
    }
    if (!['RAISING', 'BATTLE'].includes(state.phase)
        || state.activePlayer !== role
        || state.pendingInteraction) {
      reject('Test items can only be changed during the active player’s turn.');
      return true;
    }

    const { sourcePath, sourceIndex, targetPath } = payload;
    if (!Number.isInteger(sourceIndex)) {
      reject('Choose a valid item.');
      return true;
    }

    let source;
    let target;
    if (['itemDeck', 'itemMarket', 'itemDiscard'].includes(sourcePath)
        && targetPath === `players.${role}.inventory`) {
      source = state[sourcePath];
      target = state.players[role].inventory;
    } else if (sourcePath === `players.${role}.inventory` && targetPath === 'itemDiscard') {
      source = state.players[role].inventory;
      target = state.itemDiscard;
    }
    if (!Array.isArray(source)
        || !Array.isArray(target)
        || sourceIndex < 0
        || sourceIndex >= source.length
        || !source[sourceIndex]) {
      reject('Choose a valid item source and destination.');
      return true;
    }

    const [item] = source.splice(sourceIndex, 1);
    target.push(item);
    const direction = targetPath === 'itemDiscard' ? 'removed from' : 'added to';
    push_log(state, 'testItemMoved', { itemName: item.name, direction, playerId: role }, role);
    emitRoomState(roomCode);
    acknowledgeSuccess();
    return true;
  }

  if (action === 'TEST_SET_STAT') {
    if (!state.testMode) {
      reject('Test stat controls are only available in the test room.');
      return true;
    }
    if (!handleGMOverride(state, payload, 'TEST')) {
      reject('Choose a valid player stat and integer value.');
      return true;
    }
    if (payload.stat === 'faith') engine.update_dynamic_monster_stats(state);
    emitRoomState(roomCode);
    acknowledgeSuccess();
    return true;
  }

  return false;
}

function canResetGame(state, role) {
  const authorizedWinnerReset = state.phase === 'MATCH_COMPLETE' && state.matchWinner === role;
  return state.testMode
    || !((state.phase === 'MATCH_COMPLETE' && !authorizedWinnerReset)
      || (state.phase !== 'MATCH_COMPLETE' && role !== 'p1'));
}

module.exports = { handleTestModeAction, canResetGame };
