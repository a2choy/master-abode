# Production Code Symbol Inventory

This document inventories the production game and client code in Monster Abode.

## Scope and terminology

Included:

- Root game/server modules.
- `abode-client/src`.
- Module-level constants and variables.
- Exported functions.
- React components and handlers.
- Important function-local state and temporary variables.

Excluded:

- Tests.
- `node_modules`.
- Generated `dist` output.
- Build and tool configuration.

“Variable” includes module-level values, React state, function parameters, and meaningful function-local values. Repeated declarative card-object fields are described by category instead of listing every repeated occurrence.

---

## `constants.js`

### Variables

- `GAME_RULES` — central immutable configuration object containing phase and turn rules, deck sizes, copy limits, resource costs, stat limits, battle settings, UI colors, and feature flags.

---

## `cards.js`

### Variables

- `cards` — master card database containing Abodes, Monsters, Techs, and Items.
- `imagePath` — constructs image paths for card assets.

### Common card data properties

- `id` — stable card identifier.
- `name` — display name.
- `sub_type` — category such as `SPELL`, `TREASURE`, `GEOMANCY`, or `ATTACK`.
- `cost` — resource cost.
- `effect_type` — generic effect-dispatcher key.
- `handler_name` — custom effect-handler key.
- `params` — effect-specific configuration.
- `alignment` — Monster or Geomancy alignment.
- `stats` — Monster base statistics.
- `triggers` — Monster event-trigger definitions.
- `log_key` — combat-log template key.
- `image` — optional card image path.

---

## `random.js`

### Functions

- `roll_dice` — rolls one or more dice and returns roll objects.
- `begin_roll_capture` — begins recording dice rolls for replay or Mulligan handling.
- `finish_roll_capture` — returns and clears captured rolls.
- `parse_dice_expression` — parses expressions such as `1d6`.
- `roll_dice_for_player` — rolls dice while applying player-specific behavior.
- `roll_work_dice` — performs Raising-phase Work rolls.

### Variables

- Dice-capture state — stores the active player and captured rolls.
- Parsed dice values — stores count, sides, and fixed values.

---

## `decks.js`

### Functions

- `shuffle_array` — returns a shuffled copy of an array.
- `mill_cards` — moves cards from Monster Heart to Reliquary.
- `create_card_deck` — clones cards and creates a shuffled deck with instance IDs.
- `reshuffle_deck` — reshuffles a player’s Reliquary into their Monster Heart.
- `resolve_card_draw_triggers` — processes effects triggered by drawing cards.
- `draw_cards` — draws cards into a player’s hand.
- `fill_river` — fills the River from the River deck.
- `get_turn_start_treasures` — finds Treasure cards that trigger at turn start.
- `has_turn_start_draw_baseline` — checks whether a player has the normal draw baseline.
- `get_turn_start_draw_count` — calculates a player’s turn-start draw amount.
- `draw_at_turn_start` — performs a turn-start draw.
- `continue_turn_start` — continues turn-start processing after an interaction.
- `resolve_delayed_spell_damage` — applies queued delayed Spell damage.
- `resolve_turn_start_monster_triggers` — executes Monster turn-start triggers.
- `queue_turn_start_draw_replacement` — queues a replacement-draw interaction.
- `start_battle_turn` — initializes a Battle turn.
- `resolve_turn_end_effects` — processes turn-end effects.
- `force_player_damage_at_turn_start` — applies start-of-turn damage.

### Variables

- `GAME_RULES` — imported rules configuration.
- `push_log` — imported logging function.
- `shuffled` — temporary shuffled-array result.
- `randomIndex` — Fisher-Yates swap index.
- `deck` — generated card deck.
- `drawnCard` — card drawn from a player’s Heart.
- `drawModifiers` — active draw modifiers.
- `handTargetModifier` — selected hand-size modifier.
- `treasures` — start-of-turn Treasure cards.
- `geomancy` — Abode Geomancy currently being processed.
- `scaling` — Geomancy damage-scaling configuration.

---

## `attacks.js`

### Functions

- `get_attack_config` — extracts attack configuration from a card.
- `get_attack_accuracy_details` — calculates attack roll, modifiers, and outcome.
- `get_power_modifier` — calculates attack Power modification.
- `apply_permanent_stat_changes` — applies permanent attack-result stat changes.
- `resolve_attack` — resolves the full attack sequence.

### Variables

- `config` — attack configuration.
- `defenderSpeed` — defender Speed used in accuracy.
- `rollBonus` — accuracy-roll bonus.
- `rolls` — attack dice results.
- `rollText` — formatted dice output.
- `attackAccuracy` — calculated accuracy result.
- `isCritical` — whether the attack critically hit.
- `attackPowerModifier` — calculated Power modifier.
- `defenseStat` — defender stat used for defense.
- `parsedDice` — parsed attack-dice configuration.
- `selfDamageResult` — self-damage result from a critical effect.
- `onHit` — hit-effect configuration.
- `onCrit` — critical-effect configuration.

---

## `damage.js`

### Functions

