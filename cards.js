// Static definitions for the game's monsters, cards, and items.
const cards = {
  abodes: ["WATER", "FOREST", "FIRE", "MOUNTAIN", "METAL", "STAR", "MOON", "SUN"],
  monsters: [
    {
      id: "M001",
      name: "Sleyeme",
      alignment: "WATER",
      stats: { power: 5, resolve: 5, vitality: 18, maxVitality: 18, mana: 1, faith: 1, speed: 0 },
      ability: "ALIGNMENT FLUIDITY: During your Turn, you may change Sleyeme's Alignment to any Element as often as you like."
    },
    {
      id: "M002",
      name: "Banyan",
      alignment: "FOREST",
      stats: { power: 2, resolve: 8, vitality: 16, maxVitality: 16, mana: 3, faith: 1, speed: 0 },
      ability: "TAOTAOMO'NA: During Battle, Banyan can be healed above its maximum Vitality."
    },
    {
      id: "M003",
      name: "Mara",
      alignment: "FIRE",
      stats: { power: 6, resolve: 6, vitality: 16, maxVitality: 16, mana: 0, faith: 2, speed: 0 },
      ability: "DESIRE FIELD: Mara continuously gains Speed equal to the absolute difference between the players' Faith."
    },
    {
      id: "M004",
      name: "Mahoraga",
      alignment: "MOUNTAIN",
      stats: { power: 7, resolve: 4, vitality: 16, maxVitality: 16, mana: 1, faith: 0, speed: 2 },
      ability: "SPELL RULER: The first Spell you play each Turn also deals 1 Spell damage to the opponent, even if that Spell is interrupted or negated."
    },
    {
      id: "M005",
      name: "Deva",
      alignment: "METAL",
      stats: { power: 0, resolve: 10, vitality: 18, maxVitality: 18, mana: 0, faith: 2, speed: 0 },
      ability: "WORLD SHAPER: During your Turn, pay 2 Faith to change an Abode's Element to any Element. You may do this any number of times."
    },
    {
      id: "M006",
      name: "Ayuyu",
      alignment: "WATER",
      stats: { power: 7, resolve: 6, vitality: 14, maxVitality: 14, mana: 0, faith: 0, speed: 3 },
      ability: "GO FISH: Whenever a new Water alignment is created, Ayuyu gains +1 to a stat of your choice. Each new alignment triggers separately.",
      triggers: [{ event: "ALIGNMENT_CREATED", alignment: "WATER", effect: "STAT_CHOICE", amount: 1 }]
    },
    {
      id: "M007",
      name: "Horangi",
      alignment: "FOREST",
      stats: { power: 7, resolve: 5, vitality: 14, maxVitality: 14, mana: 0, faith: 0, speed: 4 },
      ability: "HUNTING EYES: When Horangi declares an Attack, you may discard one card from either player's Field or an exposed Geomancy before the opponent responds."
    },
    {
      id: "M008",
      name: "Djinn",
      alignment: "FIRE",
      stats: { power: 4, resolve: 6, vitality: 15, maxVitality: 15, mana: 3, faith: 0, speed: 2 },
      ability: "WISH: Up to 3 times per Battle, before your normal turn-start draw, skip that draw to search your Heart for 2 cards into your hand or choose two +1 stat increases."
    },
    {
      id: "M009",
      name: "Garuda",
      alignment: "MOUNTAIN",
      stats: { power: 6, resolve: 7, vitality: 17, maxVitality: 17, mana: 0, faith: 0, speed: 0 },
      ability: "MAJESTIC WINGS: Garuda continuously gains +1 Speed for every STAR, MOON, or SUN Alignment on an Abode or either Monster."
    },
    {
      id: "M010",
      name: "Armor",
      alignment: "METAL",
      stats: { power: 6, resolve: 8, vitality: 12, maxVitality: 12, mana: 0, faith: 0, speed: 4 },
      ability: "ARMOR: Reduce each damage event of 2 or more dealt to Armor by 1. This does not reduce non-damage Vitality loss."
    },
    {
      id: "M011",
      name: "World Turtle",
      alignment: "WATER",
      stats: { power: 1, resolve: 11, vitality: 16, maxVitality: 16, mana: 1, faith: 1, speed: 0 },
      ability: "TURTLE ISLAND: World Turtle counts as three alignments of its own for both players' calculations. ALL counts as three of every alignment."
    },
    {
      id: "M012",
      name: "Sylph",
      alignment: "FOREST",
      stats: { power: 3, resolve: 3, vitality: 16, maxVitality: 16, mana: 3, faith: 3, speed: 2 },
      ability: "FIELD POWER BONUS: Sylph gains +1 Power and +1 Resolve for each matching Element among the top exposed cards in central Abode slots."
    },
    {
      id: "M013",
      name: "Salamander",
      alignment: "FIRE",
      stats: { power: 6, resolve: 9, vitality: 12, maxVitality: 12, mana: 2, faith: 0, speed: 1 },
      ability: "FEASTS-ON-FLAMES: Whenever Salamander takes Spell damage, it gains +1 to a stat of your choice."
    },
    {
      id: "M014",
      name: "Mo'ai",
      alignment: "MOUNTAIN",
      stats: { power: 3, resolve: 7, vitality: 18, maxVitality: 18, mana: 1, faith: 1, speed: 0 },
      ability: "SECRETS OF MO'AI: Once per Turn, up to 5 times per Battle and not on consecutive turns, discard one Field card or exposed Geomancy, then set one card from your Reliquary face down. May be used in an opponent's response window."
    },
    {
      id: "M015",
      name: "Mimic",
      alignment: "METAL",
      stats: { power: 4, resolve: 4, vitality: 19, maxVitality: 19, mana: 3, faith: 0, speed: 0 },
      ability: "MIMIC TREASURE: At Battle Start, you may search your Monster Heart for one card and set it face down."
    },
    {
      id: "M016",
      name: "Sea Creature",
      alignment: "WATER",
      stats: { power: 7, resolve: 12, vitality: 9, maxVitality: 9, mana: 0, faith: 0, speed: 2 },
      ability: "TIDAL RAVE: When attacking, change an exposed central Abode or Geomancy to Water before the opponent responds and before accuracy is checked. If fewer than 2 Abodes are present, Sea Creature takes 3 damage."
    },
    {
      id: "M017",
      name: "Mushroomin",
      alignment: "FOREST",
      stats: { power: 2, resolve: 9, vitality: 15, maxVitality: 15, mana: 4, faith: 0, speed: 0 },
      ability: "TOXIC SPORES: Whenever an Attack targets Mushroomin, choose one: discard one Field card or exposed Geomancy; make the opponent draw 1 fewer card at the start of their next Turn; or deal 1d4 damage to the opponent."
    },
    {
      id: "M018",
      name: "Wisp",
      alignment: "FIRE",
      stats: { power: 6, resolve: 4, vitality: 10, maxVitality: 10, mana: 2, faith: 2, speed: 6 },
      ability: "MANA AS LIFE: At Battle Start, set Mana equal to current Vitality. During Battle, changes to Mana and Vitality mirror immediately, even above maximum Vitality."
    },
    {
      id: "M019",
      name: "Laddy",
      alignment: "MOUNTAIN",
      stats: { power: 7, resolve: 7, vitality: 15, maxVitality: 15, mana: 1, faith: 0, speed: 0 },
      ability: "MONOLITH GUARD: When a card ability or effect would discard a card from Laddy's Field or an exposed Geomancy, you may pay 2 Vitality to prevent that discard. Does not stop voluntary discards."
    },
    {
      id: "M020",
      name: "Automobile",
      alignment: "METAL",
      stats: { power: 6, resolve: 5, vitality: 12, maxVitality: 12, mana: 0, faith: 0, speed: 7 },
      ability: "MANUAL: Gain 1 Mana per card drawn. When your Mana reaches 7 or more, lose all Mana and the same amount of Vitality, then end your Turn. Stop any remaining cards in that draw."
    },
    {
      id: "M021",
      name: "Celestial Maiden",
      alignment: "ALL",
      stats: { power: 0, resolve: 3, vitality: 21, maxVitality: 21, mana: 3, faith: 3, speed: 0 },
      ability: "INFINITE MERCY: Attack damage dealt to Celestial Maiden that would be above 0 becomes exactly 1 after reductions. At the start of every Turn, both Monsters heal 1."
    }
  ],

  items: [
    { id: "I001", name: "Green Tea", type: "Consumable", cost: "4G", effectType: "HEAL", params: { flat: 6 } },
    { id: "I002", name: "Monster Fan", type: "Consumable", cost: "8G", effectType: "CUSTOM_HANDLER", handlerName: "handle_monster_fan" },
    { id: "I003", name: "Seafood Meal", type: "Consumable", cost: "12G", effectType: "HEAL", params: { dice: "2d4", bonusIfMax: true } },
    { id: "I004", name: "Gourmet Meal", type: "Consumable", cost: "30G", effectType: "EXTRA_TURN_DRAFT" },
    { id: "I005", name: "Magic Mango", type: "Consumable", cost: "20G", effectType: "LEVEL_UP" },
    { id: "I006", name: "Offering Fruit", type: "Consumable", cost: "24G", effectType: "CUSTOM_HANDLER", handlerName: "handle_offering_fruit" },
    { id: "I007", name: "Looking Glass", type: "Consumable", cost: "28G", effectType: "CUSTOM_HANDLER", handlerName: "handle_looking_glass" },
    { id: "I008", name: "Diamond Pickaxe", type: "Passive", cost: "28G", effectType: "PASSIVE_MODIFIER", params: { target: "work_fatigue", operation: "SET_RESULT", value: 1 } },
    { id: "I009", name: "Crystal Orb", type: "Passive", cost: "38G", effectType: "PASSIVE_MODIFIER", params: { target: "spell_cost", resource: "mana", value: -1 } },
    { id: "I010", name: "Votive Figure", type: "Passive", cost: "18G", effectType: "PASSIVE_MODIFIER", params: { target: "xp_gain", value: 2 } },
    { id: "I011", name: "Lucky Cat", type: "Passive", cost: "16G", effectType: "PASSIVE_MODIFIER", params: { target: "gold_gain", value: 2 } },
    { id: "I012", name: "Slingstone", type: "Passive", cost: "22G", effectType: "PASSIVE_MODIFIER", params: { target: "attack_damage", value: 1 } },
    { id: "I013", name: "Ichor", type: "Consumable", cost: "44G", effectType: "PASSIVE_TRIGGER", params: { trigger: "zero_vitality", action: "revive_half" } },
    { id: "I014", name: "Mulligan Cube", type: "Consumable", cost: "18G", effectType: "REROLL_DICE" },
    { id: "I015", name: "Fragrance", type: "Passive", cost: "24G", effectType: "PASSIVE_TRIGGER", params: { trigger: "season_start", heal: 8, xp: 8 } },
    { id: "I016", name: "Funny Flower", type: "Consumable", cost: "6G", effectType: "CUSTOM_HANDLER", handlerName: "handle_funny_flower" }
  ],

  techs: [
    {
      id: "T001", name: "Pure Field", subType: "COUNTER",
      effectType: "CUSTOM_HANDLER", handlerName: "handle_pure_field",
      logTemplate: "{playerName} activated Pure Field, reducing incoming damage to 0!"
    },
    {
      id: "T002", name: "Slash", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 8, critThreshold: 14, attackerSpeedMultiplier: 1 },
        defenseStat: "resolve",
        onCrit: { damageMultiplier: 2 }
      } },
      logTemplate: "{playerName} used Slash on {targetName}!"
    },
    {
      id: "T003", name: "Impact", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 5, critThreshold: 17, attackerSpeedMultiplier: 1 },
        defenseStat: "resolve",
        onCrit: { powerModifier: { flat: 2, dice: "1d12" } }
      } },
      logTemplate: "{playerName} swung with Impact against {targetName}!"
    },
    {
      id: "T004", name: "Jab", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 3, critThreshold: 6, attackerSpeedMultiplier: 1 },
        defenseStat: "resolve",
        onHit: { powerModifier: { flat: -3 } },
        onCrit: {
          permanentStatChanges: [
            { target: "attacker", stat: "power", amount: 2, timing: "afterDamage" }
          ]
        }
      } },
      logTemplate: "{playerName} threw a quick Jab at {targetName}."
    },
    {
      id: "T005", name: "Besiege", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 5, critThreshold: 7, attackerSpeedMultiplier: 1 },
        defenseStat: "resolve",
        onCrit: {
          permanentStatChanges: [
            { target: "defender", stat: "resolve", amount: -1, timing: "beforeDamage" }
          ]
        }
      } },
      logTemplate: "{playerName} attempts to Besiege {targetName}'s defenses!"
    },
    {
      id: "T006", name: "Overwhelm", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 10, critThreshold: 17, attackerSpeedMultiplier: 1 },
        defenseStat: "power",
        onCrit: {
          permanentStatChanges: [
            { target: "defender", stat: "power", amount: -2, timing: "beforeDamage" }
          ]
        }
      } },
      logTemplate: "{playerName} tries to Overwhelm {targetName}!"
    },
    {
      id: "T007", name: "Stinger", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 3, critThreshold: 20, attackerSpeedMultiplier: 1 },
        defenseStat: "resolve",
        onHit: { damageDice: "1d4" },
        onCrit: { damageDice: "2d4" }
      } },
      logTemplate: "{playerName} strikes with Stinger, piercing {targetName}'s defenses!"
    },
    {
      id: "T008", name: "Blade", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 15, critThreshold: 16, attackerSpeedMultiplier: 2 },
        defenseStat: "resolve",
        onHit: { powerModifier: { flat: -2 } },
        onCrit: {
          powerModifier: { perAlignment: { alignment: "METAL", amount: 1 } }
        }
      } },
      logTemplate: "{playerName} lunges with Blade at {targetName}!"
    },
    {
      id: "T009", name: "Drain Root", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 7, critThreshold: 11, attackerSpeedMultiplier: 1 },
        defenseStat: "resolve",
        onHit: {
          powerModifier: { flat: -2, perAlignment: { alignment: "FOREST", amount: 1 } }
        },
        onCrit: { healFractionOfDamage: 0.5 }
      } },
      logTemplate: "{playerName} used Drain Root on {targetName}!"
    },
    {
      id: "T010", name: "Bomb Trap", subType: "COUNTER",
      effectType: "CUSTOM_HANDLER", handlerName: "handle_bomb_trap",
      logTemplate: "{playerName}'s Bomb Trap detonated on {targetName}!"
    },
    {
      id: "T011", name: "Bait Trap G", subType: "COUNTER",
      effectType: "CUSTOM_HANDLER", handlerName: "handle_bait_trap",
      logTemplate: "{targetName} triggered {playerName}'s Bait Trap G!"
    },
    {
      id: "T012", name: "Nazaar", subType: "COUNTER",
      effectType: "CUSTOM_HANDLER", handlerName: "handle_nazaar",
      logTemplate: "{playerName}'s Nazaar reflected the spell back at {targetName}!"
    },
    {
      id: "T013", name: "Dispel", subType: "INSTANT", cost: null,
      effectType: "DISCARD_FIELD", params: { targetType: "any", count: 1 },
      logTemplate: "{playerName} cast Dispel, removing a card from the field."
    },
    {
      id: "T014", name: "Ritual", subType: "INSTANT", cost: null,
      effectType: "GAIN_RESOURCE", params: { choices: ["mana", "faith"], amount: 1 },
      logTemplate: "{playerName} performed a Ritual to gain resources."
    },
    {
      id: "T015", name: "Mana Shell", subType: "INSTANT", cost: null,
      effectType: "GAIN_RESOURCE", params: { type: "mana", scalingAlignment: "WATER", amountPer: 1 },
      logTemplate: "{playerName} used Mana Shell, drawing energy from the waters."
    },
    {
      id: "T016", name: "Rite of Forest", subType: "INSTANT", cost: null,
      effectType: "MODIFY_STAT", params: { stat: "speed", scalingAlignment: "FOREST", amountPer: 1, duration: "permanent" },
      logTemplate: "{playerName} performed the Rite of Forest."
    },
    {
      id: "T017", name: "Burning Fight", subType: "INSTANT", cost: null,
      effectType: "MODIFY_STAT", params: { stat: "power", scalingAlignment: "FIRE", amountPer: 1, duration: "permanent" },
      logTemplate: "{playerName}'s power grew from the Burning Fight!"
    },
    {
      id: "T018", name: "Fresh Air", subType: "INSTANT", cost: null,
      effectType: "MODIFY_STAT", params: { stat: "resolve", scalingAlignment: "MOUNTAIN", amountPer: 1, duration: "permanent" },
      logTemplate: "{playerName} took a breath of Fresh Air, raising stats!"
    },
    {
      id: "T019", name: "Wind Chimes", subType: "INSTANT", cost: null,
      effectType: "GAIN_RESOURCE", params: { type: "faith", scalingAlignment: "METAL", amountPer: 1 },
      logTemplate: "{playerName}'s Wind Chimes harmonized with the field!"
    },
    {
      id: "T020", name: "Gilt-Bronze Burner", subType: "TREASURE", cost: null,
      effectType: "TURN_START_RESOURCE_CHOICE", params: { choices: ["mana", "faith"], amount: 1 },
      logTemplate: "{playerName}'s Gilt-Bronze Burner granted a resource."
    },
    {
      id: "T021", name: "Alchemical Transmutation", subType: "SPELL", cost: { mana: 1 },
      effectType: "TERRAFORM_AND_ALIGN", params: { excludeExposedGeomancy: true },
      logTemplate: "{playerName} performed Alchemical Transmutation!"
    },
    {
      id: "T022", name: "Moon Gaze", subType: "INSTANT", cost: null,
      effectType: "GAIN_RESOURCE", params: { type: "mana", dice: "1d4", conditionAlignment: "MOON" },
      logTemplate: "{playerName} gazed at the Moon and drew {value} Mana."
    },
    {
      id: "T023", name: "Photosynthesis", subType: "INSTANT", cost: null,
      effectType: "HEAL", params: { dice: "1d4", conditionAlignment: "SUN" },
      logTemplate: "{playerName} used Photosynthesis to heal {value} Vitality."
    },
    {
      id: "T024", name: "Wish on Star", subType: "INSTANT", cost: null,
      effectType: "SHUFFLE_AND_SEARCH", params: { targetAlignment: "STAR" },
      logTemplate: "{playerName} made a Wish on a Star!"
    },
    {
      id: "T025", name: "Raise Power Level", subType: "INSTANT", cost: null,
      effectType: "MODIFY_STAT", params: { choices: ["power", "resolve"], amount: 1, duration: "permanent" },
      logTemplate: "{playerName} raised their power level!"
    },
    {
      id: "T026", name: "Mana Needles", subType: "SPELL", cost: { mana: 1 },
      effectType: "DEAL_SPELL_DAMAGE", params: { dice: "1d4" },
      logTemplate: "{playerName} cast Mana Needles, dealing {value} Spell Damage to {targetName}!"
    },
    {
      id: "T027", name: "Mana Bolt", subType: "SPELL", cost: { mana: 3 },
      effectType: "DISCARD_AND_DAMAGE", params: { discardCount: 1, dice: "1d6" },
      logTemplate: "{playerName} cast Mana Bolt, discarding a card and dealing {value} damage!"
    },
    {
      id: "T028", name: "Psychic Damage", subType: "SPELL", cost: { mana: 2 },
      effectType: "DEBUFF_OPPONENT", params: { drawReduction: 1, delayedSpellDamage: 2 },
      logTemplate: "{playerName} inflicted Psychic Damage on {targetName}!"
    },
    {
      id: "T029", name: "Ocular Beam", subType: "SPELL", cost: { mana: 3 },
      effectType: "DEAL_SPELL_DAMAGE", params: { scaling: "stat_gap", stat: "mana" },
      logTemplate: "{playerName} fired an Ocular Beam for {value} Spell Damage!"
    },
    {
      id: "T030", name: "Breath Weapon", subType: "SPELL", cost: { mana: 4 },
      effectType: "DEAL_SPELL_DAMAGE", params: { scaling: "unique_alignments" },
      logTemplate: "{playerName} unleashed a Breath Weapon for {value} Spell Damage!"
    },
    {
      id: "T031", name: "Space Shooter", subType: "SPELL", cost: { mana: 2 },
      effectType: "CUSTOM_HANDLER", handlerName: "handle_space_shooter",
      logTemplate: "{playerName} fired the Space Shooter for {value} Spell Damage!"
    },
    {
      id: "T032", name: "Mana Burn?", subType: "SPELL", cost: { mana: "variable" },
      effectType: "CUSTOM_HANDLER", handlerName: "handle_mana_burn",
      logTemplate: "{playerName} cast Mana Burn, draining {value} resources from {targetName}!"
    },
    {
      id: "T033", name: "Latte Stones", subType: "TREASURE", cost: null,
      effectType: "TURN_START_DRAW_BASELINE", params: { targetDrawCount: 3 },
      logTemplate: "{playerName}'s Latte Stones set the turn-start draw to 3 cards."
    },
    {
      id: "T034", name: "Crystal Terrarium", subType: "TREASURE", cost: null,
      effectType: "TREASURE_ALIGNMENT_CHOICE",
      logTemplate: "{playerName}'s Crystal Terrarium counts as its chosen alignment."
    },
    {
      id: "T035", name: "Geoglyph", subType: "TREASURE", cost: null,
      effectType: "TREASURE_DISCARD_SPELL_MODIFIER",
      params: { amount: 2 },
      logTemplate: "{playerName}'s Geoglyph prepared a Spell damage adjustment."
    },
    {
      id: "T038", name: "Goddess Slate", subType: "TREASURE", cost: null,
      effectType: "PASSIVE_STAT_SCALING",
      params: { stats: ["power", "resolve"], sourceStat: "faith", amountPer: 1 },
      logTemplate: "{playerName}'s Goddess Slate empowers Power and Resolve with Faith."
    },
    {
      id: "T040", name: "Labyrinth Illusion", subType: "TREASURE", cost: null,
      effectType: "DAMAGE_TO_MANA",
      logTemplate: "{playerName}'s Labyrinth Illusion redirected damage to Mana."
    },
    {
      id: "T043", name: "Hyper-Speed", subType: "TREASURE", cost: null,
      effectType: "D20_DAMAGE_PREVENTION",
      logTemplate: "{playerName}'s Hyper-Speed attempted to negate damage."
    },
    {
      id: "T050", name: "Syncretism", subType: "TREASURE", cost: null,
      effectType: "ALTERNATE_RESOURCE_PAYMENT",
      params: { manaMayUseFaith: true, faithMayUseMana: true },
      logTemplate: "{playerName}'s Syncretism enabled alternate resource payment."
    },
    {
      id: "T036", name: "Spiral Storm", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { endTurnDamageScaling: "face_up_treasures" },
      logTemplate: "{playerName} conjured a Spiral Storm!"
    },
    {
      id: "T037", name: "Sanctuary", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { exposedGlobalStatBuff: { stat: "resolve", amount: 3 } },
      logTemplate: "{playerName} established a Sanctuary!"
    },
    {
      id: "T039", name: "Brick Breaker", subType: "SPELL", cost: { mana: 1 },
      effectType: "CHOICE_EFFECT", params: { choices: ["discard", "draw", "damage"], count: 2 },
      logTemplate: "{playerName} used Brick Breaker!"
    },
    {
      id: "T041", name: "Adrenaline", subType: "COUNTER",
      effectType: "CUSTOM_HANDLER", handlerName: "handle_adrenaline",
      logTemplate: "{playerName} countered with a burst of Adrenaline!"
    },
    {
      id: "T042", name: "Super Combination", subType: "SPELL", cost: { mana: 2 },
      effectType: "MODIFY_STAT", params: { stats: ["power", "speed"], amount: 3, duration: "turn_calculation" },
      logTemplate: "{playerName} powered up with Super Combination!"
    },
    {
      id: "T044", name: "Necromancy x10", subType: "SPELL", cost: { mana: 10, discountScaling: "reliquary_size" },
      effectType: "CUSTOM_HANDLER", handlerName: "handle_necromancy",
      logTemplate: "{playerName} cast Necromancy x10, dealing {value} Spell Damage!"
    },
    {
      id: "T045", name: "Extinguish Life", subType: "SPELL", cost: { mana: 4 },
      effectType: "CUSTOM_HANDLER", handlerName: "handle_extinguish_life",
      logTemplate: "{playerName} sacrificed Vitality to Extinguish Life for {value} Spell Damage!"
    },
    {
      id: "T046", name: "Fire Ball", subType: "SPELL", cost: { mana: 1 },
      effectType: "DEAL_SPELL_DAMAGE", params: { scaling: "alignment_count", alignment: "FIRE" },
      logTemplate: "{playerName} hurled a Fire Ball for {value} Spell Damage!"
    },
    {
      id: "T047", name: "Thunder Storm", subType: "SPELL", cost: { mana: 4 },
      effectType: "CUSTOM_HANDLER", handlerName: "handle_thunder_storm", params: { alignments: ["WATER", "MOUNTAIN", "METAL"] },
      logTemplate: "{playerName} summoned a Thunder Storm, striking for {value} damage!"
    },
    {
      id: "T048", name: "Wind Storm", subType: "SPELL", cost: { mana: 3 },
      effectType: "CUSTOM_HANDLER", handlerName: "handle_wind_storm",
      logTemplate: "{playerName} summoned a Wind Storm, dealing {value} damage!"
    },
    {
      id: "T049", name: "Raptor Dive", subType: "ATTACK",
      effectType: "ATTACK", params: { attack: {
        accuracy: { hitThreshold: 7, critThreshold: 18, attackerSpeedMultiplier: 1 },
        defenseStat: "resolve",
        onCrit: {
          powerModifier: { addStat: "speed" },
          selfDamage: 1
        }
      } },
      logTemplate: "{playerName} executed a Raptor Dive on {targetName}!"
    },
    {
      id: "T051", name: "Typhoon", subType: "SPELL", cost: { faith: 1 },
      effectType: "SHUFFLE_AND_DISCARD", params: { shuffleTarget: "abodes", shuffleMax: 2, discardMax: 1 },
      logTemplate: "{playerName} summoned a Typhoon!"
    },
    {
      id: "T052", name: "Venus's Light", subType: "SPELL", cost: { faith: 3 },
      effectType: "CUSTOM_HANDLER", handlerName: "handle_venus_light",
      logTemplate: "{playerName} channeled Venus's Light for 5 damage and milled both decks!"
    },
    {
      id: "T053", name: "Counter Attack", subType: "COUNTER",
      effectType: "CUSTOM_HANDLER", handlerName: "handle_counter_attack",
      logTemplate: "{playerName} initiated a Counter Attack!"
    },
    {
      id: "T054", name: "Abjuration Field", subType: "COUNTER",
      effectType: "CUSTOM_HANDLER", handlerName: "handle_abjuration_field",
      logTemplate: "{playerName}'s Abjuration Field negated the spell!"
    },
    {
      id: "T055", name: "Accumulation", subType: "SPELL", cost: { mana: 4 },
      effectType: "MODIFY_DRAW", params: { targetPhase: "next_turn_start", targetHandSize: 4 },
      logTemplate: "{playerName} cast Accumulation to prepare for next turn."
    },
    {
      id: "T056", name: "Offerings", subType: "SPELL", cost: null,
      effectType: "CUSTOM_HANDLER", handlerName: "handle_offerings",
      logTemplate: "{playerName} made Offerings and drew {value} cards!"
    },
    {
      id: "T057", name: "Geomancy of Water", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { alignment: "WATER" },
      logTemplate: "{playerName} activated Geomancy of Water."
    },
    {
      id: "T058", name: "Geomancy of Forest", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { alignment: "FOREST" },
      logTemplate: "{playerName} activated Geomancy of Forest."
    },
    {
      id: "T059", name: "Geomancy of Fire", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { alignment: "FIRE" },
      logTemplate: "{playerName} activated Geomancy of Fire."
    },
    {
      id: "T060", name: "Geomancy of Mountain", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { alignment: "MOUNTAIN" },
      logTemplate: "{playerName} activated Geomancy of Mountain."
    },
    {
      id: "T061", name: "Geomancy of Metal", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { alignment: "METAL" },
      logTemplate: "{playerName} activated Geomancy of Metal."
    },
    {
      id: "T062", name: "Geomancy of Star", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { alignment: "STAR" },
      logTemplate: "{playerName} activated Geomancy of Star."
    },
    {
      id: "T063", name: "Geomancy of Moon", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { alignment: "MOON" },
      logTemplate: "{playerName} activated Geomancy of Moon."
    },
    {
      id: "T064", name: "Geomancy of Sun", subType: "GEOMANCY", cost: null,
      effectType: "GEOMANCY", params: { alignment: "SUN" },
      logTemplate: "{playerName} activated Geomancy of Sun."
    }
  ]
};

const imagePath = (category, prefix, id) => (
  `/images/${category}/${prefix}-${String(Number(id.slice(1))).padStart(2, "0")}.png`
);

cards.abodeImages = Object.fromEntries(cards.abodes.map((alignment, index) => [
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