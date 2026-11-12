function increase_power(player, value) {
  player.stats.current.power += value;
}

function decrease_power(player, value) {
  player.stats.current.power -= value;
}

function increase_resolve(player, value) {
  player.stats.current.resolve += value;
}

function decrease_resolve(player, value) {
  player.stats.current.resolve -= value;
}

function increase_speed(player, value) {
  player.stats.current.speed += value;
}

function decrease_speed(player, value) {
  player.stats.current.speed -= value;
}

function increase_maximum_vitality(player, value) {
  player.stats.current.maximum_vitality += value;
}

function decrease_maximum_vitality(player, value) {
  player.stats.current.maximum_vitality -= value;
}

function level_up_stat(player, stat) {
  player.stats.current[stat] += 1;
}

function increase_vitality(player, value) {
  player.stats.current.vitality += value;
}

function decrease_vitality(player, value) {
  player.stats.current.vitality -= value;
}

function heal_vitality(player, value) {
  const vitality_before = player.stats.current.vitality;
  const { bonus_amount, bonus_id } = consume_bonus_details(player, 'heal');

  const total_requested_heal = value + bonus_amount;
  const can_overheal = player.selected_monster?.name === 'Banyan';

  increase_vitality(
    player,
    can_overheal
      ? total_requested_heal
      : Math.min(
        total_requested_heal,
        player.stats.current.maximum_vitality - vitality_before
      )
  );

  return {
    raw_amount: value,
    bonus_amount,
    bonus_id,
    total_requested_heal,
    total_healed: player.stats.current.vitality - vitality_before
  };
}

function gain_mana(player, value) {
  player.stats.current.mana += value;
}

function spend_mana(player, value) {
  if (player.stats.current.mana < value) return false;

  player.stats.current.mana -= value;
  return true;
}

function consume_bonus_details(player, bonus_key) {
  const bonuses = player.bonuses[bonus_key];
  const bonus_id = bonuses.length === 0 ? null : bonuses[0].id;
  const bonus_amount = bonuses.reduce((total, bonus) => {
    if (bonus.remaining_uses !== null) {
      bonus.remaining_uses -= 1;
    }

    return total + bonus.amount;
  }, 0);

  player.bonuses[bonus_key] = bonuses.filter(bonus => (
    bonus.remaining_uses === null || bonus.remaining_uses > 0
  ));

  return {
    bonus_amount,
    bonus_id
  };
}

function gain_gold(player, value) {
  const bonus_details = consume_bonus_details(player, 'gold');
  const total_amount = value + bonus_details.bonus_amount;
  player.gold_amount += total_amount;

  return {
    raw_amount: value,
    bonus_amount: bonus_details.bonus_amount,
    bonus_id: bonus_details.bonus_id,
    total_amount
  };
}

function spend_gold(player, value) {
  if (player.gold_amount < value) return false;

  player.gold_amount -= value;
  return true;
}

function gain_exp(player, value) {
  const bonus_details = consume_bonus_details(player, 'exp');
  const total_amount = value + bonus_details.bonus_amount;
  player.experience_points += total_amount;

  return {
    raw_amount: value,
    bonus_amount: bonus_details.bonus_amount,
    bonus_id: bonus_details.bonus_id,
    total_amount
  };
}

function spend_exp(player, value) {
  if (player.experience_points < value) return false;

  player.experience_points -= value;
  return true;
}

module.exports = {
  increase_power,
  decrease_power,
  increase_resolve,
  decrease_resolve,
  increase_speed,
  decrease_speed,
  increase_maximum_vitality,
  decrease_maximum_vitality,
  level_up_stat,
  increase_vitality,
  decrease_vitality,
  heal_vitality,
  gain_mana,
  spend_mana,
  gain_gold,
  spend_gold,
  gain_exp,
  spend_exp,
  consume_bonus_details
};
