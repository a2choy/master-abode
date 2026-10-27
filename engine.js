const GAME_RULES = require('./constants');

const roll_dice = (sides) => Math.floor(Math.random() * sides) + 1;
const shuffle_array = (arr) => [...arr].sort(() => Math.random() - 0.5);

// Creates distinct, deep-cloned instances of cards so mutations never bleed across copies
const create_card_deck = (cardArray, copies = GAME_RULES.DECK_CARD_COPY_LIMIT) => {
  const deck = [];
  cardArray.forEach((card) => {
    for (let i = 1; i <= copies; i++) {
      const clone = JSON.parse(JSON.stringify(card));
      clone.instanceId = `${card.id || card.name}_copy${i}_${Math.random().toString(36).substring(2, 7)}`;
      deck.push(clone);
    }
  });
  return shuffle_array(deck);
};

const modifyStat = (target, stat, amount) => { target.stats[stat] += amount; };
const increase_power = (target, amount) => modifyStat(target, 'power', amount);
const decrease_power = (target, amount) => modifyStat(target, 'power', -amount);
const increase_resolve = (target, amount) => modifyStat(target, 'resolve', amount);
const decrease_resolve = (target, amount) => modifyStat(target, 'resolve', -amount);
const increase_speed = (target, amount) => modifyStat(target, 'speed', amount);
const decrease_speed = (target, amount) => modifyStat(target, 'speed', -amount);

const lose_vitality = (player, amount) => {
  player.stats.vitality = Math.max(0, player.stats.vitality - amount);
};

const heal_vitality = (player, amount) => {
  player.stats.vitality = Math.min(player.stats.maxVitality, player.stats.vitality + amount);
};

const increase_max_vitality = (player, amount) => {
  player.stats.maxVitality += amount;
  heal_vitality(player, 1);
};

const deal_damage = (state, targetId, amount, type = "ATTACK") => {
  const target = state.players[targetId];
  
  if (target.flags?.nullifyNextDamage) {
    target.flags.nullifyNextDamage = false;
    state.combatLog.push({ text: `Damage to Player ${targetId} was nullified!`, pId: targetId });
    return;
  }
  
  if (target.flags?.redirectDamageTo) {
    const newTarget = target.flags.redirectDamageTo;
    target.flags.redirectDamageTo = null;
    deal_damage(state, newTarget, amount, type);
    return;
  }

  let finalDamage = amount;
  if (target.flags?.routeDamageToMana && type === "SPELL") {
    const manaDeduction = Math.min(target.mana, finalDamage);
    target.mana -= manaDeduction;
    finalDamage -= manaDeduction;
    state.combatLog.push({ text: `Player ${targetId}'s Labyrinth Illusion absorbed ${manaDeduction} damage!`, pId: targetId });
    if (target.mana <= 0) target.flags.routeDamageToMana = false;
  }

  lose_vitality(target, finalDamage);
  state.combatLog.push({ text: `Player ${targetId} took ${finalDamage} ${type} damage.`, pId: targetId });
};

const gain_mana = (target, amount) => target.stats.mana += amount;
const spend_mana = (target, amount) => target.stats.mana -= amount;
const gain_faith = (target, amount) => target.stats.faith += amount;
const spend_faith = (target, amount) => target.stats.faith -= amount;
const gain_gold = (target, amount) => target.gold += amount;
const spend_gold = (target, amount) => target.gold -= amount;
const gain_xp = (target, amount) => target.xp += amount;
const spend_xp = (target, amount) => target.xp -= amount;

const draw_card = (state, player) => {
  if (player.monsterHeart.length === 0) {
    if (player.reliquary.length === 0) return false;
    player.monsterHeart = shuffle_array([...player.reliquary]);
    player.reliquary = [];
    lose_vitality(player, GAME_RULES.DECKOUT_RESHUFFLE_VITALITY_PENALTY);
    state.combatLog.push({ text: `Player ${player.id} reshuffled Reliquary and took fatigue damage.`, pId: player.id });
  }
  player.hand.push(player.monsterHeart.pop());
  return true;
};

const mill_cards = (player, count) => {
  for(let i=0; i<count; i++) {
    if(player.monsterHeart.length > 0) player.reliquary.push(player.monsterHeart.pop());
  }
};

const discard_from_hand = (player, cardIndex) => {
  player.reliquary.push(player.hand.splice(cardIndex, 1)[0]);
};

const set_card_face_down = (player, cardIndex, fieldSlot) => {
  const card = player.hand.splice(cardIndex, 1)[0];
  card.isFaceDown = true;
  player.fieldZones[fieldSlot] = card;
};

const discard_from_field = (player, fieldSlot) => {
  player.reliquary.push(player.fieldZones[fieldSlot]);
  player.fieldZones[fieldSlot] = null;
};

const play_geomancy = (player, cardIndex, abodeSlot, state) => {
  const geomancy = player.hand.splice(cardIndex, 1)[0];
  state.centerAbodes[abodeSlot].geomancyOnTop = geomancy;
};

const change_monster_alignment = (player, newElement) => player.monster.alignment = newElement;

const count_element_presence = (state, element) => {
  let count = 0;
  ['p1', 'p2'].forEach(p => { if (state.players[p].monster.alignment === element) count++; });
  state.centerAbodes.forEach(abode => {
    const activeElem = abode.geomancyOnTop ? abode.geomancyOnTop.element : abode.baseElement;
    if (activeElem === element) count++;
  });
  return count;
};

const apply_temp_stat = (target, stat, amount) => {
  target.tempStats = target.tempStats || {};
  target.tempStats[stat] = (target.tempStats[stat] || 0) + amount;
};

const clear_temp_stats = (target) => { target.tempStats = {}; };

const get_stat = (target, stat) => target.stats[stat] + (target.tempStats?.[stat] || 0);

const perform_accuracy_check = (attacker, defender, card) => {
  const roll = roll_dice(GAME_RULES.DICE_ACCURACY_CHECK);
  const attSpd = get_stat(attacker, 'speed');
  const defSpd = get_stat(defender, 'speed');
  const finalResult = roll + attSpd - defSpd;

  if (finalResult >= card.critThreshold) return "CRIT";
  if (finalResult >= card.hitThreshold) return "HIT";
  return "MISS";
};

module.exports = {
  roll_dice, shuffle_array, create_card_deck,
  increase_power, decrease_power, increase_resolve, decrease_resolve, increase_speed, decrease_speed,
  lose_vitality, heal_vitality, increase_max_vitality, deal_damage,
  gain_mana, spend_mana, gain_faith, spend_faith, gain_gold, spend_gold, gain_xp, spend_xp,
  draw_card, mill_cards, discard_from_hand, set_card_face_down, discard_from_field, play_geomancy,
  change_monster_alignment, count_element_presence,
  apply_temp_stat, clear_temp_stats, get_stat, perform_accuracy_check
};