const test = require('node:test');
const assert = require('node:assert/strict');
const cardDB = require('../cards');
const GAME_RULES = require('../constants');
const random = require('../random');
const raising = require('../raising');

const clone = value => JSON.parse(JSON.stringify(value));

const makePlayer = id => ({
  id,
  flags: { extraRaisingTurns: 0 },
  inventory: [],
  stats: { vitality: 10, maxVitality: 10, power: 3, resolve: 3, speed: 1, mana: 1, faith: 1 },
  monster: null,
  xp: 30,
  gold: 20,
  draftPool: [],
  pendingWork: null
});

const withFixedWorkRolls = callback => {
  const originalRoll = random.roll_dice;
  const originalRollForPlayer = random.roll_dice_for_player;
  const originalRollWorkDice = random.roll_work_dice;
  random.roll_dice = sides => {
    assert.equal(sides, GAME_RULES.DICE_WORK_FATIGUE);
    return 4;
  };
  random.roll_dice_for_player = () => [{ raw: 1, bonus: 0, value: 1 }];
  random.roll_work_dice = () => [
    { raw: 3, bonus: 0, value: 3 },
    { raw: 4, bonus: 0, value: 4 }
  ];
  try {
    callback();
  } finally {
    random.roll_dice = originalRoll;
    random.roll_dice_for_player = originalRollForPlayer;
    random.roll_work_dice = originalRollWorkDice;
  }
};

const makeWorkState = () => ({
  phase: 'RAISING',
  combatLog: [],
  players: { p1: makePlayer('p1'), p2: makePlayer('p2') }
});

test('only one Raising main action is allowed per turn, while bonus actions remain available', () => {
  const actions = [
    { name: 'Work', run: state => raising.perform_work(state, 'p1') },
    { name: 'Rest', run: state => raising.perform_rest(state, 'p1') },
    {
      name: 'River draft',
      run: state => raising.draft_river(state, 'p1', 0)
    },
    {
      name: 'Discard draft',
      run: state => raising.draft_discard(state, 'p1', 0)
    }
  ];

  actions.forEach(firstAction => {
    actions.forEach(secondAction => {
      const state = makeWorkState();
      state.activePlayer = 'p1';
      state.river = [{ id: 'river-card', name: 'River Card' }];
      state.riverDeck = [];
      state.riverDiscard = [{ id: 'discard-card', name: 'Discard Card' }];
      state.players.p1.xp = GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD;
      withFixedWorkRolls(() => {
        assert.equal(firstAction.run(state), true, `${firstAction.name} should succeed`);
        if (firstAction.name === 'Work') {
          assert.equal(
            raising.distribute_work(state, 'p1', 0, state.players.p1.pendingWork.totalReward),
            true
          );
        }
        assert.equal(secondAction.run(state), false, `${secondAction.name} should be rejected`);
      });
    });
  });

  const bonusState = makeWorkState();
  bonusState.activePlayer = 'p1';
  bonusState.players.p1.xp = GAME_RULES.XP_COST_LEVEL_UP;
  assert.equal(raising.perform_rest(bonusState, 'p1'), true);
  assert.equal(raising.level_up_stat(bonusState, 'p1', 'power'), true);
  assert.equal(bonusState.players.p1.stats.power, 4);
});

test('Raising Tech card pools never contain more than the configured copies', () => {
  const state = {
    phase: 'DECK_BUILDING',
    river: [],
    riverDeck: [],
    riverDiscard: [],
    itemMarket: [],
    itemDeck: [],
    itemDiscard: [],
    combatLog: [],
    players: { p1: makePlayer('p1'), p2: makePlayer('p2') }
  };

  raising.start_raising_phase(state);
  const allTechCards = [
    ...state.riverDeck,
    ...state.river,
    ...state.riverDiscard,
    ...state.players.p1.draftPool,
    ...state.players.p2.draftPool
  ];
  const counts = new Map();
  allTechCards.forEach(card => counts.set(card.id, (counts.get(card.id) || 0) + 1));

  assert.equal(allTechCards.length, cardDB.techs.length * GAME_RULES.DECK_CARD_COPY_LIMIT);
  assert.equal(counts.size, cardDB.techs.length);
  counts.forEach(count => assert.equal(count, GAME_RULES.DECK_CARD_COPY_LIMIT));
});

