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
