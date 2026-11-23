# Game Dictionary

This glossary is a shared reference for discussing card rules, tests, and implementation. Definitions are based on the current game code and the player's clarifications. When a card's wording is ambiguous, use its configured effect and the card-specific rule clarification rather than assuming an everyday meaning.

## Board and card locations

| Term | Meaning |
|---|---|
| **Field** | The three card slots belonging to each player. A Field card may be face up or face down. When a card effect says it targets a card on either player's Field, check all occupied slots for both players. |
| **Abode Field** | The shared central board area containing the five Abodes during the Battle phase. It is separate from each player's Field. |
| **Abode** | One of the five shared slots in the Abode Field. An Abode has a base Alignment and can have one or more Geomancy cards layered on it. The Abode/base Alignment is not itself a card in a player's Field. |
| **Exposed Geomancy** | The top Geomancy card on an Abode. It is the visible, active Geomancy and the one normally selected by effects that target a Geomancy on an Abode. A Geomancy underneath it is covered, not exposed. |
| **Abode deck** | The shared deck of Abode Alignments used when an Abode is replaced or shuffled. It contains Alignments rather than ordinary cards. |
| **Hand** | Cards currently held by a player and available to play, subject to the rules for the current phase and turn. |
| **Monster Heart / Heart** | A player's personal Tech-card deck. A card searched from the Heart is chosen from this deck; the word “Heart” does not mean the Monster card itself. |
| **Reliquary** | A player's discard pile. Many cards removed from a Field or an Abode's Geomancy layer go to the card owner's Reliquary. If the Heart runs out, the Reliquary can be shuffled back into the Heart, with the configured deck-out Vitality penalty. |
| **Card owner** | The player whose card it is. Ownership determines whose Reliquary receives the card when it is removed from the board. |
| **Controller** | The player currently controlling a card or effect. A Geomancy's controller can differ from the owner in some game states; removing it sends it to the owner's Reliquary. |
| **River** | The public row of Monster cards available for drafting during Raising. It is separate from a player's Monster Heart. |
| **River deck / River discard** | The supply used to refill the River, and the pile of River cards that have left it, respectively. These are separate from Tech cards and the Reliquary. |
| **Item Market / item discard** | The available consumable items and their discard pile. These are separate from the River and a player's card piles. |
| **Votive Figure, Lucky Cat, Slingstone** | While owned, each copy permanently adds 2 XP to XP gains, 2 Gold to Gold gains, or 1 Attack damage, respectively. Each Work die is a separate XP or Gold gain. A zero XP or Gold gain receives no bonus. |
| **Fragrance** | At the start of each Raising Season, each copy separately heals 8 Vitality and grants 8 XP, applying the usual healing and XP bonuses to each effect. Raising healing cannot exceed maximum Vitality. |
| **Crystal Orb** | While owned, each copy permanently reduces Mana costs by 1, to a minimum of zero. Faith and Vitality costs are unaffected. |
| **Gourmet Meal** | During Raising, consume it to gain one extra main action for the current turn. Multiple Meals stack; unused actions expire at the end of the turn. |
| **Monster Fan** | During normal Raising, discard any number of River cards to the River Discard, then refill the River to 10 from the River Deck. Selecting none still consumes the item. |
| **Offering Fruit / Looking Glass** | During Raising, consume the item to draft one selected Tech from the River Discard or River Deck, respectively, without spending XP or a main action. An empty source cannot be selected. |
| **Diamond Pickaxe** | During normal Raising, Work costs 1 Vitality without rolling the fatigue die. |
| **Ichor** | When its owner's Vitality falls to zero or below during Battle, they may consume it to set current Vitality to half maximum, rounded according to `ROUND_UP`. Otherwise, Battle defeat proceeds normally. |
| **Mulligan Cube** | After each die is rolled, its owner may consume a Cube to reroll that die. The original die's bonuses still apply; another Cube can be used on the reroll. |
| **Magic Mango** | Consume it to Level Up one stat without spending XP. |
| **Funny Flower** | Set current Vitality to maximum, then Level Down one stat above zero. If maximum Vitality is reduced, current Vitality is reduced to the new maximum. |
| **Healing items** | Green Tea heals 6. Seafood Meal heals 2d4 and, when its healing reaches or exceeds maximum Vitality, grants +3 to every die of the next roll. Used items go to the item discard. During Battle, consumables are available only when `ENABLE_BATTLE_CONSUMABLES` is enabled, on their owner's turn with no pending interaction. |
| **Armor** | During Battle, reduces each incoming Attack or Spell damage event of at least 2 by 1. Direct Vitality loss is unaffected. |
| **Sleyeme** | During its Battle turn, may change its Alignment any number of times. |
| **Deva** | During its Battle turn, may pay 2 Faith to Terraform an uncovered Abode any number of times. |

