// Dynamic Monster stat modifiers derived from battle state and alignments.
const createMonsterEffects = ({
  countTotalFieldAlignments,
  countAbodeFieldAlignments,
  queuePendingInteraction,
  setPendingInteraction,
  beginMoaiAbility,
  getActiveAlignment,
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
      const monsterName = player.monster?.name;

      if (state.phase === 'BATTLE' && monsterName === 'Mara') {
        const opponentId = playerId === 'p1' ? 'p2' : 'p1';
        nextBonuses.speed = Math.abs(player.stats.faith - (state.players[opponentId]?.stats?.faith || 0));
      } else if (state.phase === 'BATTLE' && monsterName === 'Garuda') {
        nextBonuses.speed = ['STAR', 'MOON', 'SUN'].reduce((count, alignment) => (
          count + countTotalFieldAlignments(state, alignment)
        ), 0);
      } else if (state.phase === 'BATTLE' && monsterName === 'Sylph') {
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

  const queue_new_water_alignment_choices = (state, priorCount) => {
    if (state.phase !== 'BATTLE') return;
    const newAlignments = Math.max(0, countTotalFieldAlignments(state, 'WATER') - priorCount);
    if (newAlignments === 0) return;
    const choices = ['p1', 'p2']
      .filter(playerId => state.players[playerId].monster?.name === 'Ayuyu')
      .map(playerId => ({ playerId, remaining: newAlignments }));
    if (choices.length === 0) return;
    queuePendingInteraction(state, 'WATER_STAT_CHOICE', choices[0].playerId, {
      message: 'Ayuyu gained +1 to a chosen stat because a Water alignment was created.',
      choices
    });
  };

  const change_alignment_with_ability = (state, playerId, alignment) => {
    const player = state.players[playerId];
    if (state.phase !== 'BATTLE'
        || !player
        || !alignments.includes(alignment)
        || player.monster?.name !== 'Sleyeme') return false;
    const waterBefore = countTotalFieldAlignments(state, 'WATER');
    player.monster.alignment = alignment;
    queue_new_water_alignment_choices(state, waterBefore);
    state.combatLog.push({ text: `Player ${playerId} changed Sleyeme’s Alignment to ${alignment}.`, pId: playerId });
    return true;
  };

  const activate_monster_ability = (state, playerId, payload = {}) => {
    const player = state.players[playerId];
    if (state.phase !== 'BATTLE'
        || state.activePlayer !== playerId
        || state.pendingInteraction
        || !player?.monster) return false;

    if (player.monster.name === 'Sleyeme' && payload.ability === 'CHANGE_ALIGNMENT') {
      return change_alignment_with_ability(state, playerId, payload.alignment || payload.element);
    }

    if (player.monster.name === 'Deva' && payload.ability === 'TERRAFORM') {
      if (player.stats.faith < 2 || !state.centerAbodes?.length) return false;
      setPendingInteraction(state, 'DEVA_TERRAFORM', playerId, {
        targets: state.centerAbodes.map((abode, index) => ({
          index,
          name: getActiveAlignment(abode)
        })),
        elements: alignments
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
    queue_new_water_alignment_choices,
    change_alignment_with_ability,
    activate_monster_ability
  };
};

module.exports = createMonsterEffects;
