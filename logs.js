// Formatting helpers and templates for game and combat log messages.
const ATTACK_LOG_TEMPLATES = {
  attack: 'Player {playerId} used {attackName}: {accuracy}{damageRoll}. Player {targetId} took {damage} attack damage; Vitality {before} → {after}{outcome}.{selfDamage}',
  accuracy: 'd20 rolled {roll}{rollBonus}{speedFormula} − Speed {defenderSpeed} = {result} ({outcome})',
  damageRoll: '; {roll}',
  selfDamage: ' Player {playerId} also took {damage} self damage; Vitality {before} → {after}.'
};

const SPELL_DAMAGE_LOG_TEMPLATES = {
  rolled: 'Player {playerId} cast {spellName}: {roll}{details}. Player {targetId} took {damage} spell damage; Vitality {before} → {after}{outcome}.',
  flat: 'Player {playerId} cast {spellName}{details}. Player {targetId} took {damage} spell damage; Vitality {before} → {after}{outcome}.',
  damageOnly: 'Player {targetId} took {damage} spell damage; Vitality {before} → {after}{outcome}.',
  windStormDetails: 'destroyed {count} cards',
  spaceShooterDetails: 'displaced {count} field cards'
};

const LOG_MESSAGES = {
  gameStarted: () => 'Game Started. Select your Monster.',
  monsterSelected: ({ playerId, monsterName }) => `Player ${playerId} selected ${monsterName}.`,
  raisingStarted: () => 'Raising Phase Begun. Spring, Round 1.',
  extraRaisingTurn: ({ playerId }) => `Player ${playerId} took an extra Raising turn.`,
  winterEnded: () => 'Winter ended. Construct your Monster Hearts.',
  seasonAdvanced: ({ season }) => `Season advanced to ${season}. River refreshed.`,
  raisingSkipped: () => 'Raising Phase skipped. Construct your Monster Hearts.',
  workRolled: ({ playerId, first, second }) => `Player ${playerId} rolled for work: ${first} & ${second}. Waiting for distribution.`,
  workCompleted: ({ playerId, fatigue, gold, xp, xpBonus, wellRestedBonus }) => (
    `Player ${playerId} took -${fatigue} HP and gained ${gold}G / ${xp}XP`
    + (xpBonus > 0 ? ` (+${xpBonus} XP passive bonus)` : '')
    + (wellRestedBonus > 0 ? ` (+${wellRestedBonus} Work reward from Well Rested)` : '')
    + '.'
  ),
  forcedRest: ({ playerId, healAmount }) => `Player ${playerId} collapsed from exhaustion! Forced to rest for +${healAmount} HP and lost a turn!`,
  rested: ({ playerId, healAmount }) => `Player ${playerId} rested for +${healAmount} HP.`,
  mainRaisingActionTaken: ({ playerId }) => `Player ${playerId} has already taken their main Raising action this turn.`,
  draftedRiver: ({ playerId, cardName }) => `Player ${playerId} drafted ${cardName} from the River.`,
  invalidPurchaseCost: ({ itemName }) => `${itemName} has an invalid purchase cost.`,
  inventoryFull: ({ playerId, maxItems }) => `Player ${playerId} cannot hold more than ${maxItems} items.`,
  cannotAfford: ({ playerId, itemName, cost }) => `Player ${playerId} cannot afford ${itemName} (${cost}).`,
  boughtItem: ({ playerId, itemName, cost }) => `Player ${playerId} bought ${itemName} for ${cost}.`,
  leveledUp: ({ playerId, stat }) => `Player ${playerId} leveled up ${stat.toUpperCase()}.`,
  transmutedMonster: ({ playerId, monsterName }) => `Player ${playerId} transmuted into ${monsterName}!`,
  transmutedAlignment: ({ playerId, alignment }) => `Player ${playerId} transmuted alignment to ${alignment}.`,
  draftedDiscard: ({ playerId, cardName }) => `Player ${playerId} drafted ${cardName} from Discard.`,
  battleInitialized: ({ battleNumber, firstPlayer }) => `Battle ${battleNumber} initialized. Player ${firstPlayer} goes first.`,
  turnOneImmunity: () => 'Monsters are immune to damage on Turn 1.',
  battleOrderRoll: ({ round, p1Roll, p2Roll }) => `Battle order roll ${round}: Player p1 rolled ${p1Roll}; Player p2 rolled ${p2Roll}.`,
  battleOrderWinner: ({ playerId }) => `Player ${playerId} won the roll-off and chooses who goes first.`,
  battleOrderTie: () => 'Battle order roll tied; rolling again.',
  battleWon: ({ playerId, battleNumber }) => `Player ${playerId} won Battle ${battleNumber}.`,
  matchWon: ({ playerId, p1Wins, p2Wins }) => `Player ${playerId} won the match ${p1Wins}-${p2Wins}.`,
  battleLoserDraft: ({ playerId }) => `Player ${playerId} may draft one bonus card and choose who goes first in the next Battle.`,
  freeplayStarted: ({ playerId }) => `Freeplay drafting begins. Player ${playerId} has the first turn and may finish drafting on their turn.`,
  turnAdvanced: ({ turnNumber }) => `--- Turn ${turnNumber} ---`,
  cardsDrawn: ({ playerId, count }) => `Player ${playerId} drew ${count} cards at turn start.`,
  reliquaryReshuffled: ({ playerId, penalty }) => `Player ${playerId} reshuffled their Reliquary and took ${penalty} vitality fatigue penalty.`,
  forcedDamage: ({ playerId, amount }) => `Player ${playerId} suffered ${amount} forced damage at turn start.`,
  cardPlayed: ({ playerId, cardName }) => `Player ${playerId} played ${cardName}.`,
  cardDiscardedFromField: ({ playerId }) => `${playerId} discarded a field card to the Reliquary.`,
  cardDiscardedFromHand: ({ playerId }) => `${playerId} discarded a card from hand to the Reliquary.`,
  geomancyPlayed: ({ playerId, cardName, abodeNumber }) => `${playerId} played ${cardName} on Abode ${abodeNumber}.`,
  freeplayTurnEnded: ({ playerId }) => `Player ${playerId} ended their freeplay drafting turn.`,
  heartLocked: ({ playerId }) => `Player ${playerId} locked in their Monster Heart.`,
  bonusCardDrafted: ({ playerId, cardName }) => `Player ${playerId} drafted ${cardName} as their Battle-loser bonus card.`,
  nextBattleOrderChosen: ({ playerId, firstPlayer }) => `Player ${playerId} chose Player ${firstPlayer} to go first next Battle.`,
  freeplayCardDrafted: ({ playerId, cardName }) => `Player ${playerId} added ${cardName} to their freeplay draft pool.`,
  freeplayFinished: ({ playerId }) => `Player ${playerId} finished freeplay drafting. Build your Hearts for the next Battle.`,
  freeplayContinued: ({ playerId, p1Wins, p2Wins }) => `Player ${playerId} continued into freeplay. The match score is now locked at ${p1Wins}-${p2Wins}.`,
  fragrance: ({ playerId, amount }) => `Player ${playerId}'s Fragrance healed ${amount} Vitality and granted ${amount} XP.`,
  sleyemeAlignment: ({ playerId, alignment }) => `Player ${playerId} changed Sleyeme’s Alignment to ${alignment}.`,
  itemEmptyRiver: ({ playerId, itemName, source }) => `Player ${playerId} used ${itemName}, but the ${source} was empty.`,
  seafoodMealBonus: ({ playerId }) => `Player ${playerId} healed to maximum Vitality and gained +3 to each die on their next roll/check.`,
  gourmetMealNoEffect: ({ playerId }) => `Player ${playerId} used Gourmet Meal outside the Raising phase; it had no effect.`,
  itemNoUsableEffect: ({ itemName }) => `${itemName} does not have a usable effect yet.`,
  itemUsed: ({ playerId, itemName }) => `Player ${playerId} used ${itemName}.`,
  cardResolved: ({ playerName, cardName }) => `${playerName} resolved ${cardName}.`
  ,reactionWindow: ({ playerId }) => `Reaction window opened for Player ${playerId}.`
  ,fieldCardActivated: ({ playerId, cardName }) => `${playerId} activated ${cardName} from the field.`
  ,fieldCardDiscarded: ({ playerId, cardName }) => `Player ${playerId} discarded their ${cardName} from the Field.`
  ,heartSearchEmpty: ({ playerId }) => `${playerId} had no cards in their Heart to search.`
  ,responseWindowOnly: ({ cardName }) => `${cardName} can only be activated during its response window.`
  ,damageResponseOnly: ({ cardName }) => `${cardName} activates when its owner takes damage.`
  ,unimplementedHandler: ({ handlerName, cardName }) => `WARNING: Custom handler '${handlerName}' for ${cardName} is not implemented yet.`
  ,mahoragaDamage: () => 'Mahoraga dealt 1 Spell damage for casting its first Spell this turn.'
  ,cardDeclared: ({ playerId, cardName, opponentId }) => `${playerId} declared ${cardName}. ${opponentId} may respond.`
  ,insufficientResources: ({ playerId, cardName }) => `${playerId} does not have enough resources to play ${cardName}.`
  ,fallbackPipeline: ({ cardName }) => `Card ${cardName} executed standard custom/fallback pipeline.`
  ,bombTrapRoll: ({ playerId, sourceId, result }) => `${playerId}'s Bomb Trap rolled d20 - ${sourceId}'s Resolve: ${result}.`
  ,negatedCard: ({ playerId, required, resource, cardName }) => `${playerId} paid ${required} ${resource} to negate ${cardName}.`
  ,unpaidNegation: ({ playerId, required, resource, cardName }) => `${playerId} could not pay ${required} ${resource}; ${cardName} resolves.`
  ,noAttackCards: ({ playerId }) => `${playerId} had no Attack cards in their Monster Heart.`
  ,counterDamage: ({ counterName, damage, targetId }) => `${counterName} dealt ${damage} Spell Damage to ${targetId}.`
  ,counterActivated: ({ playerId, counterName }) => `${playerId} activated ${counterName}.`
  ,typhoonDiscard: ({ playerId, cardName, faceDown }) => faceDown
    ? `${playerId} discarded a face-down card with Typhoon.`
    : `${playerId} discarded ${cardName} with Typhoon.`
  ,mimicDeclined: ({ playerId }) => `${playerId} declined Mimic’s Battle-start search.`
  ,mimicSearched: ({ playerId }) => `${playerId} searched Mimic’s Heart and set a card face down.`
  ,djinnSearched: ({ playerId }) => `${playerId} searched Djinn’s Heart for two cards instead of drawing.`
  ,djinnStats: ({ playerId }) => `${playerId} used Djinn’s Wish to gain two stat increases.`
  ,ayuyuStat: ({ playerId, stat }) => `${playerId} increased ${stat} with Ayuyu’s Go Fish.`
  ,monsterAbilityDiscard: ({ playerId, cardName, faceDown }) => faceDown
    ? `${playerId} discarded a face-down card with a Monster Ability.`
    : `${playerId} discarded ${cardName} with a Monster Ability.`
  ,laddyPrevented: ({ playerId }) => `${playerId} paid 2 Vitality with Monolith Guard to prevent a discard.`
  ,laddyDeclined: ({ playerId }) => `${playerId} declined Monolith Guard; the discard resolved.`
  ,moaiSet: ({ playerId, cardName }) => `${playerId} set ${cardName} face down from Mo’ai’s Reliquary.`
  ,toxicSpores: ({ playerId }) => `${playerId} triggered Toxic Spores.`
  ,monsterFanDiscard: ({ playerId, count }) => `${playerId} discarded ${count} card(s) from the River with Monster Fan.`
  ,itemDrafted: ({ playerId, cardName, itemName }) => `${playerId} drafted ${cardName} with ${itemName}.`
  ,itemStatChanged: ({ playerId, direction, stat, itemName }) => `${playerId} ${direction} ${stat} with ${itemName}.`
  ,adrenaline: ({ playerId, amount, stat }) => `${playerId}'s Adrenaline granted +${amount} ${stat}.`
  ,counterAttack: ({ playerId, attackName }) => `${playerId} performed ${attackName} off-turn with Counter Attack.`
  ,cardPlaced: ({ playerId, cardName, fieldSlot, faceDown }) => `${playerId} placed ${faceDown ? 'a face-down card' : cardName} in field zone ${fieldSlot}.`
  ,moaiActivated: ({ playerId, count, max }) => `${playerId} activated Mo’ai’s Secrets of Mo’ai (${count}/${max}).`
  ,automobileOverload: ({ mana, threshold }) => `Automobile lost ${mana} Mana and Vitality after reaching ${threshold} Mana; its turn ends.`
  ,bombTrapMiss: ({ sourceId, cardName, sourceSpeed, targetSpeed, targetId, vitality }) => `Player ${sourceId} used ${cardName}: d20 rolled 0 + Speed ${sourceSpeed} − Speed ${targetSpeed} = 0 (MISS). Player ${targetId} took 0 attack damage; Vitality ${vitality} → ${vitality}.`
  ,hyperSpeedNegated: ({ playerId }) => `${playerId} rolled 20 with Hyper-Speed and negated the damage.`
  ,hyperSpeedFailed: ({ playerId, roll }) => `${playerId} rolled ${roll} with Hyper-Speed; the damage resolves.`
  ,heartCardAdded: ({ playerId, cardName, sourceName }) => `${playerId} searched their Heart and added ${cardName} to their hand with ${sourceName}.`
  ,resourceGained: ({ playerId, amount, resource, cardName }) => `${playerId} gained ${amount} ${resource} from ${cardName}.`
  ,resourceDraw: ({ playerId, resources, cardName, count }) => `${playerId} paid ${resources} to ${cardName} and drew ${count} card(s).`
  ,manaBurn: ({ playerId, amount, stat, targetId }) => `${playerId} drained ${amount} ${stat} from ${targetId} with Mana Burn.`
  ,treasureAlignment: ({ playerId, alignment, cardName }) => `${playerId} chose ${alignment} for ${cardName}.`
  ,geoglyphChoice: ({ playerId, cardName, choice, amount }) => `${playerId} chose for ${cardName} to ${choice} the next Spell damage by ${amount}.`
  ,ichorUsed: ({ playerId, vitality }) => `Player ${playerId} used Ichor to revive at ${vitality} Vitality.`
  ,ichorDeclined: ({ playerId }) => `Player ${playerId} declined to use Ichor.`
  ,monsterStatIncreased: ({ playerId, stat, source }) => `${playerId} increased ${stat} with ${source}.`
  ,devaTerraform: ({ playerId, element }) => `${playerId} paid 2 Faith to Terraform an Abode to ${element}.`
  ,fieldCardWithEffectDiscarded: ({ playerId, cardName, effectName, faceDown }) => faceDown
    ? `${playerId} discarded a face-down card from the Field with ${effectName}.`
    : `${playerId} discarded ${cardName} from the Field with ${effectName}.`
  ,gmStatOverride: ({ sourceLabel, playerId, stat, value }) => `[${sourceLabel}] Player ${playerId}'s ${stat} forcefully set to ${value}.`
  ,gmMovedCard: ({ sourceLabel, cardName, sourcePath, targetPath }) => `[${sourceLabel}] Moved card ${cardName} from ${sourcePath} to ${targetPath}.`
  ,testCardAdded: ({ playerId, cardName }) => `Player ${playerId} added ${cardName} from the test library to their hand.`
  ,testAbodeSet: ({ slot, element }) => `[TEST] Set Abode ${slot} to ${element}.`
  ,testItemMoved: ({ itemName, direction, playerId }) => `[TEST] ${itemName} ${direction} Player ${playerId}’s inventory.`
};

