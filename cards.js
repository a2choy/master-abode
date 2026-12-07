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
      ability: "Alignment Fluidity: Sleyeme can change its Alignment freely during its Turns."
    },
    {
      id: "M002",
      name: "Banyan",
      alignment: "FOREST",
      stats: { power: 2, resolve: 8, vitality: 16, maximum_vitality: 16, mana: 3, faith: 1, speed: 0 },
      ability: "Taotaomo'na: Banyan can Heal past its maximum Vitality."
    },
    {
      id: "M003",
      name: "Mara",
      alignment: "FIRE",
      stats: { power: 6, resolve: 6, vitality: 16, maximum_vitality: 16, mana: 0, faith: 2, speed: 0 },
      ability: "Desire Field: Mara gains Speed equal to the gap in Faith between it and its opponent."
    },
    {
      id: "M004",
      name: "Mahoraga",
      alignment: "MOUNTAIN",
      stats: { power: 7, resolve: 4, vitality: 16, maximum_vitality: 16, mana: 1, faith: 0, speed: 2 },
      ability: "Spell Ruler: Mahoraga inflicts 1 Spell Damage the first time it casts a Spell each Turn."
    },
    {
      id: "M005",
      name: "Deva",
      alignment: "METAL",
      stats: { power: 0, resolve: 10, vitality: 18, maximum_vitality: 18, mana: 0, faith: 2, speed: 0 },
      ability: "World Shaper: Deva can pay 2 Faith to Terraform an Abode."
    },
    {
      id: "M006",
      name: "Ayuyu",
      alignment: "WATER",
      stats: { power: 7, resolve: 6, vitality: 14, maximum_vitality: 14, mana: 0, faith: 0, speed: 3 },
      ability: "Go Fish: Once per Turn, whenever an instance of Water is created, Ayuyu gains +2 to stats.",
      triggers: [{ event: "ALIGNMENT_CREATED", alignment: "WATER", effect: "STAT_CHOICE", amount: 1 }]
    },
    {
      id: "M007",
      name: "Horangi",
      alignment: "FOREST",
      stats: { power: 7, resolve: 5, vitality: 14, maximum_vitality: 14, mana: 0, faith: 0, speed: 4 },
      ability: "Hunting Eyes: When Horangi declares an Attack, you may Discard 1 from the Field."
    },
    {
      id: "M008",
      name: "Djinn",
      alignment: "FIRE",
      stats: { power: 4, resolve: 6, vitality: 15, maximum_vitality: 15, mana: 3, faith: 0, speed: 2 },
      ability: "Wish: Three times per Battle, but not on its first Turn and not if it did this last Turn; Djinn can skip its Draw to instead Search 2, or gain two Level Ups."
    },
    {
      id: "M009",
      name: "Garuda",
      alignment: "MOUNTAIN",
      stats: { power: 6, resolve: 7, vitality: 17, maximum_vitality: 17, mana: 0, faith: 0, speed: 0 },
      ability: "Air Speed: Garuda gains Speed equal to the combined presence of Star, Moon and Sun."
    },
    {
      id: "M010",
      name: "Armor",
      alignment: "METAL",
      stats: { power: 6, resolve: 8, vitality: 12, maximum_vitality: 12, mana: 0, faith: 0, speed: 4 },
      ability: "Armor: Whenever Armor would take 2 or more Damage from any source, it takes 1 less."
    },
    {
      id: "M011",
      name: "World Turtle",
      alignment: "WATER",
      stats: { power: 1, resolve: 11, vitality: 16, maximum_vitality: 16, mana: 1, faith: 1, speed: 0 },
      ability: "Turtle Island: World Turtle counts as three presences of its Alignment, instead of just one."
    },
    {
      id: "M012",
      name: "Sylph",
      alignment: "FOREST",
      stats: { power: 3, resolve: 3, vitality: 16, maximum_vitality: 16, mana: 3, faith: 3, speed: 2 },
      ability: "Sylph's Breath: Sylph gains +1 Power and Resolve for each Abode or Geomancy matching its Alignment."
    },
    {
      id: "M013",
      name: "Salamander",
      alignment: "FIRE",
      stats: { power: 6, resolve: 9, vitality: 12, maximum_vitality: 12, mana: 2, faith: 0, speed: 1 },
      ability: "Feasts-on-Flames: Whenever Salamander takes Spell Damage, it gains two Level Ups."
    },
    {
      id: "M014",
      name: "Mo'ai",
      alignment: "MOUNTAIN",
      stats: { power: 3, resolve: 7, vitality: 18, maximum_vitality: 18, mana: 1, faith: 1, speed: 0 },
      ability: "Secrets of Mo'ai: Once per Turn, up to five times a Battle, and not if it did this last Turn; Mo'ai can Discard 1 from its Field and Set 1 from its Reliquary."
    },
    {
      id: "M015",
      name: "Mimic",
      alignment: "METAL",
      stats: { power: 4, resolve: 4, vitality: 19, maximum_vitality: 19, mana: 3, faith: 0, speed: 0 },
      ability: "Mimic Treasure: At Battle Start, Mimic may Set from its Monster Heart."
    },
    {
      id: "M016",
      name: "Sea Creature",
      alignment: "WATER",
      stats: { power: 7, resolve: 12, vitality: 9, maximum_vitality: 9, mana: 0, faith: 0, speed: 2 },
      ability: "Tidal Rave: When Sea Creature Attacks, Terraform an Abode to Water."
    },
    {
      id: "M017",
      name: "Mushroomin",
      alignment: "FOREST",
      stats: { power: 2, resolve: 9, vitality: 15, maximum_vitality: 15, mana: 4, faith: 0, speed: 0 },
      ability: "Toxic Spores: The first time each Turn that Mushroomin takes Damage, roll 1d4: d1 - Opponent loses 2 health; d2 - Discard 1 from the opponent's Field, if able; d3 - Terraform an Abode; d4 - Opponent draws 1 less next Turn."
    },
    {
      id: "M018",
      name: "Wisp",
      alignment: "FIRE",
      stats: { power: 6, resolve: 4, vitality: 10, maximum_vitality: 10, mana: 2, faith: 2, speed: 6 },
      ability: "Ghostly Light: At Battle Start, Wisp's Mana becomes equal to its Vitality. During Battle, any change in either Stat is immediately reflected in the other."
    },
    {
      id: "M019",
      name: "Laddy",
      alignment: "MOUNTAIN",
      stats: { power: 7, resolve: 7, vitality: 15, maximum_vitality: 15, mana: 1, faith: 0, speed: 0 },
      ability: "Monolith Guard: Once per Turn, Laddy can lose 2 health to cancel an effect that would Discard something from the Field."
    },
    {
      id: "M020",
      name: "Automobile",
      alignment: "METAL",
      stats: { power: 6, resolve: 5, vitality: 12, maximum_vitality: 12, mana: 0, faith: 0, speed: 7 },
      ability: "Manual Transmission: Automobile gains +1 Mana for each individual card it draws. If Automobile has 5 or more Mana at any point, it immediately loses all Mana and an equal amount of health, and skips its next Turn."
    },
    {
      id: "M021",
      name: "Celestial Maiden",
      alignment: "ALL",
      stats: { power: 0, resolve: 3, vitality: 21, maximum_vitality: 21, mana: 3, faith: 3, speed: 0 },
      ability: "Infinite Mercy: All Attack Damage is reduced by 1. All Monsters heal 1 at the start of their Turns. Celestial Alignment counts as +1 of every Alignment."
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
        type: "ACTION_CHOICE", minimum: 1, done_label: "Finish Typhoon",
        options: [
          { id: "SHUFFLE", label: "Shuffle", maximum: 2, target_in_choice: true, finish_after: false,
            effect: { type: "SHUFFLE_ABODE", target: "UNCOVERED_ABODE" } },
          { id: "DISCARD", label: "Discard a card", maximum: 1, target_in_choice: false, finish_after: false,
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

const tech_descriptions = {
  T001: "If a Monster would take Damage; that Damage becomes 0.",
  T002: "Attack 8/14. Hit: Basic. Crit: 2x Damage.",
  T003: "Attack 5/17. Hit: Basic. Crit: Gain +2+1d12 Power during calculation only.",
  T004: "Attack 3/6. Hit: Lose 3 Power during calculation only. Crit: Gain +2 Power after calculation, permanently.",
  T005: "Attack 5/7. Hit: Basic. Crit: Opponent loses 1 Resolve before calculation, permanently.",
  T006: "Attack 10/17. Hit: Opponent defends with their Power, not Resolve. Opponent loses 1 Power after calculation, permanently. Crit: Opponent also loses 1 Power before calculation, permanently.",
  T007: "Attack 3/20. Hit: Skip calculation. Inflict 1d4 Attack Damage. Crit: Inflict 2d4 Attack Damage instead.",
  T008: "Attack 15/16. Hit: Attack using your Resolve, not Power. Lose 2 Resolve during calculation only. Double Speed during Accuracy only. Crit: +1 Resolve for every Metal on the Field during calculation only.",
  T009: "Attack 7/11. Hit: Lose 2 Power, but add +1 Power for every Forest on the Field, during calculation only. Crit: Heal equal to 1/2 Damage inflicted, rounded up.",
  T010: "When a Monster declares an Attack; roll 1d20 and subtract its Resolve. If the result is greater than 0, that Monster takes Spell Damage equal to the result and misses its Attack.",
  T011: "If your opponent does something that discards this; they take 1d8 Spell Damage.",
  T012: "If you would take Spell Damage; your opponent takes it instead.",
  T013: "Instant: Discard 1.",
  T014: "Instant: +1 Mana or Faith.",
  T015: "Instant: +1 Mana for every Water on the Field.",
  T016: "Instant: +1 Speed for every Forest on the Field.",
  T017: "Instant: +1 Power for every Fire on the Field.",
  T018: "Instant: +1 Resolve for every Mountain on the Field.",
  T019: "Instant: +1 Faith for every Metal on the Field.",
  T020: "Treasure: +1 Mana or Faith at the start of your Turns.",
  T021: "Spell, 1 Mana: Terraform an Abode and/or change your Monster's Alignment.",
  T022: "Instant: +1d4 Mana if Moon is out.",
  T023: "Instant: Heal 1d4 if Sun is out.",
  T024: "Instant: Shuffle a Star Abode or Geomancy, then Search 1.",
  T025: "Instant: +1 Power or Resolve.",
  T026: "Spell, 1 Mana: Inflict 1d4 Spell Damage.",
  T027: "Spell, 3 Mana: Discard 1, then if you did, inflict 1d6 Spell Damage.",
  T028: "Opponent loses 2 health and draws 1 less next Turn.",
  T029: "Spell, 3 Mana: Inflict Spell Damage equal to the gap in Mana between you and your opponent.",
  T030: "Spell, 2 Faith: Inflict Spell Damage equal to the number of unique Elements on the Field.",
  T031: "Spell, 2 Mana: Shuffle any number of Star, Moon, and/or Sun Abodes or Geomancies. Inflict Spell Damage equal to the number shuffled.",
  T032: "Spell, variable Mana: Opponent loses Faith, Mana, Power, Resolve or Speed equal to what you paid minus 2.",
  T033: "Treasure: Draw until you have 3 cards in your hand at the start of your Turns.",
  T034: "Treasure: Counts as +1 Presence of an Element of your choice.",
  T035: "Treasure: Discard this from the Field while active to modulate an instance of Spell Damage by +2 or -2.",
  T036: "Geomancy: Your opponent takes Spell Damage equal to the number of Treasures on the Field at the end of their Turns.",
  T037: "Geomancy: All Monsters gain +3 Resolve.",
  T038: "Treasure: Your Faith is passively added to your Power and Resolve.",
  T039: "Spell, 1 Mana: Choose two effects: Discard 1; Draw 1; Inflict 2 Spell Damage.",
  T040: "Treasure: Damage is reduced from your Mana before your health. Discard if you have no Mana.",
  T041: "Counter: After taking Damage; gain Mana, Resolve or Speed equal to Damage taken.",
  T042: "Spell, 2 Mana: +3 Power and Speed when calculating Attacks this Turn.",
  T043: "Treasure: Once per Turn when you would take Damage, you can roll a special Accuracy check. If the result is 20 or greater, negate that Damage.",
  T044: "Spell, 10 Mana: Inflict Spell Damage equal to the number of cards in your Reliquary. Costs 1 Mana fewer for every card in your Reliquary, to a minimum cost of 4 Mana.",
  T045: "Spell, 4 Mana: Pay any amount of health. Inflict Spell Damage equal to 1/2 of what you paid.",
  T046: "Spell, 1 Mana: Inflict Spell Damage equal to the presence of Fire.",
  T047: "Spell, 4 Faith: Roll 1d4 for each Water, Mountain and Metal on the Field. For each roll of 3 or 4, inflict 2 Spell Damage.",
  T048: "Spell, 3 Faith: Discard all Tech cards from the Field, then inflict Spell Damage equal to total discarded.",
  T049: "Attack 7/18. Hit: Basic. Crit: Add your Speed to your Power during calculation only. Lose 1 health.",
  T050: "Treasure: You can pay Mana costs with Faith, and vice versa.",
  T051: "Spell, 1 Faith: Shuffle up to 2 Abodes, and/or Discard 1.",
  T052: "Spell, 3 Faith: If your opponent has not taken any Damage this Turn, inflict 5 Spell Damage and send the top cards of all Monster Hearts to the Reliquaries. Your opponent cannot take any damage the rest of this Turn.",
  T053: "Counter: When your opponent declares an Attack; reveal 1 Attack from your Monster Heart and send it to your Reliquary to immediately perform it.",
  T054: "Counter: When your opponent pays a resource cost to cast a Spell; pay the same cost to negate the Spell. Your opponent cannot cast any additional Spells this Turn.",
  T055: "Spell, 4 Mana: Draw until you have 4 cards in your hand at the start of your next Turn.",
  T056: "Spell, 1 Mana, Faith and/or Health: Draw 1 for each cost paid.",
  T057: "Geomancy, +1 Water: Play this from the Field to change your Monster's Alignment to Water.",
  T058: "Geomancy, +1 Forest: Play this from the Field to change your Monster's Alignment to Forest.",
  T059: "Geomancy, +1 Fire: Play this from the Field to change your Monster's Alignment to Fire.",
  T060: "Geomancy, +1 Mountain: Play this from the Field to change your Monster's Alignment to Mountain.",
  T061: "Geomancy, +1 Metal: Play this from the Field to change your Monster's Alignment to Metal.",
  T062: "Geomancy, +1 Star: Play this from the Field to change your Monster's Alignment to Star.",
  T063: "Geomancy, +1 Moon: Play this from the Field to change your Monster's Alignment to Moon.",
  T064: "Geomancy, +1 Sun: Play this from the Field to change your Monster's Alignment to Sun."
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
  tech.description = tech_descriptions[tech.id];
  if (!tech.description) throw new Error(`Missing Tech description for ${tech.id}.`);
});

module.exports = cards;
