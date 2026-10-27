const cardDB = {
  monsters: [
    { id: "m1", name: "Horangi", imageUrl: "", alignment: "MOUNTAIN", baseStats: { power: 4, resolve: 3, vitality: 20, maxVitality: 20, mana: 2, faith: 2, speed: 5 } },
    { id: "m2", name: "Salamander", imageUrl: "", alignment: "FIRE", baseStats: { power: 3, resolve: 3, vitality: 18, maxVitality: 18, mana: 4, faith: 1, speed: 4 } },
    { id: "m3", name: "Banyan", imageUrl: "", alignment: "FOREST", baseStats: { power: 2, resolve: 5, vitality: 25, maxVitality: 25, mana: 3, faith: 4, speed: 1 } },
    { id: "m4", name: "Maiden", imageUrl: "", alignment: "STAR", baseStats: { power: 3, resolve: 3, vitality: 15, maxVitality: 15, mana: 5, faith: 5, speed: 4 } }
  ],
  abodes: ["FIRE", "WATER", "FOREST", "MOUNTAIN", "STAR", "MOON", "SUN", "METAL"],
  techs: [
    // COUNTERS
    { id: "t001", name: "#001: Pure Field", type: "COUNTER", imageUrl: "", description: "If a Monster would take Damage; that Damage becomes 0." },
    { id: "t010", name: "#010: Bomb Trap", type: "COUNTER", imageUrl: "", description: "When a Monster declares an Attack; roll 1d20 and subtract its Resolve. If >0, take Spell Damage equal to result and miss." },
    { id: "t011", name: "#011: Bait Trap", type: "COUNTER", imageUrl: "", description: "If your Opponent does something that discards this; they take 1d8 Spell Damage." },
    { id: "t012", name: "#012: Nazaar", type: "COUNTER", imageUrl: "", description: "If you would take Spell Damage; your opponent takes it instead." },
    { id: "t041", name: "#041: Adrenaline", type: "COUNTER", imageUrl: "", description: "After taking DAMAGE; gain POW, RES, or SPD equal to Damage taken." },
    { id: "t053", name: "#053: Counter Attack", type: "COUNTER", imageUrl: "", description: "When opponent declares an Attack; send 1 Attack from Monster Heart to Reliquary to immediately perform it." },
    { id: "t054", name: "#054: Abjuration Field", type: "COUNTER", imageUrl: "", description: "When Opponent pays a resource cost to cast a Spell; pay 2x the resource cost(s) to negate the Spell." },

    // ATTACKS
    { id: "t002", name: "#002: Slash", type: "ATTACK", imageUrl: "", description: "HIT (>=8): Basic. CRIT (>=14): 2x Damage." },
    { id: "t003", name: "#003: Impact", type: "ATTACK", imageUrl: "", description: "HIT (>=5): Basic. CRIT (>=17): Gain +2 POW +1d12 during calculation only." },
    { id: "t004", name: "#004: Jab", type: "ATTACK", imageUrl: "", description: "HIT (>=3): Lose 3 POW during calculation. CRIT (>=6): Gain +2 SPD after calculation, permanently." },
    { id: "t005", name: "#005: Besiege", type: "ATTACK", imageUrl: "", description: "HIT (>=5): Basic. CRIT (>=7): Opponent loses -1 RES permanently." },
    { id: "t006", name: "#006: Overwhelm", type: "ATTACK", imageUrl: "", description: "HIT (>=10): Opponent defends with RES, not POW. CRIT (>=17): Opponent loses -2 RES permanently." },
    { id: "t007", name: "#007: Stinger", type: "ATTACK", imageUrl: "", description: "HIT (>=3): Skip calculation. Inflict 1d4 Attack Damage. CRIT (>=20): Inflict 2d4 Attack Damage instead." },
    { id: "t008", name: "#008: Blade", type: "ATTACK", imageUrl: "", description: "HIT (>=15): Lose -2 POW during calculation. Double SPD during Accuracy. CRIT (>=16): +1 POW for every Metal on Field." },
    { id: "t009", name: "#009: Drain Root", type: "ATTACK", imageUrl: "", description: "HIT (>=7): Lose -2 POW for every Fire, add +1 POW for every Water. CRIT (>=11): Heal 1/2 damage inflicted." },
    { id: "t049", name: "#049: Raptor Dive", type: "ATTACK", imageUrl: "", description: "HIT (>=7): Basic. CRIT (>=18): Add SPD to your POW during calculation. Lose 1 SPD." },

    // INSTANTS
    { id: "t013", name: "#013: Dispel", type: "INSTANT", imageUrl: "", description: "Discard 1 Treasure." },
    { id: "t014", name: "#014: Ritual", type: "INSTANT", imageUrl: "", description: "+1 FAI OR MANA." },
    { id: "t015", name: "#015: Mana Shell", type: "INSTANT", imageUrl: "", description: "+1 MANA for every Water on the Field." },
    { id: "t016", name: "#016: Rite of Forest", type: "INSTANT", imageUrl: "", description: "+1 FAI for every Forest on the Field." },
    { id: "t017", name: "#017: Burning Fight", type: "INSTANT", imageUrl: "", description: "+1 POW for every Fire on the Field." },
    { id: "t018", name: "#018: Fresh Air", type: "INSTANT", imageUrl: "", description: "+1 RES + 1 SPD for every Mountain on the Field." },
    { id: "t019", name: "#019: Wind Chimes", type: "INSTANT", imageUrl: "", description: "+1 SPD for every Metal on the Field." },
    { id: "t022", name: "#022: Moon Gaze", type: "INSTANT", imageUrl: "", description: "+1d4 MANA if Moon is out." },
    { id: "t023", name: "#023: Photosynthesis", type: "INSTANT", imageUrl: "", description: "Heal 1d4 if Sun is out." },
    { id: "t024", name: "#024: Wish on Star", type: "INSTANT", imageUrl: "", description: "Shuffle a Star Abode/Geomancy, then Search 1." },
    { id: "t025", name: "#025: Raise Power Level", type: "INSTANT", imageUrl: "", description: "+1 POW OR RES." },

    // SPELLS
    { id: "t021", name: "#021: Alchemical Transmutation", type: "SPELL", imageUrl: "", description: "Change one Abode, and/or your Monster's Alignment, to an Element of your choice. (Cost: 1 FAI)" },
    { id: "t026", name: "#026: Mana Needles", type: "SPELL", imageUrl: "", description: "Inflict 1d4 Spell Damage. (Cost: 1 MANA)" },
    { id: "t027", name: "#027: Mana Bolt", type: "SPELL", imageUrl: "", description: "Discard 1 AND inflict 1d6 Spell Damage. (Cost: 3 MANA)" },
    { id: "t028", name: "#028: Psychic Damage", type: "SPELL", imageUrl: "", description: "Opponent loses -2 RES and draws 1 less next Turn. (Cost: 2 MANA)" },
    { id: "t029", name: "#029: Ocular Beam", type: "SPELL", imageUrl: "", description: "Inflict Spell Damage equal to the SPD gap between you and Opponent. (Cost: 3 MANA)" },
    { id: "t030", name: "#030: Breath Weapon", type: "SPELL", imageUrl: "", description: "Inflict Spell Damage equal to the number of unique Elements on the Field. (Cost: 4 MANA)" },
    { id: "t031", name: "#031: Space Shooter", type: "SPELL", imageUrl: "", description: "Shuffle any number of Moon, Star, and/or Sun Abodes. Inflict Spell Damage equal to number shuffled. (Cost: 2 MANA)" },
    { id: "t032", name: "#032: Mana Burn", type: "SPELL", imageUrl: "", description: "Opponent loses MANA, FAI, POW, RES, OR SPD equal to what you paid -2." },
    { id: "t039", name: "#039: Brick Breaker", type: "SPELL", imageUrl: "", description: "Choose two: Discard 1 Treasure, Draw 1, Inflict 2 Spell Damage. (Cost: 1 MANA)" },
    { id: "t042", name: "#042: Super Combination", type: "SPELL", imageUrl: "", description: "+3 POW and SPD when calculating Attacks this Turn. (Cost: 2 MANA)" },
    { id: "t044", name: "#044: Necromancy", type: "SPELL", imageUrl: "", description: "Inflict Spell Damage equal to cards in Reliquary. Costs -1 fewer MANA per card in Reliquary. (Base Cost: 10 MANA)" },
    { id: "t045", name: "#045: Extinguish Life", type: "SPELL", imageUrl: "", description: "Pay any amount of FAI/MANA. Inflict Spell Damage equal to 1/2 of what you paid. (Cost: 4 MANA)" },
    { id: "t046", name: "#046: Fire Ball", type: "SPELL", imageUrl: "", description: "Inflict Spell Damage equal to the presence of Fire. (Cost: 1 MANA)" },
    { id: "t047", name: "#047: Thunder Storm", type: "SPELL", imageUrl: "", description: "Roll 1d4 for each Water AND Metal on Field. For each 4, inflict 2 Spell Damage. (Cost: 4 MANA)" },
    { id: "t048", name: "#048: Wind Storm", type: "SPELL", imageUrl: "", description: "Discard as many Treasures as possible, then inflict Spell Damage equal to total discarded. (Cost: 3 MANA)" },
    { id: "t051", name: "#051: Typhoon", type: "SPELL", imageUrl: "", description: "Shuffle up to 2 Abodes, AND/OR Discard 1 Treasure. (Cost: 1 MANA)" },
    { id: "t052", name: "#052: Venus's Light", type: "SPELL", imageUrl: "", description: "Inflict 5 Spell Damage and send the top cards of all Monster Hearts to Reliquaries. (Cost: 3 MANA)" },
    { id: "t055", name: "#055: Accumulation", type: "SPELL", imageUrl: "", description: "Draw until you have 4 cards in hand at the start of your next Turn. (Cost: 4 MANA)" },
    { id: "t056", name: "#056: Offerings", type: "SPELL", imageUrl: "", description: "Draw 1 for each cost paid. (Cost: 1 FAI OR 1 MANA)" },

    // GEOMANCIES
    { id: "t036", name: "#036: Spiral Storm", type: "GEOMANCY", imageUrl: "", description: "Opponent takes Spell Damage equal to number of Treasures on Field at end of their Turns." },
    { id: "t037", name: "#037: Sanctuary", type: "GEOMANCY", imageUrl: "", description: "All Monsters gain +3 RES." },
    { id: "t057", name: "#057: Geomancy of Water", type: "GEOMANCY", imageUrl: "", description: "+1 Water. Discard to change Monster's Alignment to Water." },
    { id: "t058", name: "#058: Geomancy of Forest", type: "GEOMANCY", imageUrl: "", description: "+1 Forest. Discard to change Monster's Alignment to Forest." },
    { id: "t059", name: "#059: Geomancy of Fire", type: "GEOMANCY", imageUrl: "", description: "+1 Fire. Discard to change Monster's Alignment to Fire." },
    { id: "t060", name: "#060: Geomancy of Mountain", type: "GEOMANCY", imageUrl: "", description: "+1 Mountain. Discard to change Monster's Alignment to Mountain." },
    { id: "t061", name: "#061: Geomancy of Metal", type: "GEOMANCY", imageUrl: "", description: "+1 Metal. Discard to change Monster's Alignment to Metal." },
    { id: "t062", name: "#062: Geomancy of Star", type: "GEOMANCY", imageUrl: "", description: "+1 Star. Discard to change Monster's Alignment to Star." },
    { id: "t063", name: "#063: Geomancy of Moon", type: "GEOMANCY", imageUrl: "", description: "+1 Moon. Discard to change Monster's Alignment to Moon." },
    { id: "t064", name: "#064: Geomancy of Sun", type: "GEOMANCY", imageUrl: "", description: "+1 Sun. Discard to change Monster's Alignment to Sun." },

    // TREASURES 
    { id: "t020", name: "#020: Gilt-Bronze Burner", type: "TREASURE", imageUrl: "", description: "+1 FAI or MANA at the start of your Turns." },
    { id: "t033", name: "#033: Latte Stones", type: "TREASURE", imageUrl: "", description: "Draw until you have 3 cards in hand at the start of your Turns." },
    { id: "t034", name: "#034: Crystal Terrarium", type: "TREASURE", imageUrl: "", description: "Counts as +1 Presence of an Element of your choice." },
    { id: "t035", name: "#035: Geoglyph", type: "TREASURE", imageUrl: "", description: "Discard this from the Field to modulate an instance of Spell Damage by +2." },
    { id: "t038", name: "#038: Goddess Slate", type: "TREASURE", imageUrl: "", description: "Your FAI is passively added to your MANA and RES." },
    { id: "t040", name: "#040: Labyrinth Illusion", type: "TREASURE", imageUrl: "", description: "Damage is reduced from your MANA before your HP. Discard if you have no MANA." },
    { id: "t043", name: "#043: Hyper-Speed", type: "TREASURE", imageUrl: "", description: "Once per Turn when taking Damage, roll Accuracy. If >= 20, take no Damage." }
  ]
};

// Export the database so the server can use it
module.exports = cardDB;