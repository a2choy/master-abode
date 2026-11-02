// Battle-phase setup, turn progression, and player action handling.
const GAME_RULES = require('./constants');
const cardDB = require('./cards');
const random = require('./random');
const decks = require('./decks');
const engine = require('./engine');

function initialize_battle_board(state) {
  state.phase = "BATTLE";
  state.turnNumber = 1;
  state.activePlayer = state.nextBattleFirstPlayer || 'p1';
  state.battleNumber += 1;
  state.pendingInteraction = null;
  state.pendingInteractionStack = [];
  state.abodeDeck = decks.shuffle_array(cardDB.abodes);
  state.centerAbodes = state.abodeDeck.splice(0, GAME_RULES.CENTER_ABODE_COUNT).map(el => ({
    baseElement: el,
    geomancyOnTop: null,
    coveredGeomancies: []
  }));

  ['p1', 'p2'].forEach(pId => {
    const p = state.players[pId];
    if (p.battleBaseStats) p.stats = JSON.parse(JSON.stringify(p.battleBaseStats));
    p.dynamicMonsterStatBonuses = { power: 0, resolve: 0, speed: 0 };
    p.hand = [];
    p.reliquary = [];
    p.fieldZones = Array(GAME_RULES.FIELD_ZONE_COUNT).fill(null);
    p.flags = {};
    p.tempStats = {};
    p.bonusHeartCardId = null;
    p.monsterHeart = decks.shuffle_array(p.monsterHeart);
    p.ready = false;
  });
  engine.update_dynamic_monster_stats(state);
  engine.initialize_battle_abilities(state);
  const firstPlayer = state.activePlayer;
  engine.start_battle_turn(state, state.players[firstPlayer]);
  state.nextBattleFirstPlayer = null;
  state.battleOrderChooser = null;
  state.bonusDraftComplete = false;
  state.battleOrderChoiceComplete = false;
  state.deckBuildingMode = null;
  state.combatLog.push({ text: `Battle ${state.battleNumber} initialized. Player ${firstPlayer} goes first.`, pId: null, important: true });
  if (GAME_RULES.BATTLE_FIRST_TURN_DAMAGE_IMMUNITY) {
    state.combatLog.push({ text: "Monsters are immune to damage on Turn 1.", pId: null, important: true });
  }
}

function begin_battle_order_roll_off(state) {
  state.phase = 'BATTLE_ORDER_SELECTION';
  state.turnNumber = 0;
  state.battleOrderChooser = null;
  state.battleOrderReason = 'INITIAL_ROLL_OFF';
  state.battleOrderRolls = [];
  let round = 1;
  while (true) {
    const p1Roll = random.roll_dice_for_player(state.players.p1, 12)[0].value;
    const p2Roll = random.roll_dice_for_player(state.players.p2, 12)[0].value;
    state.battleOrderRolls.push({ round, p1: p1Roll, p2: p2Roll });
    state.combatLog.push({
      text: `Battle order roll ${round}: Player p1 rolled ${p1Roll}; Player p2 rolled ${p2Roll}.`,
      pId: null,
      important: true
    });
    if (p1Roll !== p2Roll) {
      state.battleOrderChooser = p1Roll > p2Roll ? 'p1' : 'p2';
      state.combatLog.push({
        text: `Player ${state.battleOrderChooser} won the roll-off and chooses who goes first.`,
        pId: null,
        important: true
      });
      return;
    }
    state.combatLog.push({ text: 'Battle order roll tied; rolling again.', pId: null, important: true });
    round += 1;
  }
}

function finish_battle(state) {
  if (state.phase !== 'BATTLE' || state.pendingInteraction) return false;
  const player_is_defeated = playerId => state.players[playerId].stats?.vitality <= 0;
  while (state.forceEndTurn
      && !state.pendingInteraction
      && state.phase === 'BATTLE'
      && !player_is_defeated('p1')
      && !player_is_defeated('p2')) {
    state.forceEndTurn = false;
    advance_battle_turn(state);
  }
  if (state.pendingInteraction) return false;
  const defeatedPlayers = ['p1', 'p2'].filter(player_is_defeated);
  if (defeatedPlayers.length !== 1) return false;

  const loser = defeatedPlayers[0];
  const winner = loser === 'p1' ? 'p2' : 'p1';
  state.lastBattleWinner = winner;
  state.combatLog.push({ text: `Player ${winner} won Battle ${state.battleNumber}.`, pId: winner, important: true });
  state.players.p1.ready = false;
  state.players.p2.ready = false;

  if (!state.freeplay) {
    state.matchWins[winner] += 1;
    if (state.matchWins[winner] >= GAME_RULES.MATCH_ROUNDS_TO_WIN) {
      state.matchWinner = winner;
      state.activePlayer = winner;
      state.phase = 'MATCH_COMPLETE';
      state.combatLog.push({ text: `Player ${winner} won the match ${state.matchWins.p1}-${state.matchWins.p2}.`, pId: winner, important: true });
      return true;
    }

    state.deckBuildingMode = 'INTER_BATTLE';
    state.phase = 'DECK_BUILDING';
    state.activePlayer = null;
    state.battleOrderChooser = loser;
    state.battleOrderReason = 'BATTLE_LOSER';
    state.bonusDraftPlayer = loser;
    state.bonusDraftComplete = false;
    state.battleOrderChoiceComplete = false;
    state.nextBattleFirstPlayer = null;
    state.combatLog.push({
      text: `Player ${loser} may draft one bonus card and choose who goes first in the next Battle.`,
      pId: loser,
      important: true
    });
    return true;
  }

  state.phase = 'FREEPLAY_DRAFT';
  state.activePlayer = state.matchWinner;
  state.players.p1.draftedThisTurn = false;
  state.players.p2.draftedThisTurn = false;
  state.combatLog.push({
    text: `Freeplay drafting begins. Player ${state.matchWinner} has the first turn and may finish drafting on their turn.`,
    pId: null,
    important: true
  });
  return true;
}