## Important card actions and terms

| Term | Meaning |
|---|---|
| **Discard (board-card effect)** | Remove an eligible card from the specified board location and send it to its owner's Reliquary, unless the card says to use a different destination. In the card-effect context clarified by the player, eligible targets can include cards on either player's Field and exposed Geomancy cards on Abodes. The Abode's base Alignment is not a card to discard. |
| **Discard from hand** | A distinct action that removes a card from a player's Hand and puts it in that player's Reliquary. Do not assume a card effect means this when it only says to discard a card; check the card's target rules. |
| **Dispel (T013)** | Select an occupied Field card or exposed Geomancy and discard it. Dispel cannot target itself and cannot be played without another eligible target. |
| **T027 Mana Bolt discard** | Discard an eligible Field card or exposed Geomancy, then deal Spell damage. Mana Bolt cannot target itself and cannot be played without another eligible target. |
| **T021 Alchemical Transmutation** | Terraform an uncovered Abode, change the acting Monster's Alignment, or do both. At least one action is required; when both are chosen, Terraform resolves first and the two Alignments can be chosen independently. |
| **Shuffle an Abode** | Return an uncovered Abode's base Alignment to the Abode deck, shuffle the deck, and draw a replacement. An Abode covered by a Geomancy cannot be discarded this way. |
| **Shuffle a card into a player's Heart** | Move the card from its current location into its owner's Monster Heart, then randomize that entire Heart. This is not the same as discarding the card to the Reliquary. |
| **Shuffle (general)** | Randomize the order of the named deck or pile. If a card is shuffled into a deck, first move it into that deck, then randomize the deck. Shuffling an Abode is a separate board operation described above. |
| **Search** | For a Tech-card effect, search the acting player's Monster Heart by default, unless the card or effect explicitly names a different deck or pile. The acting player privately selects the required number of eligible card images and moves them to the stated destination. A search is not automatically limited to cards matching the target used by an earlier part of the effect. |
| **Shuffle and search** | Select an uncovered Abode or exposed Geomancy matching the effect's configured Alignment, then search the acting player's Heart. |
| **T024 Wish on Star** | Requires a Star target and at least one card in the acting player's Heart. Choose a Star Abode or exposed Star Geomancy. For a Star Abode, replace its base Alignment using the shuffled Abode deck. For a Star Geomancy, send that card to its owner's Reliquary. Then search the player's Monster Heart for any one card and put it in their Hand. |
| **T039 Brick Breaker** | Choose two distinct effects: discard, draw, or damage. Discard cannot be selected without another eligible target, and Brick Breaker cannot target itself. |
| **T051 Typhoon** | Shuffle up to two uncovered Abodes and/or discard one eligible board card, performing at least one action. Typhoon cannot target itself. |
| **Turn-start draw modifiers** | Use the highest active draw override, or the normal draw count if none; then add all active adjustments and floor the result at zero. One-use modifiers expire after that player's next turn-start draw. |
| **T028 Psychic Damage** | The opponent immediately loses 2 Vitality and draws one fewer card at the start of their next turn. Vitality loss bypasses damage immunity. |
| **T033 Latte Stones** | While face up on the Field, overrides its controller's turn-start draw to 3. |
| **T055 Accumulation** | Overrides the player's next turn-start draw to 4. |
| **Geomancy** | A Tech card that can be layered on an Abode. Discarding an exposed Geomancy sends it to its owner's Reliquary, exposing the card or Abode underneath; this discard has no special effect. Alignment Geomancies T057–T064 can alternatively be played from Hand or activated from a set Field slot to change the player's Monster to the card's Alignment, then go to their owner's Reliquary. |
| **Play a card** | Move a playable card out of Hand and resolve its effect, after satisfying its cost and timing requirements. Implemented Attack, Spell, and Instant cards use an empty Field slot, then go to their owner's Reliquary; they can also be activated from a face-down Field slot starting on the player's next turn. A card may have an interaction or response window during resolution. |
| **Choice-based card effects** | The card's effect data specifies the available choices, selection limits, targets, amounts, damage type, and action limits. Select options in the popup and submit a valid selection; selected effects resolve in selection order unless the card specifies otherwise. Select eligible discard, Terraform, and Abode-shuffle targets directly on the highlighted board; use Finish when an optional sequence can end. Unless an effect discards it earlier, the shared Battle resolver keeps the played card on the Field until all choices and effects have resolved, then sends it to its owner's Reliquary. |
| **Discard triggers** | A card may specify data-driven effects triggered when it is discarded from a Field slot, including conditions for its position and who caused the discard. Those effects resolve before the interrupted card continues. |
| **T030 Breath Weapon** | Costs 2 Faith and deals Spell damage equal to the number of unique exposed Alignments. |
| **T031 Space Shooter** | Shuffle any number of exposed Star, Moon, or Sun Abodes and Geomancies, then deal one Spell damage per card shuffled. Newly uncovered layers can be chosen, but newly drawn replacement Abodes cannot. |
| **T032 Mana Burn** | Choose the Mana actually paid using the slider or number input, then reduce a chosen opposing stat by that payment minus 2, to a minimum reduction of zero. Cost modifiers affect the available payment range. |
| **T035 Geoglyph** | When discarded from the Field while face up, choose a one-use bonus of +2 to the controller's Spell damage or -2 to the opponent's Spell damage. |
| **T001 Pure Field** | Respond to damage dealt to its controller and change that damage event to zero before bonuses, Vitality loss, and damage-triggered effects. |
| **T010 Bomb Trap** | Respond to an Attack declaration by rolling d20 minus the declaring Monster's Resolve. A positive result deals that much Spell damage to the attacker and negates the Attack; a zero result lets the Attack continue. |
| **T011 Bait Trap** | When the opponent causes it to be discarded from the Field, whether face up or face down, automatically deal 1d8 Spell damage to that opponent. |
| **T012 Nazaar** | Respond to Spell damage targeting its controller and redirect that damage event to the Spell caster. |
| **T041 Adrenaline** | Respond when its controller takes damage, then add the final damage amount to one of Mana, Resolve, or Speed. |
| **T042 Super Combination** | Costs 2 Mana and adds 3 Power and Speed to Attack calculations for the turn; the Speed bonus also applies to Accuracy. |
| **T044 Necromancy** | Costs 10 Mana, reduced by 1 per card in the caster's Reliquary to a minimum of 4 Mana, and deals Spell damage equal to that count. |
| **T045 Extinguish Life** | Costs 4 Mana; choose a Vitality payment from zero through current Vitality minus 1 using the slider or number input. Deal half the payment as Spell damage, rounded using `ROUND_UP`. |
| **T047 Thunder Storm** | Costs 4 Faith. Roll one d4 per Water, Mountain, or Metal presence; each roll of 3 or 4 deals 2 Spell damage as a separate event. |
| **T048 Wind Storm** | Costs 3 Faith; discard all other Field Techs and each exposed Geomancy, then deal Spell damage equal to the number discarded. |
| **T053 Counter Attack** | Respond to an Attack declaration, search the controller's Heart for one Attack, discard that card to the Reliquary, and immediately perform it while negating the original Attack. |
| **T054 Abjuration Field** | Respond to a paid Spell play, pay the same cost, negate that Spell, and prevent the caster from casting another Spell during the current Battle turn. |
| **T056 Offerings** | Choose and pay one or more distinct costs of 1 Mana, Faith, or Vitality; draw once per cost. The Vitality cost cannot reduce Vitality to zero. |
| **Set a card** | Put a card face down in a Field slot. Setting is different from playing it face up from Hand; face-down cards can be hidden counters or other effects, with activation timing determined by their rules. |
| **Face-down / face-up** | A Field card's visibility state. Face-down cards are hidden from the opponent in normal play; face-up cards are visible. This does not by itself define what the card does. |
| **Treasure** | A persistent Field card. The engine allows its owner to activate it once per Battle turn, and it remains on the Field after activation. |
| **Counter** | A card subtype commonly used for face-down responses. Its exact response timing and effect depend on its handler and the response rules. |
| **Interrupt / response** | An effect played during a permitted response window rather than as the active player's ordinary card play. Whether an interrupt is enabled depends on the rules and card. |
| **Resolve an effect** | Apply the result defined by the card's `effect_type`, parameters, and any required choices. A prompt is part of resolution when the card asks the player to choose a target or option. |
| **Pending interaction / choice prompt** | A choice the game is waiting for before it can continue an effect or other game event. Battle choices store serializable continuations; the server validates the chosen player and option, and other players cannot see the choices. |
| **Target** | The player, card, stat, Field slot, or Abode that an effect is allowed to affect. Only the targets listed by that effect are valid. |

