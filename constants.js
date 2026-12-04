const GAME_RULES = {
  ...require('./shared/ui-colors.json'),
  ALIGNMENTS: ['WATER', 'FOREST', 'FIRE', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN'],
  SECRET_LEVEL: 'ceesoft',
  SECRET_LEVEL_ENABLED: true,
  SECRET_LEVEL_STARTING_RESOURCE: 99,
  DEFAULT_PLAYER_NAMES: ['Pici', 'Aster', 'Percival', 'Paris', 'Kai', 'Eureka', 'Simone','Blair'],
  // ==========================================
  // INVENTORY & SLOTS
  // ==========================================
  MAX_INVENTORY_ITEMS: 3,
  ENABLE_BATTLE_CONSUMABLES: false,
  FIELD_ZONE_COUNT: 3,
  CENTER_ABODE_COUNT: 5,
  MIN_MONSTER_HEART_SIZE: 8,
  DECK_CARD_COPY_LIMIT: 2,
  MONSTER_CARD_COPY_LIMIT: 1,
  ITEM_CARD_COPY_LIMIT: 2,
  ABODE_CARD_COPY_LIMIT: 5,

  // ==========================================
  // RAISING PHASE SETUP & LIMITS
  // ==========================================
  RAISING_INITIAL_MONSTERS_DEALT: 3,
  RAISING_INITIAL_TECHS_DEALT: 20,
  RAISING_STARTING_GOLD: 20,
  RAISING_STARTING_EXPERIENCE_POINTS: 0,
  RAISING_RIVER_SIZE: 10,
  RAISING_MARKET_SIZE: 5,
  
  RAISING_SEASONS_COUNT: 4,
  RAISING_ROUNDS_PER_SEASON: 4,
  // ==========================================
  // WORK DICE
  // ==========================================
  WORK_D12_NEAR_MAX_VITALITY_THRESHOLD: 1,
  WORK_D12_NEAR_MAX_VITALITY_BONUS: 2,
  XP_COST_LEVEL_UP: 10,
  XP_COST_DRAFT_RIVER_DISCARD: 20,
  XP_COST_TRANSMUTATION_FULL: 30,
  XP_COST_TRANSMUTATION_ALIGNMENT: 15,

  // ==========================================
  // BATTLE TURN FLOW & THRESHOLDS
  // ==========================================
  BATTLE_STARTING_DRAW_COUNT: 2,
  BATTLE_FIRST_TURN_DAMAGE_IMMUNITY: true,
  ROUND_UP: true,
  // Interrupt-speed plays require ENABLE_OPPONENT_INTERRUPT_PLAYS and a card's canInterrupt flag.
  ENABLE_OPPONENT_INTERRUPT_PLAYS: false,
  DECKOUT_RESHUFFLE_VITALITY_PENALTY: 1,
  HAND_DISCARD_AT_TURN_END: true,
  MATCH_ROUNDS_TO_WIN: 2,
  // ==========================================
  // CARD SPECIFIC LIMITS
  // ==========================================
  AUTOMOBILE_MAX_DRAW_LIMIT: 7,
  MOAI_MAX_ACTIVATIONS_PER_BATTLE: 5,
  MOAI_MIN_TURN_GAP: 2,
  DJINN_MAX_WISHES_PER_BATTLE: 3,
  SALAMANDER_LEVEL_UPS_PER_SPELL_DAMAGE: 2,
  ACCUMULATION_DRAW_HAND_TARGET: 4,
  COUNTER_RESPONSE_CARD_IDS: {
    CARD_PLAY: ['T053', 'T054', 'T010'],
    DAMAGE: ['T001', 'T012', 'T041']
  },

  // ==========================================
  // DICE PROFILES
  // ==========================================
  DICE_ACCURACY_CHECK: 20,
  DICE_BATTLE_ROLL_OFF: 20,
  DICE_RAISING_ROLL_OFF: 20,
  DICE_WORK_REWARDS: 12,
  DICE_WORK_FATIGUE: 4,
  DICE_REST_HEAL: 8,

};

module.exports = GAME_RULES;