test('season changes refresh the Market and recycle its discard when needed', () => {
  const state = {
    phase: 'RAISING',
    activePlayer: 'p2',
    currentSeason: 1,
    currentRound: 4,
    river: [],
    riverDeck: [],
    riverDiscard: [],
    itemMarket: [{ id: 'old-1' }, { id: 'old-2' }],
    itemDeck: [{ id: 'fresh-1' }, { id: 'fresh-2' }],
    itemDiscard: [{ id: 'discarded-1' }],
    combatLog: [],
    players: { p1: makePlayer('p1'), p2: makePlayer('p2') }
  };

  raising.advance_raising_turn(state);

  assert.equal(state.currentSeason, 2);
  assert.equal(state.currentRound, 1);
  assert.equal(state.itemMarket.length, 5);
  assert.equal(state.itemDeck.length, 0);
  assert.equal(state.itemDiscard.length, 0);
  assert.ok(state.itemMarket.some(item => item.id === 'fresh-1'));
  assert.ok(state.itemMarket.some(item => item.id === 'fresh-2'));
  assert.ok(state.itemMarket.some(item => item.id === 'old-1'));
  assert.ok(state.itemMarket.some(item => item.id === 'old-2'));
});

test('final Raising round does not replace drafted River cards', () => {
  const makeDraftState = (currentSeason, currentRound) => ({
    phase: 'RAISING',
    activePlayer: 'p1',
    currentSeason,
    currentRound,
    river: Array.from({ length: GAME_RULES.RAISING_RIVER_SIZE }, (_, index) => ({
      id: `river-${index}`,
      name: `River ${index}`
    })),
    riverDeck: [{ id: 'replacement', name: 'Replacement' }],
    riverDiscard: [],
    combatLog: [],
    players: { p1: makePlayer('p1'), p2: makePlayer('p2') }
  });

  const finalRoundState = makeDraftState(
    GAME_RULES.RAISING_SEASONS_COUNT,
    GAME_RULES.RAISING_ROUNDS_PER_SEASON
  );
  assert.equal(raising.draft_river(finalRoundState, 'p1', 0), true);
  assert.equal(finalRoundState.river.length, GAME_RULES.RAISING_RIVER_SIZE - 1);
  assert.equal(finalRoundState.riverDeck.length, 1);

  const normalRoundState = makeDraftState(1, 1);
  assert.equal(raising.draft_river(normalRoundState, 'p1', 0), true);
  assert.equal(normalRoundState.river.length, GAME_RULES.RAISING_RIVER_SIZE);
  assert.equal(normalRoundState.riverDeck.length, 0);
});

test('Lucky Cat and Votive Figure apply their bonus once for each Work die', () => {
  const luckyCatState = makeWorkState();
  const luckyCatPlayer = luckyCatState.players.p1;
  luckyCatPlayer.stats.vitality -= 2;
  luckyCatPlayer.inventory.push(clone(cardDB.items.find(item => item.id === 'I011')));

  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(luckyCatState, 'p1'), true);
    const reward = luckyCatPlayer.pendingWork.totalReward;
    assert.equal(raising.distribute_work(luckyCatState, 'p1', 1, reward - 1), true);
  });
  assert.equal(luckyCatPlayer.gold, 20 + 1 + 4);

  const votiveFigureState = makeWorkState();
  const votiveFigurePlayer = votiveFigureState.players.p1;
  votiveFigurePlayer.stats.vitality -= 2;
  votiveFigurePlayer.inventory.push(clone(cardDB.items.find(item => item.id === 'I010')));

  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(votiveFigureState, 'p1'), true);
    const reward = votiveFigurePlayer.pendingWork.totalReward;
    assert.equal(raising.distribute_work(votiveFigureState, 'p1', reward - 1, 1), true);
  });
  assert.equal(votiveFigurePlayer.xp, 30 + 1 + 4);
  assert.equal(votiveFigurePlayer.stats.vitality, 4);
  assert.match(
    votiveFigureState.combatLog.at(-1).text,
    /gained 6G \/ 5XP \(\+4 XP passive bonus\)/
  );
});