- `get_damage_to_mana_treasure` — finds the Treasure that absorbs damage with Mana.
- `get_damage_prevention_treasure` — finds damage-prevention Treasure.
- `apply_mana_damage_absorption` — pays Mana to absorb damage.
- `apply_damage_prevention_and_reflection` — applies prevention and reflection effects.
- `apply_next_spell_damage_modifier` — stores a modifier for the next Spell damage event.
- `apply_damage_reduction` — applies damage reduction from active effects.
- `resolve_damage_taken_triggers` — processes effects triggered by taking damage.
- `resolve_damage` — resolves damage after prevention, reduction, and reflection.
- `deal_damage` — applies normal damage to a player.
- `deal_spell_damage` — applies Spell damage with Spell-specific behavior.

### Variables

- `GAME_RULES` — imported game rules.
- `getAttackDamageBonus` — injected attack-damage calculation.
- `loseVitality` — injected Vitality-loss function.
- `spendMana` — injected Mana-spending function.
- `queueMonsterStatChoice` — injected stat-choice interaction.
- `queuePendingInteraction` — injected interaction queue.
- `formatSpellRoll` — injected Spell-roll formatter.
- `formatSpellDamageLog` — injected Spell-damage logger.
- `parseDiceExpression` — injected dice parser.
- `rollDiceForPlayer` — injected dice roller.
- `manaSpent` — Mana used for absorption.
- `reducedAmount` — damage after reductions.
- `adrenalineSlot` — Field slot containing Adrenaline.
- `preventionTreasure` — selected damage-prevention Treasure.
- `damage` — final damage amount.
- `vitalityBefore` — target Vitality before damage.
- `damageTaken` — actual Vitality loss.
- `reflection` — reflected damage configuration.
- `result` — resolved damage result.

---

## `card_engine.js`

### Functions

- `resolve_resource_effect` — resolves generic resource gain or loss.
- `resolve_stat_effect` — resolves generic stat changes.
- `get_terraform_and_align_options` — creates Terraform target and alignment choices.
- `get_shuffle_and_search_targets` — identifies valid shuffle/search targets.
- `get_card_choices` — creates indexed card choices.
- `get_search_choices` — creates indexed search choices.
- `take_card_choice` — validates and removes one chosen card.
- `take_search_choice` — search-specific wrapper around card selection.
- `take_card_choices` — validates and removes multiple chosen cards.
- `take_search_choices` — search-specific multiple-card wrapper.
- `shuffle_target` — shuffles an Abode or Geomancy target.
- `resolve_shuffle_and_search_effect` — shuffles a target and begins a search.
- `change_abode_alignment` — validates and performs generic Abode Terraforming.
- `change_monster_alignment` — validates and performs generic Monster alignment change.
- `resolve_terraform_and_align_effect` — performs Terraform followed by Monster alignment change.
- `resolve_discard_choice` — validates and resolves a discard target.
- `resolve_discard_and_damage_effect` — queues discard selection before damage.
- `resolve_healing_effect` — calculates generic healing.
- `count_unique_alignments` — counts unique alignments with presence.

### Variables

- `attacks` — imported attack helpers.
- `params` — card-effect parameters.
- `conditionAlignment` — required alignment for conditional effects.
- `resourceChoices` — valid resource options.
- `resource` — selected resource type.
- `amount` — resolved effect amount.
- `scalingAlignment` — alignment used for scaling.
- `duration` — stat-change duration.
- `choices` — available card choices.
- `choice` — selected card choice.
- `target` — selected target.
- `replacement` — selected replacement card.
- `selectedCard` — validated selected card.
- `selectedCards` — validated multi-card selection.
- `currentTargets` — currently valid discard targets.

---

## `battle.js`

### Functions

- `initialize_battle_board` — creates the Abode deck, deals center Abodes, resets Battle state, and starts the first Battle turn.
- `begin_battle_order_roll_off` — rolls for first-player order.
- `finish_battle` — handles Battle completion and winner/loser transitions.
- `advance_battle_turn` — advances to the next active player.
- `handle_battle_action` — routes Battle-specific actions.

### Variables

- `GAME_RULES` — game configuration.
- `cardDB` — card database.
- `random` — dice helpers.
- `decks` — deck helpers.
- `engine` — game-engine helpers.
- `push_log` — logger.
- `p` — player being initialized.
- `round` — Battle-order roll-off round.
- `p1Roll`, `p2Roll` — roll-off results.
- `defeatedPlayers` — players with zero Vitality.
- `loser` — defeated player.
- `outgoingPlayer` — player leaving the turn.
- `geomancy` — Geomancy card being played.
- `card` — selected card.
- `reliquaryIndex` — card index in Reliquary.
- `accepted` — whether an action was accepted.

---

## `engine.js`

`engine.js` is the central game engine.

### Abode and Field functions

- `get_alignment_counts` — counts alignment presence across the Field.
- `generic_destroy_to_reliquary` — destroys a card and moves it to Reliquary.
- `remove_top_geomancy` — removes the exposed Geomancy from an Abode.
- `shuffle_abode` — returns an Abode to the Abode deck and replaces it randomly.
- `shuffle_top_geomancy_into_heart` — moves exposed Geomancy to its owner’s Heart.
- `get_field_discard_targets` — creates valid Field and Geomancy discard targets.
- `get_shuffle_search_targets` — finds targets for Wish on Star.
- `get_space_shooter_targets` — finds valid Space Shooter targets.
- `get_typhoon_targets` — finds valid Typhoon targets.
- `count_present_abodes` — counts occupied Abode slots.
- `play_geomancy` — places a Geomancy onto an Abode.
- `discard_geomancy` — discards an owned exposed Geomancy.
- `change_monster_alignment` — changes a Monster alignment without XP cost.
- `set_abode_alignment` — replaces an Abode’s underlying alignment card.
- `get_available_abode_alignments` — computes alignments available for one Abode slot.

