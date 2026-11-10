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

function increase_vitality(player, value) {
  player.stats.current.vitality += value;
}

function decrease_vitality(player, value) {
  player.stats.current.vitality -= value;
}

function heal_vitality(player, value) {
  const vitality_before = player.stats.current.vitality;
  const bonuses = player.bonuses.heal;
  const healing_bonus = bonuses.reduce((total, bonus) => {
    if (bonus.remaining_uses !== null) {
      bonus.remaining_uses -= 1;
    }

    return total + bonus.amount;
  }, 0);
  player.bonuses.heal = bonuses.filter(bonus => (
    bonus.remaining_uses === null || bonus.remaining_uses > 0
  ));

  const healing = value + healing_bonus;
  const can_overheal = player.selected_monster?.name === 'Banyan';

  increase_vitality(
    player,
    can_overheal
      ? healing
      : Math.min(
        healing,
        player.stats.current.maximum_vitality - vitality_before
      )
  );

  return player.stats.current.vitality - vitality_before;
}

function gain_mana(player, value) {
  player.stats.current.mana += value;
}

function spend_mana(player, value) {
  if (player.stats.current.mana < value) return false;

  player.stats.current.mana -= value;
  return true;
}

function gain_gold(player, value) {
  player.gold_amount += value;
}

function spend_gold(player, value) {
  if (player.gold_amount < value) return false;

  player.gold_amount -= value;
  return true;
}

function gain_exp(player, value) {
  player.experience_points += value;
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
  increase_vitality,
  decrease_vitality,
  heal_vitality,
  gain_mana,
  spend_mana,
  gain_gold,
  spend_gold,
  gain_exp,
  spend_exp
};
