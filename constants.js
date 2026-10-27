const GAME_RULES = {
  // ==========================================
  // INVENTORY & SLOTS
  // ==========================================
  MAX_INVENTORY_ITEMS: 3,
  FIELD_ZONE_COUNT: 3,
  CENTER_ABODE_COUNT: 5,
  MIN_MONSTER_HEART_SIZE: 8,
  DECK_CARD_COPY_LIMIT: 2,

  // ==========================================
  // RAISING PHASE SETUP & LIMITS
  // ==========================================
  RAISING_INITIAL_MONSTERS_DEALT: 3,
  RAISING_INITIAL_TECHS_DEALT: 10,
  RAISING_STARTING_GOLD: 20,
  RAISING_RIVER_SIZE: 10,
  RAISING_MARKET_SIZE: 5,
  
  RAISING_SEASONS_COUNT: 4,
  RAISING_ROUNDS_PER_SEASON: 4,

  WORK_D12_NEAR_MAX_HP_THRESHOLD: 3,
  WORK_D12_NEAR_MAX_HP_BONUS: 2,
  XP_COST_LEVEL_UP: 10,
  XP_COST_DRAFT_RIVER_DISCARD: 20,
  XP_COST_TRANSMUTATION_FULL: 30,
  XP_COST_TRANSMUTATION_ALIGNMENT: 15,

  // ==========================================
  // BATTLE TURN FLOW & THRESHOLDS
  // ==========================================
  BATTLE_STARTING_DRAW_COUNT: 2,
  BATTLE_FIRST_TURN_DAMAGE_IMMUNITY: true,
  DECKOUT_RESHUFFLE_VITALITY_PENALTY: 1,
  HAND_DISCARD_AT_TURN_END: true,
  MATCH_ROUNDS_TO_WIN: 2,

  // ==========================================
  // DICE PROFILES
  // ==========================================
  DICE_ACCURACY_CHECK: 20,
  DICE_WORK_REWARDS: 12,
  DICE_WORK_FATIGUE: 4,
  DICE_REST_HEAL: 8,

  // ==========================================
  // COLORS
  // ==========================================
  COLORS: {
    // Combat Log Backgrounds
    LOG_BG_P1: '#e0f7fa',
    LOG_BG_P2: '#fce4ec',
    LOG_BG_SYS: '#fdfdfd',
    
    // UI Status
    HP_HIGH: '#16a34a', // Green for healing / buffed stats
    HP_LOW: '#dc2626',  // Red for damage / debuffed stats
    TEXT_DEFAULT: 'black',

    // Alignments
    FIRE: '#ef4444',
    WATER: '#3b82f6',
    FOREST: '#22c55e',
    MOUNTAIN: '#78716c',
    STAR: '#f59e0b',
    MOON: '#8b5cf6',
    SUN: '#eab308',
    METAL: '#64748b'
  }
};

module.exports = GAME_RULES;