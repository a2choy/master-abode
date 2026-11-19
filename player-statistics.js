function get_stat_gap(game, stat) {
  const p1_stats = game.players.p1.stats.current;
  const p2_stats = game.players.p2.stats.current;
  if (!Object.hasOwn(p1_stats, stat)) {
    throw new Error(`Unknown player stat: ${stat}`);
  }
  return Math.abs(p1_stats[stat] - p2_stats[stat]);
}

function transmute_alignment(player, alignment) {
  player.selected_monster.alignment = alignment;

  return {
    success: true,
    state_changed: true,
    alignment
  };
}

function increase_power(player, value) {
  player.stats.current.power = Math.max(0, player.stats.current.power + value);
}

function decrease_power(player, value) {
  player.stats.current.power = Math.max(0, player.stats.current.power - value);
}

function increase_resolve(player, value) {
  player.stats.current.resolve = Math.max(0, player.stats.current.resolve + value);
}

function decrease_resolve(player, value) {
  player.stats.current.resolve = Math.max(0, player.stats.current.resolve - value);
}

function increase_speed(player, value) {
  player.stats.current.speed = Math.max(0, player.stats.current.speed + value);
}

function decrease_speed(player, value) {
  player.stats.current.speed = Math.max(0, player.stats.current.speed - value);
}

function increase_maximum_vitality(player, value) {
  player.stats.current.maximum_vitality = Math.max(0, player.stats.current.maximum_vitality + value);
}

function decrease_maximum_vitality(player, value) {
  player.stats.current.maximum_vitality = Math.max(0, player.stats.current.maximum_vitality - value);
}

function level_up(game, player_id, stat) {
  const player = game.players[player_id];
  if (!Object.hasOwn(player.stats.raising, stat)) throw new Error('Invalid stat for Level Up.');
  player.stats.current[stat] += 1;
  // A level-up must increase the stat even if transmutation previously floored it.
  player.stats.raising[stat] = Math.max(player.stats.raising[stat], -player.selected_monster.stats[stat]) + 1;
  if (game.current_phase === 'BATTLE') {
    player.stats.battle_base[stat] = Math.max(0, player.selected_monster.stats[stat] + player.stats.raising[stat]);
  }
}

function level_down(game, player_id, stat) {
  const player = game.players[player_id];
  if (!Object.hasOwn(player.stats.raising, stat)) throw new Error('Invalid stat for Level Down.');
  if (player.stats.current[stat] <= 0) throw new Error('Cannot Level Down a stat at zero.');
  player.stats.current[stat] -= 1;
  player.stats.raising[stat] -= 1;
  if (game.current_phase === 'BATTLE') {
    player.stats.battle_base[stat] = Math.max(0, player.selected_monster.stats[stat] + player.stats.raising[stat]);
  }
  if (stat === 'maximum_vitality') {
    player.stats.current.vitality = Math.min(player.stats.current.vitality, player.stats.current.maximum_vitality);
    if (game.current_phase === 'BATTLE') {
      player.stats.battle_base.vitality = Math.min(player.stats.battle_base.vitality, player.stats.battle_base.maximum_vitality);
    }
  }
}

function increase_vitality(player, value) {
  player.stats.current.vitality += value;
}

function decrease_vitality(player, value) {
  player.stats.current.vitality -= value;
}

function heal_vitality(player, value, can_overheal) {
  const vitality_before = player.stats.current.vitality;
  const { bonus_amount, bonus_id, bonus_sources } = consume_bonus_details(player, 'heal');

  const total_requested_heal = value + bonus_amount;
  increase_vitality(
    player,
    Math.max(0, can_overheal
      ? total_requested_heal
      : Math.min(
        total_requested_heal,
        player.stats.current.maximum_vitality - vitality_before
      ))
  );

  return {
    raw_amount: value,
    bonus_amount,
    bonus_id,
    bonus_sources,
    total_requested_heal,
    total_healed: player.stats.current.vitality - vitality_before
  };
}

function raising_heal(player, value) {
  return heal_vitality(player, value, false);
}

function battle_heal(player, value) {
  return heal_vitality(player, value, player.selected_monster.name === 'Banyan');
}

function gain_mana(player, value) {
  player.stats.current.mana = Math.max(0, player.stats.current.mana + value);
}

function spend_mana(player, value) {
  if (player.stats.current.mana < value) return false;

  player.stats.current.mana = Math.max(0, player.stats.current.mana - value);
  return true;
}

function gain_faith(player, value) {
  player.stats.current.faith = Math.max(0, player.stats.current.faith + value);
}

