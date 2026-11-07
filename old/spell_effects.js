// Generic spell damage scaling and resolution rules.
const createSpellEffects = ({
  parseDiceExpression,
  rollDiceForPlayer,
  formatSpellRoll,
  getAbsoluteStatGap,
  countUniqueAlignments,
  countEffectiveAlignment,
  alignments,
  dealSpellDamage
}) => {
  const resolve_scaled_spell_damage = (state, player, opponent, opponentId, card) => {
    let resolvedValue = 0;
    let spellDamageRoll = null;
    if (card.params?.dice) {
      const parsedDice = parseDiceExpression(card.params.dice);
      const rolls = parsedDice.fixedValue === null
        ? rollDiceForPlayer(player, parsedDice.sides, parsedDice.count)
        : [];
      resolvedValue = parsedDice.fixedValue ?? rolls.reduce((total, roll) => total + roll.value, 0);
      spellDamageRoll = parsedDice.fixedValue === null
        ? formatSpellRoll({ expression: parsedDice.expression, rolls, total: resolvedValue })
        : null;
    } else if (card.params?.flat) {
      resolvedValue = card.params.flat;
    } else if (card.params?.scaling === 'stat_gap') {
      resolvedValue = getAbsoluteStatGap(player, opponent, card.params.stat || 'power');
    } else if (card.params?.scaling === 'unique_alignments') {
      resolvedValue = countUniqueAlignments(
        alignments,
        alignment => countEffectiveAlignment(state, player, alignment)
      );
    } else if (card.params?.scaling === 'fire_alignment_count') {
      resolvedValue = countEffectiveAlignment(state, player, 'FIRE');
    } else if (card.params?.scaling === 'alignment_count') {
      resolvedValue = countEffectiveAlignment(state, player, card.params.alignment);
    }

    return {
      resolvedValue: dealSpellDamage(state, player, card, opponentId, resolvedValue, {
        roll: spellDamageRoll
      }),
      spellDamageLogged: true
    };
  };

  return { resolve_scaled_spell_damage };
};

module.exports = createSpellEffects;
