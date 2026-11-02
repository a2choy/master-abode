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
  let message = card.logTemplate || `${player.name} resolved ${card.name}.`;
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
  log_card_effect,
  SPELL_DAMAGE_LOG_TEMPLATES
};