### Battle and card-placement functions

- `can_use_moai` — checks whether Mo’ai can be activated.
- `begin_moai_ability` — begins Mo’ai’s ability interaction.
- `initialize_battle_abilities` — initializes Battle ability counters and state.
- `resolve_automobile_overload` — resolves Automobile’s Mana-overload effect.
- `discard_from_hand` — discards a card from Hand.
- `set_card_face_down` — marks a Field card face down.
- `queue_geoglyph_choice` — queues Geoglyph’s discard-choice interaction.
- `discard_from_field` — discards a Field card.
- `get_battle_card_options` — calculates legal card-play targets.
- `place_card_on_field` — places a card into a Field slot.
- `is_treasure` — checks whether a card is a Treasure.
- `can_activate_field_card` — checks whether a Field card can activate.
- `activate_field_card` — activates a Field card.
- `perform_accuracy_check` — performs an attack accuracy check.

### Cost and interaction functions

- `get_effective_cost` — calculates a card’s effective cost.
- `can_pay_card_cost` — checks whether a player can pay a card cost.
- `get_card_costs` — returns normalized card costs.
- `get_cost_payment_options` — calculates valid resource-payment choices.
- `set_pending_interaction` — creates a pending interaction.
- `begin_heart_search` — starts a Monster Heart search.
- `search_heart_for_card` — removes a selected Heart card.
- `queue_pending_interaction` — queues an interaction behind existing triggers.
- `queue_after_current_triggers` — queues an interaction after current triggers resolve.
- `apply_discard_target` — applies a selected discard.
- `continue_after_discard` — resumes an effect after discard.
- `attempt_effect_discard` — validates and attempts an effect-driven discard.
- `get_moai_discard_targets` — finds Mo’ai discard targets.
- `queue_card_continuation` — stores a card-effect continuation.
- `resolve_wind_storm_targets` — resolves Wind Storm discard targets.
- `pay_card_cost` — pays a card cost.
- `pay_card_cost_with_resource` — pays a cost using a selected resource.
- `resume_suspended_interaction` — resumes a suspended interaction.

### Card-resolution functions

- `resolve_custom_card_effect` — routes custom card handlers.
- `find_card_reactions` — finds cards that can react to an effect.
- `begin_attack_ability` — begins an attack effect.
- `continue_card_resolution` — continues a multi-step card resolution.
- `resolve_card_effect` — resolves generic and custom card effects.
- `begin_card_resolution` — validates cost and begins card resolution.
- `play_interrupt_card` — plays an Interrupt during a reaction window.
- `pass_reaction` — passes on a reaction.
- `activate_counter` — activates a selected counter card.
- `activate_moai_from_reaction` — activates Mo’ai during a reaction.
- `resolve_pending_interaction` — resolves all pending interaction types.
- `can_pass_reaction` — checks whether a player can pass.
- `resolve_reaction` — resolves a reaction choice.
- `respond_to_reaction` — routes reaction responses.

### Variables

- `GAME_RULES` — global game rules.
- `random` — dice and replay helpers.
- `decks` — deck utilities.
- `createStats` — stats subsystem factory.
- `cardEngine` — generic card-effect helpers.
- `logs` — log-formatting helpers.
- `damage` — damage subsystem.
- `monsterEffects` — Monster-effect subsystem.
- `deckOperations` — deck-operation subsystem.
- `GAME_ALIGNMENTS` — valid alignment list.
- `get_alignment_counts` result — current alignment-presence snapshot.
- `priorCounts` — alignment counts before a change.
- `abode` — selected Abode.
- `deck` — Abode deck.
- `replacementIndex` — requested alignment’s deck index.
- `selectedIndex` — selected replacement-card index.
- `player` — acting player.
- `card` — card being resolved.
- `target` — selected effect target.
- `interaction` — active pending interaction.
- `payload` — client-provided interaction data.
- `alignment` — selected alignment.
- `options` — effect-resolution options.
- `resolved` — success/failure of a resolution.
- `opponentId` — opposing player ID.
- `amount` — effect amount.
- `stat` — affected statistic.
- `continuation` — suspended card-effect continuation.
- `sourceCard` — card creating an interaction.
- `targets` — legal target list.
- `choices` — legal choice list.

---

## `stats.js`

### Functions