test('full Vitality applies the near-max Work bonus once for each of the two dice', () => {
  const fullHealthState = makeWorkState();
  const fullHealthPlayer = fullHealthState.players.p1;

  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(fullHealthState, 'p1'), true);
    assert.equal(fullHealthPlayer.pendingWork.hpBonus, 2);
    assert.equal(fullHealthPlayer.pendingWork.totalReward, 3 + 4 + 2 * 2);
    assert.equal(raising.distribute_work(fullHealthState, 'p1', 0, fullHealthPlayer.pendingWork.totalReward), true);
  });
  assert.equal(fullHealthPlayer.stats.vitality, 6);
  assert.match(fullHealthState.combatLog.at(-1).text, /\(\+4 Work reward from Well Rested\)/);

  const belowThresholdState = makeWorkState();
  const belowThresholdPlayer = belowThresholdState.players.p1;
  belowThresholdPlayer.stats.vitality -= 2;
  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(belowThresholdState, 'p1'), true);
    assert.equal(belowThresholdPlayer.pendingWork.hpBonus, 0);
    assert.equal(belowThresholdPlayer.pendingWork.totalReward, 3 + 4);
  });
});

test('Diamond Pickaxe sets Work fatigue to 1 instead of the rolled value', () => {
  const withPickaxe = makeWorkState();
  withPickaxe.players.p1.inventory.push(clone(cardDB.items.find(item => item.id === 'I008')));
  const withoutPickaxe = makeWorkState();

  withFixedWorkRolls(() => {
    assert.equal(raising.perform_work(withPickaxe, 'p1'), true);
    assert.equal(raising.perform_work(withoutPickaxe, 'p1'), true);
  });
  assert.equal(withPickaxe.players.p1.pendingWork.fatigue, 1);
  assert.equal(withoutPickaxe.players.p1.pendingWork.fatigue, 4);
});

test('Fragrance heals and grants XP per copy at a season transition', () => {
  const player = makePlayer('p1');
  player.stats.maxVitality = 20;
  player.stats.vitality = 2;
  player.inventory.push(
    clone(cardDB.items.find(item => item.id === 'I015')),
    clone(cardDB.items.find(item => item.id === 'I015')),
    clone(cardDB.items.find(item => item.id === 'I010'))
  );
  const state = {
    phase: 'RAISING',
    activePlayer: 'p2',
    currentSeason: 1,
    currentRound: 4,
    river: [],
    riverDeck: [],
    riverDiscard: [],
    itemMarket: [],
    itemDeck: [],
    itemDiscard: [],
    combatLog: [],
    players: { p1: player, p2: makePlayer('p2') }
  };

  raising.advance_raising_turn(state);

  assert.equal(state.currentSeason, 2);
  assert.equal(player.stats.vitality, 18);
  assert.equal(player.xp, 30 + 16 + 2);
});

test('monster transmutation rejects a monster already selected by either player', () => {
  const first = clone(cardDB.monsters[0]);
  const second = clone(cardDB.monsters[1]);
  const unused = clone(cardDB.monsters[2]);
  const state = {
    players: {
      p1: makePlayer('p1'),
      p2: makePlayer('p2')
    },
    combatLog: []
  };
  state.players.p1.monster = first;
  state.players.p1.stats = clone(first.stats);
  state.players.p2.monster = second;
  state.players.p2.stats = clone(second.stats);

  assert.equal(raising.transmute_monster_during_raising(state, 'p1', second.id), false);
  assert.equal(state.players.p1.xp, 30);
  assert.equal(raising.transmute_monster_during_raising(state, 'p1', unused.id), true);
  assert.equal(state.players.p1.monster.id, unused.id);
  state.players.p1.monster.alignment = 'MOON';
  assert.equal(cardDB.monsters.find(monster => monster.id === unused.id).alignment, unused.alignment);
});

test('Work distribution rejects malformed numeric payloads', () => {
  const state = makeWorkState();
  const player = state.players.p1;
  player.pendingWork = { totalReward: 5, fatigue: 1, hpBonus: 0 };

  assert.equal(raising.distribute_work(state, 'p1', '4abc', 1), false);
  assert.equal(raising.distribute_work(state, 'p1', 4, '1abc'), false);
  assert.equal(player.pendingWork.totalReward, 5);
});
