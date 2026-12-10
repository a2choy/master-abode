import React, { useEffect, useState } from 'react';
import { build_server_endpoint } from './server-url.js';

const OPTION_LABELS = {
  maximum_inventory_items: 'Maximum Inventory Items',
  field_zone_count: 'Field Zone Count',
  center_abode_count: 'Center Abode Count',
  minimum_monster_heart_size: 'Minimum Monster Heart Size',
  deck_card_copy_limit: 'Tech Card Copy Limit',
  item_card_copy_limit: 'Item Card Copy Limit',
  abode_card_copy_limit: 'Abode Card Copy Limit',
  raising_initial_techs_dealt: 'Initial Techs Dealt',
  raising_starting_gold: 'Starting Gold',
  raising_starting_experience_points: 'Starting Experience Points',
  raising_river_size: 'River Size',
  raising_market_size: 'Item Market Size',
  raising_seasons_count: 'Raising Seasons',
  raising_rounds_per_season: 'Rounds Per Season',
  xp_cost_level_up: 'Level Up XP Cost',
  xp_cost_draft_river_discard: 'River Discard Draft XP Cost',
  xp_cost_transmutation_full: 'Monster Transmutation XP Cost',
  xp_cost_transmutation_alignment: 'Alignment Transmutation XP Cost',
  battle_starting_draw_count: 'Battle Starting Draw Count',
  round_up: 'Round Up',
  hand_discard_at_turn_end: 'Discard Hand at Turn End',
  match_rounds_to_win: 'Wins Needed in Best-of Series',
  enable_battle_consumables: 'Enable Battle Consumables',
  deckout_reshuffle_vitality_penalty: 'Deckout Vitality Penalty'
};

export default function GameOptions({ socket_url, value, onChange }) {
  const [options, set_options] = useState(value);

  useEffect(() => {
    if (options) return;
    fetch(build_server_endpoint(socket_url, '/game-options'))
      .then(response => {
        if (!response.ok) throw new Error('Could not load game options.');
        return response.json();
      })
      .then(set_options);
  }, [socket_url, options]);

  useEffect(() => {
    if (options) onChange(options);
  }, [options, onChange]);

  if (!options) return <div>Loading game options...</div>;

  const update_option = (option_name, option_value) => {
    set_options(current => ({
      ...current,
      [option_name]: option_value
    }));
  };

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: '1fr 140px',
      gap: '6px 12px',
      width: 'min(560px, 90vw)',
      maxHeight: '55vh',
      overflowY: 'auto',
      border: '1px solid black',
      padding: '12px',
      boxSizing: 'border-box',
      margin: '10px 0',
      alignItems: 'center'
    }}>
      {Object.entries(options).map(([option_name, option_value]) => (
        <React.Fragment key={option_name}>
          <label htmlFor={`game-option-${option_name}`}>
            {OPTION_LABELS[option_name] || option_name}
          </label>
          {typeof option_value === 'boolean' ? (
            <div style={{ display: 'flex', gap: '12px' }}>
              {[true, false].map(boolean_value => (
                <label key={String(boolean_value)}>
                  <input
                    id={`game-option-${option_name}-${boolean_value}`}
                    type="radio"
                    name={option_name}
                    checked={option_value === boolean_value}
                    onChange={() => update_option(option_name, boolean_value)}
                  />
                  {boolean_value ? 'True' : 'False'}
                </label>
              ))}
            </div>
          ) : (
            <input
              id={`game-option-${option_name}`}
              type="number"
              step="1"
              value={option_value}
              onChange={event => update_option(
                option_name,
                Number(event.target.value)
              )}
              style={{ padding: '5px', border: '1px solid black' }}
            />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}
