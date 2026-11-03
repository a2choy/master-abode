// Player stat, resource, vitality, and alignment-counting rules.
const createStats = ({
  queuePendingInteraction,
  updateDynamicMonsterStats,
  resolveAutomobileOverload
}) => {
  const MONSTER_BONUS_STATS = ['power', 'resolve', 'speed', 'mana', 'faith', 'vitality', 'maxVitality'];

  const modifyStat = (target, stat, amount) => { target.stats[stat] += amount; };
  const increase_power = (target, amount) => modifyStat(target, 'power', amount);
  const decrease_power = (target, amount) => modifyStat(target, 'power', -amount);
  const increase_resolve = (target, amount) => modifyStat(target, 'resolve', amount);
  const decrease_resolve = (target, amount) => modifyStat(target, 'resolve', -amount);
  const increase_speed = (target, amount) => modifyStat(target, 'speed', amount);
  const decrease_speed = (target, amount) => modifyStat(target, 'speed', -amount);

  const get_treasure_stat_bonus = (target, stat) => {
    if (!['power', 'resolve'].includes(stat)) return 0;
    const scalingTreasures = (target.fieldZones || []).filter(card => (
      card && !card.isFaceDown && card.effectType === 'PASSIVE_STAT_SCALING'
      && (card.params?.stats || []).includes(stat)
      && card.params?.sourceStat === 'faith'
    ));
    return scalingTreasures.reduce((bonus, card) => (
      bonus + target.stats.faith * (card.params?.amountPer ?? 1)
    ), 0);
  };
  const get_stat = (target, stat) => (
    target.stats[stat]
    + (target.tempStats?.[stat] || 0)
    + get_treasure_stat_bonus(target, stat)
  );
  const get_cross_stat_gap = (playerA, statNameA, playerB, statNameB) => (
    get_stat(playerA, statNameA) - get_stat(playerB, statNameB)
  );
  const get_absolute_stat_gap = (playerA, playerB, statName) => (
    Math.abs(get_cross_stat_gap(playerA, statName, playerB, statName))
  );

  const get_vitality_policy = (player, state) => {
    const isBattle = state?.phase === 'BATTLE';
    return {
      canOverheal: isBattle && ['M002', 'M018'].includes(player.monster?.id),
      mirrorsMana: isBattle && player.monster?.id === 'M018'
    };
  };
  const sync_monster_resources_after_vitality_change = (player, state) => {
    if (get_vitality_policy(player, state).mirrorsMana) {
      player.stats.mana = player.stats.vitality;
    }
  };
  const queue_ichor_choice = (player, state, vitalityBefore) => {
    if (vitalityBefore <= 0
        || player.stats.vitality !== 0
        || !player.inventory?.some(item => item.id === 'I013')
        || !state
        || [state.pendingInteraction, ...(state.pendingInteractionStack || [])].some(interaction => (
          interaction?.type === 'ICHOR_CHOICE' && interaction.playerId === player.id
        ))) return;
    queuePendingInteraction(state, 'ICHOR_CHOICE', player.id, {
      reviveVitality: Math.max(1, Math.floor(player.stats.maxVitality / 2))
    });
  };
  const lose_vitality = (player, amount, state = null) => {
    const vitalityBefore = player.stats.vitality;
    player.stats.vitality = Math.max(0, vitalityBefore - amount);
    const vitalityLost = vitalityBefore - player.stats.vitality;
    sync_monster_resources_after_vitality_change(player, state);
    queue_ichor_choice(player, state, vitalityBefore);
    return vitalityLost;
  };
  const heal_vitality = (player, amount, state = null) => {
    const vitalityBefore = player.stats.vitality;
    const policy = get_vitality_policy(player, state);
    player.stats.vitality = policy.canOverheal
      ? player.stats.vitality + amount
      : Math.min(player.stats.maxVitality, player.stats.vitality + amount);
    sync_monster_resources_after_vitality_change(player, state);
    return player.stats.vitality - vitalityBefore;
  };
  const increase_max_vitality = (player, amount, state = null) => {
    player.stats.maxVitality += amount;
    heal_vitality(player, 1, state);
  };

  const get_passive_modifiers = (player, target, predicate = () => true) => (player.inventory || [])
    .filter(item => item.effectType === 'PASSIVE_MODIFIER'
      && item.params?.target === target
      && predicate(item.params, item))
    .map(item => item.params);
  const get_passive_bonus = (player, target, predicate = () => true) => get_passive_modifiers(player, target, predicate)
    .reduce((bonus, params) => bonus + (Number(params.value) || 0), 0);
  const get_attack_damage_bonus = source => get_passive_bonus(source, 'attack_damage');

  const get_effective_stats = (state, playerId) => {
    const player = state.players[playerId];
    if (!player?.stats) return null;
    return Object.fromEntries(Object.keys(player.stats).map(stat => (
      [stat, get_stat(player, stat)]
    )));
  };

  const resolve_mana_change_triggers = (target, state, manaChange) => {
    if (state?.phase !== 'BATTLE' || target.monster?.id !== 'M018' || manaChange === 0) return;
    if (manaChange > 0) heal_vitality(target, manaChange, state);
    else lose_vitality(target, -manaChange, state);
  };
  const gain_mana = (target, amount, state = null) => {
    const manaBefore = target.stats.mana;
    target.stats.mana = Math.max(0, manaBefore + amount);
    resolve_mana_change_triggers(target, state, target.stats.mana - manaBefore);
    resolveAutomobileOverload(target, state);
    return target.stats.mana;
  };
  const spend_mana = (target, amount, state = null) => {
    if (!Number.isFinite(amount) || amount < 0 || target.stats.mana < amount) return false;
    target.stats.mana -= amount;
    resolve_mana_change_triggers(target, state, -amount);
    return true;
  };
  const gain_faith = (target, amount, state = null) => {
    target.stats.faith = Math.max(0, target.stats.faith + amount);
    if (state) updateDynamicMonsterStats(state);
    return target.stats.faith;
  };
  const spend_faith = (target, amount, state = null) => {
    if (!Number.isFinite(amount) || amount < 0 || target.stats.faith < amount) return false;
    target.stats.faith -= amount;
    if (state) updateDynamicMonsterStats(state);
    return true;
  };
  const gain_gold = (target, amount) => {
    target.gold += amount + get_passive_bonus(target, 'gold_gain');
    return target.gold;
  };
  const spend_gold = (target, amount) => target.gold -= amount;
  const gain_xp = (target, amount) => {
    target.xp += amount + get_passive_bonus(target, 'xp_gain');
    return target.xp;
  };
  const spend_xp = (target, amount) => target.xp -= amount;

  const get_active_alignment = abode => abode?.geomancyOnTop
    ? (abode.geomancyOnTop.alignment
      || abode.geomancyOnTop.element
      || abode.geomancyOnTop.params?.alignment
      || abode.geomancyOnTop.params?.element)
    : (abode?.alignment || abode?.baseAlignment || abode?.baseElement);

  const count_exposed_abode_alignments = (state, alignment) => (
    (state.centerAbodes || []).filter(abode => (
      !abode.geomancyOnTop && get_active_alignment(abode) === alignment
    )).length
  );
  const count_abode_field_alignments = (state, alignment) => (
    (state.centerAbodes || []).filter(abode => get_active_alignment(abode) === alignment).length
  );
  const get_monster_alignment_count = (monster, alignment) => {
    if (!monster || !alignment) return 0;
    if (monster.alignment !== alignment && monster.alignment !== 'ALL') return 0;
    return monster.id === 'M011' ? 3 : 1;
  };
  const count_total_field_alignments = (state, alignment) => (
    count_abode_field_alignments(state, alignment)
    + ['p1', 'p2'].reduce((count, playerId) => (
      count + get_monster_alignment_count(state.players[playerId]?.monster, alignment)
    ), 0)
  );
  const count_effective_alignment = (state, player, alignment) => (
    count_total_field_alignments(state, alignment)
    + (player.fieldZones || []).filter(card => (
      (card?.effectType === 'TREASURE_ALIGNMENT_CHOICE' || card?.name === 'Crystal Terrarium')
      && (card.chosenAlignment || card.chosenElement) === alignment
    )).length
  );

  const apply_temp_stat = (target, stat, amount, source = null, duration = 'CALCULATION') => {
    target.tempStats = target.tempStats || {};
    target.tempStats[stat] = (target.tempStats[stat] || 0) + amount;
    target.tempStatModifiers = target.tempStatModifiers || [];
    target.tempStatModifiers.push({ stat, amount, source, duration });
  };
  const clear_temp_stats = target => {
    target.tempStats = target.tempStats || {};
    Object.keys(target.tempStats).forEach(stat => delete target.tempStats[stat]);
    target.tempStatModifiers = [];
  };

  const apply_monster_stat_bonus = (player, stat, amount = 1, state = null) => {
    if (!MONSTER_BONUS_STATS.includes(stat)) return false;
    if (stat === 'vitality') {
      heal_vitality(player, amount, state);
    } else if (stat === 'maxVitality') {
      player.stats.maxVitality += amount;
      heal_vitality(player, amount, state);
    } else if (stat === 'mana') {
      gain_mana(player, amount, state);
    } else if (stat === 'faith') {
      gain_faith(player, amount, state);
    } else {
      player.stats[stat] += amount;
    }
    return true;
  };

  return {
    modifyStat, increase_power, decrease_power, increase_resolve, decrease_resolve,
    increase_speed, decrease_speed, get_stat, get_cross_stat_gap, get_absolute_stat_gap,
    get_vitality_policy, sync_monster_resources_after_vitality_change, queue_ichor_choice,
    lose_vitality, heal_vitality, increase_max_vitality,
    get_passive_modifiers, get_passive_bonus, get_attack_damage_bonus, get_treasure_stat_bonus, get_effective_stats,
    resolve_mana_change_triggers, gain_mana, spend_mana, gain_faith, spend_faith,
    gain_gold, spend_gold, gain_xp, spend_xp,
    get_active_alignment, get_monster_alignment_count, count_exposed_abode_alignments,
    count_abode_field_alignments, count_total_field_alignments, count_effective_alignment,
    apply_temp_stat, clear_temp_stats, MONSTER_BONUS_STATS, apply_monster_stat_bonus
  };
};

module.exports = createStats;