- `modifyStat` — changes a stat while applying bounds.
- `increase_power` — increases Power.
- `decrease_power` — decreases Power.
- `increase_resolve` — increases Resolve.
- `decrease_resolve` — decreases Resolve.
- `increase_speed` — increases Speed.
- `decrease_speed` — decreases Speed.
- `lose_vitality` — reduces Vitality.
- `heal_vitality` — restores Vitality.
- `increase_max_vitality` — increases maximum Vitality.
- `sync_monster_resources_after_vitality_change` — synchronizes resource effects after Vitality changes.
- `get_passive_modifiers` — retrieves passive modifiers.
- `get_passive_bonus` — calculates a passive bonus.
- `get_attack_damage_bonus` — calculates attack-damage bonuses.
- `get_treasure_stat_bonus` — calculates Treasure stat bonuses.
- `get_effective_stats` — calculates final displayed stats.
- `gain_mana` — adds Mana and triggers related effects.
- `spend_mana` — removes Mana.
- `gain_faith` — adds Faith.
- `spend_faith` — removes Faith.
- `gain_gold` — adds Gold.
- `spend_gold` — removes Gold.
- `gain_xp` — adds XP with passive bonuses.
- `spend_xp` — removes XP.
- `get_active_alignment` — returns a Geomancy alignment or underlying Abode alignment.
- `get_monster_alignment_count` — calculates Monster alignment presence.
- `count_exposed_abode_alignments` — counts unmodified Abode alignments.
- `count_abode_field_alignments` — counts active Abode-Field alignments.
- `count_total_field_alignments` — counts Abodes plus Monster alignments.
- `count_effective_alignment` — counts Field alignment plus Treasure contribution.
- `apply_temp_stat` — applies a temporary stat modifier.
- `clear_temp_stats` — clears temporary stat modifiers.
- `apply_monster_stat_bonus` — applies a Monster-derived stat bonus.

### Variables

- `previousBonuses` — previous dynamic Monster bonuses.
- `nextBonuses` — recalculated dynamic bonuses.
- `monsterId` — current Monster identifier.
- `matchingAbodes` — Abodes matching an alignment.
- `effectiveStats` — calculated final stats.
- `resource` — Mana, Faith, Gold, or XP resource.
- `amount` — resource/stat amount.
- `modifier` — passive or dynamic modifier.
- `base` — base stat value.
- `current` — current stat value.
- `maximum` — maximum allowed stat value.

---

## `monster_effects.js`

### Functions

- `update_dynamic_monster_stats` — recalculates Monster stats from current Field state.
- `queue_monster_stat_choice` — queues a stat-selection interaction.
- `resolve_alignment_created_triggers` — processes newly created alignments.
- `change_alignment_with_ability` — implements Sleyeme’s alignment-changing ability.
- `activate_monster_ability` — routes Monster abilities such as Deva, Mo’ai, and Sleyeme.

### Variables

- `countTotalFieldAlignments` — injected Field-alignment counter.
- `countAbodeFieldAlignments` — injected Abode-alignment counter.
- `queuePendingInteraction` — injected interaction queue.
- `setPendingInteraction` — injected interaction setter.
- `beginMoaiAbility` — injected Mo’ai handler.
- `getActiveAlignment` — injected active-alignment lookup.
- `getAvailableAbodeAlignments` — injected Abode availability lookup.
- `bonusStats` — Monster stat-bonus definitions.
- `alignments` — valid alignment list.
- `previousBonuses` — prior dynamic bonuses.
- `nextBonuses` — new dynamic bonuses.
- `alignmentsCreated` — newly created alignment counts.
- `priorCounts` — alignment counts before the change.
- `targets` — Deva or discard targets.

---

## `spell_effects.js`

### Functions

- `resolve_scaled_spell_damage` — calculates Spell damage based on card scaling rules.

### Variables

- `countUniqueAlignments` — injected unique-alignment counter.
- `countEffectiveAlignment` — injected Field-presence counter.
- `alignments` — valid alignment list.
- `dealSpellDamage` — injected damage function.
- `scaling` — configured Spell scaling mode.
- `resolvedValue` — final scaled value.

---

## `item_effects.js`

### Functions

- `create_item_effects` — creates Item-effect handlers.
- `begin_item_interaction` — creates an Item interaction.
- `use_item` — validates and uses an Item.

### Variables

- `healVitality` — injected healing function.
- `parseDiceExpression` — injected dice parser.
- `rollDiceForPlayer` — injected dice roller.
- `item` — Item being used.
- `itemIndex` — Item inventory index.
- `extraTurn` — pending extra-turn bonus.
- `effect` — Item-effect configuration.
- `amount` — resolved effect amount.

---

## `raising.js`

### Functions

- `build_river_deck` — creates the River deck.
- `deal_initial_draft_pools` — deals initial Raising draft pools.
- `fill_river` — fills the River.
- `fill_item_market` — fills the Item market.
- `refresh_item_market` — replaces purchased Items.
- `is_final_raising_round` — checks whether Raising is ending.
- `wipe_river_to_discard` — moves River cards to discard.
- `reshuffle_river_discard_if_needed` — replenishes the River deck.
- `start_raising_phase` — initializes Raising.
- `advance_raising_turn` — advances the Raising turn.
- `skip_raising_phase` — skips Raising.
- `perform_work` — performs a Work action.
- `distribute_work` — distributes Work rewards between Gold and XP.
- `perform_rest` — performs a Rest action.
- `draft_river` — drafts a River card.
- `buy_item` — buys an Item.
- `level_up_stat` — spends XP to raise a stat.
- `transmute_alignment_during_raising` — spends XP to change Monster alignment.
- `draft_discard` — drafts a card from the discard.
- `transmute_monster_during_raising` — spends XP to replace the Monster.
- `fill_river` — exported wrapper for River filling.
- `fill_item_market` — exported wrapper for Item-market filling.

### Variables