## Alignments, Alignment, and presence

| Term | Meaning |
|---|---|
| **Alignment** | One of WATER, FOREST, FIRE, MOUNTAIN, METAL, STAR, MOON, or SUN. An Alignment can be an Abode's base Alignment, a Geomancy's exposed Alignment, or a Monster's Alignment. |
| **Alignment** | The Alignment associated with a Monster. Alignment is distinct from an Abode's Alignment, even though both can contribute to Alignment presence. |
| **Active / exposed Alignment** | The Alignment currently showing for an Abode: the top Geomancy's Alignment if one is exposed, otherwise the Abode's base Alignment. |
| **Alignment presence** | The count used by effects that scale or check for an Alignment. Current calculations can include both Monsters' Alignments, exposed Abode Alignments, and certain card effects or Monster abilities. Check the relevant helper/card text for special counting rules. |
| **Crystal Terrarium alignment** | An active Crystal Terrarium in a player's `treasures` stores its selected Alignment in `chosen_alignment` and contributes one presence of that Alignment. |
| **Condition Alignment** | An Alignment that must have the required presence for an effect to resolve. If the condition is not met, the effect may do nothing. |
| **Scaling Alignment** | An Alignment whose presence determines the amount of an effect, often `presence × amountPer`. It is not necessarily a target or a condition unless the card says so. |
| **Terraform** | Replace an uncovered Abode's base Alignment with an available Alignment from the Abode deck, returning the old Abode to the deck and shuffling it. A covered Abode cannot be terraformed. |