function spend_faith(player, value) {
  if (player.stats.current.faith < value) return false;

  player.stats.current.faith = Math.max(0, player.stats.current.faith - value);
  return true;
}

function get_card_cost(player, resource, amount) {
  if (!['mana', 'faith', 'vitality'].includes(resource)) {
    throw new Error(`Unknown card cost resource: ${resource}`);
  }
  const bonuses = resource === 'vitality' ? [] : player.bonuses[resource];
  const cost_bonuses = bonuses.filter(bonus => bonus.type === 'cost');
  return Math.max(0, amount + cost_bonuses.reduce((total, bonus) => total + bonus.amount, 0));
}

function get_card_cost_bonus_sources(player, resource) {
  if (!['mana', 'faith', 'vitality'].includes(resource)) {
    throw new Error(`Unknown card cost resource: ${resource}`);
  }
  return resource === 'vitality' ? [] : player.bonuses[resource]
    .filter(bonus => bonus.type === 'cost' && bonus.amount !== 0)
    .map(bonus => ({ id: bonus.id, amount: bonus.amount }));
}

function pay_card_cost(player, resource, amount) {
  const adjusted_cost = get_card_cost(player, resource, amount);
  if (player.stats.current[resource] < adjusted_cost) return false;

  player.stats.current[resource] -= adjusted_cost;
  const bonuses = resource === 'vitality' ? [] : player.bonuses[resource];
  const cost_bonuses = bonuses.filter(bonus => bonus.type === 'cost');
  for (const bonus of cost_bonuses) {
    if (bonus.remaining_uses !== null) bonus.remaining_uses -= 1;
  }
  if (resource !== 'vitality') {
    player.bonuses[resource] = bonuses.filter(bonus => (
      bonus.type !== 'cost' || bonus.remaining_uses === null || bonus.remaining_uses > 0
    ));
  }
  return true;
}

function consume_bonus_details(player, bonus_key, bonus_group = player.bonuses) {
  const bonuses = bonus_group[bonus_key];
  const bonus_id = bonuses.length === 0 ? null : bonuses[0].id;
  const bonus_sources = bonuses.filter(bonus => bonus.amount !== 0)
    .map(bonus => ({ id: bonus.id, amount: bonus.amount }));
  const bonus_amount = bonuses.reduce((total, bonus) => {
    if (bonus.remaining_uses !== null) {
      bonus.remaining_uses -= 1;
    }

    return total + bonus.amount;
  }, 0);

  bonus_group[bonus_key] = bonuses.filter(bonus => (
    bonus.remaining_uses === null || bonus.remaining_uses > 0
  ));

  return {
    bonus_amount,
    bonus_id,
    bonus_sources
  };
}

function gain_gold(player, value) {
  const bonus_details = value === 0
    ? { bonus_amount: 0, bonus_id: null, bonus_sources: [] }
    : consume_bonus_details(player, 'gold');
  const total_amount = value + bonus_details.bonus_amount;
  player.gold_amount += total_amount;

  return {
    raw_amount: value,
    bonus_amount: bonus_details.bonus_amount,
    bonus_id: bonus_details.bonus_id,
    bonus_sources: bonus_details.bonus_sources,
    total_amount
  };
}

function spend_gold(player, value) {
  if (player.gold_amount < value) return false;

  player.gold_amount -= value;
  return true;
}

function gain_exp(player, value) {
  const bonus_details = value === 0
    ? { bonus_amount: 0, bonus_id: null, bonus_sources: [] }
    : consume_bonus_details(player, 'exp');
  const total_amount = value + bonus_details.bonus_amount;
  player.experience_points += total_amount;

  return {
    raw_amount: value,
    bonus_amount: bonus_details.bonus_amount,
    bonus_id: bonus_details.bonus_id,
    bonus_sources: bonus_details.bonus_sources,
    total_amount
  };
}

function spend_exp(player, value) {
  if (player.experience_points < value) return false;

  player.experience_points -= value;
  return true;
}

module.exports = {
  get_stat_gap,
  transmute_alignment,
  increase_power,
  decrease_power,
  increase_resolve,
  decrease_resolve,
  increase_speed,
  decrease_speed,
  increase_maximum_vitality,
  decrease_maximum_vitality,
  level_up,
  level_down,
  increase_vitality,
  decrease_vitality,
  raising_heal,
  battle_heal,
  gain_mana,
  spend_mana,
  gain_faith,
  spend_faith,
  get_card_cost,
  get_card_cost_bonus_sources,
  pay_card_cost,
  gain_gold,
  spend_gold,
  gain_exp,
  spend_exp,
  consume_bonus_details
};