function advance_battle_turn(state) {
  const outgoingPlayer = state.players[state.activePlayer];
  engine.resolve_turn_end_effects(state, outgoingPlayer);
  if (GAME_RULES.HAND_DISCARD_AT_TURN_END) {
    while (outgoingPlayer.hand.length > 0) engine.discard_from_hand(outgoingPlayer, 0);
  }
  state.activePlayer = state.activePlayer === 'p1' ? 'p2' : 'p1';
  state.turnNumber += 1;
  engine.start_battle_turn(state, state.players[state.activePlayer]);
  state.combatLog.push({ text: `--- Turn ${state.turnNumber} ---`, pId: null, important: true });
}

function handle_battle_action(state, player, role, action, payload) {
  let accepted = true;
  if (action === 'ACTIVATE_MONSTER_ABILITY') {
    accepted = engine.activate_monster_ability(state, role, payload);
  }
  if (action === 'DRAW_CARD') engine.draw_cards(state, player, 1);
  if (action === 'PLACE_CARD') {
    accepted = engine.place_card_on_field(state, player, payload.cardIndex, payload.zoneIndex, payload.faceUp);
  }
  if (action === 'DISCARD_FIELD_CARD') {
    accepted = engine.discard_from_field(player, payload.zoneIndex, state);
    if (accepted) state.combatLog.push({ text: `${role} discarded a field card to the Reliquary.`, pId: role });
  }
  if (action === 'DISCARD_HAND_CARD') {
    accepted = engine.discard_from_hand(player, payload.cardIndex);
    if (accepted) state.combatLog.push({ text: `${role} discarded a card from hand to the Reliquary.`, pId: role });
  }
  if (action === 'DISCARD_GEOMANCY') {
    accepted = engine.discard_geomancy(state, role, payload.abodeSlot);
  }
  if (action === 'ACTIVATE_FIELD_CARD') {
    accepted = engine.activate_field_card(state, role, payload.zoneIndex);
  }
  if (action === 'PLAY_GEOMANCY') {
    const geomancy = player.hand[payload.cardIndex];
    const options = engine.get_battle_card_options(state, role, payload.cardIndex);
    if (options.canPlayGeomancy && options.abodeSlots.includes(payload.abodeSlot) && geomancy?.subType === 'GEOMANCY') {
      engine.play_geomancy(player, payload.cardIndex, payload.abodeSlot, state);
      state.combatLog.push({ text: `${role} played ${geomancy.name} on Abode ${payload.abodeSlot + 1}.`, pId: role });
    } else {
      accepted = false;
    }
  }
  if (action === 'PLAY_CARD') {
    const card = player.hand[payload.cardIndex];
    const options = engine.get_battle_card_options(state, role, payload.cardIndex);
    if (options.canPlay
        && ['ATTACK', 'SPELL', 'INSTANT'].includes(card?.subType)) {
      engine.discard_from_hand(player, payload.cardIndex);
      accepted = engine.begin_card_resolution(state, player, card);
      if (!accepted) {
        const reliquaryIndex = player.reliquary.lastIndexOf(card);
        if (reliquaryIndex !== -1) {
          player.reliquary.splice(reliquaryIndex, 1);
          player.hand.splice(payload.cardIndex, 0, card);
        }
      }
      if (accepted) state.combatLog.push({ text: `Player ${role} played ${card.name}.`, pId: role });
    } else {
      accepted = false;
    }
  }
  return accepted;
}

module.exports = {
  initialize_battle_board,
  begin_battle_order_roll_off,
  finish_battle,
  advance_battle_turn,
  handle_battle_action
};
