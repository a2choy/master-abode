const GAME_RULES = require('./constants');

const OPTION_CONSTANT_KEYS = {
  maximum_inventory_items: 'MAX_INVENTORY_ITEMS',
  field_zone_count: 'FIELD_ZONE_COUNT',
  center_abode_count: 'CENTER_ABODE_COUNT',
  minimum_monster_heart_size: 'MIN_MONSTER_HEART_SIZE',
  deck_card_copy_limit: 'DECK_CARD_COPY_LIMIT',
  item_card_copy_limit: 'ITEM_CARD_COPY_LIMIT',
  abode_card_copy_limit: 'ABODE_CARD_COPY_LIMIT',
  raising_initial_techs_dealt: 'RAISING_INITIAL_TECHS_DEALT',
  raising_starting_gold: 'RAISING_STARTING_GOLD',
  raising_starting_experience_points: 'RAISING_STARTING_EXPERIENCE_POINTS',
  raising_river_size: 'RAISING_RIVER_SIZE',
  raising_market_size: 'RAISING_MARKET_SIZE',
  raising_seasons_count: 'RAISING_SEASONS_COUNT',
  raising_rounds_per_season: 'RAISING_ROUNDS_PER_SEASON',
  xp_cost_level_up: 'XP_COST_LEVEL_UP',
  xp_cost_draft_river_discard: 'XP_COST_DRAFT_RIVER_DISCARD',
  xp_cost_transmutation_full: 'XP_COST_TRANSMUTATION_FULL',
  xp_cost_transmutation_alignment: 'XP_COST_TRANSMUTATION_ALIGNMENT',
  battle_starting_draw_count: 'BATTLE_STARTING_DRAW_COUNT',
  round_up: 'ROUND_UP',
  hand_discard_at_turn_end: 'HAND_DISCARD_AT_TURN_END',
  match_rounds_to_win: 'MATCH_ROUNDS_TO_WIN',
  enable_battle_consumables: 'ENABLE_BATTLE_CONSUMABLES',
  deckout_reshuffle_vitality_penalty: 'DECKOUT_RESHUFFLE_VITALITY_PENALTY'
};

const BOOLEAN_OPTIONS = new Set([
  'round_up',
  'hand_discard_at_turn_end',
  'enable_battle_consumables'
]);

const NONNEGATIVE_OPTIONS = new Set([
  'maximum_inventory_items',
  'raising_starting_gold',
  'raising_starting_experience_points',
  'battle_starting_draw_count',
  'deckout_reshuffle_vitality_penalty'
]);

const INTEGER_LIMITS = {
  maximum_inventory_items: 99,
  field_zone_count: 20,
  center_abode_count: 20,
  minimum_monster_heart_size: 100,
  deck_card_copy_limit: 20,
  item_card_copy_limit: 20,
  abode_card_copy_limit: 20,
  raising_initial_techs_dealt: 200,
  raising_starting_gold: 100000,
  raising_starting_experience_points: 100000,
  raising_river_size: 100,
  raising_market_size: 100,
  raising_seasons_count: 50,
  raising_rounds_per_season: 50,
  xp_cost_level_up: 10000,
  xp_cost_draft_river_discard: 10000,
  xp_cost_transmutation_full: 10000,
  xp_cost_transmutation_alignment: 10000,
  battle_starting_draw_count: 100,
  match_rounds_to_win: 100,
  deckout_reshuffle_vitality_penalty: 1000
};

function get_default_game_options() {
  return Object.fromEntries(
    Object.entries(OPTION_CONSTANT_KEYS).map(([option_name, constant_name]) => [
      option_name,
      GAME_RULES[constant_name]
    ])
  );
}

function validate_game_options(overrides = {}) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return { success: false, message: 'Game options must be an object.' };
  }
  const unknown_keys = Object.keys(overrides).filter(
    key => !Object.hasOwn(OPTION_CONSTANT_KEYS, key)
  );
  if (unknown_keys.length > 0) {
    return {
      success: false,
      message: `Unknown game option: ${unknown_keys[0]}.`
    };
  }
  const options = { ...get_default_game_options(), ...overrides };
  for (const [option_name, value] of Object.entries(options)) {
    if (BOOLEAN_OPTIONS.has(option_name)) {
      if (typeof value !== 'boolean') {
        return {
          success: false,
          message: `${option_name} must be true or false.`
        };
      }
      continue;
    }
    const minimum = NONNEGATIVE_OPTIONS.has(option_name) ? 0 : 1;
    if (!Number.isSafeInteger(value)
        || value < minimum
        || value > INTEGER_LIMITS[option_name]) {
      return {
        success: false,
        message: `${option_name} must be a whole number from ${minimum} to ${INTEGER_LIMITS[option_name]}.`
      };
    }
  }
  if (options.minimum_monster_heart_size > options.raising_initial_techs_dealt) {
    return {
      success: false,
      message: 'Minimum Monster Heart size cannot exceed the initial Tech deal.'
    };
  }
  return { success: true, options };
}

function get_game_option_overrides(rules) {
  return Object.fromEntries(
    Object.keys(OPTION_CONSTANT_KEYS).map(option_name => [
      option_name,
      rules[option_name]
    ])
  );
}

module.exports = {
  get_default_game_options,
  validate_game_options,
  get_game_option_overrides
};