const format_log_message = (key, params = {}) => {
  const message = LOG_MESSAGES[key];
  if (!message) throw new Error(`Unknown log message key: ${key}`);
  return message(params);
};

const push_log = (state, key, params = {}, pId = null, important = false) => {
  state.combatLog.push({ text: format_log_message(key, params), pId, ...(important ? { important: true } : {}) });
};

const CARD_LOG_TEMPLATES = {
  'T001': '{playerName} activated Pure Field, reducing incoming damage to 0!',
  'T002': '{playerName} used Slash on {targetName}!',
  'T003': '{playerName} swung with Impact against {targetName}!',
  'T004': '{playerName} threw a quick Jab at {targetName}.',
  'T005': "{playerName} attempts to Besiege {targetName}'s defenses!",
  'T006': '{playerName} tries to Overwhelm {targetName}!',
  'T007': "{playerName} strikes with Stinger, piercing {targetName}'s defenses!",
  'T008': '{playerName} lunges with Blade at {targetName}!',
  'T009': '{playerName} used Drain Root on {targetName}!',
  'T010': "{playerName}'s Bomb Trap detonated on {targetName}!",
  'T011': "{targetName} triggered {playerName}'s Bait Trap G!",
  'T012': "{playerName}'s Nazaar reflected the spell back at {targetName}!",
  'T013': '{playerName} cast Dispel, removing a card from the field.',
  'T014': '{playerName} performed a Ritual to gain resources.',
  'T015': '{playerName} used Mana Shell, drawing energy from the waters.',
  'T016': '{playerName} performed the Rite of Forest.',
  'T017': "{playerName}'s power grew from the Burning Fight!",
  'T018': '{playerName} took a breath of Fresh Air, raising stats!',
  'T019': "{playerName}'s Wind Chimes harmonized with the field!",
  'T020': "{playerName}'s Gilt-Bronze Burner granted a resource.",
  'T021': '{playerName} performed Alchemical Transmutation!',
  'T022': '{playerName} gazed at the Moon and drew {value} Mana.',
  'T023': '{playerName} used Photosynthesis to heal {value} Vitality.',
  'T024': '{playerName} made a Wish on a Star!',
  'T025': '{playerName} raised their power level!',
  'T026': '{playerName} cast Mana Needles, dealing {value} Spell Damage to {targetName}!',
  'T027': '{playerName} cast Mana Bolt, discarding a card and dealing {value} damage!',
  'T028': '{playerName} inflicted Psychic Damage on {targetName}!',
  'T029': '{playerName} fired an Ocular Beam for {value} Spell Damage!',
  'T030': '{playerName} unleashed a Breath Weapon for {value} Spell Damage!',
  'T031': '{playerName} fired the Space Shooter for {value} Spell Damage!',
  'T032': '{playerName} cast Mana Burn, draining {value} resources from {targetName}!',
  'T033': "{playerName}'s Latte Stones set the turn-start draw to 3 cards.",
  'T034': "{playerName}'s Crystal Terrarium counts as its chosen alignment.",
  'T035': "{playerName}'s Geoglyph prepared a Spell damage adjustment.",
  'T038': "{playerName}'s Goddess Slate empowers Power and Resolve with Faith.",
  'T040': "{playerName}'s Labyrinth Illusion redirected damage to Mana.",
  'T043': "{playerName}'s Hyper-Speed attempted to negate damage.",
  'T050': "{playerName}'s Syncretism enabled alternate resource payment.",
  'T036': '{playerName} conjured a Spiral Storm!',
  'T037': '{playerName} established a Sanctuary!',
  'T039': '{playerName} used Brick Breaker!',
  'T041': '{playerName} countered with a burst of Adrenaline!',
  'T042': '{playerName} powered up with Super Combination!',
  'T044': '{playerName} cast Necromancy x10, dealing {value} Spell Damage!',
  'T045': '{playerName} sacrificed Vitality to Extinguish Life for {value} Spell Damage!',
  'T046': '{playerName} hurled a Fire Ball for {value} Spell Damage!',
  'T047': '{playerName} summoned a Thunder Storm, striking for {value} damage!',
  'T048': '{playerName} summoned a Wind Storm, dealing {value} damage!',
  'T049': '{playerName} executed a Raptor Dive on {targetName}!',
  'T051': '{playerName} summoned a Typhoon!',
  'T052': "{playerName} channeled Venus's Light for 5 damage and milled both decks!",
  'T053': '{playerName} initiated a Counter Attack!',
  'T054': "{playerName}'s Abjuration Field negated the spell!",
  'T055': '{playerName} cast Accumulation to prepare for next turn.',
  'T056': '{playerName} made Offerings and drew {value} cards!',
  'T057': '{playerName} activated Geomancy of Water.',
  'T058': '{playerName} activated Geomancy of Forest.',
  'T059': '{playerName} activated Geomancy of Fire.',
  'T060': '{playerName} activated Geomancy of Mountain.',
  'T061': '{playerName} activated Geomancy of Metal.',
  'T062': '{playerName} activated Geomancy of Star.',
  'T063': '{playerName} activated Geomancy of Moon.',
  'T064': '{playerName} activated Geomancy of Sun.'
};