- `GAME_RULES` — Raising rules.
- `cardDB` — card catalog.
- `decks` — deck utilities.
- `engine` — engine utilities.
- `push_log` — logger.
- `riverDeck` — available River cards.
- `riverDiscard` — discarded River cards.
- `itemDeck` — available Items.
- `itemMarket` — displayed Items.
- `player` — acting player.
- `endingPlayer` — player ending a turn.
- `extraTurn` — extra-turn action bonus.
- `rolls` — Work dice results.
- `d1`, `d2` — Work dice values.
- `isHealthy` — whether the player is at or near maximum Vitality.
- `hpBonus` — Work Vitality bonus.
- `goldAllocated` — Gold portion of Work reward.
- `xpAllocated` — XP portion of Work reward.
- `bonuses` — stat differences transferred during Monster transmutation.
- `newMonster` — replacement Monster.

---

## `gm.js`

### Functions

- `resolveStatePath` — resolves a dotted state path.
- `handleGMOverride` — validates and applies a GM state override.

### Variables

- `GAME_RULES` — game rules.
- `push_log` — logger.
- `overrideType` — selected GM override type.
- `targetPlayerId` — target player.
- `stat` — target stat.
- `value` — new stat value.
- `target` — target player object.
- `playerPaths` — valid player-state paths.
- `allowedSources` — valid source paths.
- `allowedTargets` — valid target paths.
- `sourceArray` — resolved source array.
- `targetArray` — resolved target array.
- `card` — moved or modified card.
- `sourceIsField` — whether the source is a Field.
- `targetIsField` — whether the target is a Field.

---

## `mulligan.js`

### Variables

- `MULLIGAN_ITEM_ID` — Item ID for the Mulligan Cube.

### Functions

- `has_mulligan_cube` — checks whether a player owns a Mulligan Cube.
- `get_mulligan_rolls` — gets rolls eligible for reroll.
- `get_mulligan_eligible_player` — determines who may use a Mulligan Cube.
- `create_mulligan_interaction` — creates the Mulligan prompt.
- `is_valid_mulligan_roll` — validates a selected reroll index.

### Local variables

- `skipped` — players who declined a reroll.
- `eligible` — player eligible for a reroll.
- `roll` — individual captured roll.
- `interaction` — Mulligan interaction object.

---

## `logs.js`

### Variables

- `SPELL_DAMAGE_LOG_TEMPLATES` — Spell-damage log templates.
- `CARD_LOG_TEMPLATES` — card-effect log templates.
- `formattedRolls` — formatted dice-roll strings.
- `totalText` — formatted total.
- `targetName` — log target name.
- `sourceName` — log source name.

### Functions

- `format_log_message` — expands a log template.
- `push_log` — appends a message to the combat log.
- `format_roll` — formats dice results.
- `format_spell_roll` — formats Spell dice.
- `format_attack_roll` — formats Attack dice.
- `format_attack_accuracy` — formats accuracy results.
- `format_attack_log` — formats full Attack logs.
- `format_spell_damage_log` — formats Spell-damage logs.
- `log_card_effect` — records generic card effects.

---

## `server.js`

### Functions

- `captureTurnStart` — stores a turn-start state snapshot.
- `undoTurn` — restores a turn-start snapshot.
- `detachSocketFromRoom` — removes a socket from its room and deletes empty rooms.
- `initializeGame` — creates a new game state.
- `playerStateView` — creates a privacy-filtered state view.
- `emitRoomState` — emits views to both players.
- `getValidatedDeckSubmission` — validates a submitted Monster deck.
- `processPlayerAction` — validates and routes player actions.
- Socket connection handlers — manage joining, leaving, disconnecting, and actions.

### Variables

- `GAME_RULES` — game rules.
- `cardDB` — card database.
- `random` — dice/replay helpers.
- `decks` — deck helpers.
- `engine` — engine API.
- `raising` — Raising API.
- `rooms` — active room-state map.
- `roomPlayers` — room-to-socket presence map.
- `turnStartSnapshots` — undo snapshots.
- `diceReplaySnapshots` — Mulligan/replay snapshots.
- `app` — Express application.
- `server` — HTTP server.
- `io` — Socket.IO server.
- `DEFAULT_ROOM_CODE` — default room identifier.
- `FACE_DOWN_CARD_BACK_IMAGES` — available card-back images.
- `FACE_DOWN_CARD_BACK_OPTIONS` — named card-back choices.
- `raisingMainActions` — actions counted as Raising main actions.
- `presence` — connected sockets in a room.
- `state` — current room state.
- `player` — acting player.
- `request` — incoming action request.
- `action` — requested action name.
- `payload` — action data.
- `acknowledge` — Socket.IO acknowledgement callback.
- `preActionSnapshot` — state before the action.
- `restoredState` — state restored for replay or undo.
- `replay` — replay metadata.
- `rollReplay` — captured-roll replay data.

---

## `abode-client/src/App.jsx`

### Module variables

- `SOCKET_SERVER_URL` — backend URL.
- `DEFAULT_ROOM_CODE` — default room text.
- `UI_COLORS` — UI color map.
- `BATTLE_HIGHLIGHTS` — legal-target colors.
- `FACE_DOWN_CARD_BACK_OPTIONS` — card-back choices.
- `GM_MODE_AVAILABLE` — whether GM mode is available in development.
- `ABODE_IMAGES` — alignment-to-Abode-image map.

