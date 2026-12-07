const card_database = require('./cards');

const card_name_by_id = new Map(
  [...card_database.items, ...card_database.techs, ...card_database.monsters].map(card => [card.id, card.name])
);

function get_card_name(card_id) {
  const card_name = card_name_by_id.get(card_id);
  if (!card_name) throw new Error(`Unknown card: ${card_id}`);
  return card_name;
}

function format_bonus_sources(bonus_sources = []) {
  return bonus_sources.filter(bonus => bonus.amount !== 0).map(bonus => {
    const name = card_name_by_id.get(bonus.id);
    const source = name || `unknown source (${bonus.id})`;
    return ` ${bonus.amount < 0 ? '-' : '+'} ${Math.abs(bonus.amount)} from ${source}`;
  }).join('');
}

function format_bonus_note(bonus_sources, label = 'bonuses') {
  const sources = format_bonus_sources(bonus_sources);
  return sources ? ` (${label}:${sources})` : '';
}

function format_roll(roll) {
  const sources = format_bonus_sources(roll.bonus_sources);
  if (sources) return `${roll.raw}${sources} = ${roll.value}`;
  if (roll.bonus !== 0) return `${roll.raw} ${roll.bonus < 0 ? '-' : '+'} ${Math.abs(roll.bonus)} (source unavailable) = ${roll.value}`;
  return `${roll.raw}`;
}

function format_work_roll(roll) {
  const rule = roll.rule_bonus === 0 ? '' : ` + ${roll.rule_bonus} from the near-maximum Vitality rule`;
  return `${roll.raw}${rule}${format_bonus_sources(roll.bonus_sources)}`;
}

function format_work_log_text(player, payload = {}, result = {}) {
  const fatigue_roll = result.fatigue_item_id
    ? ` (from ${card_name_by_id.get(result.fatigue_item_id)})`
    : result.fatigue_roll && result.fatigue_roll.bonus_sources
    ? ` (${format_roll(result.fatigue_roll)})` : '';
  return `Player ${player.name}'s ${player.selected_monster.name} worked. Rolled ${format_work_roll(result.work_rolls[0])} and ${format_work_roll(result.work_rolls[1])}, then took ${result.fatigue} fatigue${fatigue_roll}.`;
}

function format_distribute_work_log_text(player, payload = {}, result = {}) {
  const gains = result.work_gains.map(gain => (
    `${gain.raw_amount} ${gain.resource === 'XP' ? 'exp' : 'gold'}${format_bonus_sources(gain.bonus_sources)}`
  )).join(' and ');
  return `Player ${player.name}'s ${player.selected_monster.name} gained ${gains}.`;
}

function format_rest_log_text(player, payload = {}, result = {}) {
  const roll = result.heal_roll && result.heal_roll.bonus_sources
    ? ` (roll: ${format_roll(result.heal_roll)})` : '';
  return `Player ${player.name}'s ${player.selected_monster.name} healed for ${result.heal.total_healed}${format_bonus_note(result.heal.bonus_sources, 'healing bonuses')}${roll}.`;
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
  if (result.in_battle) {
    const stat_names = {
      power: 'Power',
      resolve: 'Resolve',
      speed: 'Speed',
      mana: 'Mana',
      faith: 'Faith',
      maximum_vitality: 'Maximum Vitality'
    };
    const stat_name = stat_names[result.stat];
    if (!stat_name) throw new Error(`Unknown Battle level-up stat: ${result.stat}`);
    return `Player ${player.name}'s ${player.selected_monster.name} chose ${stat_name} for its Level Up.`;
  }
  return 'Monster leveled up!';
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
    const bonuses = format_bonus_note(effect.bonus_sources, 'healing bonuses');
    return effect.amount < 0
      ? `Player ${name} lost ${-effect.amount} Vitality while healing ${values}${bonuses}`
      : `Player ${name} healed ${effect.amount} Vitality ${values}${bonuses}`;
  }
  if (effect.type === 'VITALITY_LOSS') {
    return `Player ${name} lost ${-effect.amount} Vitality ${values}`;
  }
  throw new Error(`Unsupported Attack log effect: ${effect.type}`);
}

