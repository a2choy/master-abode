// Dynamic Monster stat modifiers derived from battle state and alignments.
const { push_log } = require('./logs');

const createMonsterEffects = ({
  countTotalFieldAlignments,
  countAbodeFieldAlignments,
  queuePendingInteraction,
  setPendingInteraction,
  beginMoaiAbility,
  getActiveAlignment,
  getAvailableAbodeAlignments,
  bonusStats,
  alignments
}) => {
  const update_dynamic_monster_stats = state => {
    if (!state?.players) return;

    ['p1', 'p2'].forEach(playerId => {
      const player = state.players[playerId];
      if (!player?.stats) return;

      const previousBonuses = player.dynamicMonsterStatBonuses || {};
      const nextBonuses = { power: 0, resolve: 0, speed: 0 };
      const monsterId = player.monster?.id;

      if (state.phase === 'BATTLE' && monsterId === 'M003') {
        const opponentId = playerId === 'p1' ? 'p2' : 'p1';
        nextBonuses.speed = Math.abs(player.stats.faith - (state.players[opponentId]?.stats?.faith || 0));
      } else if (state.phase === 'BATTLE' && monsterId === 'M009') {
        nextBonuses.speed = ['STAR', 'MOON', 'SUN'].reduce((count, alignment) => (
          count + countTotalFieldAlignments(state, alignment)
        ), 0);
      } else if (state.phase === 'BATTLE' && monsterId === 'M012') {
        const matchingAbodes = countAbodeFieldAlignments(state, player.monster.alignment);
        nextBonuses.power = matchingAbodes;
        nextBonuses.resolve = matchingAbodes;
      }
      if (state.phase === 'BATTLE') {
        (state.centerAbodes || []).forEach(abode => {
          const buff = abode.geomancyOnTop?.params?.exposedGlobalStatBuff;
          if (buff && Object.prototype.hasOwnProperty.call(nextBonuses, buff.stat)) {
            nextBonuses[buff.stat] += buff.amount;
          }
        });
      }

      Object.keys(nextBonuses).forEach(stat => {
        player.stats[stat] = Math.max(
          0,
          player.stats[stat] + nextBonuses[stat] - (previousBonuses[stat] || 0)
        );
      });
      player.dynamicMonsterStatBonuses = nextBonuses;
    });
  };

  const queue_monster_stat_choice = (state, playerId, message, resume = null) => {
    queuePendingInteraction(state, 'MONSTER_STAT_CHOICE', playerId, {
      message,
      stats: bonusStats,
      resume
    });
  };

  const resolve_alignment_created_triggers = (state, priorCounts) => {
    if (state.phase !== 'BATTLE') return;
    const alignmentsCreated = alignments.map(alignment => ({
      alignment,
      amount: Math.max(
        0,
        countTotalFieldAlignments(state, alignment) - (priorCounts[alignment] || 0)
      )
    })).filter(entry => entry.amount > 0);

    alignmentsCreated.forEach(({ alignment, amount }) => {
      ['p1', 'p2'].forEach(playerId => {
        const monster = state.players[playerId].monster;
        (monster?.triggers || [])
          .filter(trigger => (
            trigger.event === 'ALIGNMENT_CREATED'
            && trigger.alignment === alignment
          ))
          .forEach(trigger => {
            if (trigger.effect !== 'STAT_CHOICE') return;
            const remaining = amount * (Number(trigger.amount) || 1);
            queuePendingInteraction(state, 'MONSTER_STAT_CHOICE', playerId, {
              message: `${monster.name} gained ${remaining} stat increase(s) because a ${alignment} alignment was created.`,
              stats: bonusStats,
              remaining,
              source: monster.id
            });
          });
      });
    });
  };

  const change_alignment_with_ability = (state, playerId, alignment) => {
    const player = state.players[playerId];
    if (state.phase !== 'BATTLE'
        || !player
        || !alignments.includes(alignment)
        || player.monster?.id !== 'M001') return false;
    const priorCounts = Object.fromEntries(alignments.map(currentAlignment => [
      currentAlignment,
      countTotalFieldAlignments(state, currentAlignment)
    ]));
    player.monster.alignment = alignment;
    resolve_alignment_created_triggers(state, priorCounts);
    push_log(state, 'sleyemeAlignment', { playerId, alignment }, playerId);
    return true;
  };

  const activate_monster_ability = (state, playerId, payload = {}) => {
    const player = state.players[playerId];
    if (state.phase !== 'BATTLE'
        || state.activePlayer !== playerId
        || state.pendingInteraction
        || !player?.monster) return false;

    if (player.monster.id === 'M001' && payload.ability === 'CHANGE_ALIGNMENT') {
      return change_alignment_with_ability(state, playerId, payload.alignment);
    }

    if (player.monster.id === 'M005' && payload.ability === 'TERRAFORM') {
      if (player.stats.faith < 2 || !state.centerAbodes?.length) return false;
      setPendingInteraction(state, 'DEVA_TERRAFORM', playerId, {
        targets: state.centerAbodes.map((abode, index) => ({
          index,
          name: getActiveAlignment(abode),
          availableAlignments: getAvailableAbodeAlignments(state, index)
        })),
        alignments: alignments.filter(alignment => (
          state.centerAbodes.some((abode, index) => (
            getAvailableAbodeAlignments(state, index).includes(alignment)
          ))
        ))
      });
      return true;
    }

    if (player.monster.id === 'M014' && payload.ability === 'MOAI') {
      return beginMoaiAbility(state, playerId);
    }

    return false;
  };

  return {
    update_dynamic_monster_stats,
    queue_monster_stat_choice,
    resolve_alignment_created_triggers,
    change_alignment_with_ability,
    activate_monster_ability
  };
};

module.exports = createMonsterEffects;