### Components and functions

- `AlignmentText` — renders colored alignment text.
- `MonsterCard` — renders a selectable Monster card.
- `GMStatAdjust` — renders GM stat increment/decrement controls.
- `StatDisplay` — renders one stat and optional GM controls.
- `renderHP` — renders current and maximum Vitality.
- `getHeartCount` — chooses which Heart count to show.
- `hasOpponentDamageTarget` — checks whether a card requires an opponent target.
- `MonsterStatsPanel` — renders Monster statistics and ability controls.
- `MonsterAbilityControls` — renders Battle Monster ability controls.
- `MonsterSelectionOverlay` — renders Monster selection.
- `DiscardDraftOverlay` — renders discard drafting.
- `WorkDistributionOverlay` — distributes Work rewards.
- `DeckBuildingOverlay` — handles Heart and Sideboard selection.
- `CombatLog` — renders combat-log entries.
- `App` — main application component.

### App React state and derived values

- `socket` — active Socket.IO connection.
- `roomCode` — current room code.
- `selectedRole` — current player role.
- `gameState` — latest server state.
- `selectedHandIdx` — selected Hand card index.
- `placementFieldIndex` — selected destination Field slot.
- `fieldActionIndex` — Field-card action target.
- `geomancyActionIndex` — exposed Geomancy action target.
- `gmMode` — whether GM controls are active.
- `gmSelectedCard` — card selected for GM movement.
- `selectedStat` — Raising stat selected for level-up.
- `selectedAlign` — selected Monster alignment.
- `showDiscard` — whether the discard-draft overlay is open.
- `showTransmute` — whether the Monster-transmutation overlay is open.
- `resetStatus` — reset-operation status text.
- `actionError` — latest action error.
- `role` — alias for selected player role.
- `myState` — current player’s state.
- `oppState` — opponent’s state.
- `isMyTurn` — whether it is the current player’s turn.
- `canTakeMainAction` — whether a main action can be taken.
- `canDraftThisTurn` — whether River drafting is available.
- `transmutationOptions` — valid replacement Monsters.
- `canUseItems` — whether Item use is legal.
- `selectedBattleOptions` — legal targets for the selected card.
- `selectedCard` — currently selected Hand card.
- `selectedDamageTarget` — whether the card needs an opponent target.
- `itemCost` — parsed Item cost.
- `canAfford` — whether the player can afford an Item.
- `cardOptions` — server-calculated card-play options.
- `cardCostColor` — UI color for card affordability.

### App functions

- `joinRoom` — joins a room as a player role.
- `sendAction` — sends a player action.
- `sendConfirmedAction` — sends an action with confirmation/status handling.
- `resetGame` — resets the game.
- `undoTurn` — requests turn undo.
- `handleCardClick` — handles card selection and action routing.
- `moveGmCard` — moves a card through GM controls.
- `onAlignChange` — updates the selected alignment.
- `handleSubmit` — submits Work distribution.
- `isInHeart` — checks whether a draft card is selected for the Heart.
- `submit` — submits deck-building choices.
- `setShowDiscard` and `setShowTransmute` handlers — open and close overlays.
- Socket connection effect — subscribes to state updates and errors.

---

## `abode-client/src/CardTiles.jsx`

### Variables

- `UI_COLORS` — UI color map.
- `BATTLE_HIGHLIGHTS` — target/highlight colors.
- `FACE_DOWN_IMAGE` — default card-back image.
- `hoverTimer` — delayed hover-preview timer.
- `cardIsFaceDown` — whether a card is hidden.
- `displayedCost` — formatted cost.
- `displayedType` — card type.
- `displayedEffect` — card description or effect.
- `baseStyle` — shared card CSS.
- `preview` — hover-preview position.
- `cardsIdentity` — selection-reset identity.
- `internalSelectionState` — uncontrolled selection state.
- `isControlled` — whether selection is externally controlled.
- `internalSelectedKeys` — internally selected keys.
- `selection` — effective selected keys.
- `effectiveMax` — effective selection maximum.
- `selectionEnabled` — whether selection is active.
- `selectedCards` — selected card entries.
- `canConfirm` — whether selection can be confirmed.

### Functions and components

- `formatCardCost` — formats card costs.
- `GameCard` — renders a card, card back, image, and hover preview.
- `clearHoverTimer` — clears the hover timer.
- `handleMouseEnter` — begins a delayed hover preview.
- `handleMouseLeave` — clears the hover preview.
- `CardTileGrid` — renders selectable card tiles.
- `updateSelection` — updates controlled or internal selection.
- `toggleCard` — selects or deselects a card.
- `confirm` — confirms a valid selection.

---

## `abode-client/src/PendingInteractionOverlay.jsx`

### Components and functions