function format_dice_rolls(dice_rolls) {
  return dice_rolls.map(dice => {
    const rolls = dice.rolls.map(format_roll).join(', ');
    return `Player ${dice.player_id} ${dice.purpose} ${dice.expression}: [${rolls}] = ${dice.total}`;
  }).join('; ');
}

function format_card_choice_effect(game, effect) {
  if (effect.type === 'PAYMENT') return `paid ${effect.amount} ${effect.resource}${format_bonus_note(effect.bonus_sources, 'cost modifiers')}`;
  if (effect.type === 'STAT_BONUS') return effect.amount === 0 ? '' : `gained ${effect.amount} ${effect.stat} for Attack calculations this turn`;
  if (effect.type === 'BONUS') {
    if (effect.amount === 0) return '';
    return `gave Player ${game.players[effect.target_id].name} ${effect.amount} ${effect.bonus.replace('_', ' ')} for ${effect.remaining_uses} use(s)`;
  }
  if (effect.type === 'STAT_CHANGE') {
    const verb = effect.amount < 0 ? 'lost' : 'gained';
    return `${verb} ${Math.abs(effect.amount)} ${effect.stat} (${effect.before} -> ${effect.after})`;
  }
  if (effect.type === 'DISCARD') return `discarded ${effect.target}`;
  if (effect.type === 'DISCARD_CANCELLED') return 'the discard was cancelled by Laddy';
  if (effect.type === 'DRAW') return `drew ${effect.count} ${effect.count === 1 ? 'card' : 'cards'}`;
  if (effect.type === 'MILL_HEART') return `milled ${effect.count} card from each Monster Heart`;
  if (effect.type === 'BLOCK_DAMAGE') {
    return `prevented Player ${game.players[effect.target_id].name} from taking Damage for the rest of this turn`;
  }
  if (effect.type === 'DRAW_MODIFIER') {
    if (effect.operation === 'ADD' && effect.value === 0) return '';
    const change = effect.operation === 'SET_BASELINE' ? `set to ${effect.value}` : `modified by ${effect.value}`;
    return `Player ${game.players[effect.target_id].name}'s next turn draw ${change}`;
  }
  if (effect.type === 'DAMAGE') {
    if (effect.damage_type === 'VITALITY_LOSS') {
      return `Player ${game.players[effect.target_id].name} lost ${effect.damage} Vitality`;
    }
    const damage_type = effect.damage_type[0] + effect.damage_type.slice(1).toLowerCase();
    return `dealt ${effect.damage} ${damage_type} damage to Player ${game.players[effect.target_id].name}${format_bonus_note(effect.damage_bonuses, 'damage bonuses')}`;
  }
  if (effect.type === 'TERRAFORM') return `terraformed Abode ${effect.index + 1} to ${effect.alignment}`;
  if (effect.type === 'ALIGNMENT') return `changed Monster Alignment to ${effect.alignment}`;
  if (effect.type === 'SHUFFLE_ALIGNMENT') return `shuffled ${effect.target}`;
  if (effect.type === 'SHUFFLE_ABODE') return `shuffled Abode ${effect.index + 1}`;
  if (effect.type === 'SEARCH') return 'added a card from the Heart to the Hand';
  throw new Error(`Unsupported card choice log effect: ${effect.type}`);
}

