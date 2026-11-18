const card_database = require('./cards');

const item_name_by_id = new Map(
  card_database.items.map(item => [item.id, item.name])
);

function get_item_name_from_item_id(item_id) {
  return item_name_by_id.get(item_id);
}

function format_bonus_suffix(bonus_amount, bonus_id) {
  if (bonus_amount <= 0) return '';
  if (!bonus_id) return ` (+${bonus_amount})`;
  const bonus_item_name = get_item_name_from_item_id(bonus_id);
  return ` (+${bonus_amount} from ${bonus_item_name})`;
}

function format_work_roll(roll) {
  return `${roll.raw}${format_bonus_suffix(roll.bonus)}`;
}

function format_work_log_text(player, payload = {}, result = {}) {
  return `Player ${player.name}'s ${player.selected_monster.name} worked. Rolled ${format_work_roll(result.work_rolls[0])} and ${format_work_roll(result.work_rolls[1])}, then took ${result.fatigue} fatigue.`;
}

function format_distribute_work_log_text(player, payload = {}, result = {}) {
  return `Player ${player.name}'s ${player.selected_monster.name} gained ${result.exp_gain.raw_amount} exp${format_bonus_suffix(result.exp_gain.bonus_amount, result.exp_gain.bonus_id)} and ${result.gold_gain.raw_amount} gold${format_bonus_suffix(result.gold_gain.bonus_amount, result.gold_gain.bonus_id)}.`;
}

function format_rest_log_text(player, payload = {}, result = {}) {
  return `Player ${player.name}'s ${player.selected_monster.name} healed for ${result.heal.total_healed}${format_bonus_suffix(result.heal.bonus_amount, result.heal.bonus_id)}.`;
}

function format_draft_river_log_text(player, payload = {}, result = {}) {
  return `Player ${player.name} drafted ${result.drafted_card.name}.`;
}

function format_draft_discard_log_text(player, payload = {}, result = {}) {
  return `Player ${player.name} drafted ${result.drafted_card.name} from the river discard.`;
}

function format_buy_item_log_text(player, payload = {}, result = {}) {
  return `Player ${player.name} bought ${result.purchased_item.name}.`;
}

function format_level_up_log_text(player, payload = {}, result = {}) {
  return `Player ${player.name} increased ${result.stat} by 1.`;
}

function format_transmute_alignment_log_text(player, payload = {}, result = {}) {
  return `Player ${player.name} changed ${player.selected_monster.name}'s alignment to ${result.alignment}.`;
}

function format_transmute_monster_log_text(player, payload = {}, result = {}) {
  const monster_name = result.monster.name;
  return `Player ${player.name} transmuted their monster to ${monster_name}.`;
}

function format_attack_effect(game, effect) {
  const name = game.players[effect.player_id].name;
  const values = `(${effect.before} -> ${effect.after})`;
  if (effect.type === 'STAT_CHANGE') {
    const lost = effect.amount < 0 || (effect.amount === 0 && effect.requested_amount < 0);
    return `Player ${name} ${lost ? 'lost' : 'gained'} ${Math.abs(effect.amount)} ${effect.stat.replace('_', ' ')} ${values}`;
  }
  if (effect.type === 'HEAL_DAMAGE') {
    return effect.amount < 0
      ? `Player ${name} lost ${-effect.amount} Vitality while healing ${values}`
      : `Player ${name} healed ${effect.amount} Vitality ${values}`;
  }
  if (effect.type === 'VITALITY_LOSS') {
    return `Player ${name} lost ${-effect.amount} Vitality ${values}`;
  }
  throw new Error(`Unsupported Attack log effect: ${effect.type}`);
}

function log_action(game, player, action, payload, result) {
  let text = '';
  switch (action) {
    case 'WORK':
      text = format_work_log_text(player, payload, result);
      break;
    case 'DISTRIBUTE_WORK':
      text = format_distribute_work_log_text(player, payload, result);
      break;
    case 'REST':
      text = format_rest_log_text(player, payload, result);
      break;
    case 'DRAFT_RIVER':
      text = format_draft_river_log_text(player, payload, result);
      break;
    case 'DRAFT_DISCARD':
      text = format_draft_discard_log_text(player, payload, result);
      break;
    case 'BUY_ITEM':
      text = format_buy_item_log_text(player, payload, result);
      break;
    case 'LEVEL_UP':
      text = format_level_up_log_text(player, payload, result);
      break;
    case 'TRANSMUTE_ALIGNMENT_DURING_RAISING':
      text = format_transmute_alignment_log_text(player, payload, result);
      break;
    case 'TRANSMUTE_MONSTER_DURING_RAISING':
      text = format_transmute_monster_log_text(player, payload, result);
      break;
    case 'DRAW':
      text = `Player ${player.name} drew ${result.count} ${result.count === 1 ? 'card' : 'cards'}.`;
      break;
    case 'DECKOUT_RESHUFFLE':
      text = `Player ${player.name} shuffled their Reliquary into their Heart and lost ${result.vitality_lost} Vitality.`;
      break;
    case 'PLAY_CARD':
      text = `Player ${player.name} played ${card_database.techs.find(card => card.id === result.card_id).name}.`;
      break;
    case 'PLAY_ATTACK': {
      const name = card_database.techs.find(card => card.id === result.card_id).name;
      const dice_text = result.dice_rolls.map(dice => {
        const rolls = dice.rolls.map(roll => `${roll.raw} + ${roll.bonus} = ${roll.value}`).join(', ');
        return `Player ${dice.player_id} ${dice.purpose} ${dice.expression}: [${rolls}] = ${dice.total}`;
      }).join('; ');
      const before_effects = result.effect_changes
        .filter(effect => effect.timing === 'before_damage').map(effect => format_attack_effect(game, effect));
      const after_effects = result.effect_changes
        .filter(effect => effect.timing === 'after_damage').map(effect => format_attack_effect(game, effect));
      const details = [
        ...before_effects,
        ...(dice_text ? [dice_text] : []),
        `dealt ${result.damage} Attack damage`,
        ...after_effects
      ].join('; ');
      text = `Player ${player.name} used ${name}: rolled ${result.roll.raw} + ${result.roll.bonus} + Speed ${result.modifiers.attacker_speed} - Speed ${result.modifiers.defender_speed} = ${result.total} (${result.outcome}); ${details}.`;
      break;
    }
    default:
      text = '';
      break;
  }

  game.combat_log.push({
    player_id: player.player_id,
    pId: player.player_id,
    action,
    payload,
    result,
    text
  });
}

function log_system_text(game, action, text) {
  game.combat_log.push({
    player_id: null,
    pId: null,
    action,
    payload: {},
    result: {},
    text
  });
}

module.exports = {
  log_action,
  log_system_text
};