- `PendingInteractionOverlay` — renders the interaction modal.
- `ReactionPrompt` — handles reaction-card choices.
- `ResourceChoicePrompt` — selects one resource.
- `ResourceMultiChoicePrompt` — selects multiple resources.
- `StatChoicePrompt` — selects a stat.
- `TreasureAlignmentPrompt` — chooses a Treasure alignment.
- `HyperSpeedPrompt` — resolves Hyper-Speed.
- `CardCostResourcePrompt` — chooses a resource for card payment.
- `TerraformAndAlignPrompt` — handles Alchemical Transmutation.
- `ShuffleAndSearchTargetPrompt` — selects a shuffle target.
- `HeartSearchPrompt` — selects a Monster Heart card.
- `MonsterAbilityPrompt` — handles Monster ability interactions.
- `FieldCardActionPrompt` — activates or discards a Field card.
- `MulliganRollPrompt` — chooses a Mulligan reroll.
- `ItemStatChoicePrompt` — chooses an Item stat.
- `MonsterFanPrompt` — handles Monster Fan choices.
- `ItemCardChoicePrompt` — chooses an Item card.
- `VariableManaCostPrompt` — chooses variable Mana payment.
- `ManaBurnStatPrompt` — chooses Mana Burn’s stat.
- `ExtinguishVitalityPrompt` — chooses Extinguish Life Vitality payment.
- `ChoiceEffectPrompt` — handles generic multi-choice effects.
- `TyphoonAbodePrompt` — chooses Typhoon Abodes.
- `TyphoonDiscardPrompt` — chooses Typhoon discard.
- `CounterAttackSearchPrompt` — chooses a Counter Attack card.
- `TargetSelectionPrompt` — handles generic target selection.
- `renderInteractionPrompt` — selects the correct prompt component.

### Interaction state variables

- `isTargetPlayer` — whether the current player owns the interaction.
- `containerStyle` — overlay-container styles.
- `panelStyle` — overlay-panel styles.
- `resources` — selected resource list.
- `stats` — available stat choices.
- `alignments` — available alignment choices.
- `alignment` — selected alignment.
- `selectedAlignment` — currently valid alignment.
- `terraformAlignment` — selected Deva Terraform alignment.
- `slots` — selected Abode slots.
- `choices` — selected generic choices.
- `targets` — selected targets.
- `variableMana` — selected variable Mana amount.
- `vitality` — selected Vitality payment.
- `selectedCardIndex` — selected card index.
- `selectedTarget` — selected target.
- `isSpaceShooter` — whether the interaction is Space Shooter.
- `toggle` and `toggleTarget` — selection handlers.

---

## `abode-client/src/main.jsx`

### Variables

- `root` — DOM root element returned by `document.getElementById('root')`.

### Functions and components

- `App` — rendered React application.
- `StrictMode` — React development-mode wrapper.

---

## Important conclusions

The main genuinely new game-level additions from the recent work are:

- `baseAlignment` — the canonical Abode property.
- `get_available_abode_alignments()` — computes finite-deck alignment availability.
- `availableAlignments` — target-specific interaction data.
- `set_abode_alignment()` — performs selected Abode-card replacement.
- `resolve_terraform_and_align_effect()` — composes Terraform and Monster alignment changes.

The remaining variables are mostly:

- Existing game-state variables.
- Function parameters and temporary calculation values.
- React state representing existing UI concepts.
- Dependency-injection aliases connecting subsystems.

---

## Duplicate and overlapping symbols audit

This section distinguishes four different cases:

1. **Exact duplicate name** — the same identifier is declared in more than one production file.
2. **Functional duplicate** — different names implement substantially the same operation.
3. **Wrapper or adapter overlap** — one function validates, delegates to, or exposes another function.
4. **Intentional repeated local name** — common names such as `state` or `player` are reused as parameters in separate scopes and are not shared variables.

### Exact duplicate function names

| Name | Locations | Assessment |
|---|---|---|
| `change_monster_alignment` | `card_engine.js`, `engine.js` | The most important overlap. `engine.js` performs the core mutation. `card_engine.js` validates the requested alignment and delegates to the engine service. These are not two independent mutation algorithms, but the public names are confusing because the adapter has the same name as the underlying operation. |
| `fill_river` | `decks.js`, `raising.js` | `decks.js` contains the deck-operation implementation. `raising.js` declares a wrapper that calls `engine.fill_river(state)`. This is a duplicate name and a redundant forwarding layer, not a second implementation. |
| `undoTurn` | `server.js`, `abode-client/src/App.jsx` | These operate at different layers. The server function restores the saved room snapshot; the client function sends the `UNDO_TURN` action. They are the same user operation represented once on each side of the network boundary. |
| `toggle` | `abode-client/src/PendingInteractionOverlay.jsx` | Three component-local functions use this name: resource selection, generic choice selection, and Typhoon slot selection. They are separate closures, but each performs the same general select/deselect operation. The name is locally valid but not descriptive. |

### Functionally overlapping operations