## Monster stats and resources

| Term | Meaning |
|---|---|
| **Power** | A Monster stat commonly used to calculate Attack damage. |
| **Resolve** | A Monster stat commonly used to reduce incoming Attack damage and in other card/ability calculations. |
| **Speed** | A Monster stat used in Attack accuracy calculations and other speed-based effects. |
| **Vitality** | A Monster's current health. Damage usually reduces it; healing restores it, generally up to maximum Vitality unless an effect says otherwise. |
| **Maximum Vitality** | The Monster's Vitality ceiling. Some effects can raise it; healing and Vitality changes should follow the relevant game helpers. |
| **Mana** | A resource used to pay card costs and affected by Mana-gain or Mana-loss effects. |
| **Faith** | A resource used to pay card costs and affected by Faith-gain or Faith-loss effects. |
| **Permanent stat change** | A stat change that remains instead of expiring with the current calculation or turn. |
| **Temporary / turn-calculation stat change** | A stat modifier used for a limited calculation. Attack calculations consume applicable per-stat bonuses from `player.bonuses.stats`, apply temporary multipliers after additions, and do not write temporary values to current stats. |
| **Dynamic stat bonus** | A stat adjustment recalculated from the current board or ability conditions. It is separate from a permanent stat increase chosen or granted by a card. |
| **Stat floor** | Power, Resolve, Speed, Mana, Faith, and Maximum Vitality cannot be lowered below zero by stat-change helpers. Unaffordable Mana and Faith spends fail; damage and direct Vitality loss can still reduce current Vitality below zero. |

## Damage and timing

| Term | Meaning |
|---|---|
| **Attack damage** | Damage from an Attack card. An accuracy check rolls 1d20, adds the attacker's Speed, and subtracts the defender's Speed; the final total is compared with the Attack's hit and critical thresholds. Card and Monster effects can modify the check. Attack declaration, responses, and damage calculation are separate steps. |
| **Spell damage** | Damage dealt by a Spell effect. It is not an Attack and does not use the Attack accuracy check unless the card explicitly says so. |
| **Damage bonuses** | The source's Attack and Spell damage bonuses are tracked separately and consumed when calculating that damage, including when first-turn immunity prevents it. Attack bonuses are added after flooring base damage at zero. A missed Attack does not consume an Attack damage bonus. |
| **Slash (T002)** | On a critical hit, double the base Attack damage before adding Attack damage bonuses. |
| **Raptor Dive (T049)** | On a critical hit, add the attacker's Speed to Power for the calculation. After Attack damage, the attacker loses 1 Vitality; this is not damage and bypasses damage immunity. |
| **Attack healing** | Healing based on Attack damage uses the damage actually dealt and rounds according to the shared `ROUND_UP` setting. |
| **Damage event** | One instance of damage being dealt. Some abilities modify each event separately. |
| **Vitality loss** | A reduction in Vitality that is not necessarily damage. Direct Vitality loss bypasses damage responses and first-turn damage immunity. Vitality is not clamped to zero. |
| **Heal** | Restore current Vitality, normally subject to the Monster's maximum Vitality. Healing is floored at zero and cannot reduce Vitality, including when current Vitality is already above maximum. Banyan can heal above maximum during Battle, but not Raising. |
| **Turn** | One player's active sequence of Battle actions. Some effects occur at turn start, during a response, or at turn end. |
| **Battle** | The combat phase between the two Monsters. If both Monsters are defeated, neither player wins: their stats return to Battle base, consumed items stay consumed, and players rebuild their Hearts before replaying. |
| **Raising** | The phase for improving Monsters, drafting from the River, and acquiring items before Battle. |
| **Secret test mode** | Set `SECRET_LEVEL_ENABLED` to enable or disable the room code in `SECRET_LEVEL` (default `SECRET`). Two players use separate tabs. Test Raising allows any Monster, repeated free Tech and Item drafts, editable stats, and repeated Work without fatigue. The active player can skip Raising for both players; normal deck-building and Battle rules still apply. |
| **Response window** | A window in which the opponent may activate an eligible response or interrupt to a card or Attack. It is not the same as taking a normal turn. |
| **Turn-start draw** | The cards drawn at the beginning of a Battle turn. Effects can change the number drawn or replace the draw with another choice. |
| **Deck-out / reshuffle** | When a player's Monster Heart is empty and they need a card, the Reliquary may be shuffled back into the Heart. The current rules apply a Vitality penalty when this happens. |
| **Battle log** | Draw entries record the number actually drawn without revealing cards. Deck-out entries record Vitality lost. Played-card entries name the card; setting a face-down card does not reveal it. Attack, Spell, and Instant entries show their actual effects and card-effect dice; Attack entries also show accuracy. Applied nonzero modifiers identify their source cards, or the relevant rule; zero bonus terms are omitted. |
| **Trigger** | An effect that resolves because a specified event happened, such as a new Water presence or a Monster taking Spell damage. A trigger is different from choosing to play a card. |

