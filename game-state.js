const GAME_RULES = require('./constants');
const card_database = require('./cards');
const { create_card_deck, shuffle_array } = require('./decks');

const GAME_PHASES = Object.freeze({
  WAITING_FOR_PLAYERS: 'WAITING_FOR_PLAYERS',
  MONSTER_SELECTION: 'MONSTER_SELECTION',
  RAISING: 'RAISING',
  DECK_BUILDING: 'DECK_BUILDING',
  BATTLE_ORDER_SELECTION: 'BATTLE_ORDER_SELECTION',
  BATTLE: 'BATTLE',
  BATTLE_RESULTS: 'BATTLE_RESULTS',
  MATCH_COMPLETE: 'MATCH_COMPLETE'
});

function create_player_state(player_id) {
  return {
    player_id,
    name: player_id === 'p1'
      ? GAME_RULES.DEFAULT_PLAYER_NAMES[0]
      : GAME_RULES.DEFAULT_PLAYER_NAMES[1],
    is_ready: false,
    selected_monster: null,
    battle_base_alignment: null,
    offered_monster_cards: [],
    stats: {
      raising: {
        power: 0,
        resolve: 0,
        speed: 0,
        mana: 0,
        faith: 0,
        maximum_vitality: 0
      },
      current: {
        power: 0,
        resolve: 0,
        speed: 0,
        mana: 0,
        faith: 0,
        vitality: 0,
        maximum_vitality: 0
      },
      battle_base: {
        power: 0,
        resolve: 0,
        speed: 0,
        mana: 0,
        faith: 0,
        vitality: 0,
        maximum_vitality: 0
      },
      dynamic_bonus: {
        power: 0,
        resolve: 0,
        speed: 0,
        mana: 0,
        faith: 0,
        vitality: 0,
        maximum_vitality: 0
      }
    },
    pending_work_reward: null,
    gold_amount: GAME_RULES.RAISING_STARTING_GOLD,
    experience_points: GAME_RULES.RAISING_STARTING_EXPERIENCE_POINTS,
    deck_building_card_order: [],
    selected_heart_ids: [],
    monster_heart_cards: [],
    sideboard_cards: [],
    draft_pool_cards: [],
    hand_cards: [],
    inventory_items: [],
    reliquary_cards: [],
    field_card_slots: Array(GAME_RULES.FIELD_ZONE_COUNT).fill(null),
    remaining_main_raising_actions: 1,
    mulligan_available: false,
    bonuses: { //{id: string (which card caused this bonus), amount: number, remaining_uses: number | null, type: gain, cost}
      roll: [],
      heal: [],
      attack_damage: [],
      spell_damage: [],
      mana: [],
      faith: [],
      gold: [],
      exp: [],
      stats: {
        power: [],
        resolve: [],
        speed: [],
        mana: [],
        faith: [],
        vitality: [],
        maximum_vitality: []
      }
    },
    treasures: [],
    draw_modifiers: [],
    action_bonuses: [],
    temporary_stat_modifiers: [],
    inter_battle_level_up_completed: false,
    ability_counters: {},
    flags: {
      spell_play_blocked_turn: null,
      damage_taken_turn: null,
      damage_blocked_turn: null,
      automobile_overload_turn: null
    }
  };
}

function create_monster_deck() {
  const monster_deck = create_card_deck(
    card_database.monsters,
    GAME_RULES.MONSTER_CARD_COPY_LIMIT
  );

  return shuffle_array(monster_deck);
}

function create_game() {
  return {
    current_phase: GAME_PHASES.MONSTER_SELECTION,
    active_player_id: null,
    rules: {
      alignments: [...GAME_RULES.ALIGNMENTS],
      minimum_monster_heart_size: GAME_RULES.MIN_MONSTER_HEART_SIZE,
      maximum_inventory_items: GAME_RULES.MAX_INVENTORY_ITEMS,
      enable_battle_consumables: GAME_RULES.ENABLE_BATTLE_CONSUMABLES,
      xp_cost_level_up: GAME_RULES.XP_COST_LEVEL_UP,
      xp_cost_draft_river_discard: GAME_RULES.XP_COST_DRAFT_RIVER_DISCARD,
      xp_cost_transmutation_full: GAME_RULES.XP_COST_TRANSMUTATION_FULL,
      xp_cost_transmutation_alignment: GAME_RULES.XP_COST_TRANSMUTATION_ALIGNMENT,
      moai_max_activations_per_battle: GAME_RULES.MOAI_MAX_ACTIVATIONS_PER_BATTLE,
      moai_min_turn_gap: GAME_RULES.MOAI_MIN_TURN_GAP
    },
    players: {
      p1: create_player_state('p1'),
      p2: create_player_state('p2')
    },
    monster_card_database: card_database.monsters,
    monster_selection_deck: create_monster_deck(),
    monster_selection_discard_pile: [],
    match_wins_by_player_id: { p1: 0, p2: 0 },
    match_winner_player_id: null,
    battle_number: 0,
    freeplay_enabled: false,
    current_season_number: 0,
    current_raising_round_number: 0,
    river_deck: [],
    river_cards: [],
    river_discard_pile: [],
    item_deck: [],
    item_market_cards: [],
    item_discard_pile: [],
    raising_roll_off_winner_id: null,
    current_battle_turn_number: 0,
    battle_water_alignment_count: null,
    pending_ayuyu_player_ids: [],
    pending_mimic_player_ids: [],
    abode_deck: [],
    abode_discard_pile: [],
    center_abode_slots: Array(GAME_RULES.CENTER_ABODE_COUNT).fill(null),
    battle_order_reason: null,
    battle_order_rolls: [],
    next_battle_first_player_id: null,
    deck_building_mode: null,
    bonus_draft_player_id: null,
    bonus_draft_completed: false,
    last_battle_winner_player_id: null,
    last_battle_loser_player_id: null,
    battle_order_chooser_player_id: null,
    battle_order_choice_completed: false,
    pending_interaction: null,
    pending_interaction_stack: [],
    force_end_turn: false,
    initial_state_raising: null,
    combat_log: [],
  };
}

function deal_monster_selection_options(game) {
  game.players.p1.offered_monster_cards = game.monster_selection_deck.splice(0, 3);
  game.players.p2.offered_monster_cards = game.monster_selection_deck.splice(0, 3);
}

function validate_game_shape(game) {
  return Boolean(
    game
      && Object.values(GAME_PHASES).includes(game.current_phase)
      && game.players?.p1
      && game.players?.p2
      && Array.isArray(game.monster_selection_deck)
      && Array.isArray(game.monster_selection_discard_pile)
  );
}

module.exports = {
  GAME_PHASES,
  create_game,
  create_player_state,
  create_monster_deck,
  deal_monster_selection_options,
  validate_game_shape
};