const format_roll = ({ expression, rolls, total }, alwaysShowTotal = false) => {
  if (!expression || rolls.length === 0) return null;
  const formattedRolls = rolls.map(({ raw, bonus, value }) => (
    bonus
      ? `${raw} ${bonus > 0 ? '+' : '-'} ${Math.abs(bonus)} bonus = ${value}`
      : String(raw)
  ));
  const result = rolls.length === 1
    ? formattedRolls[0]
    : `[${formattedRolls.join(', ')}]${alwaysShowTotal || Number.isFinite(total) ? ` = ${total}` : ''}`;
  return `${expression} rolled ${result}`;
};

const format_spell_roll = result => format_roll(result);
const format_attack_roll = result => format_roll(result, true);

const format_spell_damage_log = ({
  playerId,
  spellName,
  targetId,
  damage,
  before,
  after,
  roll = null,
  details = ''
}) => {
  const outcome = damage > 0 && after === 0 ? ' (knocked out)' : '';
  const template = roll
    ? SPELL_DAMAGE_LOG_TEMPLATES.rolled
    : spellName
      ? SPELL_DAMAGE_LOG_TEMPLATES.flat
      : SPELL_DAMAGE_LOG_TEMPLATES.damageOnly;
  return template
    .replace('{playerId}', playerId || '')
    .replace('{spellName}', spellName || '')
    .replace('{targetId}', targetId)
    .replace('{damage}', damage)
    .replace('{before}', before)
    .replace('{after}', after)
    .replace('{roll}', roll || '')
    .replace('{details}', details ? ` (${details})` : '')
    .replace('{outcome}', outcome);
};