function log_action(game, player, action, payload, result) {
  let text = '';
  switch (action) {
    case 'MONSTER_SELECTED':
      text = `Player ${player.name} selected a Monster.`;
      break;
    case 'HEART_LOCKED':
      text = `Player ${player.name} locked in a ${result.heart_count}-card Heart and ${result.sideboard_count}-card Sideboard.`;
      break;
    case 'SET_CARD':
      text = `Player ${player.name} set a card face down in Field slot ${result.zone_index + 1}.`;
      break;
    case 'DISCARD_CARD':
      text = `Player ${player.name} discarded ${result.zone === 'HAND'
        ? 'one Hand card'
        : result.zone === 'GEOMANCY'
          ? `an exposed Geomancy from Abode ${result.index + 1}`
          : `a Field card from slot ${result.index + 1}`}.`;
      break;
    case 'END_TURN_DISCARD':
      text = `Player ${player.name} discarded ${result.count} ${result.count === 1 ? 'card' : 'cards'} from their Hand at Turn end.`;
      break;
    case 'COUNTER_PASS':
      text = `Player ${player.name} passed the ${result.timing.toLowerCase()} response window.`;
      break;
    case 'WORK':
      text = format_work_log_text(player, payload, result);
      break;
    case 'DISTRIBUTE_WORK':
      text = format_distribute_work_log_text(player, payload, result);
      break;
    case 'ICHOR_CHOICE':
      text = result.used
        ? `Player ${player.name} used Ichor and revived with ${result.vitality} Vitality.`
        : `Player ${player.name} declined to use Ichor.`;
      break;
    case 'MULLIGAN_CUBE':
      text = `Player ${player.name} used Mulligan Cube; rerolled d${result.sides} from ${result.previous_raw} to ${result.raw}.`;
      break;
    case 'MUSHROOMIN_ROLL':
      text = `Player ${player.name}'s Mushroomin activated Toxic Spores: rolled a ${result.roll}; ${result.effect}.`;
      break;
    case 'MUSHROOMIN_TERRAFORM':
      text = `Player ${player.name}'s Mushroomin terraformed Abode ${result.abode_index + 1} to ${result.alignment}.`;
      break;
    case 'AUTOMOBILE_OVERLOAD':
      text = `Player ${player.name}'s Automobile overloaded: lost ${result.mana_lost} Mana, took ${result.vitality_lost} Vitality loss, stopped drawing, and ended its Turn.`;
      break;
    case 'COUNTER_USE':
      text = `Player ${player.name} used ${card_name_by_id.get(result.card_id)}.`;
      break;
    case 'NAZAAR_REFLECT':
      text = `Player ${player.name}'s Nazaar reflected ${result.damage} ${result.damage_kind === 'SPELL' ? 'Spell' : 'Attack'} damage from ${card_name_by_id.get(result.source_card_id)} to Player ${game.players[result.target_player_id].name}.`;
      break;
    case 'COUNTER_NEGATE':
      text = `Player ${player.name}'s ${card_name_by_id.get(result.card_id)} was negated by ${card_name_by_id.get(result.counter_id)}.`;
      break;
    case 'BOMB_TRAP_ROLL':
      text = `Player ${player.name} used Bomb Trap; rolled ${result.roll} - Resolve ${result.resolve} = ${result.amount}.`;
      break;
    case 'COUNTER_STAT':
      text = `Player ${player.name} used ${card_name_by_id.get(result.card_id)} and gained ${result.amount} ${result.stat}.`;
      break;
    case 'TURN_START_RESOURCE_GAIN':
      text = `Player ${player.name}'s Gilt-Bronze Burner granted ${result.amount} ${result.resource[0].toUpperCase()}${result.resource.slice(1)}.`;
      break;
    case 'GODDESS_SLATE_BONUS':
      text = result.copy_count === 0
        ? `Player ${player.name}'s Goddess Slate bonus is now +0 Power and +0 Resolve because there are no active copies.`
        : `Player ${player.name}'s ${result.copy_count > 1
          ? `${result.copy_count} Goddess Slates` : 'Goddess Slate'} ${result.copy_count > 1 ? 'grant' : 'grants'} +${result.amount} Power and +${result.amount} Resolve from ${result.faith} Faith.`;
      break;
    case 'LABYRINTH_ILLUSION_DAMAGE': {
      const mana = `absorbed ${result.absorbed} damage with Mana (${result.mana_before} -> ${result.mana_after} Mana)`;
      const overflow = result.vitality_damage > 0
        ? `; ${result.vitality_damage} damage continued to Vitality` : '';
      const discard = result.discarded_count > 0
        ? ', and Labyrinth Illusion was discarded' : '';
      text = `Player ${player.name}'s Labyrinth Illusion ${mana}${overflow}${discard}.`;
      break;
    }
    case 'HYPER_SPEED_ROLL':
      text = `Player ${player.name} used Hyper-Speed: rolled ${result.roll} + Speed ${result.own_speed} - Speed ${result.opponent_speed} = ${result.score}; ${result.prevented
        ? 'the incoming damage was prevented'
        : 'the incoming damage continued resolving'}.`;
      break;
    case 'SYNCRETISM_PAYMENT':
      text = `Player ${player.name} used Syncretism to pay ${card_name_by_id.get(result.card_id)}'s ${result.amount} ${result.original_resource[0].toUpperCase()}${result.original_resource.slice(1)} cost with ${result.amount} ${result.payment_resource[0].toUpperCase()}${result.payment_resource.slice(1)}.`;
      break;
    case 'SPIRAL_STORM_DAMAGE':
      text = `Player ${player.name}'s Spiral Storm dealt ${result.damage} Spell damage to Player ${game.players[result.target_id].name}${format_bonus_note(result.damage_bonuses, 'damage bonuses')}.`;
      break;
    case 'TREASURE_ALIGNMENT':
      text = `Player ${player.name} set ${card_name_by_id.get(result.card_id)} to ${result.alignment}.`;
      break;
    case 'COUNTER_ATTACK': {
      const name = card_name_by_id.get(result.card_id);
      const attack = result.attack_result;
      text = `Player ${player.name} used Counter Attack with ${name}: ${format_roll(attack.roll)}; dealt ${result.damage} Attack damage.`;
      break;
    }
    case 'MONSTER_ABILITY':
      text = result.message || (Object.hasOwn(result, 'abode_index')
        ? `Player ${player.name}'s Deva paid 2 Faith and terraformed Abode ${result.abode_index + 1} to ${result.alignment}.`
        : `Player ${player.name}'s Sleyeme changed Alignment to ${result.alignment}.`);
      break;
    case 'DJINN_NORMAL_DRAW':
      text = `Player ${player.name}'s Djinn took the normal turn-start draw.`;
      break;
    case 'DJINN_HEART_SEARCH':
      text = `Player ${player.name}'s Djinn used Wish to search two cards from the Heart.`;
      break;
    case 'DJINN_LEVEL_UPS':
      text = `Player ${player.name}'s Djinn used Wish to gain two Level Ups.`;
      break;
    case 'MOAI_DISCARD_SET':
      text = `Player ${player.name}'s Mo’ai discarded a Field card and set one Reliquary card face down.`;
      break;
    case 'MIMIC_SET':
      text = `Player ${player.name}'s Mimic ${result.skipped
        ? 'skipped its Battle-start search.'
        : 'set one card from the Heart face down.'}`;
      break;
    case 'HORANGI_DISCARD':
      text = `Player ${player.name}'s Horangi ${result.skipped
        ? 'declined its pre-Attack discard.'
        : result.cancelled
          ? 'targeted a card, but Laddy prevented the pre-Attack discard.'
          : 'discarded a card before the Attack.'}`;
      break;
    case 'SEA_CREATURE_WATER':
      text = `Player ${player.name}'s Sea Creature changed Abode ${result.abode_index + 1} to Water after returning ${result.returned_geomancies} Geomancy card(s) to their owners.`;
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
    case 'DRAFT_BONUS_CARD':
      text = `Player ${player.name} got a consolation prize!`;
      break;
    case 'BONUS_LEVEL_UP':
      text = 'Monster leveled up!';
      break;
    case 'BUY_ITEM':
      text = format_buy_item_log_text(player, payload, result);
      break;
    case 'USE_ITEM': {
      const name = card_name_by_id.get(result.item_id);
      if (!name) throw new Error(`Unknown item: ${result.item_id}`);
      if (Object.hasOwn(result, 'extra_main_actions')) {
        text = `Player ${player.name} used ${name}; gained ${result.extra_main_actions} extra main Raising action.`;
        break;
      }
      if (Object.hasOwn(result, 'drafted_card')) {
        text = `Player ${player.name} used ${name}; drafted ${result.drafted_card.name}.`;
        break;
      }
      if (Object.hasOwn(result, 'discarded_cards')) {
        const cards = result.discarded_cards.map(card => card.name).join(', ');
        text = `Player ${player.name} used ${name}; discarded ${result.discarded_cards.length} River card(s)${cards ? `: ${cards}` : ''}.`;
        break;
      }
      if (Object.hasOwn(result, 'stat_change')) {
        if (result.item_id === 'I005') {
          text = `Player ${player.name} used ${name}; Monster leveled up!`;
          break;
        }
        const stat = result.stat === 'maximum_vitality' ? 'maximum Vitality' : result.stat;
        const vitality = Object.hasOwn(result, 'vitality_before')
          ? `; Vitality ${result.vitality_before} -> ${result.vitality_after}` : '';
        text = `Player ${player.name} used ${name}${vitality}; ${result.stat_change > 0 ? 'increased' : 'decreased'} ${stat} by 1.`;
        break;
      }
      const dice = result.rolls.length > 0
        ? `; rolled ${result.dice}: [${result.rolls.map(format_roll).join(', ')}]` : '';
      const bonus = result.roll_bonus > 0 ? `; gained +${result.roll_bonus} on the next roll` : '';
      text = `Player ${player.name} used ${name}${dice}; healed ${result.heal.total_healed} Vitality${format_bonus_note(result.heal.bonus_sources, 'healing bonuses')}${bonus}.`;
      break;
    }
    case 'SEASON_START_ITEM': {
      const name = card_name_by_id.get(result.item_id);
      if (!name) throw new Error(`Unknown item: ${result.item_id}`);
      text = `Player ${player.name}'s ${name} healed ${result.heal.total_healed} Vitality${format_bonus_note(result.heal.bonus_sources, 'healing bonuses')} and granted ${result.exp_gain.total_amount} XP${format_bonus_note(result.exp_gain.bonus_sources, 'XP bonuses')}.`;
      break;
    }
    case 'LEVEL_UP':
      text = format_level_up_log_text(player, payload, result);
      break;
    case 'TRANSMUTE_ALIGNMENT_DURING_RAISING':
      text = format_transmute_alignment_log_text(player, payload, result);
      break;
    case 'TRANSMUTE_MONSTER_DURING_RAISING':
      text = format_transmute_monster_log_text(player, payload, result);
      break;
    case 'DRAW': {
      text = `Player ${player.name} drew ${result.count} ${result.count === 1 ? 'card' : 'cards'}.`;
      if (result.draw_modifiers) {
        const modifiers = result.draw_modifiers.map(modifier => {
          const name = card_name_by_id.get(modifier.id) || `unknown source (${modifier.id})`;
          if (modifier.operation === 'SET_BASELINE') return `draw override ${modifier.value} from ${name}`;
          return `${modifier.value < 0 ? '-' : '+'} ${Math.abs(modifier.value)} from ${name}`;
        });
        text = `Player ${player.name} drew ${result.count} ${result.count === 1 ? 'card' : 'cards'} (${modifiers.join('; ')}).`;
      }
      break;
    }
    case 'DECKOUT_RESHUFFLE':
      text = `Player ${player.name} shuffled their Reliquary into their Heart and lost ${result.vitality_lost} Vitality.`;
      break;
    case 'PLAY_CARD':
      text = result.card_id === 'T038'
        ? `Player ${player.name} played Goddess Slate: +${result.goddess_slate_amount} Power and +${result.goddess_slate_amount} Resolve from ${result.faith} Faith.`
        : `Player ${player.name} played ${card_database.techs.find(card => card.id === result.card_id).name}.`;
      break;
    case 'PLAY_GEOMANCY_ALIGNMENT':
      text = `Player ${player.name} played ${card_database.techs.find(card => card.id === result.card_id).name} and set their Monster's Alignment to ${result.alignment}.`;
      break;
    case 'TRIGGER_EFFECT': {
      const name = card_name_by_id.get(result.card_id);
      if (!name) throw new Error(`Unknown trigger card: ${result.card_id}`);
      const details = [format_dice_rolls(result.dice_rolls), ...result.effects.map(effect => format_card_choice_effect(game, effect))]
        .filter(Boolean);
      text = `Player ${player.name} resolved ${name}: ${details.join('; ')}.`;
      break;
    }
    case 'PLAY_EFFECT': {
      const name = card_database.techs.find(card => card.id === result.card_id).name;
      const details = [];
      if (result.payment !== null) {
        const payments = Array.isArray(result.payment) ? result.payment : [result.payment];
        details.push(...payments.map(payment => `paid ${payment.amount} ${payment.resource}${format_bonus_note(payment.bonus_sources, 'cost modifiers')}`));
      }
      const dice_text = format_dice_rolls(result.dice_rolls);
      if (dice_text) details.push(dice_text);
      if (result.type === 'NO_EFFECT') {
        details.push(`no effect: no ${result.alignment} Alignment`);
      } else if (result.type === 'STAT_CHANGE') {
        const verb = result.amount < 0 ? 'lost' : 'gained';
        details.push(`${verb} ${Math.abs(result.amount)} ${result.stat} (${result.before} -> ${result.after})`);
      } else if (result.type === 'HEAL') {
        details.push(result.amount < 0
          ? `lost ${-result.amount} Vitality while healing (${result.before} -> ${result.after})${format_bonus_note(result.bonus_sources, 'healing bonuses')}`
          : `healed ${result.amount} Vitality (${result.before} -> ${result.after})${format_bonus_note(result.bonus_sources, 'healing bonuses')}`);
      } else if (result.type === 'DAMAGE') {
        details.push(`dealt ${result.damage} Spell damage to Player ${game.players[result.target_id].name}${format_bonus_note(result.damage_bonuses, 'damage bonuses')}`);
      } else if (result.type === 'CHOICE_EFFECT') {
        details.push(...result.effects.map(effect => format_card_choice_effect(game, effect)).filter(Boolean));
      } else {
        throw new Error(`Unsupported card log effect: ${result.type}`);
      }
      text = `Player ${player.name} played ${name}: ${details.join('; ')}.`;
      break;
    }
    case 'PLAY_ATTACK': {
      const name = card_database.techs.find(card => card.id === result.card_id).name;
      const dice_text = format_dice_rolls(result.dice_rolls);
      const before_effects = result.effect_changes
        .filter(effect => effect.timing === 'before_damage').map(effect => format_attack_effect(game, effect));
      const after_effects = result.effect_changes
        .filter(effect => effect.timing === 'after_damage').map(effect => format_attack_effect(game, effect));
      const accuracy_bonuses = (result.accuracy_bonus_sources || []).map(bonus => (
        `Player ${game.players[bonus.player_id].name} accuracy Speed${format_bonus_sources([bonus])}`
      ));
      const stat_bonuses = (result.stat_bonus_sources || []).map(bonus => (
        `Player ${game.players[bonus.player_id].name} ${bonus.stat}${format_bonus_sources([bonus])}`
      ));
      const details = [
        ...accuracy_bonuses,
        ...stat_bonuses,
        ...before_effects,
        ...(dice_text ? [dice_text] : []),
        `dealt ${result.damage} Attack damage${format_bonus_note(result.damage_bonuses, 'damage bonuses')}`,
        ...after_effects,
        ...(result.damage_target_vitality ? [
          `Player ${game.players[result.damage_target_vitality.target_id].name} lost ${Math.max(0, result.damage_target_vitality.before - result.damage_target_vitality.after)} Vitality (${result.damage_target_vitality.before} -> ${result.damage_target_vitality.after})`
        ] : [])
      ].join('; ');
      const attacker_speed = result.modifiers.attacker_speed === 0 ? '' : ` + Speed ${result.modifiers.attacker_speed}`;
      const defender_speed = result.modifiers.defender_speed === 0 ? '' : ` - Speed ${result.modifiers.defender_speed}`;
      const speed_applies = attacker_speed || defender_speed;
      const roll_text = format_roll(result.roll);
      const roll = speed_applies && roll_text.includes(' = ') ? `(${roll_text})` : roll_text;
      const total = speed_applies ? ` = ${result.total}` : '';
      text = `Player ${player.name} used ${name}: rolled ${roll}${attacker_speed}${defender_speed}${total} (${result.outcome}); ${details}.`;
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
  log_system_text,
  get_card_name
};
