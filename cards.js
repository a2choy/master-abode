// Static definitions for the game's monsters, cards, and items.
const GAME_RULES = require('./constants');

const cards = {
  abodes: [...GAME_RULES.ALIGNMENTS],
  monsters: [
    {
      id: "M001",
      name: "Sleyeme",
      alignment: "WATER",
      stats: { power: 5, resolve: 5, vitality: 18, maximum_vitality: 18, mana: 1, faith: 1, speed: 0 },
      ability: "ALIGNMENT FLUIDITY: During your Turn, you may change Sleyeme's Alignment to any Alignment as often as you like."
    },
    {
      id: "M002",
      name: "Banyan",
      alignment: "FOREST",
      stats: { power: 2, resolve: 8, vitality: 16, maximum_vitality: 16, mana: 3, faith: 1, speed: 0 },
      ability: "TAOTAOMO'NA: During Battle, Banyan can be healed above its maximum Vitality."
    },
    {
      id: "M003",
      name: "Mara",
      alignment: "FIRE",
      stats: { power: 6, resolve: 6, vitality: 16, maximum_vitality: 16, mana: 0, faith: 2, speed: 0 },
      ability: "DESIRE FIELD: Mara continuously gains Speed equal to the absolute difference between the players' Faith."
    },
    {
      id: "M004",
      name: "Mahoraga",
      alignment: "MOUNTAIN",
      stats: { power: 7, resolve: 4, vitality: 16, maximum_vitality: 16, mana: 1, faith: 0, speed: 2 },
      ability: "SPELL RULER: The first Spell you play each Turn also deals 1 Spell damage to the opponent, even if that Spell is interrupted or negated."
    },
    {
      id: "M005",
      name: "Deva",
      alignment: "METAL",
      stats: { power: 0, resolve: 10, vitality: 18, maximum_vitality: 18, mana: 0, faith: 2, speed: 0 },
      ability: "WORLD SHAPER: During your Turn, pay 2 Faith to change an Abode's Alignment to any Alignment. You may do this any number of times."
    },
    {
      id: "M006",
      name: "Ayuyu",
      alignment: "WATER",
      stats: { power: 7, resolve: 6, vitality: 14, maximum_vitality: 14, mana: 0, faith: 0, speed: 3 },
      ability: "GO FISH: Whenever a new Water alignment is created, Ayuyu gains +1 to a stat of your choice. Each new alignment triggers separately.",
      triggers: [{ event: "ALIGNMENT_CREATED", alignment: "WATER", effect: "STAT_CHOICE", amount: 1 }]
    },
    {
      id: "M007",
      name: "Horangi",
      alignment: "FOREST",
      stats: { power: 7, resolve: 5, vitality: 14, maximum_vitality: 14, mana: 0, faith: 0, speed: 4 },
      ability: "HUNTING EYES: When Horangi declares an Attack, you may discard one card from either player's Field or an exposed Geomancy before the opponent responds."
    },
    {
      id: "M008",
      name: "Djinn",
      alignment: "FIRE",
      stats: { power: 4, resolve: 6, vitality: 15, maximum_vitality: 15, mana: 3, faith: 0, speed: 2 },
      ability: "WISH: Up to 3 times per Battle, before your normal turn-start draw, skip that draw to search your Heart for 2 cards into your hand or choose two +1 stat increases."
    },
    {
      id: "M009",
      name: "Garuda",
      alignment: "MOUNTAIN",
      stats: { power: 6, resolve: 7, vitality: 17, maximum_vitality: 17, mana: 0, faith: 0, speed: 0 },
      ability: "MAJESTIC WINGS: Garuda continuously gains +1 Speed for every STAR, MOON, or SUN Alignment on an Abode or either Monster."
    },
    {
      id: "M010",
      name: "Armor",
      alignment: "METAL",
      stats: { power: 6, resolve: 8, vitality: 12, maximum_vitality: 12, mana: 0, faith: 0, speed: 4 },
      ability: "ARMOR: Reduce each damage event of 2 or more dealt to Armor by 1. This does not reduce non-damage Vitality loss."
    },
    {
      id: "M011",
      name: "World Turtle",
      alignment: "WATER",
      stats: { power: 1, resolve: 11, vitality: 16, maximum_vitality: 16, mana: 1, faith: 1, speed: 0 },
      ability: "TURTLE ISLAND: World Turtle counts as three alignments of its own for both players' calculations. ALL counts as three of every alignment."
    },
    {
      id: "M012",
      name: "Sylph",
      alignment: "FOREST",
      stats: { power: 3, resolve: 3, vitality: 16, maximum_vitality: 16, mana: 3, faith: 3, speed: 2 },
      ability: "FIELD POWER BONUS: Sylph gains +1 Power and +1 Resolve for each matching Alignment among the top exposed cards in central Abode slots."
    },
    {
      id: "M013",
      name: "Salamander",
      alignment: "FIRE",
      stats: { power: 6, resolve: 9, vitality: 12, maximum_vitality: 12, mana: 2, faith: 0, speed: 1 },
      ability: "FEASTS-ON-FLAMES: Whenever Salamander takes Spell damage, it gains +1 to a stat of your choice."
    },
    {
      id: "M014",
      name: "Mo'ai",
      alignment: "MOUNTAIN",
      stats: { power: 3, resolve: 7, vitality: 18, maximum_vitality: 18, mana: 1, faith: 1, speed: 0 },
      ability: "SECRETS OF MO'AI: Once per Turn, up to 5 times per Battle and not on consecutive turns, discard one Field card or exposed Geomancy, then set one card from your Reliquary face down. May be used in an opponent's response window."
    },
    {
      id: "M015",
      name: "Mimic",
      alignment: "METAL",
      stats: { power: 4, resolve: 4, vitality: 19, maximum_vitality: 19, mana: 3, faith: 0, speed: 0 },
      ability: "MIMIC TREASURE: At Battle Start, you may search your Monster Heart for one card and set it face down."
    },
    {
      id: "M016",
      name: "Sea Creature",
      alignment: "WATER",
      stats: { power: 7, resolve: 12, vitality: 9, maximum_vitality: 9, mana: 0, faith: 0, speed: 2 },
      ability: "TIDAL RAVE: When attacking, change an exposed central Abode or Geomancy to Water before the opponent responds and before accuracy is checked. If fewer than 2 Abodes are present, Sea Creature takes 3 damage."
    },
    {
      id: "M017",
      name: "Mushroomin",
      alignment: "FOREST",
      stats: { power: 2, resolve: 9, vitality: 15, maximum_vitality: 15, mana: 4, faith: 0, speed: 0 },
      ability: "TOXIC SPORES: Whenever an Attack targets Mushroomin, choose one: discard one Field card or exposed Geomancy; make the opponent draw 1 fewer card at the start of their next Turn; or deal 1d4 damage to the opponent."
    },
    {
      id: "M018",
      name: "Wisp",
      alignment: "FIRE",
      stats: { power: 6, resolve: 4, vitality: 10, maximum_vitality: 10, mana: 2, faith: 2, speed: 6 },
      ability: "MANA AS LIFE: At Battle Start, set Mana equal to current Vitality. During Battle, changes to Mana and Vitality mirror immediately, even above maximum Vitality."
    },
    {
      id: "M019",
      name: "Laddy",
      alignment: "MOUNTAIN",
      stats: { power: 7, resolve: 7, vitality: 15, maximum_vitality: 15, mana: 1, faith: 0, speed: 0 },
      ability: "MONOLITH GUARD: When a card ability or effect would discard a card from Laddy's Field or an exposed Geomancy, you may pay 2 Vitality to prevent that discard. Does not stop voluntary discards."
    },
    {
      id: "M020",
      name: "Automobile",
      alignment: "METAL",
      stats: { power: 6, resolve: 5, vitality: 12, maximum_vitality: 12, mana: 0, faith: 0, speed: 7 },
      ability: "MANUAL: Gain 1 Mana per card drawn. When your Mana reaches 7 or more, lose all Mana and the same amount of Vitality, then end your Turn. Stop any remaining cards in that draw."
    },
    {
      id: "M021",
      name: "Celestial Maiden",
      alignment: "ALL",
      stats: { power: 0, resolve: 3, vitality: 21, maximum_vitality: 21, mana: 3, faith: 3, speed: 0 },
      ability: "INFINITE MERCY: Attack damage dealt to Celestial Maiden that would be above 0 becomes exactly 1 after reductions. At the start of every Turn, both Monsters heal 1."
    }
  ],

  items: [
    { id: "I001", name: "Green Tea", type: "Consumable", cost: 4, effect_type: "HEAL", params: { flat: 6 } },
    { id: "I002", name: "Monster Fan", type: "Consumable", cost: 8, effect_type: "CUSTOM_HANDLER", handler_name: "handle_monster_fan" },
    { id: "I003", name: "Seafood Meal", type: "Consumable", cost: 12, effect_type: "HEAL", params: { dice: "2d4", bonus_if_max: true, roll_bonus: 3 } },
    { id: "I004", name: "Gourmet Meal", type: "Consumable", cost: 30, effect_type: "EXTRA_TURN_DRAFT" },
    { id: "I005", name: "Magic Mango", type: "Consumable", cost: 20, effect_type: "LEVEL_UP" },
    { id: "I006", name: "Offering Fruit", type: "Consumable", cost: 24, effect_type: "CUSTOM_HANDLER", handler_name: "handle_offering_fruit" },
    { id: "I007", name: "Looking Glass", type: "Consumable", cost: 28, effect_type: "CUSTOM_HANDLER", handler_name: "handle_looking_glass" },
    { id: "I008", name: "Diamond Pickaxe", type: "Passive", cost: 28, effect_type: "PASSIVE_MODIFIER", params: { target: "work_fatigue", operation: "SET_RESULT", value: 1 } },
    { id: "I009", name: "Crystal Orb", type: "Passive", cost: 38, effect_type: "PASSIVE_MODIFIER", params: { target: "spell_cost", resource: "mana", value: -1 } },
    { id: "I010", name: "Votive Figure", type: "Passive", cost: 18, effect_type: "PASSIVE_MODIFIER", params: { target: "xp_gain", value: 2 } },
    { id: "I011", name: "Lucky Cat", type: "Passive", cost: 16, effect_type: "PASSIVE_MODIFIER", params: { target: "gold_gain", value: 2 } },
    { id: "I012", name: "Slingstone", type: "Passive", cost: 22, effect_type: "PASSIVE_MODIFIER", params: { target: "attack_damage", value: 1 } },
    { id: "I013", name: "Ichor", type: "Consumable", cost: 44, effect_type: "PASSIVE_TRIGGER", params: { trigger: "zero_vitality", action: "revive_half" } },
    { id: "I014", name: "Mulligan Cube", type: "Consumable", cost: 18, effect_type: "REROLL_DICE" },
    { id: "I015", name: "Fragrance", type: "Passive", cost: 24, effect_type: "PASSIVE_TRIGGER", params: { trigger: "season_start", heal: 8, xp: 8 } },
    { id: "I016", name: "Funny Flower", type: "Consumable", cost: 6, effect_type: "CUSTOM_HANDLER", handler_name: "handle_funny_flower" }
  ],

  techs: [
    {
      id: "T001", name: "Pure Field", sub_type: "COUNTER",
      effect_type: "CUSTOM_HANDLER", handler_name: "handle_pure_field",
      log_key: "T001",
    },
    {
      id: "T002", name: "Slash", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 8, crit_threshold: 14, attacker_speed_multiplier: 1 },
        on_hit: { damage: { type: "STAT", attack_stat: "power", defense_stat: "resolve" }, modifiers: [], before_damage: [], after_damage: [] },
        on_crit: { damage: null, damage_multiplier: 2, modifiers: [], before_damage: [], after_damage: [] }
      } },
      log_key: "T002",
    },
    {
      id: "T003", name: "Impact", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 5, crit_threshold: 17, attacker_speed_multiplier: 1 },
        on_hit: { damage: { type: "STAT", attack_stat: "power", defense_stat: "resolve" }, modifiers: [], before_damage: [], after_damage: [] },
        on_crit: { damage: null, modifiers: [
          { target: "attacker", stat: "power", type: "FLAT", amount: 2 },
          { target: "attacker", stat: "power", type: "DICE", dice: "1d12" }
        ], before_damage: [], after_damage: [] }
      } },
      log_key: "T003",
    },
    {
      id: "T004", name: "Jab", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 3, crit_threshold: 6, attacker_speed_multiplier: 1 },
        on_hit: { damage: { type: "STAT", attack_stat: "power", defense_stat: "resolve" }, modifiers: [
          { target: "attacker", stat: "power", type: "FLAT", amount: -3 }
        ], before_damage: [], after_damage: [] },
        on_crit: { damage: null, modifiers: [], before_damage: [], after_damage: [
          { type: "STAT_CHANGE", target: "attacker", stat: "power", amount: 2 }
        ] }
      } },
      log_key: "T004",
    },
    {
      id: "T005", name: "Besiege", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 5, crit_threshold: 7, attacker_speed_multiplier: 1 },
        on_hit: { damage: { type: "STAT", attack_stat: "power", defense_stat: "resolve" }, modifiers: [], before_damage: [], after_damage: [] },
        on_crit: { damage: null, modifiers: [], before_damage: [
          { type: "STAT_CHANGE", target: "defender", stat: "resolve", amount: -1 }
        ], after_damage: [] }
      } },
      log_key: "T005",
    },
    {
      id: "T006", name: "Overwhelm", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 10, crit_threshold: 17, attacker_speed_multiplier: 1 },
        on_hit: { damage: { type: "STAT", attack_stat: "power", defense_stat: "power" }, modifiers: [], before_damage: [], after_damage: [
          { type: "STAT_CHANGE", target: "defender", stat: "power", amount: -1 }
        ] },
        on_crit: { damage: null, modifiers: [], before_damage: [
          { type: "STAT_CHANGE", target: "defender", stat: "power", amount: -1 }
        ], after_damage: [] }
      } },
      log_key: "T006",
    },
    {
      id: "T007", name: "Stinger", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 3, crit_threshold: 20, attacker_speed_multiplier: 1 },
        on_hit: { damage: { type: "DICE", dice: "1d4" }, modifiers: [], before_damage: [], after_damage: [] },
        on_crit: { damage: { type: "DICE", dice: "2d4" }, modifiers: [], before_damage: [], after_damage: [] }
      } },
      log_key: "T007",
    },
    {
      id: "T008", name: "Blade", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 15, crit_threshold: 16, attacker_speed_multiplier: 2 },
        on_hit: { damage: { type: "STAT", attack_stat: "resolve", defense_stat: "resolve" }, modifiers: [
          { target: "attacker", stat: "resolve", type: "FLAT", amount: -2 }
        ], before_damage: [], after_damage: [] },
        on_crit: { damage: null, modifiers: [
          { target: "attacker", stat: "resolve", type: "ALIGNMENT", alignments: ["METAL"], amount: 1 }
        ], before_damage: [], after_damage: [] }
      } },
      log_key: "T008",
    },
    {
      id: "T009", name: "Drain Root", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 7, crit_threshold: 11, attacker_speed_multiplier: 1 },
        on_hit: { damage: { type: "STAT", attack_stat: "power", defense_stat: "resolve" }, modifiers: [
          { target: "attacker", stat: "power", type: "FLAT", amount: -2 },
          { target: "attacker", stat: "power", type: "ALIGNMENT", alignments: ["FOREST"], amount: 1 }
        ], before_damage: [], after_damage: [] },
        on_crit: { damage: null, modifiers: [], before_damage: [], after_damage: [
          { type: "HEAL_DAMAGE", target: "attacker", fraction: 0.5 }
        ] }
      } },
      log_key: "T009",
    },
    {
      id: "T010", name: "Bomb Trap", sub_type: "COUNTER",
      effect_type: "CUSTOM_HANDLER", handler_name: "handle_bomb_trap",
      log_key: "T010",
    },
    {
      id: "T011", name: "Bait Trap", sub_type: "COUNTER",
      effect_type: "COUNTER",
      triggers: [{ event: "DISCARDED_FROM_FIELD", condition: "ANY_POSITION", caused_by: "OPPONENT",
        effects: [{ type: "DAMAGE", target: "OPPONENT", damage_type: "SPELL", dice: "1d8" }] }],
      log_key: "T011",
    },
    {
      id: "T012", name: "Nazaar", sub_type: "COUNTER",
      effect_type: "CUSTOM_HANDLER", handler_name: "handle_nazaar",
      log_key: "T012",
    },
    {
      id: "T013", name: "Dispel", sub_type: "INSTANT", cost: null,
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "DISCARD", target: "BOARD", count: 1, exclude_source: true }
      ] },
      log_key: "T013",
    },
    {
      id: "T014", name: "Ritual", sub_type: "INSTANT", cost: null,
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "STAT_CHOICE", target: "SELF", choices: ["mana", "faith"], count: 1, amount: 1, duration: "permanent" }
      ] },
      log_key: "T014",
    },
    {
      id: "T015", name: "Mana Shell", sub_type: "INSTANT", cost: null,
      effect_type: "GAIN_RESOURCE", params: { type: "mana", scaling_alignment: "WATER", amount_per: 1 },
      log_key: "T015",
    },
    {
      id: "T016", name: "Rite of Forest", sub_type: "INSTANT", cost: null,
      effect_type: "MODIFY_STAT", params: { stat: "speed", scaling_alignment: "FOREST", amount_per: 1, duration: "permanent" },
      log_key: "T016",
    },
    {
      id: "T017", name: "Burning Fight", sub_type: "INSTANT", cost: null,
      effect_type: "MODIFY_STAT", params: { stat: "power", scaling_alignment: "FIRE", amount_per: 1, duration: "permanent" },
      log_key: "T017",
    },
    {
      id: "T018", name: "Fresh Air", sub_type: "INSTANT", cost: null,
      effect_type: "MODIFY_STAT", params: { stat: "resolve", scaling_alignment: "MOUNTAIN", amount_per: 1, duration: "permanent" },
      log_key: "T018",
    },
    {
      id: "T019", name: "Wind Chimes", sub_type: "INSTANT", cost: null,
      effect_type: "GAIN_RESOURCE", params: { type: "faith", scaling_alignment: "METAL", amount_per: 1 },
      log_key: "T019",
    },
    {
      id: "T020", name: "Gilt-Bronze Burner", sub_type: "TREASURE", cost: null,
      effect_type: "TURN_START_RESOURCE_CHOICE", params: { choices: ["mana", "faith"], amount: 1 },
      log_key: "T020",
    },
    {
      id: "T021", name: "Alchemical Transmutation", sub_type: "SPELL", cost: { mana: 1 },
      effect_type: "CARD_EFFECTS", params: { effects: [{
        type: "CHOOSE", minimum: 1, maximum: 2, resolution_order: "OPTIONS",
        options: [
          { id: "TERRAFORM", label: "Terraform an Abode", actions: ["terraform"] },
          { id: "MONSTER", label: "Change Monster Alignment", actions: ["monster"] }
        ],
        actions: {
          terraform: { type: "TERRAFORM", target: "UNCOVERED_ABODE", alignment: "CHOOSE" },
          monster: { type: "CHANGE_ALIGNMENT", target: "SELF", alignment: "CHOOSE" }
        }
      }] },
      log_key: "T021",
    },
    {
      id: "T022", name: "Moon Gaze", sub_type: "INSTANT", cost: null,
      effect_type: "GAIN_RESOURCE", params: { type: "mana", dice: "1d4", condition_alignment: "MOON" },
      log_key: "T022",
    },
    {
      id: "T023", name: "Photosynthesis", sub_type: "INSTANT", cost: null,
      effect_type: "HEAL", params: { dice: "1d4", condition_alignment: "SUN" },
      log_key: "T023",
    },
    {
      id: "T024", name: "Wish on Star", sub_type: "INSTANT", cost: null,
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "SHUFFLE_ALIGNMENT", alignment: "STAR", count: 1 },
        { type: "SEARCH_HEART", count: 1, destination: "HAND" }
      ] },
      log_key: "T024",
    },
    {
      id: "T025", name: "Raise Power Level", sub_type: "INSTANT", cost: null,
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "STAT_CHOICE", target: "SELF", choices: ["power", "resolve"], count: 1, amount: 1, duration: "permanent" }
      ] },
      log_key: "T025",
    },
    {
      id: "T026", name: "Mana Needles", sub_type: "SPELL", cost: { mana: 1 },
      effect_type: "DEAL_SPELL_DAMAGE", params: { dice: "1d4" },
      log_key: "T026",
    },
    {
      id: "T027", name: "Mana Bolt", sub_type: "SPELL", cost: { mana: 3 },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "DISCARD", target: "BOARD", count: 1, exclude_source: true },
        { type: "DAMAGE", target: "OPPONENT", damage_type: "SPELL", dice: "1d6" }
      ] },
      log_key: "T027",
    },
    {
      id: "T028", name: "Psychic Damage", sub_type: "SPELL", cost: { mana: 2 },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "DRAW_MODIFIER", target: "OPPONENT", operation: "ADD", value: -1, remaining_uses: 1 },
        { type: "DAMAGE", target: "OPPONENT", damage_type: "VITALITY_LOSS", amount: 2 }
      ] },
      log_key: "T028",
    },
    {
      id: "T029", name: "Ocular Beam", sub_type: "SPELL", cost: { mana: 3 },
      effect_type: "DEAL_SPELL_DAMAGE", params: { scaling: "stat_gap", stat: "mana" },
      log_key: "T029",
    },
    {
      id: "T030", name: "Breath Weapon", sub_type: "SPELL", cost: { faith: 2 },
      effect_type: "DEAL_SPELL_DAMAGE", params: { scaling: "unique_alignments" },
      log_key: "T030",
    },
    {
      id: "T031", name: "Space Shooter", sub_type: "SPELL", cost: { mana: 2 },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "SHUFFLE_MATCHING", alignments: ["STAR", "MOON", "SUN"], store: "shuffled_count", done_label: "Finish" },
        { type: "DAMAGE", target: "OPPONENT", damage_type: "SPELL",
          amount: { source: "shuffled_count", divisor: 1, rounding: "RULE" } }
      ] },
      log_key: "T031",
    },
    {
      id: "T032", name: "Mana Burn", sub_type: "SPELL",
      cost: { type: "VARIABLE", resource: "mana", minimum: 1, store: "mana_paid" },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "STAT_REDUCTION_CHOICE", target: "OPPONENT", choices: ["faith", "mana", "power", "resolve", "speed"],
          amount: { source: "mana_paid", offset: 2 } }
      ] },
      log_key: "T032",
    },
    {
      id: "T033", name: "Latte Stones", sub_type: "TREASURE", cost: null,
      effect_type: "TURN_START_DRAW_BASELINE", params: { target_draw_count: 3 },
      log_key: "T033",
    },
    {
      id: "T034", name: "Crystal Terrarium", sub_type: "TREASURE", cost: null,
      effect_type: "TREASURE_ALIGNMENT_CHOICE",
      log_key: "T034",
    },
    {
      id: "T035", name: "Geoglyph", sub_type: "TREASURE", cost: null,
      effect_type: "TREASURE",
      triggers: [{ event: "DISCARDED_FROM_FIELD", condition: "FACE_UP", caused_by: "ANY", effects: [{
        type: "CHOOSE", minimum: 1, maximum: 1, resolution_order: "SELECTION",
        options: [
          { id: "increase", label: "Increase your next Spell damage", actions: ["increase"] },
          { id: "decrease", label: "Decrease opponent's next Spell damage", actions: ["decrease"] }
        ],
        actions: {
          increase: { type: "ADD_BONUS", target: "SELF", bonus: "spell_damage", amount: 2, remaining_uses: 1 },
          decrease: { type: "ADD_BONUS", target: "OPPONENT", bonus: "spell_damage", amount: -2, remaining_uses: 1 }
        }
      }] }],
      log_key: "T035",
    },
    {
      id: "T038", name: "Goddess Slate", sub_type: "TREASURE", cost: null,
      effect_type: "PASSIVE_STAT_SCALING",
      params: { stats: ["power", "resolve"], source_stat: "faith", amount_per: 1 },
      log_key: "T038",
    },
    {
      id: "T040", name: "Labyrinth Illusion", sub_type: "TREASURE", cost: null,
      effect_type: "DAMAGE_TO_MANA",
      log_key: "T040",
    },
    {
      id: "T043", name: "Hyper-Speed", sub_type: "TREASURE", cost: null,
      effect_type: "D20_DAMAGE_PREVENTION",
      log_key: "T043",
    },
    {
      id: "T050", name: "Syncretism", sub_type: "TREASURE", cost: null,
      effect_type: "ALTERNATE_RESOURCE_PAYMENT",
      params: { mana_may_use_faith: true, faith_may_use_mana: true },
      log_key: "T050",
    },
    {
      id: "T036", name: "Spiral Storm", sub_type: "GEOMANCY", cost: null,
      effect_type: "GEOMANCY", params: { end_turn_damage_scaling: "face_up_treasures" },
      log_key: "T036",
    },
    {
      id: "T037", name: "Sanctuary", sub_type: "GEOMANCY", cost: null,
      effect_type: "GEOMANCY", params: { exposed_global_stat_buff: { stat: "resolve", amount: 3 } },
      log_key: "T037",
    },
    {
      id: "T039", name: "Brick Breaker", sub_type: "SPELL", cost: { mana: 1 },
      effect_type: "CARD_EFFECTS", params: { effects: [{
        type: "CHOOSE", minimum: 2, maximum: 2, resolution_order: "SELECTION",
        options: [
          { id: "discard", label: "discard", actions: ["discard"] },
          { id: "draw", label: "draw", actions: ["draw"] },
          { id: "damage", label: "damage", actions: ["damage"] }
        ],
        actions: {
          discard: { type: "DISCARD", target: "BOARD", count: 1, exclude_source: true },
          draw: { type: "DRAW", target: "SELF", count: 1 },
          damage: { type: "DAMAGE", target: "OPPONENT", damage_type: "SPELL", amount: 2 }
        }
      }] },
      log_key: "T039",
    },
    {
      id: "T041", name: "Adrenaline", sub_type: "COUNTER",
      effect_type: "CUSTOM_HANDLER", handler_name: "handle_adrenaline",
      log_key: "T041",
    },
    {
      id: "T042", name: "Super Combination", sub_type: "SPELL", cost: { mana: 2 },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "STAT_BONUS", target: "SELF", stats: ["power", "speed"], amount: 3, duration: "TURN", scope: "ATTACK" }
      ] },
      log_key: "T042",
    },
    {
      id: "T044", name: "Necromancy", sub_type: "SPELL",
      cost: { mana: 10, minimum: 4, discount_scaling: "reliquary_size", discount_per: 1 },
      effect_type: "DEAL_SPELL_DAMAGE", params: { scaling: "reliquary_size" },
      log_key: "T044",
    },
    {
      id: "T045", name: "Extinguish Life", sub_type: "SPELL", cost: { mana: 2 },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "PAY_AMOUNT", resource: "vitality", minimum: 0, reserve: 1, store: "paid_vitality" },
        { type: "DAMAGE", target: "OPPONENT", damage_type: "SPELL",
          amount: { source: "paid_vitality", divisor: 2, rounding: "RULE" } }
      ] },
      log_key: "T045",
    },
    {
      id: "T046", name: "Fire Ball", sub_type: "SPELL", cost: { mana: 1 },
      effect_type: "DEAL_SPELL_DAMAGE", params: { scaling: "alignment_count", alignment: "FIRE" },
      log_key: "T046",
    },
    {
      id: "T047", name: "Thunder Storm", sub_type: "SPELL", cost: { faith: 4 },
      effect_type: "CARD_EFFECTS", params: { effects: [{
        type: "ROLL_DAMAGE", alignments: ["WATER", "MOUNTAIN", "METAL"], sides: 4,
        success_values: [3, 4], damage: { type: "DAMAGE", target: "OPPONENT", damage_type: "SPELL", amount: 2 }
      }] },
      log_key: "T047",
    },
    {
      id: "T048", name: "Wind Storm", sub_type: "SPELL", cost: { faith: 3 },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "DISCARD_ALL", target: "BOARD", exclude_source: true, store: "discarded_count" },
        { type: "DAMAGE", target: "OPPONENT", damage_type: "SPELL",
          amount: { source: "discarded_count", divisor: 1, rounding: "RULE" } }
      ] },
      log_key: "T048",
    },
    {
      id: "T049", name: "Raptor Dive", sub_type: "ATTACK",
      effect_type: "ATTACK", params: { attack: {
        accuracy: { hit_threshold: 7, crit_threshold: 18, attacker_speed_multiplier: 1 },
        on_hit: { damage: { type: "STAT", attack_stat: "power", defense_stat: "resolve" }, modifiers: [], before_damage: [], after_damage: [] },
        on_crit: { damage: null, modifiers: [
          { target: "attacker", stat: "power", type: "STAT", source_stat: "speed" }
        ], before_damage: [], after_damage: [
          { type: "VITALITY_LOSS", target: "attacker", amount: 1 }
        ] }
      } },
      log_key: "T049",
    },
    {
      id: "T051", name: "Typhoon", sub_type: "SPELL", cost: { faith: 1 },
      effect_type: "CARD_EFFECTS", params: { effects: [{
        type: "ACTION_CHOICE", minimum: 1, done_label: "Finish without discarding",
        options: [
          { id: "SHUFFLE", label: "Shuffle", maximum: 2, target_in_choice: true, finish_after: false,
            effect: { type: "SHUFFLE_ABODE", target: "UNCOVERED_ABODE" } },
          { id: "DISCARD", label: "Discard a card", maximum: 1, target_in_choice: false, finish_after: true,
            effect: { type: "DISCARD", target: "BOARD", count: 1, exclude_source: true } }
        ]
      }] },
      log_key: "T051",
    },
    {
      id: "T052", name: "Venus's Light", sub_type: "SPELL", cost: { faith: 3 },
      effect_type: "CARD_EFFECTS", params: {
        requires: { type: "NO_DAMAGE_TAKEN", target: "OPPONENT" },
        effects: [
          { type: "DAMAGE", target: "OPPONENT", damage_type: "SPELL", amount: 5 },
          { type: "MILL_HEART", target: "ALL", count: 1 },
          { type: "BLOCK_DAMAGE", target: "OPPONENT", duration: "TURN" }
        ]
      },
      log_key: "T052",
    },
    {
      id: "T053", name: "Counter Attack", sub_type: "COUNTER",
      effect_type: "CUSTOM_HANDLER", handler_name: "handle_counter_attack",
      log_key: "T053",
    },
    {
      id: "T054", name: "Abjuration Field", sub_type: "COUNTER",
      effect_type: "CUSTOM_HANDLER", handler_name: "handle_abjuration_field",
      log_key: "T054",
    },
    {
      id: "T055", name: "Accumulation", sub_type: "SPELL", cost: { mana: 4 },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "DRAW_MODIFIER", target: "SELF", operation: "SET_BASELINE", value: 4, remaining_uses: 1 }
      ] },
      log_key: "T055",
    },
    {
      id: "T056", name: "Offerings", sub_type: "SPELL",
      cost: { type: "RESOURCE_CHOICE", minimum: 1, store: "costs_paid", choices: [
        { resource: "mana", amount: 1, reserve: 0 },
        { resource: "faith", amount: 1, reserve: 0 },
        { resource: "vitality", amount: 1, reserve: 1 }
      ] },
      effect_type: "CARD_EFFECTS", params: { effects: [
        { type: "DRAW", target: "SELF", count: { source: "costs_paid" } }
      ] },
      log_key: "T056",
    },
    {
      id: "T057", name: "Geomancy of Water", sub_type: "GEOMANCY", cost: null,
      effect_type: "CHANGE_MONSTER_ALIGNMENT", params: { alignment: "WATER" },
      log_key: "T057",
    },
    {
      id: "T058", name: "Geomancy of Forest", sub_type: "GEOMANCY", cost: null,
      effect_type: "CHANGE_MONSTER_ALIGNMENT", params: { alignment: "FOREST" },
      log_key: "T058",
    },
    {
      id: "T059", name: "Geomancy of Fire", sub_type: "GEOMANCY", cost: null,
      effect_type: "CHANGE_MONSTER_ALIGNMENT", params: { alignment: "FIRE" },
      log_key: "T059",
    },
    {
      id: "T060", name: "Geomancy of Mountain", sub_type: "GEOMANCY", cost: null,
      effect_type: "CHANGE_MONSTER_ALIGNMENT", params: { alignment: "MOUNTAIN" },
      log_key: "T060",
    },
    {
      id: "T061", name: "Geomancy of Metal", sub_type: "GEOMANCY", cost: null,
      effect_type: "CHANGE_MONSTER_ALIGNMENT", params: { alignment: "METAL" },
      log_key: "T061",
    },
    {
      id: "T062", name: "Geomancy of Star", sub_type: "GEOMANCY", cost: null,
      effect_type: "CHANGE_MONSTER_ALIGNMENT", params: { alignment: "STAR" },
      log_key: "T062",
    },
    {
      id: "T063", name: "Geomancy of Moon", sub_type: "GEOMANCY", cost: null,
      effect_type: "CHANGE_MONSTER_ALIGNMENT", params: { alignment: "MOON" },
      log_key: "T063",
    },
    {
      id: "T064", name: "Geomancy of Sun", sub_type: "GEOMANCY", cost: null,
      effect_type: "CHANGE_MONSTER_ALIGNMENT", params: { alignment: "SUN" },
      log_key: "T064",
    }
  ]
};

const imagePath = (category, prefix, id) => (
  `/images/${category}/${prefix}-${String(Number(id.slice(1))).padStart(2, "0")}.png`
);

cards.abode_images = Object.fromEntries(cards.abodes.map((alignment, index) => [
  alignment,
  `/images/abodes/Abodes-${index + 1}.png`
]));

cards.items.forEach(item => {
  item.image = imagePath("items", "Items", item.id);
});

cards.monsters.forEach(monster => {
  monster.image = imagePath("monsters", "Monsters", monster.id);
});

cards.techs.forEach(tech => {
  tech.image = imagePath("techs", "Techs", tech.id);
});

module.exports = cards;