| Operation | Functions | Assessment |
|---|---|---|
| Change a Monster’s alignment | `engine.js:change_monster_alignment`, `card_engine.js:change_monster_alignment`, `monster_effects.js:change_alignment_with_ability`, `raising.js:transmute_alignment_during_raising` | There is one core mutation in `engine.js`. The `card_engine.js` function is an adapter; `monster_effects.js` adds Sleyeme-specific Battle validation, trigger comparison, and logging; `raising.js` adds the 15-XP Raising cost and logging. The behavior is related, but the cost and rules differ by context. |
| Change an Abode’s alignment | `engine.js:set_abode_alignment`, `card_engine.js:change_abode_alignment`, `engine.js:shuffle_abode`, `monster_effects.js` Deva Terraform setup | `set_abode_alignment` performs the finite-deck replacement. `change_abode_alignment` validates and delegates. `shuffle_abode` performs a random replacement for a different card effect. Deva uses the same replacement operation through the interaction flow. |
| Fill the River | `decks.js:createDeckOperations().fill_river`, `raising.js:fill_river`, `engine.js:fill_river` | There is one deck-operation implementation. `raising.js` forwards to the engine, and `engine.js` exposes the injected deck-operation function. This is layered exposure of one behavior, not three implementations. |
| Select card choices | `card_engine.js:get_card_choices`, `get_search_choices` | `get_search_choices` is a direct alias/wrapper for `get_card_choices`; it adds no behavior. |
| Remove one selected card | `card_engine.js:take_card_choice`, `take_search_choice` | `take_search_choice` directly delegates to `take_card_choice`; it adds no behavior. |
| Remove multiple selected cards | `card_engine.js:take_card_choices`, `take_search_choices` | `take_search_choices` directly delegates to `take_card_choices`; it adds no behavior. |
| Shuffle targets | `engine.js:shuffle_abode`, `shuffle_top_geomancy_into_heart`, `card_engine.js:shuffle_target` | `shuffle_target` is a dispatcher/validator. The two engine functions perform different target mutations: Abode replacement versus moving exposed Geomancy into a player’s Heart. They share target-routing responsibility but are not interchangeable. |
| Turn-start processing | `decks.js:start_battle_turn`, `decks.js:continue_turn_start`, `decks.js:draw_at_turn_start`, `battle.js:initialize_battle_board`, `battle.js:advance_battle_turn` | These functions all participate in starting or advancing a turn. They are sequential responsibilities, not duplicate implementations. `battle.js` controls turn flow; `decks.js` resolves turn-start effects and drawing. |
| Resource/stat mutation | `stats.js` functions such as `heal_vitality`, `gain_mana`, and `gain_xp`; corresponding `engine.js` exports | `engine.js` imports and re-exports the `stats.js` functions. These are aliases, not duplicate definitions. |
| Deck utilities | `decks.js:shuffle_array`, `mill_cards`, and `create_card_deck`; corresponding `engine.js` exports | `engine.js` exposes the deck functions for the rest of the server. The implementation exists only in `decks.js`. |

### Duplicate or repeated variable names

#### Shared module references

These names are declared in several server modules because each module imports the same shared dependency:

- `GAME_RULES` — imported from `constants.js` in `engine.js`, `decks.js`, `raising.js`, `battle.js`, and `server.js`. These are references to the same rules object.
- `cardDB` — imported from `cards.js` in `raising.js`, `battle.js`, and `server.js`. These are references to the same card database.
- `decks` — imported in `engine.js`, `raising.js`, `battle.js`, and `server.js`. These are references to the same deck module.
- `engine` — imported in `raising.js`, `battle.js`, and `server.js`. These are references to the same central engine module.
- `random` — imported in `engine.js`, `raising.js`, `battle.js`, and `server.js`. These are references to the same random/dice module.
- `push_log` — imported in most server-side modules. This is the shared logging function.

These are not duplicate state variables. Renaming them would only make imports inconsistent unless the project adopted a deliberate naming convention.

#### Repeated client constants

- `UI_COLORS` appears in `App.jsx` and `CardTiles.jsx`.
- `BATTLE_HIGHLIGHTS` appears in `App.jsx` and `CardTiles.jsx`.

Both files read the same values from the shared client constants module. They are duplicated local aliases, not duplicated color definitions.

#### Repeated generic parameters and locals

The following names occur frequently in independent function scopes:

- `state` — current game state.
- `player` — the player being acted on.
- `playerId` — a player identifier.
- `card` — the card currently being processed.
- `target` — the selected game target.
- `amount` — a resource, damage, healing, or stat amount.
- `alignment` — the selected alignment.
- `choices` — available or selected choices.
- `interaction` — a pending interaction.
- `rolls` — dice results.
- `index` — an array index.
- `source` — the effect or object that caused an operation.
- `result` — a computed operation result.

These are ordinary function parameters or local temporaries. They do not refer to one shared variable and are not duplicate state. Their repeated use is appropriate where the surrounding function makes the meaning clear.

#### Same-name local selection handlers

`PendingInteractionOverlay.jsx` contains three separate `toggle` closures:

- Resource selection in `ResourceMultiChoicePrompt`.
- Generic choice selection in `ChoiceEffectPrompt`.
- Abode-slot selection in `TyphoonAbodePrompt`.

They perform analogous array-selection logic but operate on different state variables. They are local duplicates of a small UI pattern rather than shared application state.

### Findings

The clearest maintainability issues are:

1. `card_engine.js:change_monster_alignment` has the same name as the engine mutation it wraps.
2. `raising.js:fill_river` is an unnecessary same-name forwarding wrapper.
3. `get_search_choices`, `take_search_choice`, and `take_search_choices` add no behavior beyond their generic card-choice counterparts.
4. The three `toggle` closures repeat the same selection pattern.
5. `engine.js` intentionally re-exports several functions implemented by `stats.js` and `decks.js`; these are aliases, not duplicate logic.

No separate second implementation of the core Monster alignment mutation, Abode replacement mutation, River filling, or resource mutation was found. The main duplication is naming and adapter layering rather than conflicting game logic.