## Card data terms used in code

| Term | Meaning |
|---|---|
| **Tech card** | A card in the card database that may be placed in a Monster Heart and played from Hand. `cards.js` stores the card's name, subtype, cost, effect type, parameters, and log text. |
| **Subtype** | The play category, such as ATTACK, SPELL, INSTANT, GEOMANCY, or TREASURE. Subtype affects when/how a card can be played. |
| **`effect_type`** | The resolver category used by the engine to select the card's generic effect implementation. |
| **`params`** | Configuration values for an effect, such as a dice expression, amount, target Alignment, scaling rule, or list of choices. |
| **`CUSTOM_HANDLER`** | An effect category delegated to a card-specific handler rather than the generic resolver. These cards are being reviewed separately. |
| **Dice expression** | A notation such as `1d4` or `2d4`: roll the indicated number of dice with the indicated number of sides and total the result, subject to any specified bonuses. |
| **Scaling** | A configured rule that calculates an effect's amount from a stat, Alignment presence, Treasure count, or another game value. Do not treat the scaling source as a target unless the card says so. |

## Communication rules for card reviews

1. Name the source and destination when describing a move: for example, “remove the exposed Geomancy from Abode 2 and put it in its owner's Reliquary.”
2. Say **discard from Hand** when the Hand is the source. Otherwise, describe the eligible board zones instead of using “discard a card” alone.
3. Distinguish an Abode's base Alignment from a Geomancy card layered on that Abode.
4. Distinguish a Monster's Alignment from an Abode's active Alignment, even when both are the same Alignment.
5. For a search, state which pile is searched, what qualifies, and where the chosen card goes.
6. When a test exposes an unclear term or an implementation disagrees with a clarified rule, pause and agree on the intended rule before changing the resolver.

## Interchangeable wording and context

Some game wording uses equivalent terms. Treat these as aliases when reading card text or discussing rules:

| Wording | Meaning / default interpretation |
|---|---|
| **Deck** (for a player's Tech cards) | That player's **Monster Heart**. If a Tech-card effect says “search your deck” without naming another deck, search your Heart. |
| **Heart** | The player's Tech-card deck. |
| **Alignment / Alignment** | Interchangeable names for the game's eight alignment types (WATER, FOREST, FIRE, MOUNTAIN, METAL, STAR, MOON, SUN). Use context to identify whether the value belongs to a Monster or an Abode/Geomancy. |
| **Field / Abode Field** | Not interchangeable: **Field** means a player's three card slots; **Abode Field** means the shared area containing five Abodes. If wording says only “Field,” do not assume it includes the Abode Field. |
| **Discard** / **remove** | For the clarified board-card effects, both mean remove an eligible Field card or exposed Geomancy and send it to its owner's Reliquary. “Discard from Hand” explicitly names a different source. |

When a term could refer to more than one deck, field, or card location, use the surrounding card text and these defaults; explicitly name the zone in tests and implementation notes.
