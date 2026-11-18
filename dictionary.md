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

## Important card actions and terms

| Term | Meaning |
|---|---|
| **Discard (board-card effect)** | Remove an eligible card from the specified board location and send it to its owner's Reliquary, unless the card says to use a different destination. In the card-effect context clarified by the player, eligible targets can include cards on either player's Field and exposed Geomancy cards on Abodes. The Abode's base Alignment is not a card to discard. |
| **Discard from hand** | A distinct action that removes a card from a player's Hand and puts it in that player's Reliquary. Do not assume a card effect means this when it only says to discard a card; check the card's target rules. |
| **Dispel (T013)** | A reference example for a board discard: it selects an occupied Field card or exposed Geomancy and removes it. It does not select a card from Hand or remove an Abode's base Alignment. |
| **T027 Mana Bolt discard** | The player clarified that Mana Bolt's “discard” means removing an eligible card from either player's Field or from an Abode (an exposed Geomancy card), like Dispel. It does **not** mean discarding a card from the caster's Hand. |
| **Shuffle an Abode** | Return an uncovered Abode's base Alignment to the Abode deck, shuffle the deck, and draw a replacement. An Abode covered by a Geomancy cannot be discarded this way. |
| **Shuffle a card into a player's Heart** | Move the card from its current location into its owner's Monster Heart, then randomize that entire Heart. This is not the same as discarding the card to the Reliquary. |
| **Shuffle (general)** | Randomize the order of the named deck or pile. If a card is shuffled into a deck, first move it into that deck, then randomize the deck. Shuffling an Abode is a separate board operation described above. |
| **Search** | For a Tech-card effect, search the acting player's Monster Heart by default, unless the card or effect explicitly names a different deck or pile. Choose a card meeting the stated criteria and move it to the stated destination. A search is not automatically limited to cards matching the target used by an earlier part of the effect. |
| **T024 Wish on Star** | Choose a Star Abode or exposed Star Geomancy to shuffle away. For a Star Abode, replace its base Alignment using the shuffled Abode deck. For a Star Geomancy, send that card to its owner's Reliquary. After a successful shuffle, search the player's Monster Heart for any one card and put it in their Hand. The Heart search is not restricted to Star-aligned Monsters. |
| **Geomancy** | A Tech card that can be layered on an Abode. Discarding an exposed Geomancy sends it to its owner's Reliquary, exposing the card or Abode underneath; this discard has no special effect. |
| **Play a card** | Move a playable card out of Hand and resolve its effect, after satisfying its cost and timing requirements. Attack cards use an empty Field slot, then go to their owner's Reliquary; a face-down Attack can be activated starting on its owner's next turn. A card may have an interaction or response window during resolution. |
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
| **Attack healing** | Healing based on Attack damage uses the damage actually dealt and rounds according to `ATTACK_HEAL_ROUND_UP`. |
| **Damage event** | One instance of damage being dealt. Some abilities modify each event separately. |
| **Vitality loss** | A reduction in Vitality that is not necessarily damage. Direct Vitality loss bypasses damage responses and first-turn damage immunity. Vitality is not clamped to zero. |
| **Heal** | Restore current Vitality, normally subject to the Monster's maximum Vitality. |
| **Turn** | One player's active sequence of Battle actions. Some effects occur at turn start, during a response, or at turn end. |
| **Battle** | The combat phase between the two Monsters. If both Monsters are defeated, neither player wins: their stats return to Battle base, consumed items stay consumed, and players rebuild their Hearts before replaying. |
| **Raising** | The phase for improving Monsters, drafting from the River, and acquiring items before Battle. |
| **Secret test mode** | Set `SECRET_LEVEL_ENABLED` to enable or disable the room code in `SECRET_LEVEL` (default `SECRET`). Two players use separate tabs. Test Raising allows any Monster, repeated free Tech and Item drafts, editable stats, and repeated Work without fatigue. The active player can skip Raising for both players; normal deck-building and Battle rules still apply. |
| **Response window** | A window in which the opponent may activate an eligible response or interrupt to a card or Attack. It is not the same as taking a normal turn. |
| **Turn-start draw** | The cards drawn at the beginning of a Battle turn. Effects can change the number drawn or replace the draw with another choice. |
| **Deck-out / reshuffle** | When a player's Monster Heart is empty and they need a card, the Reliquary may be shuffled back into the Heart. The current rules apply a Vitality penalty when this happens. |
| **Battle log** | Draw entries record the number actually drawn without revealing cards. Deck-out entries record Vitality lost. Played-card entries record the card and destination area, but display only the card name; setting a face-down card does not reveal it. Attack entries show accuracy, card-effect dice, and actual permanent stat changes, healing, and direct Vitality loss in resolution order. |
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
