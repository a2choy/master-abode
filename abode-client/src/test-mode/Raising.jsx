import React, { useState } from 'react';
import { GameCard } from '../CardTiles.jsx';
import SecretMonsterSelection from './MonsterSelection.jsx';

const stat_labels = [
  ['Power', 'power'], ['Resolve', 'resolve'], ['Mana', 'mana'],
  ['Faith', 'faith'], ['Speed', 'speed'], ['Vitality', 'vitality'],
  ['Maximum Vitality', 'maximum_vitality']
];

function StatInput({ label, stat, value, is_active, send_action }) {
  return (
    <form onSubmit={event => {
      event.preventDefault();
      send_action('SET_TEST_STAT', { stat, value: Number(new FormData(event.currentTarget).get(stat)) });
    }} style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
      <label style={{ flex: 1 }}>{label}</label>
      <input type="number" step="1" required name={stat} defaultValue={value} disabled={!is_active} style={{ width: '55px' }} aria-label={label} />
      <button type="submit" disabled={!is_active}>Set</button>
    </form>
  );
}

export function SecretMonsterStats({ player, is_active, send_action }) {
  return (
    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
      <GameCard card={player.selected_monster} />
      <div style={{ width: '210px', border: '1px solid black', padding: '5px', background: 'white', fontSize: '11px' }}>
        <strong>{player.selected_monster.name} ({player.selected_monster.alignment})</strong>
        {stat_labels.map(([label, stat]) => (
          <StatInput key={`${stat}:${player.stats.current[stat]}`} label={label} stat={stat} value={player.stats.current[stat]} is_active={is_active} send_action={send_action} />
        ))}
      </div>
    </div>
  );
}

export function SecretRaisingCatalog({ game, is_active, send_action }) {
  const [tech_search, set_tech_search] = useState('');
  const [item_search, set_item_search] = useState('');
  const catalog_section = (title, cards, query, set_query, action) => (
    <section style={{ border: '2px solid black', padding: '8px', minWidth: 0 }}>
      <strong>{title}</strong>{' '}
      <input aria-label={`Search ${title}`} placeholder="Search by name or ID" value={query} onChange={event => set_query(event.target.value)} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', overflowY: 'auto', maxHeight: '25vh', marginTop: '8px', justifyContent: 'center' }}>
        {cards.map((card, index) => ({ card, index }))
          .filter(({ card }) => `${card.id} ${card.name}`.toLowerCase().includes(query.toLowerCase()))
          .map(({ card, index }) => (
            <GameCard key={card.instance_id} card={card} onClick={is_active ? () => send_action(action, { index }) : undefined} />
          ))}
      </div>
    </section>
  );
  return (
    <>
      {catalog_section('TECH CARDS', game.river_cards, tech_search, set_tech_search, 'DRAFT_RIVER')}
      {catalog_section('ITEMS', game.item_market_cards, item_search, set_item_search, 'BUY_ITEM')}
    </>
  );
}

export function SecretRaisingActions({ game, player, is_active, send_action }) {
  const [stat, set_stat] = useState('power');
  const [alignment, set_alignment] = useState('FIRE');
  const [show_monsters, set_show_monsters] = useState(false);
  return (
    <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginBottom: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
      <button disabled={!is_active} onClick={() => send_action('SKIP_RAISING')}>SKIP RAISING PHASE</button>
      <button disabled={!is_active} onClick={() => send_action('WORK')}>WORK</button>
      <button disabled={!is_active} onClick={() => send_action('REST')}>REST</button>
      <select value={stat} onChange={event => set_stat(event.target.value)}>
        {stat_labels.filter(([, key]) => key !== 'vitality').map(([label, key]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <button disabled={!is_active || player.experience_points < game.rules.xp_cost_level_up} onClick={() => send_action('LEVEL_UP', { stat })}>+1 STAT ({game.rules.xp_cost_level_up} XP)</button>
      <select value={alignment} onChange={event => set_alignment(event.target.value)}>
        {game.rules.alignments.map(value => <option key={value} value={value}>{value}</option>)}
      </select>
      <button disabled={!is_active || player.experience_points < game.rules.xp_cost_transmutation_alignment} onClick={() => send_action('TRANSMUTE_ALIGNMENT_DURING_RAISING', { alignment })}>NEW ALIGNMENT ({game.rules.xp_cost_transmutation_alignment} XP)</button>
      <button disabled={!is_active || player.experience_points < game.rules.xp_cost_transmutation_full} onClick={() => set_show_monsters(true)}>NEW MONSTER ({game.rules.xp_cost_transmutation_full} XP)</button>
      {show_monsters && <SecretMonsterSelection title="TRANSMUTE NEW MONSTER" options={game.monster_card_database} on_cancel={() => set_show_monsters(false)} on_select={monster => {
        send_action('TRANSMUTE_MONSTER_DURING_RAISING', { monster_id: monster.id });
        set_show_monsters(false);
      }} />}
    </div>
  );
}