const format_attack_accuracy = ({ roll, rollBonus, speedFormula, defenderSpeed, result, outcome }) => (
  ATTACK_LOG_TEMPLATES.accuracy
    .replace('{roll}', roll)
    .replace('{rollBonus}', rollBonus)
    .replace('{speedFormula}', speedFormula)
    .replace('{defenderSpeed}', defenderSpeed)
    .replace('{result}', result)
    .replace('{outcome}', outcome)
);

const format_attack_log = ({
  playerId,
  attackName,
  accuracy,
  damageRoll = null,
  targetId,
  damage,
  before,
  after,
  selfDamageResult = null
}) => {
  const selfDamage = selfDamageResult?.damageTaken
    ? ATTACK_LOG_TEMPLATES.selfDamage
      .replace('{playerId}', playerId)
      .replace('{damage}', selfDamageResult.damageTaken)
      .replace('{before}', selfDamageResult.vitalityBefore)
      .replace('{after}', selfDamageResult.vitalityAfter)
    : '';
  return ATTACK_LOG_TEMPLATES.attack
    .replace('{playerId}', playerId)
    .replace('{attackName}', attackName)
    .replace('{accuracy}', accuracy)
    .replace('{damageRoll}', damageRoll ? ATTACK_LOG_TEMPLATES.damageRoll.replace('{roll}', damageRoll) : '')
    .replace('{targetId}', targetId)
    .replace('{damage}', damage)
    .replace('{before}', before)
    .replace('{after}', after)
    .replace('{outcome}', damage > 0 && after === 0 ? ' (knocked out)' : '')
    .replace('{selfDamage}', selfDamage);
};

const log_card_effect = (state, player, card, target, resolvedValue) => {
  let message = CARD_LOG_TEMPLATES[card.logKey]
    || format_log_message('cardResolved', { playerName: player.name, cardName: card.name });
  message = message
    .replace('{playerName}', player.id)
    .replace('{targetName}', target ? target.id : 'opponent')
    .replace('{value}', resolvedValue);
  state.combatLog.push({ text: message, pId: player.id });
};

module.exports = {
  format_spell_roll,
  format_spell_damage_log,
  format_attack_roll,
  format_attack_accuracy,
  format_attack_log,
  format_log_message,
  push_log,
  log_card_effect,
  SPELL_DAMAGE_LOG_TEMPLATES,
  CARD_LOG_TEMPLATES
};
