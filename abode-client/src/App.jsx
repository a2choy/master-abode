// Main client application: connects to the game server and renders the game interface.
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { io } from 'socket.io-client';
import GAME_UI_COLORS from '../../shared/ui-colors.json';
import UI_SETTINGS from '../../shared/ui-settings.json';
import { CardTileGrid, GameCard } from './CardTiles.jsx';
import PendingInteractionOverlay, { FieldCardActionPrompt } from './PendingInteractionOverlay.jsx';
import SecretMonsterSelection from './test-mode/MonsterSelection.jsx';
import { SecretMonsterStats, SecretRaisingCatalog, SecretRaisingActions } from './test-mode/Raising.jsx';
import ReplayControls, { ReplayLoader } from './ReplayControls.jsx';
import GameOptions from './GameOptions.jsx';
import { normalize_server_url } from './server-url.js';

const SOCKET_SERVER_URL = normalize_server_url(import.meta.env.DEV
  ? 'http://localhost:3001'
  : 'https://master-abode.onrender.com/');
const DEFAULT_ROOM_CODE = 'room code';
// ==========================================
// UI COLOR CONSTANTS (Kept frontend-side to avoid Vite import crashes)
// ==========================================
const UI_COLORS = GAME_UI_COLORS.COLORS;
const BATTLE_HIGHLIGHTS = GAME_UI_COLORS.BATTLE_HIGHLIGHTS;
const FACE_DOWN_CARD_BACK_OPTIONS = [
  { key: 'FACEDOWN_TEAL', image: '/images/facedown/cardback_map_1.webp' },
  { key: 'FACEDOWN_PINK', image: '/images/facedown/cardback_map_2.webp' },
  { key: 'FACEDOWN_PURPLE', image: '/images/facedown/cardback_map_3.webp' },
  { key: 'FACEDOWN_LIGHT_GREEN', image: '/images/facedown/cardback_map_4.webp' }
];
const GM_MODE_AVAILABLE = import.meta.env.DEV;
const ABODE_IMAGES = {
  WATER: '/images/abodes/Abodes-1.png',
  FOREST: '/images/abodes/Abodes-2.png',
  FIRE: '/images/abodes/Abodes-3.png',
  MOUNTAIN: '/images/abodes/Abodes-4.png',
  METAL: '/images/abodes/Abodes-5.png',
  STAR: '/images/abodes/Abodes-6.png',
  MOON: '/images/abodes/Abodes-7.png',
  SUN: '/images/abodes/Abodes-8.png'
};

// ==========================================
// 1. REUSABLE ATOMIC COMPONENTS
// ==========================================

const ReliquaryHoverPreview = ({ cards, children }) => {
  const [preview_position, set_preview_position] = useState(null);
  const hover_timer = useRef(null);

  const clear_hover_timer = () => {
    if (hover_timer.current !== null) {
      clearTimeout(hover_timer.current);
      hover_timer.current = null;
    }
  };
  const handle_mouse_enter = event => {
    if (!UI_SETTINGS.ENABLE_RELIQUARY_HOVER_PREVIEW) return;
    clear_hover_timer();
    const target = event.currentTarget;
    hover_timer.current = setTimeout(() => {
      const rect = target.getBoundingClientRect();
      const width = Math.min(398, window.innerWidth - 16);
      const space_above = rect.top - 8;
      const space_below = window.innerHeight - rect.bottom - 8;
      const show_above = space_above >= space_below;
      set_preview_position({
        left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
        width,
        maxHeight: Math.max(0, Math.min(window.innerHeight * 0.7, show_above ? space_above : space_below)),
        ...(show_above ? { bottom: window.innerHeight - rect.top } : { top: rect.bottom })
      });
    }, UI_SETTINGS.CARD_HOVER_PREVIEW_DELAY_MS);
  };
  const handle_mouse_leave = () => {
    clear_hover_timer();
    set_preview_position(null);
  };

  useEffect(() => () => clearTimeout(hover_timer.current), []);

  return (
    <div
      onMouseEnter={handle_mouse_enter}
      onMouseLeave={handle_mouse_leave}
      style={{ position: 'relative', width: '100%' }}
    >
      {children}
      {UI_SETTINGS.ENABLE_RELIQUARY_HOVER_PREVIEW && preview_position && cards.length > 0 && createPortal(
        <div style={{
          position: 'fixed',
          ...preview_position,
          zIndex: 10000,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, 90px)',
          justifyContent: 'center',
          gap: '6px',
          overflowY: 'auto',
          boxSizing: 'border-box',
          padding: '8px',
          border: '2px solid black',
          background: 'white',
          boxShadow: '0 8px 24px rgba(0,0,0,0.35)'
        }}>
          {cards.map((card, index) => (
            <GameCard key={index} card={{ ...card, is_face_down: false }} disablePreview />
          ))}
        </div>,
        document.body
      )}
    </div>
  );
};

const AlignmentText = ({ type }) => {
  const color = UI_COLORS[type] || UI_COLORS.TEXT_DEFAULT;
  return <span style={{ color: color, fontWeight: 'bold' }}>{type}</span>;
};


const MonsterCard = ({ monster, onSelect }) => (
  <div onClick={onSelect} style={{ border: '2px solid black', cursor: 'pointer', backgroundColor: 'white', width: '160px', height: '230px', overflow: 'hidden' }}>
    {monster.image
      ? <img src={monster.image} alt={monster.name} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      : <strong style={{ display: 'block', padding: '15px', textAlign: 'center' }}>{monster.name}</strong>}
  </div>
);

const StatDisplay = ({ label, current, base }) => {
  let color = UI_COLORS.TEXT_DEFAULT;
  if (current > base) color = UI_COLORS.HP_HIGH; 
  if (current < base) color = UI_COLORS.HP_LOW; 
  return (
    <div style={{ color, fontWeight: color !== UI_COLORS.TEXT_DEFAULT ? 'bold' : 'normal', display: 'flex', justifyContent: 'space-between' }}>
      <span>{label}: {current}</span>
    </div>
  );
};

const renderVitality = (stats) => {
  const { vitality, maximum_vitality } = stats;
  if (!Number.isFinite(vitality) || !Number.isFinite(maximum_vitality)) {
    throw new Error('Current vitality and maximum_vitality must be finite numbers.');
  }
  const color = vitality > maximum_vitality ? UI_COLORS.HP_HIGH : (vitality < maximum_vitality ? UI_COLORS.HP_LOW : UI_COLORS.TEXT_DEFAULT);
  return <><span style={{color, fontWeight:'bold'}}>{vitality}</span>/{maximum_vitality}</>;
};

const getHeartCount = (player, phase) => (
  phase === 'RAISING' || phase === 'DECK_BUILDING' || phase === 'FREEPLAY_DRAFT'
    ? player.draft_pool_cards.length
    : player.monster_heart_cards.length
);

const has_opponent_damage_effect = effect => {
  if (effect.type === 'DAMAGE') return effect.target === 'OPPONENT';
  if (effect.type === 'ROLL_DAMAGE') return has_opponent_damage_effect(effect.damage);
  if (effect.type === 'CHOOSE') return Object.values(effect.actions).some(has_opponent_damage_effect);
  if (effect.type === 'ACTION_CHOICE') return effect.options.some(option => has_opponent_damage_effect(option.effect));
  return false;
};

const hasOpponentDamageTarget = card => card?.sub_type === 'ATTACK'
  || ['DEAL_SPELL_DAMAGE', 'DISCARD_AND_DAMAGE'].includes(card?.effect_type)
  || (card?.effect_type === 'CARD_EFFECTS' && card.params.effects.some(has_opponent_damage_effect))
  || Boolean(card?.params?.damage_dice || card?.params?.end_turn_damage_scaling)
  || Boolean(card?.params?.choices?.includes('damage'))
  || /damage/i.test(card?.log_template || '');

const MonsterStatsPanel = ({ player, gmMode, ability_controls }) => {
  const selected_monster = player.selected_monster;
  if (!selected_monster || selected_monster.hidden || !selected_monster.stats || !player.stats?.current) {
    return null;
  }
  const displayedStats = player.stats.current;
  const stats = [
    ['Power', 'power'],
    ['Resolve', 'resolve'],
    ['Mana', 'mana'],
    ['Faith', 'faith'],
    ['Speed', 'speed']
  ];

  return (
    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
      <div>
        <GameCard card={selected_monster} gmMode={gmMode} />
        {ability_controls}
      </div>
      <div style={{ width: '130px', border: '1px solid black', padding: '5px', fontSize: '10px', backgroundColor: 'white' }}>
        <strong>{selected_monster.name}</strong> (<AlignmentText type={selected_monster.alignment} />)
        {stats.map(([label, stat]) => (
          <StatDisplay
            key={stat}
            label={label}
            current={displayedStats[stat]}
            base={selected_monster.stats[stat]}
          />
        ))}
        <div>
          Vitality: {renderVitality(displayedStats)}
        </div>
        {selected_monster.name === 'Djinn' && (
          <div>WISH: {player.ability_counters?.djinn_wishes_used || 0}/3 used</div>
        )}
        {selected_monster.id === 'M014' && (
          <div>MO’AI: {player.ability_counters?.moai_activations || 0}/5 used</div>
        )}
      </div>
    </div>
  );
};

const MonsterAbilityControls = ({ player, turnNumber, isEnabled, sendAction, rules }) => {
  if (!player?.selected_monster) return null;
  const monsterName = player.selected_monster.name;
  const counters = player.ability_counters || {};
  const own_turn_number = counters.own_turn_number || 1;
  const moaiLastUsedTurn = counters.moai_last_used_own_turn;
  const moaiReady = (counters.moai_activations || 0) < rules.moai_max_activations_per_battle
    && (!Number.isInteger(moaiLastUsedTurn)
      || own_turn_number - moaiLastUsedTurn >= rules.moai_min_turn_gap);

  if (monsterName === 'Sleyeme') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', margin: '6px' }}>
        <button disabled={!isEnabled} onClick={() => sendAction('ACTIVATE_MONSTER_ABILITY')}>Change Alignment</button>
      </div>
    );
  }

  if (monsterName === 'Deva') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', margin: '6px' }}>
        <button disabled={!isEnabled || player.stats.current.faith < 2} onClick={() => sendAction('ACTIVATE_MONSTER_ABILITY')}>
          Terraform an Abode (2 Faith)
        </button>
      </div>
    );
  }

  if (player.selected_monster.id === 'M014') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', margin: '6px' }}>
        <button disabled={!isEnabled || !moaiReady} onClick={() => sendAction('ACTIVATE_MONSTER_ABILITY', { ability: 'MOAI' })}>
          Activate Secrets of Mo’ai ({counters.moai_activations || 0}/{rules.moai_max_activations_per_battle})
        </button>
      </div>
    );
  }

  return null;
};

// ==========================================
// 2. OVERLAY & SIDEBAR COMPONENTS
// ==========================================

const MonsterSelectionOverlay = ({ options, onSelect, isReady, title = "SELECT YOUR MONSTER", canCancel, onCancel }) => {
  if (isReady) return (
    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'rgba(255,255,255,0.9)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <h2>Waiting for opponent...</h2>
    </div>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(255,255,255,0.95)', zIndex: 7000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <h2 style={{ marginBottom: '20px' }}>{title}</h2>
      <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', justifyContent: 'center', overflowY: 'auto', maxHeight: '70vh' }}>
        {options.map((monster, idx) => (
          <MonsterCard key={idx} monster={monster} onSelect={() => onSelect(monster)} />
        ))}
      </div>
      {canCancel && <button onClick={onCancel} style={{ marginTop: '20px', padding: '10px 20px', cursor: 'pointer' }}>Cancel</button>}
    </div>
  );
};

const BattleNumberChoice = ({ number, onSubmit }) => {
  const [text, set_text] = useState(String(number.minimum));
  const [slider_value, set_slider_value] = useState(number.minimum);
  const value = Number(text);
  const valid = text.trim() !== '' && Number.isInteger(value)
    && value >= number.minimum && value <= number.maximum;
  const update_text = next_text => {
    set_text(next_text);
    const next_value = Number(next_text);
    if (next_text.trim() !== '' && Number.isInteger(next_value)
        && next_value >= number.minimum && next_value <= number.maximum) {
      set_slider_value(next_value);
    }
  };
  return (
    <>
      <label>
        {number.resource} to pay ({number.minimum}–{number.maximum})
        <input type="range" aria-label={`${number.resource} payment slider`}
          min={number.minimum} max={number.maximum} step="1" value={slider_value}
          onChange={event => update_text(event.target.value)} />
      </label>
      <input type="number" aria-label={`${number.resource} payment amount`}
        min={number.minimum} max={number.maximum} step="1" value={text}
        onChange={event => update_text(event.target.value)} />
      <button type="button" disabled={!valid} onClick={() => onSubmit(value)}>Submit</button>
    </>
  );
};

const ChoiceLabel = ({ label, icon }) => (
  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
    {icon && <img src={icon} alt="" style={{ width: '24px', height: '24px', objectFit: 'contain' }} />}
    <span>{label}</span>
  </span>
);

const LevelUpAllocation = ({
  title,
  options,
  currentStats,
  maximumPoints,
  requiredPoints = 0,
  direction = 'up',
  onSubmit,
  onCancel = null
}) => {
  const [allocations, set_allocations] = useState(
    Object.fromEntries(options.map(([, stat]) => [stat, 0]))
  );
  const allocated_points = Object.values(allocations)
    .reduce((total, count) => total + count, 0);
  const must_use_all = requiredPoints > 0;
  const can_submit = must_use_all
    ? allocated_points === requiredPoints
    : allocated_points > 0 && allocated_points <= maximumPoints;
  const change_allocation = (stat, delta) => {
    set_allocations(current => {
      const next_count = current[stat] + delta;
      const current_total = Object.values(current)
        .reduce((total, count) => total + count, 0);
      const next_total = current_total - current[stat] + next_count;
      if (next_count < 0 || next_total > maximumPoints) return current;
      return { ...current, [stat]: next_count };
    });
  };

  return (
    <>
      <strong>{title}</strong>
      <div>
        {allocated_points}/{must_use_all ? requiredPoints : maximumPoints}
        {' '}{direction === 'up' ? 'Level Ups' : 'Level Downs'} allocated
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {options.map(([label, stat]) => (
          <div key={stat} style={{ display: 'grid', gridTemplateColumns: '1fr 42px 40px 40px', gap: '6px', alignItems: 'center' }}>
            <div style={{ border: '1px solid black', padding: '10px', textAlign: 'center' }}>
              <ChoiceLabel
                label={label}
                icon={`/images/icons/${stat === 'maximum_vitality' ? 'vitality' : stat}.png`}
              />
            </div>
            <strong style={{
              textAlign: 'center',
              color: allocations[stat] > 0
                ? direction === 'up'
                  ? UI_COLORS.HP_HIGH
                  : UI_COLORS.HP_LOW
                : UI_COLORS.TEXT_DEFAULT
            }}>
              {currentStats[stat] + (direction === 'up'
                ? allocations[stat]
                : -allocations[stat])}
            </strong>
            <button
              type="button"
              aria-label={`Decrease ${label}`}
              disabled={direction === 'up'
                ? allocations[stat] === 0
                : allocated_points >= maximumPoints || currentStats[stat] - allocations[stat] <= 0}
              onClick={() => change_allocation(
                stat,
                direction === 'up' ? -1 : 1
              )}
              style={{ padding: '8px', border: '1px solid black', background: 'white' }}
            >
              ↓
            </button>
            <button
              type="button"
              aria-label={`Increase ${label}`}
              disabled={direction === 'up'
                ? allocated_points >= maximumPoints
                : allocations[stat] === 0}
              onClick={() => change_allocation(
                stat,
                direction === 'up' ? 1 : -1
              )}
              style={{ padding: '8px', border: '1px solid black', background: 'white' }}
            >
              ↑
            </button>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginTop: '4px' }}>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
        <button
          type="button"
          disabled={!can_submit}
          onClick={() => onSubmit(allocations)}
        >
          Submit
        </button>
      </div>
    </>
  );
};

const BattleChoiceOverlay = ({ interaction, role, onSubmit }) => {
  const [selected, set_selected] = useState([]);
  if (interaction.player_id !== role) {
    return <strong>Waiting for the opponent to respond...</strong>;
  }
  if (interaction.presentation === 'YES_NO') {
    return (
      <>
        <strong>{interaction.title}</strong>
        {interaction.roll && <span>d{interaction.roll.sides}: {interaction.roll.value}</span>}
        {interaction.options.map(option => (
          <button key={option.id} type="button" onClick={() => onSubmit(option.id)}>{option.label}</button>
        ))}
      </>
    );
  }
  if (interaction.number) return <BattleNumberChoice number={interaction.number} onSubmit={onSubmit} />;
  if (interaction.presentation === 'LEVEL_UP_CHOICE') {
    return (
      <LevelUpAllocation
        title={interaction.title}
        options={interaction.options.map(option => [option.label, option.id])}
        currentStats={interaction.level_up_stats}
        maximumPoints={interaction.level_up_points}
        requiredPoints={interaction.level_up_points}
        onSubmit={allocations => onSubmit({ allocations })}
      />
    );
  }
  const { minimum, maximum } = interaction.selection;
  if (interaction.presentation === 'COUNTER_CARDS') {
    const getCounterText = () => {
      if (interaction.counter_timing === 'DAMAGE' && interaction.options[0]) {
        const option = interaction.options[0];
        return `Taking ${option.damage_amount} damage from ${option.source_card_name}.`;
      }
      if (interaction.counter_timing === 'CARD_PLAY' && interaction.options[0]) {
        const option = interaction.options[0];
        return `${option.source_card_name} was activated.`;
      }
      return '';
    };
    return (
      <>
        <strong>{interaction.title}</strong>
        {getCounterText() && <div>{getCounterText()}</div>}
        <CardTileGrid
          cards={interaction.options.map(option => ({
            key: option.id,
            card: option.card,
            value: option.id,
            disabled: option.disabled
          }))}
          minSelectable={minimum}
          maxSelectable={maximum}
          layout="horizontal"
          renderFooter={({ selectedCards, canConfirm, confirm }) => (
            <div style={{ display: 'flex', justifyContent: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={() => onSubmit(interaction.pass_option.id)}
              >
                {interaction.pass_option.label}
              </button>
              <button type="button" disabled={!canConfirm} onClick={confirm}>Submit</button>
            </div>
          )}
          onConfirm={selected_cards => onSubmit(selected_cards.map(entry => entry.value))}
        />
      </>
    );
  }
  if (interaction.presentation === 'CARD_TILES') {
    return (
      <>
        <strong>{interaction.title}: select {minimum} {minimum === 1 ? 'card' : 'cards'}</strong>
        {interaction.cancel_option && (
          <button type="button" onClick={() => onSubmit(interaction.cancel_option.id)}>
            {interaction.cancel_option.label}
          </button>
        )}
        <CardTileGrid
          cards={interaction.options.map(option => ({ key: option.id, card: option.card, value: option.id }))}
          minSelectable={minimum}
          maxSelectable={maximum}
          onConfirm={selected_cards => onSubmit(selected_cards.map(entry => entry.value))}
          confirmLabel="Submit"
        />
      </>
    );
  }
  const toggle_option = id => set_selected(current => (
    current.includes(id) ? current.filter(value => value !== id)
      : maximum === 1 ? [id]
        : current.length < maximum ? [...current, id] : current
  ));
  const can_submit = selected.length >= minimum && selected.length <= maximum;
  return (
    <>
      {interaction.title && <strong>{interaction.title}</strong>}
      {interaction.options.map(option => (
        <button key={option.id} type="button" disabled={option.disabled}
          aria-pressed={selected.includes(option.id)} onClick={() => toggle_option(option.id)}
          style={{ background: 'white', border: selected.includes(option.id) ? '4px solid black' : '1px solid black',
            padding: '10px', cursor: option.disabled ? 'not-allowed' : 'pointer' }}>
          <ChoiceLabel label={option.label} icon={option.icon} />
        </button>
      ))}
      <button type="button" disabled={!can_submit} onClick={() => {
        onSubmit(selected);
        set_selected([]);
      }}>Submit</button>
    </>
  );
};

const RaisingChoiceOverlay = ({
  title, options, on_submit, on_close, fixed_width = false, icon_kind = null
}) => {
  const [selected_option, set_selected_option] = useState(null);
  return (
    <div onClick={event => { if (event.target === event.currentTarget) on_close(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 4000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
      <div role="dialog" aria-modal="true" aria-label={title}
        style={{ background: 'white', padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '90vh', overflowY: 'auto',
          ...(fixed_width ? { width: '240px', boxSizing: 'border-box' } : {}) }}>
        <strong>{title}</strong>
        {options.map(([label, value, disabled]) => (
          <button key={value} type="button" disabled={disabled} aria-pressed={selected_option === value} onClick={() => set_selected_option(value)}
            style={{ background: 'white', border: selected_option === value ? '4px solid black' : '1px solid black',
              padding: '10px', cursor: disabled ? 'not-allowed' : 'pointer' }}>
            <ChoiceLabel
              label={label}
              icon={icon_kind === 'ALIGNMENT'
                ? `/images/icons/${value.toLowerCase()}.png`
                : icon_kind === 'LEVEL_UP'
                  ? `/images/icons/${value === 'maximum_vitality' ? 'vitality' : value}.png`
                  : null}
            />
          </button>
        ))}
        <button type="button" disabled={!options.some(([, value, disabled]) => value === selected_option && !disabled)} onClick={() => on_submit(selected_option)}>Submit</button>
      </div>
    </div>
  );
};

const BattleOrderSelectionOverlay = ({ game, role, on_submit }) => {
  const [go_first, set_go_first] = useState(null);
  const is_chooser = game.battle_order_chooser_player_id === role;
  const is_loser_choice = game.battle_order_reason === 'LOSER_CHOICE';
  const is_draw_choice = game.battle_order_reason === 'DRAW_PREVIOUS_CHOOSER';
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.96)', zIndex: 3000, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: '12px' }}>
      <h2>{is_loser_choice
        ? 'LOSER OF THE PREVIOUS ROUND CHOOSES TURN ORDER'
        : is_draw_choice
          ? 'PREVIOUS TURN ORDER CHOOSER'
          : 'BATTLE ORDER ROLL-OFF'}</h2>
      {(game.battle_order_rolls || []).map(result => (
        <div key={result.round}>
          Roll {result.round}: Player 1 rolled {result.p1}; Player 2 rolled {result.p2}
        </div>
      ))}
      {is_chooser ? (
        <>
          <strong>{is_loser_choice
            ? 'YOU LOST THE PREVIOUS ROUND. CHOOSE YOUR TURN ORDER.'
            : is_draw_choice
              ? 'CHOOSE YOUR TURN ORDER.'
              : 'YOU WON THE ROLL-OFF. CHOOSE YOUR TURN ORDER.'}</strong>
          {[true, false].map(choice => (
            <button key={String(choice)} type="button" aria-pressed={go_first === choice}
              onClick={() => set_go_first(choice)}
              style={{ background: 'white', border: `${go_first === choice ? 4 : 1}px solid black`, padding: '10px 20px', cursor: 'pointer' }}>
              {choice ? 'GO FIRST' : 'GO SECOND'}
            </button>
          ))}
          <button type="button" disabled={go_first === null}
            onClick={() => on_submit({ go_first })}>SUBMIT</button>
        </>
      ) : (
        <strong>{is_loser_choice
          ? 'WAITING FOR THE LOSER OF THE PREVIOUS ROUND TO CHOOSE TURN ORDER...'
          : is_draw_choice
            ? 'WAITING FOR THE PREVIOUS TURN ORDER CHOOSER...'
            : 'WAITING FOR THE ROLL-OFF WINNER TO CHOOSE TURN ORDER...'}</strong>
      )}
    </div>
  );
};

const DiscardDraftOverlay = ({ discardPile, xp_cost, title, onSelect, onClose }) => (
  <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(255,255,255,0.95)', zIndex: 7000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
    <h2 style={{ marginBottom: '20px' }}>{title || `DRAFT FROM DISCARD (${xp_cost} XP)`}</h2>
    <CardTileGrid
      cards={discardPile.map((card, index) => ({ key: index, card, value: index }))}
      minSelectable={1}
      maxSelectable={1}
      onConfirm={selected => onSelect(selected[0].value)}
      confirmLabel="Draft selected card"
    />
    <button onClick={onClose} style={{ marginTop: '20px', padding: '10px 20px', cursor: 'pointer' }}>Cancel</button>
  </div>
);

const WorkDistributionOverlay = ({ pending_work_reward, onSubmit }) => {
  const [allocations, setAllocations] = useState([]);

  useEffect(() => {
    if (pending_work_reward) setAllocations(pending_work_reward.work_rolls.map(() => 'XP'));
  }, [pending_work_reward]);

  if (!pending_work_reward) return null;

  const { work_rolls } = pending_work_reward;
  const set_allocation = (roll_index, resource) => setAllocations(
    allocations.map((allocation, index) => (index === roll_index ? resource : allocation))
  );
  const toggle_style = selected => ({ padding: '10px 20px', border: '2px solid black', fontWeight: 'bold', cursor: 'pointer', fontSize: '16px', backgroundColor: selected ? 'black' : 'white', color: selected ? 'white' : 'black' });

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 7000 }}>
      <div style={{ backgroundColor: 'white', padding: '30px', border: '4px solid black', display: 'flex', flexDirection: 'column', gap: '15px', alignItems: 'center', minWidth: '300px' }}>
        <h2>DISTRIBUTE WORK</h2>
        <div>You rolled a <strong>{work_rolls[0].raw}</strong> and a <strong>{work_rolls[1].raw}</strong>!</div>
        {work_rolls.map((roll, index) => (
          <div key={index} style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
            <div style={{ width: '90px', fontSize: '28px' }}>d{roll.raw}{roll.bonus > 0 ? `+${roll.bonus}` : ''}</div>
            <button onClick={() => set_allocation(index, 'XP')} style={toggle_style(allocations[index] === 'XP')}>+{roll.value} xp</button>
            <button onClick={() => set_allocation(index, 'GOLD')} style={toggle_style(allocations[index] === 'GOLD')}>+{roll.value} g</button>
          </div>
        ))}
        <button onClick={() => onSubmit(allocations)} style={{ padding: '10px 30px', border: '2px solid black', backgroundColor: 'black', color: 'white', fontWeight: 'bold', cursor: 'pointer', fontSize: '16px' }}>CONFIRM</button>
      </div>
    </div>
  );
};

const DeckBuildingOverlay = ({
  draftPool,
  minimumSize,
  isReady,
  initialHeartIds = [],
  onSubmit,
  deckBuildingMode,
  availableDraftCards,
  canDraftBonus,
  bonusDraftComplete,
  canLevelUpBonus,
  bonusLevelUpComplete,
  onDraftBonus,
  onLevelUpBonus,
  freeplayDraftMode,
  isFreeplayTurn,
  canDraftFreeplayCard,
  isFreeplayWinner,
  onDraftFreeplayCard,
  onEndFreeplayTurn,
  onFinishFreeplayDraft,
  monsterPanel,
  playerStatus
}) => {
  const [selectedCardIds, setSelectedCardIds] = useState(() => new Set(initialHeartIds));

  if (isReady) return (
    <div style={{ position: 'fixed', inset: 0, width: '100vw', height: '100dvh', backgroundColor: 'rgba(255,255,255,0.97)', zIndex: 2000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <h2>Waiting for opponent to construct Heart...</h2>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: '10px', textAlign: 'center', fontSize: '12px' }}>{playerStatus}</div>
    </div>
  );

  const draftCards = draftPool.map(card => ({
    key: card.instance_id,
    card
  }));
  const selectedKeys = [...selectedCardIds];
  const submit = () => {
    const isInHeart = card => selectedCardIds.has(card.instance_id);
    const selectedCards = draftPool.filter(isInHeart);
    if (selectedCards.length < minimumSize) return alert(`You must select at least ${minimumSize} cards for your Monster Heart.`);
    const heart = selectedCards;
    const sideboard = draftPool.filter(card => !isInHeart(card));
    onSubmit(heart, sideboard);
  };

  const sourceLabels = { river: 'River', riverDeck: 'River Deck', riverDiscard: 'River Discard' };
  const canSubmit = !freeplayDraftMode
    && !canDraftBonus
    && (!deckBuildingMode || deckBuildingMode !== 'INTER_BATTLE'
      || (bonusDraftComplete && bonusLevelUpComplete));
  const selectedCount = draftCards.filter(entry => selectedCardIds.has(entry.key)).length;

  return (
    <div style={{ position: 'fixed', inset: 0, width: '100vw', height: '100dvh', backgroundColor: 'rgba(255,255,255,0.97)', zIndex: 2000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', overflowY: 'auto', padding: '10px', boxSizing: 'border-box' }}>
      <h2 style={{ margin: '8px 0' }}>{freeplayDraftMode ? 'FREEPLAY: BUILD YOUR DECK AND DRAFT' : 'CONSTRUCT YOUR MONSTER HEART'}</h2>
      {freeplayDraftMode && (
        <div style={{ width: '94%', maxHeight: '32vh', overflowY: 'auto', border: '1px solid black', padding: '6px', boxSizing: 'border-box' }}>
          <strong>{isFreeplayTurn ? 'Your turn: draft one card or end your turn.' : 'Waiting for the active player to draft or end their turn.'}</strong>
          {Object.entries(availableDraftCards || {}).map(([source, cards]) => (
            <section key={source}>
              <strong>{sourceLabels[source]} ({cards.length})</strong>
              <CardTileGrid
                cards={cards.map((card, index) => ({
                  key: card.instance_id,
                  card,
                  value: index
                }))}
                onCardClick={entry => canDraftFreeplayCard && onDraftFreeplayCard(source, entry.value)}
              />
            </section>
          ))}
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '6px' }}>
            <button disabled={!isFreeplayTurn} onClick={onEndFreeplayTurn}>End drafting turn</button>
            {isFreeplayWinner && isFreeplayTurn && (
              <button onClick={onFinishFreeplayDraft}>Finish drafting and enter Battle</button>
            )}
          </div>
        </div>
      )}
      {deckBuildingMode === 'INTER_BATTLE' && (
        <div style={{ width: '94%', maxHeight: '28vh', overflowY: 'auto', border: '1px solid black', padding: '6px', boxSizing: 'border-box' }}>
          <strong>{canDraftBonus ? 'Choose your one bonus card' : bonusDraftComplete ? 'Bonus card selected' : 'Waiting for the Battle loser to choose a bonus card'}</strong>
          {canDraftBonus && Object.entries(availableDraftCards || {}).map(([source, cards]) => (
            <section key={source}>
              <strong>{sourceLabels[source]}</strong>
              <CardTileGrid
                cards={cards.map((card, index) => ({
                  key: card.instance_id,
                  card,
                  value: index
                }))}
                onCardClick={entry => onDraftBonus(source, entry.value)}
              />
            </section>
          ))}
          <strong style={{ display: 'block', marginTop: '8px' }}>
            {bonusLevelUpComplete ? 'Bonus level-up complete' : canLevelUpBonus
              ? 'Choose your one bonus level-up'
              : 'Waiting for the Battle loser to level up'}
          </strong>
          {canLevelUpBonus && (
            <button onClick={onLevelUpBonus} style={{ marginTop: '6px' }}>LEVEL UP</button>
          )}
        </div>
      )}
      <div style={{ margin: '8px' }}>Select at least {minimumSize} cards. Selected: <strong>{selectedCount}</strong></div>
      <CardTileGrid
        cards={draftCards}
        minSelectable={minimumSize}
        maxSelectable="all"
        selectedKeys={selectedKeys}
        onSelectionChange={keys => setSelectedCardIds(new Set(keys))}
        onConfirm={submit}
        renderFooter={({ canConfirm }) => !freeplayDraftMode && (
          <>
            <button disabled={!canSubmit || !canConfirm} onClick={submit} style={{ marginTop: '10px', padding: '10px 30px', border: '2px solid black', backgroundColor: canSubmit && canConfirm ? 'black' : '#777', color: 'white', fontWeight: 'bold', cursor: canSubmit && canConfirm ? 'pointer' : 'not-allowed', fontSize: '16px' }}>
              LOCK IN HEART
            </button>
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginTop: '15px' }}>{monsterPanel}</div>
          </>
        )}
      />
      <div style={{ position: 'sticky', bottom: 0, width: '100%', marginTop: '12px', padding: '8px 0', backgroundColor: 'rgba(255,255,255,0.97)', textAlign: 'center', fontSize: '12px' }}>{playerStatus}</div>
    </div>
  );
};


const CombatLog = ({
  combatLog, phase, can_end_raising_turn, can_end_battle_turn, sendAction
}) => {
  return (
    <div style={{ width: '300px', borderLeft: '1px solid black', padding: '10px', display: 'flex', flexDirection: 'column', backgroundColor: UI_COLORS.LOG_BG_SYS }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid black', paddingBottom: '5px', marginBottom: '10px' }}>
        <h3 style={{ margin: 0 }}>COMBAT LOG</h3>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column-reverse', fontSize: '12px', gap: '5px' }}>
        {[...combatLog].reverse().map((log, i) => {
          // Fallback crash-protection in case old string logs are still in memory
          const logText = typeof log === 'string' ? log : (log.text || '');
          const logPId = typeof log === 'string' ? null : log.pId;
          const isImportant = typeof log === 'string' ? false : log.important;

          let bgColor = UI_COLORS.LOG_BG_SYS;
          if (logPId === 'p1') bgColor = UI_COLORS.LOG_BG_P1;
          if (logPId === 'p2') bgColor = UI_COLORS.LOG_BG_P2;
          
          let style = { padding: '5px', backgroundColor: bgColor, border: '1px solid #eee', borderRadius: '4px' };
          
          if (isImportant) {
            style.fontWeight = 'bold';
            style.fontSize = '14px';
            style.border = '1px solid black';
          }
          
          if (logText.includes('-') && logText.includes('Vitality')) style.color = UI_COLORS.HP_LOW;
          if (logText.includes('+') && logText.includes('Vitality')) style.color = UI_COLORS.HP_HIGH;
          
          return <div key={i} style={style}>{logText}</div>
        })}
      </div>
      {(phase === 'RAISING' || phase === 'BATTLE') && (
         <button style={{ border: '2px solid black', padding: '10px', marginTop: '10px', fontWeight: 'bold', cursor: (phase === 'RAISING' ? can_end_raising_turn : can_end_battle_turn) ? 'pointer' : 'not-allowed', backgroundColor: (phase === 'RAISING' ? can_end_raising_turn : can_end_battle_turn) ? 'white' : '#eee' }} onClick={() => sendAction('END_TURN')} disabled={phase === 'RAISING' ? !can_end_raising_turn : !can_end_battle_turn}>END TURN</button>
      )}
    </div>
  );
};

// ==========================================
// 3. MAIN APP
// ==========================================

export default function App() {
  const [socket, setSocket] = useState(null);
  const [roomCode, setRoomCode] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [selectedRole, setSelectedRole] = useState(null);
  const [gameState, setGameState] = useState(null);
  const [is_secret, set_is_secret] = useState(false);
  const role = selectedRole;
  
  const [selectedHandIdx, setSelectedHandIdx] = useState(null);
  const [placementFieldIndex, setPlacementFieldIndex] = useState(null);
  const [fieldActionIndex, setFieldActionIndex] = useState(null);
  const [geomancyActionIndex, setGeomancyActionIndex] = useState(null);
  const [gmMode, setGmMode] = useState(false);
  const [gmSelectedCard, setGmSelectedCard] = useState(null);

  const [raising_choice, set_raising_choice] = useState(null);
  const [showDiscard, setShowDiscard] = useState(false);
  const [item_draft, set_item_draft] = useState(null);
  const [showTransmute, setShowTransmute] = useState(false);
  const [resetStatus, setResetStatus] = useState('');
  const [show_undo_turn_popup, set_show_undo_turn_popup] = useState(false);
  const [show_card_back_options, set_show_card_back_options] = useState(false);
  const [actionError, setActionError] = useState('');
  const [selected_river_indices, set_selected_river_indices] = useState([]);
  const [is_replay, set_is_replay] = useState(false);
  const [replay_position, set_replay_position] = useState(0);
  const [replay_event_count, set_replay_event_count] = useState(0);
  const [game_options, set_game_options] = useState(null);
  const [show_game_options, set_show_game_options] = useState(false);

  useEffect(() => {
    const newSocket = io(SOCKET_SERVER_URL);
    setSocket(newSocket);
    newSocket.on('game_state_update', (newState) => {
      setGameState(newState.game);
      set_is_secret(newState.is_secret === true);
      setGmSelectedCard(null);
    });
    newSocket.on('replay_state_update', (newState) => {
      setGameState(newState.game);
      set_is_replay(true);
      setSelectedRole('p1');
      set_replay_position(newState.position);
      set_replay_event_count(newState.event_count);
      setGmSelectedCard(null);
    });
    newSocket.on('connect_error', () => setActionError('Could not connect to the game server.'));
    newSocket.on('join_error', ({ message }) => setActionError(message || 'Could not join that room.'));
    return () => newSocket.close();
  }, []);

  useEffect(() => {
    setSelectedHandIdx(null);
    setPlacementFieldIndex(null);
    setFieldActionIndex(null);
    setGeomancyActionIndex(null);
    set_raising_choice(null);
  }, [gameState?.current_phase, gameState?.active_player_id]);

  useEffect(() => {
    set_selected_river_indices([]);
  }, [gameState?.pending_interaction?.type, gameState?.pending_interaction?.player_id]);

  const joinRoom = (selectedRole) => {
    set_is_replay(false);
    if (!socket?.connected) {
      setActionError('Not connected to the game server.');
      return;
    }
    setActionError('');
    const normalizedRoomCode = roomCode.trim() || DEFAULT_ROOM_CODE;
    const normalizedPlayerName = playerName.trim();
    setSelectedRole(selectedRole);
    setPlayerName(normalizedPlayerName);
    setRoomCode(normalizedRoomCode);
    socket.emit('join_room', {
      roomCode: normalizedRoomCode,
      role: selectedRole,
      player_name: normalizedPlayerName,
      ...(selectedRole === 'p1' && game_options !== null
        ? { game_options }
        : {})
    });
  };

  const sendAction = (action, payload = {}) => {
    if (is_replay) return;
    if (!socket?.connected) {
      setActionError('Not connected to the game server.');
      return;
    }
    socket.timeout(5000).emit(
      'player_action',
      { roomCode, role, action, payload },
      (error, response) => {
        if (error) setActionError('The server did not acknowledge that action. Please try again.');
        else if (!response?.success) setActionError(response?.message || 'That action was rejected.');
        else setActionError('');
      }
    );
  };

  const sendConfirmedAction = (action, confirmation, progress, success, failure) => {
    if (!window.confirm(confirmation)) return;
    setResetStatus(progress);
    socket.timeout(5000).emit(
      'player_action',
      { roomCode, role, action, payload: {} },
      (error, response) => {
        if (error) {
          setResetStatus(failure);
        } else if (!response?.success) {
          setResetStatus(response?.message || failure);
        } else {
          setResetStatus(success);
        }
      }
    );
  };

  const downloadReplay = () => {
    socket.timeout(5000).emit('download_replay', (error, response) => {
      if (error || !response?.success) {
        setActionError(error?.message || response?.message || 'Could not download replay.');
        return;
      }
      const blob = new Blob(
        [JSON.stringify(response.replay, null, 2)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `master-abode-replay-battle-${response.replay.battle_number}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    });
  };

  const downloadMonster = () => {
    socket.timeout(5000).emit('download_monster', (error, response) => {
      if (error || !response?.success) {
        setActionError(error?.message || response?.message || 'Could not download Monster.');
        return;
      }
      const blob = new Blob(
        [JSON.stringify(response.monster_export, null, 2)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${response.monster_export.selected_monster.name
        .toLowerCase()
        .replaceAll(' ', '-')}-build.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    });
  };

  const resetGame = () => sendConfirmedAction(
    'RESET_GAME',
    'Start a new game in this room? Both players will return to monster selection.',
    'Resetting game...',
    'Game reset. Choose a monster to begin.',
    'Reset was not acknowledged. Restart the game server and try again.'
  );

  const confirmUndoTurn = () => {
    set_show_undo_turn_popup(false);
    setResetStatus('Undoing turn...');
    socket.timeout(5000).emit(
      'player_action',
      { roomCode, role, action: 'UNDO_TURN', payload: {} },
      (error, response) => {
        if (error) {
          setResetStatus('Undo was not acknowledged. Check that the game server is running.');
        } else if (!response?.success) {
          setResetStatus(response?.message || 'Undo failed.');
        } else {
          setResetStatus('Turn restored. You can replay it now.');
        }
      }
    );
  };

  const undoTurn = () => set_show_undo_turn_popup(true);

  const handleCardClick = (path, index, card, defaultAction) => {
    if (gmMode && card) {
      setGmSelectedCard({ sourcePath: path, sourceIndex: index, name: card.name });
    } else if (defaultAction) {
      defaultAction();
    }
  };

  const moveGmCard = (targetPath) => {
    if (!gmSelectedCard) return;
    sendAction('GM_ACTION', {
      overrideType: 'MOVE_CARD',
      sourcePath: gmSelectedCard.sourcePath,
      sourceIndex: gmSelectedCard.sourceIndex,
      targetPath: targetPath
    });
  };

  if (!role || !gameState) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'monospace' }}>
        <h1>MONSTER ABODE</h1>
        <button
          type="button"
          onClick={() => set_show_game_options(current => !current)}
          style={{ border: '1px solid black', padding: '5px', marginBottom: '10px' }}
        >
          {show_game_options ? 'Hide Player 1 Game Options' : 'Player 1 Game Options'}
        </button>
        {show_game_options && (
          <GameOptions
            socket_url={SOCKET_SERVER_URL}
            value={game_options}
            onChange={set_game_options}
          />
        )}
        <input
          style={{ padding: '5px', border: '1px solid black', marginBottom: '10px', width: '220px' }}
          placeholder="Enter Room Code"
          value={roomCode}
          onChange={(e) => setRoomCode(e.target.value)}
        />
        <input
          style={{ padding: '5px', border: '1px solid black', marginBottom: '10px', width: '220px' }}
          placeholder="Enter Player Name"
          value={playerName}
          onChange={(e) => setPlayerName(e.target.value)}
        />
        <div style={{ display: 'flex', gap: '10px' }}>
          <button style={{ border: '1px solid black', padding: '5px', cursor: 'pointer' }} onClick={() => joinRoom('p1')}>Player 1</button>
          <button style={{ border: '1px solid black', padding: '5px', cursor: 'pointer' }} onClick={() => joinRoom('p2')}>Player 2</button>
        </div>
        <div style={{ marginTop: '16px' }}>
          <ReplayLoader
            socket={socket}
            onLoaded={result => {
              set_is_replay(true);
              setSelectedRole('p1');
              set_replay_position(result.position);
              set_replay_event_count(result.event_count);
              setActionError('');
            }}
            onError={setActionError}
          />
        </div>
        {actionError && <div style={{ color: 'red', marginTop: '10px' }}>{actionError}</div>}
      </div>
    );
  }

  const isMyTurn = !is_replay && gameState.active_player_id === role;
  const myState = gameState.players[role];
  const oppRole = role === 'p1' ? 'p2' : 'p1';
  const oppState = gameState.players[oppRole];
  const selectedCardBack = FACE_DOWN_CARD_BACK_OPTIONS.find(option => option.image === myState.face_down_card_back_image)
    || FACE_DOWN_CARD_BACK_OPTIONS[0];
  const canTakeMainAction = isMyTurn && !gameState.pending_interaction && myState.remaining_main_raising_actions > 0;
  const has_pending_raising_action = Boolean(
    gameState.pending_interaction || myState.pending_work_reward
  );
  const can_skip_raising = isMyTurn && !has_pending_raising_action;
  const can_work = canTakeMainAction && !myState.pending_work_reward
    && myState.stats.current.vitality > 0;
  const can_rest = canTakeMainAction
    && !myState.pending_work_reward
    && myState.stats.current.vitality < myState.stats.current.maximum_vitality;
  const can_end_raising_turn = isMyTurn && !has_pending_raising_action
    && (is_secret || myState.remaining_main_raising_actions <= 0);
  const can_end_battle_turn = isMyTurn
    && !gameState.pending_interaction
    && placementFieldIndex === null
    && fieldActionIndex === null
    && geomancyActionIndex === null;
  const can_use_raising_xp_action = isMyTurn && !has_pending_raising_action;
  const can_draft_raising_discard = can_use_raising_xp_action
    && myState.experience_points >= gameState.rules.xp_cost_draft_river_discard
    && gameState.river_discard_pile.length > 0;
  const inter_battle_bonus_player = gameState.players[gameState.bonus_draft_player_id];
  const inter_battle_choices_complete = gameState.deck_building_mode !== 'INTER_BATTLE'
    || gameState.bonus_draft_player_id === null
    || (gameState.bonus_draft_completed
      && inter_battle_bonus_player?.inter_battle_level_up_completed);
  const can_use_deck_building_xp_action = inter_battle_choices_complete;
  const can_draft_deck_building_discard = can_use_deck_building_xp_action
    && myState.experience_points >= gameState.rules.xp_cost_draft_river_discard
    && gameState.river_discard_pile.length > 0;
  const canDraftThisTurn = canTakeMainAction;
  const selecting_river = gameState.pending_interaction?.type === 'MONSTER_FAN_SELECTION'
    && gameState.pending_interaction.player_id === role;
  const transmutationOptions = gameState.monster_card_database.filter(monster => (
    !['p1', 'p2'].some(playerId => gameState.players[playerId].selected_monster?.id === monster.id)
  ));
  const canUseItems = isMyTurn && !gameState.pending_interaction && !myState.pending_work_reward
    && (gameState.current_phase === 'RAISING'
      || (gameState.current_phase === 'BATTLE' && gameState.rules.enable_battle_consumables));
  const selectedBattleOptions = selectedHandIdx === null
    ? null
    : gameState.battleCardOptions?.[selectedHandIdx];
  const selectedCard = selectedHandIdx === null ? null : myState.hand_cards[selectedHandIdx];
  const selectedDamageTarget = Boolean(selectedCard
    && selectedBattleOptions?.canPlay
    && ['ATTACK', 'SPELL', 'INSTANT'].includes(selectedCard.sub_type)
    && hasOpponentDamageTarget(selectedCard));
  const battle_choice = gameState.pending_interaction;
  const board_targeting = battle_choice?.type === 'BATTLE_CHOICE'
    && battle_choice.presentation === 'BOARD_TARGETS';
  const board_options = board_targeting && battle_choice.player_id === role ? battle_choice.options : [];
  const board_target_ids = new Set(board_options.map(option => option.id));
  const finish_board_choice = board_options.find(option => option.id === 'DONE' || option.id === 'SKIP');
  const board_action_choices = board_options.filter(option => (
    !['DONE', 'SKIP'].includes(option.id)
    && !option.id.startsWith('FIELD:')
    && !option.id.startsWith('ABODE:')
    && !option.id.startsWith('GEOMANCY:')
  ));
  const select_board_target = choice => sendAction('RESOLVE_INTERACTION', { choice });
  return (
    <div style={{ display: 'flex', height: '100vh', width: '100vw', fontFamily: 'monospace', backgroundColor: 'white', color: 'black', margin: 0, padding: 0 }}>
      
      {GM_MODE_AVAILABLE && (
        <div
          style={{ position: 'fixed', bottom: '10px', left: '10px', zIndex: 1000, opacity: gmMode ? 1 : 0.2, cursor: 'pointer', transition: 'opacity 0.2s' }}
          onClick={() => { setGmMode(!gmMode); setGmSelectedCard(null); }}
        >
          {gmMode ? <span style={{ background: 'red', color: 'white', padding: '5px 10px', border: '2px solid darkred', fontWeight: 'bold' }}>GM MODE ACTIVE (CLICK TO CLOSE)</span> : '⚙️'}
        </div>
      )}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative' }}>
        {show_undo_turn_popup && (
          <div
            onClick={() => set_show_undo_turn_popup(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.75)',
              zIndex: 7000,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center'
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Undo Turn"
              onClick={event => event.stopPropagation()}
              style={{
                background: 'white',
                border: '2px solid black',
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                width: '320px',
                maxWidth: '90vw',
                textAlign: 'center'
              }}
            >
              <strong>UNDO TURN</strong>
              <span>Restore the game to this turn's start?</span>
              <button
                type="button"
                onClick={confirmUndoTurn}
                style={{
                  background: 'white',
                  border: '4px solid black',
                  padding: '10px',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
              >
                UNDO TURN
              </button>
            </div>
          </div>
        )}
        {is_replay && (
          <ReplayControls
            socket={socket}
            position={replay_position}
            event_count={replay_event_count}
            onPositionChange={(next_position, event_count) => {
              set_replay_position(next_position);
              set_replay_event_count(event_count);
            }}
            onError={setActionError}
          />
        )}
        
        {/* OVERLAYS */}
        {raising_choice && (
          (gameState.current_phase === 'DECK_BUILDING' && !myState.is_ready)
          || (isMyTurn && (gameState.current_phase === 'RAISING' || raising_choice.item_index !== undefined))
          || (gameState.current_phase === 'DECK_BUILDING'
            && gameState.deck_building_mode === 'INTER_BATTLE'
            && gameState.bonus_draft_player_id === role
            && raising_choice.type === 'bonus_level_up')
        ) && (
          (['level_up', 'bonus_level_up', 'level_down'].includes(raising_choice.type) ? (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 4000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
              <div role="dialog" aria-modal="true" aria-label="Level Up"
                style={{ background: 'white', padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px', width: '420px', maxWidth: '90vw', maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box' }}>
                <LevelUpAllocation
                  title={raising_choice.type === 'bonus_level_up'
                    ? 'Bonus Level Up'
                    : raising_choice.type === 'level_down'
                      ? 'Level Down'
                      : 'Level Up'}
                  options={[
                    ['Power', 'power'],
                    ['Resolve', 'resolve'],
                    ['Vitality', 'maximum_vitality'],
                    ['Mana', 'mana'],
                    ['Faith', 'faith'],
                    ['Speed', 'speed']
                  ]}
                  currentStats={myState.stats.current}
                  direction={raising_choice.type === 'level_down' ? 'down' : 'up'}
                  maximumPoints={raising_choice.type === 'bonus_level_up'
                    || raising_choice.item_index !== undefined
                    ? 1
                    : Math.floor(myState.experience_points / gameState.rules.xp_cost_level_up)}
                  requiredPoints={raising_choice.type === 'bonus_level_up'
                    || raising_choice.item_index !== undefined
                    ? 1
                    : 0}
                  onCancel={() => set_raising_choice(null)}
                  onSubmit={allocations => {
                    if (raising_choice.item_index !== undefined) {
                      sendAction('USE_ITEM', { index: raising_choice.item_index, allocations });
                    } else {
                      sendAction('LEVEL_UP', { allocations });
                    }
                    set_raising_choice(null);
                  }}
                />
              </div>
            </div>
          ) : (
            <RaisingChoiceOverlay
              title="New Alignment"
              options={gameState.rules.alignments.map(alignment => (
                  [alignment.charAt(0) + alignment.slice(1).toLowerCase(), alignment]
                ))}
              icon_kind="ALIGNMENT"
              on_close={() => set_raising_choice(null)}
              on_submit={value => {
                sendAction('TRANSMUTE_ALIGNMENT_DURING_RAISING', { alignment: value });
                set_raising_choice(null);
              }}
            />
          ))
        )}
        {gameState.current_phase === 'MONSTER_SELECTION' && is_secret && (
          <SecretMonsterSelection
            options={myState.offered_monster_cards}
            is_ready={myState.is_ready}
            on_select={monster => sendAction('SELECT_MONSTER', { index: myState.offered_monster_cards.findIndex(candidate => candidate.id === monster.id) })}
          />
        )}
        {gameState.current_phase === 'MONSTER_SELECTION' && !is_secret && (
          <MonsterSelectionOverlay 
            options={myState.offered_monster_cards} 
            isReady={myState.is_ready}
            onSelect={(monster) => sendAction('SELECT_MONSTER', { index: myState.offered_monster_cards.findIndex(m => m.id === monster.id) })} 
          />
        )}

        {showTransmute && (
          <MonsterSelectionOverlay 
            title={`TRANSMUTE NEW MONSTER (${gameState.rules.xp_cost_transmutation_full} XP)`}
            options={transmutationOptions}
            canCancel={true}
            onCancel={() => setShowTransmute(false)}
            onSelect={(monster) => { sendAction('TRANSMUTE_MONSTER_DURING_RAISING', { monster_id: monster.id }); setShowTransmute(false); }}
          />
        )}

        {showDiscard && (
           <DiscardDraftOverlay 
             discardPile={gameState.river_discard_pile} 
             xp_cost={gameState.rules.xp_cost_draft_river_discard}
             onClose={() => setShowDiscard(false)} 
             onSelect={(idx) => { sendAction('DRAFT_DISCARD', { selected_indices: [idx] }); setShowDiscard(false); }}
           />
        )}

        {item_draft && (
          <DiscardDraftOverlay
            discardPile={item_draft.source === 'deck'
              ? gameState.river_deck.slice(0, 10)
              : gameState.river_discard_pile}
            title={item_draft.source === 'deck' ? 'DRAFT FROM TOP 10 OF RIVER DECK' : 'DRAFT FROM DISCARD'}
            onClose={() => set_item_draft(null)}
            onSelect={index => {
              sendAction('USE_ITEM', { index: item_draft.index, selected_indices: [index] });
              set_item_draft(null);
            }}
          />
        )}

        <WorkDistributionOverlay 
          pending_work_reward={myState.pending_work_reward} 
          onSubmit={allocations => sendAction('DISTRIBUTE_WORK', { allocations })}
        />

        {(gameState.current_phase === 'DECK_BUILDING' || (gameState.current_phase === 'FREEPLAY_DRAFT' && gameState.freeplay_enabled)) && (
          <DeckBuildingOverlay 
            key={gameState.freeplay
              ? `FREEPLAY:${gameState.battle_number || 0}`
              : `${gameState.deck_building_mode || 'INITIAL'}:${gameState.battle_number || 0}:${myState.selected_heart_ids.join(',')}`}
            draftPool={myState.draft_pool_cards}
            playerStatus={
              <>
                <strong>YOU</strong> | G: {myState.gold_amount} | XP: {myState.experience_points} | Vitality: {renderVitality(myState.stats.current)}
              </>
            }
            monsterPanel={(
              <>
                <MonsterStatsPanel player={myState} gmMode={gmMode} />
                <div style={{ display: 'flex', gap: '6px', marginLeft: '10px', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
                  <button
                    disabled={!can_use_deck_building_xp_action
                      || myState.experience_points < gameState.rules.xp_cost_level_up}
                    onClick={() => set_raising_choice({ type: 'level_up' })}
                  >
                    LEVEL UP ({gameState.rules.xp_cost_level_up} XP)
                  </button>
                  <button
                    disabled={!can_use_deck_building_xp_action
                      || myState.experience_points < gameState.rules.xp_cost_transmutation_alignment}
                    onClick={() => set_raising_choice({ type: 'alignment' })}
                  >
                    NEW ALIGNMENT ({gameState.rules.xp_cost_transmutation_alignment} XP)
                  </button>
                  <button
                    disabled={!can_draft_deck_building_discard}
                    onClick={() => setShowDiscard(true)}
                  >
                    DRAFT CARD ({gameState.rules.xp_cost_draft_river_discard} XP)
                  </button>
                  <button
                    disabled={!can_use_deck_building_xp_action
                      || myState.experience_points < gameState.rules.xp_cost_transmutation_full}
                    onClick={() => setShowTransmute(true)}
                  >
                    NEW MONSTER ({gameState.rules.xp_cost_transmutation_full} XP)
                  </button>
                </div>
              </>
            )}
            minimumSize={gameState.rules.minimum_monster_heart_size}
            isReady={myState.is_ready} 
            initialHeartIds={myState.selected_heart_ids}
            deckBuildingMode={gameState.deck_building_mode}
            availableDraftCards={{
              river: gameState.river_cards || [],
              riverDeck: gameState.river_deck || [],
              riverDiscard: gameState.river_discard_pile || []
            }}
            canDraftBonus={gameState.deck_building_mode === 'INTER_BATTLE'
              && gameState.bonus_draft_player_id === role
              && !gameState.bonus_draft_completed}
            bonusDraftComplete={gameState.bonus_draft_completed}
            canLevelUpBonus={gameState.deck_building_mode === 'INTER_BATTLE'
              && gameState.bonus_draft_player_id === role
              && !myState.inter_battle_level_up_completed}
            bonusLevelUpComplete={
              gameState.players[gameState.bonus_draft_player_id]?.inter_battle_level_up_completed
            }
            onDraftBonus={(source, index) => sendAction('DRAFT_BONUS_CARD', { source, index })}
            onLevelUpBonus={() => set_raising_choice({ type: 'bonus_level_up' })}
            freeplayDraftMode={gameState.current_phase === 'FREEPLAY_DRAFT'}
            isFreeplayTurn={gameState.current_phase === 'FREEPLAY_DRAFT' && gameState.active_player_id === role}
            canDraftFreeplayCard={gameState.current_phase === 'FREEPLAY_DRAFT'
              && gameState.active_player_id === role
              && !myState.draftedThisTurn}
            isFreeplayWinner={role === gameState.matchWinner}
            onDraftFreeplayCard={(source, index) => sendAction('DRAFT_FREEPLAY_CARD', { source, index })}
            onEndFreeplayTurn={() => sendAction('END_TURN')}
            onFinishFreeplayDraft={() => sendAction('FINISH_FREEPLAY_DRAFT')}
            onSubmit={(heart, sideboard) => sendAction('SUBMIT_DECK', { heart, sideboard })}
          />
        )}

        {gameState.current_phase === 'BATTLE_ORDER_SELECTION' && (
          <BattleOrderSelectionOverlay game={gameState} role={role}
            on_submit={payload => sendAction('CHOOSE_BATTLE_ORDER', payload)} />
        )}

        {gameState.current_phase === 'BATTLE_RESULTS' && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.96)', zIndex: 3000, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: '12px' }}>
            {gameState.last_battle_winner_player_id ? (
              <h2>
                {gameState.players[gameState.last_battle_winner_player_id].name} defeated{' '}
                {gameState.players[gameState.last_battle_loser_player_id].name}!
              </h2>
            ) : <h2>Battle Draw!</h2>}
            <div>Score: {gameState.match_wins_by_player_id.p1}-{gameState.match_wins_by_player_id.p2}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'stretch' }}>
              <button onClick={downloadReplay}>DOWNLOAD REPLAY</button>
              <button onClick={downloadMonster}>DOWNLOAD MONSTER</button>
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={() => sendAction('CONTINUE')}>CONTINUE GAME</button>
              <button onClick={() => sendAction('NEW_GAME')}>NEW GAME</button>
            </div>
          </div>
        )}

        {['BATTLE_CHOICE', 'MULLIGAN_CHOICE'].includes(gameState.pending_interaction?.type)
          && (!board_targeting || gameState.pending_interaction.player_id !== role) && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 4000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <div style={{ background: 'white', padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px',
              ...(gameState.pending_interaction.presentation === 'CARD_TILES'
                ? { width: 'min(700px, 90vw)', boxSizing: 'border-box' }
                : ['ALIGNMENT_CHOICE'].includes(gameState.pending_interaction.presentation)
                  ? { width: '240px', boxSizing: 'border-box' }
                  : gameState.pending_interaction.presentation === 'LEVEL_UP_CHOICE'
                    ? { width: '420px', maxWidth: '90vw', boxSizing: 'border-box' }
                  : {}) }}>
              <BattleChoiceOverlay
                key={JSON.stringify([gameState.pending_interaction.player_id, gameState.pending_interaction.options,
                  gameState.pending_interaction.number, gameState.pending_interaction.title])}
                interaction={gameState.pending_interaction} role={role}
                onSubmit={choice => sendAction(
                  gameState.pending_interaction.type === 'MULLIGAN_CHOICE' ? 'RESOLVE_MULLIGAN' : 'RESOLVE_INTERACTION',
                  { choice }
                )}
              />
            </div>
          </div>
        )}

        <PendingInteractionOverlay
          key={gameState.pendingInteraction
            ? `${gameState.pendingInteraction.type}:${gameState.pendingInteraction.card?.instance_id || gameState.pendingInteraction.card?.id || gameState.pendingInteraction.damageTaken || ''}`
            : 'no-interaction'}
          interaction={gameState.pendingInteraction}
          role={role}
          hand={myState.hand_cards}
          onReaction={counterIndex => sendAction('REACTION_RESPONSE', { counterIndex })}
          onResolve={payload => sendAction('RESOLVE_INTERACTION', payload)}
          onInterrupt={cardIndex => sendAction('PLAY_INTERRUPT_CARD', { cardIndex })}
          onMulligan={rollIndex => sendAction('MULLIGAN_RESPONSE', { rollIndex })}
          onAbilityAction={() => sendAction('ACTIVATE_MONSTER_ABILITY')}
        />
        {placementFieldIndex !== null && selectedCard && (
          <div
            onClick={() => setPlacementFieldIndex(null)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 6000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}
          >
            <div
              onClick={event => event.stopPropagation()}
              style={{ background: 'white', border: '2px solid black', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}
            >
              <button
                disabled={!isMyTurn || gameState.pending_interaction
                  || !selectedBattleOptions?.fieldSlots.includes(placementFieldIndex)
                  || !selectedBattleOptions?.canPlay}
                onClick={() => {
                  sendAction('PLACE_CARD', { cardIndex: selectedHandIdx, zoneIndex: placementFieldIndex, faceUp: true });
                  setPlacementFieldIndex(null);
                  setSelectedHandIdx(null);
                }}>
                Play Card
              </button>
              <button disabled={!isMyTurn || gameState.pending_interaction || !selectedBattleOptions?.fieldSlots.includes(placementFieldIndex)} onClick={() => {
                sendAction('PLACE_CARD', { cardIndex: selectedHandIdx, zoneIndex: placementFieldIndex, faceUp: false });
                setPlacementFieldIndex(null);
                setSelectedHandIdx(null);
              }}>Place Face Down</button>
              <button onClick={() => setPlacementFieldIndex(null)}>Cancel</button>
            </div>
          </div>
        )}
        {fieldActionIndex !== null && (
          <div
            onClick={() => setFieldActionIndex(null)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 6000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}
          >
            <div
              onClick={event => event.stopPropagation()}
              style={{ background: 'white', border: '2px solid black', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}
            >
              <FieldCardActionPrompt
                card={myState.field_card_slots[fieldActionIndex]}
                canActivate={gameState.activatableFieldSlots?.includes(fieldActionIndex)}
                canAct={isMyTurn && gameState.current_phase === 'BATTLE' && !gameState.pending_interaction}
                onActivate={() => {
                  sendAction('ACTIVATE_FIELD_CARD', { zoneIndex: fieldActionIndex });
                  setFieldActionIndex(null);
                }}
                onDiscard={() => {
                  sendAction('DISCARD_FIELD_CARD', { zoneIndex: fieldActionIndex });
                  setFieldActionIndex(null);
                }}
                onClose={() => setFieldActionIndex(null)}
              />
            </div>
          </div>
        )}
        {geomancyActionIndex !== null && (
          <div
            onClick={() => setGeomancyActionIndex(null)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 6000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}
          >
            <div
              onClick={event => event.stopPropagation()}
              style={{ background: 'white', border: '2px solid black', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}
            >
              <FieldCardActionPrompt
                show_card_name={false}
                canAct={isMyTurn && gameState.current_phase === 'BATTLE' && !gameState.pending_interaction}
                onDiscard={() => {
                  sendAction('DISCARD_GEOMANCY', { abodeSlot: geomancyActionIndex });
                  setGeomancyActionIndex(null);
                }}
                onClose={() => setGeomancyActionIndex(null)}
              />
            </div>
          </div>
        )}

        {/* TOP BAR */}
        <div style={{ position: 'relative', zIndex: 5000, padding: '10px', borderBottom: '1px solid black', display: 'flex', justifyContent: 'space-between', backgroundColor: gmMode ? '#fff0f0' : 'white' }}>
          <div>
            <span>
              Phase: {gameState.current_phase} | Season: {gameState.current_season_number || '-'} | Round: {gameState.current_raising_round_number || '-'} | Turn: {gameState.turn_number || '-'}
              {gameState.match_wins_by_player_id
                && ` | Battle wins: ${gameState.match_wins_by_player_id.p1}-${gameState.match_wins_by_player_id.p2}`}
            </span>
            {actionError && <div role="alert" style={{ color: UI_COLORS.HP_LOW, fontWeight: 'bold' }}>{actionError}</div>}
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                aria-label="Choose face-down card color"
                aria-expanded={show_card_back_options}
                onClick={() => set_show_card_back_options(
                  current => !current
                )}
                style={{
                  width: '28px',
                  height: '24px',
                  padding: 0,
                  border: '1px solid black',
                  backgroundColor: UI_COLORS[selectedCardBack.key],
                  cursor: 'pointer'
                }}
              />
              {show_card_back_options && (
                <div style={{
                  position: 'absolute',
                  top: '28px',
                  right: 0,
                  zIndex: 7000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                  padding: '2px',
                  border: '1px solid black',
                  background: 'white'
                }}>
                  {FACE_DOWN_CARD_BACK_OPTIONS.map(option => (
                    <button
                      key={option.key}
                      type="button"
                      aria-label={option.key
                        .replace('FACEDOWN_', '')
                        .replaceAll('_', ' ')}
                      onClick={() => {
                        sendAction('SET_CARD_BACK', { color: option.key });
                        set_show_card_back_options(false);
                      }}
                      style={{
                        width: '28px',
                        height: '24px',
                        padding: 0,
                        border: selectedCardBack.key === option.key
                          ? '2px solid black'
                          : '1px solid white',
                        backgroundColor: UI_COLORS[option.key],
                        cursor: 'pointer'
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
            <span style={{ fontWeight: 'bold' }}>
              {gameState.current_phase === 'BATTLE_ORDER_SELECTION'
                ? (gameState.battle_order_chooser_player_id === role ? 'YOUR CHOICE' : 'WAITING FOR ORDER CHOICE')
                : gameState.current_phase === 'BATTLE_RESULTS'
                  ? 'BATTLE COMPLETE'
                  : isMyTurn ? 'YOUR TURN' : "OPPONENT'S TURN"}
            </span>
            {['RAISING', 'BATTLE'].includes(gameState.current_phase) && (
              <button
                style={{ border: '1px solid #92400e', padding: '5px', color: '#92400e' }}
                onClick={undoTurn}
              >
                UNDO TURN
              </button>
            )}
            {role === 'p1'
              && gameState.current_phase !== 'BATTLE_RESULTS' && (
              <button
                style={{ border: '1px solid #991b1b', padding: '5px', color: '#991b1b' }}
                onClick={resetGame}
              >
                NEW GAME
              </button>
            )}
            {resetStatus && <span role="status">{resetStatus}</span>}
          </div>
        </div>

        {/* OPPONENT AREA */}
        <div style={{
          padding: '10px',
          borderBottom: '1px solid black',
          backgroundColor: selectedDamageTarget ? BATTLE_HIGHLIGHTS.DAMAGE_TARGET : '#fafafa',
          border: selectedDamageTarget ? `2px solid ${BATTLE_HIGHLIGHTS.DAMAGE_TARGET}` : undefined,
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center'
        }}>
          <div style={{ textAlign: 'center', fontSize: '12px', marginBottom: '5px' }}>
            <strong>{selectedDamageTarget ? 'OPPONENT - DAMAGE TARGET' : 'OPPONENT'}</strong>
            | G: {oppState.gold_amount}
            | XP: {oppState.experience_points}
            | Vitality: {renderVitality(oppState.stats.current)}
          </div>
          {gameState.current_phase === 'BATTLE' && (
            <div style={{ borderTop: '1px solid #ccc', paddingTop: '6px', marginTop: '4px' }}>
              <div style={{ display: 'flex', gap: '5px', justifyContent: 'center', overflowX: 'auto' }}>
                {oppState.hand_cards.map((card, idx) => (
                  <GameCard
                    key={idx}
                    card={card}
                    isFaceDown
                    faceDownImage={oppState.face_down_card_back_image}
                    gmMode={gmMode}
                                      />
                ))}
              </div>
            </div>
          )}
          
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}>
            {oppState.selected_monster ? (
              <MonsterStatsPanel player={oppState} gmMode={gmMode} />
            ) : (
              <div style={{ width: '130px', border: '1px dashed #ccc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: '#999' }}>Selecting...</div>
            )}
            
            <div style={{
              display: gameState.current_phase === 'RAISING' ? 'grid' : 'flex',
              gridTemplateColumns: gameState.current_phase === 'RAISING' ? 'repeat(5, 90px)' : undefined,
              gap: '10px',
              overflowX: 'auto',
              flex: gameState.current_phase === 'RAISING' ? '0 0 490px' : 1,
              paddingBottom: '5px',
              width: gameState.current_phase === 'RAISING' ? '490px' : undefined,
              maxWidth: gameState.current_phase === 'RAISING' ? '490px' : undefined
            }}>
              {gameState.current_phase === 'RAISING' 
                ? oppState.draft_pool_cards.map((card, idx) => (
                    <GameCard key={idx} card={card} isFaceDown={!card.is_public} faceDownImage={oppState.face_down_card_back_image} gmMode={gmMode} onClick={() => handleCardClick(`players.${oppRole}.draftPool`, idx, card, null)} />
                  ))
                : oppState.field_card_slots.map((card, idx) => {
                    const target_id = `FIELD:${oppRole}:${idx}`;
                    const is_board_target = board_target_ids.has(target_id);
                    return <GameCard key={idx} card={card} faceDownImage={oppState.face_down_card_back_image}
                      gmMode={gmMode} is_board_target={is_board_target}
                      onClick={board_targeting
                        ? (is_board_target ? () => select_board_target(target_id) : undefined)
                        : () => handleCardClick(`players.${oppRole}.fieldZones`, idx, card, null)} />;
                  })
              } 
            </div> 
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}> 
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Heart ({getHeartCount(oppState, gameState.current_phase)})</div>
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Reliquary ({oppState.reliquary_cards.length})</div> 
            </div> 
          </div> 
          <section style={{ border: '1px solid black', padding: '6px' }}>
            <strong>INVENTORY</strong>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '5px' }}>
              {oppState.inventory_items.map((item, index) => (
                <div key={`${item.id || item.name}-${index}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                  <GameCard card={item} />
                </div>
              ))}
              {oppState.inventory_items.length === 0 && <span>Empty</span>}
            </div>
          </section>
        </div>  

        {/* CENTER AREA */}
        <div style={{ padding: '10px', display: 'flex', flexDirection: 'column', justifyContent: 'center', borderBottom: '1px solid black', gap: '10px' }}>
          {gameState.current_phase === 'RAISING' && is_secret ? (
            <SecretRaisingCatalog game={gameState} is_active={isMyTurn} send_action={sendAction} />
          ) : gameState.current_phase === 'RAISING' ? (
            <>
              <section style={{ border: '2px solid black', padding: '8px' }}>
                <strong>TECH CARDS</strong>
                {selecting_river && (
                  <div>
                    <span>Select River cards to discard. </span>
                    <button onClick={() => sendAction('MONSTER_FAN_SELECTION', { selected_indices: selected_river_indices })}>Finish</button>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 90px)', gap: '10px', justifyContent: 'center', margin: '10px auto', width: '490px', maxWidth: '100%' }}>
                  {(gameState.river_cards || []).map((card, idx) => (
                    <GameCard
                      key={card.instance_id} card={card} gmMode={gmMode}
                      is_board_target={selecting_river}
                      isSelected={selecting_river && selected_river_indices.includes(idx)}
                      onClick={selecting_river
                        ? () => set_selected_river_indices(indices => indices.includes(idx)
                          ? indices.filter(index => index !== idx) : [...indices, idx])
                        : () => handleCardClick('river', idx, card, () => canDraftThisTurn && sendAction('DRAFT_RIVER', { index: idx }))}
                    />
                  ))}
                </div>
              </section>
              <section style={{ border: '2px solid black', padding: '8px' }}>
                <strong>ITEMS</strong>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}>
                  {(gameState.item_market_cards || []).map((item, idx) => {
                    if (!Number.isSafeInteger(item.cost) || item.cost < 0) {
                      throw new Error(`Invalid gold cost for item ${item.id}.`);
                    }
                    const canAfford = myState.gold_amount >= item.cost
                      && myState.inventory_items.length < gameState.rules.maximum_inventory_items;
                    return (
                      <GameCard
                        key={item.instance_id}
                        card={item}
                                                costColor={canAfford ? UI_COLORS.TEXT_DEFAULT : UI_COLORS.HP_LOW}
                        onClick={() => isMyTurn && canAfford && sendAction('BUY_ITEM', { index: idx })}
                      />
                    );
                  })}
                </div>
              </section>
            </>
          ) : (
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}>
              {gameState.center_abode_slots.map((abode, idx) => {
                const is_target = !board_targeting && Boolean(selectedBattleOptions?.abodeSlots.includes(idx));
                const abode_target_id = `ABODE:${idx}`;
                const geomancy_target_id = `GEOMANCY:${idx}`;
                const is_abode_target = board_target_ids.has(abode_target_id);
                const is_geomancy_target = board_target_ids.has(geomancy_target_id);
                const geomancy_stack = abode
                  ? [...abode.covered_geomancies, ...(abode.geomancy_on_top ? [abode.geomancy_on_top] : [])]
                  : [];
                const stack_offset = geomancy_stack.length * 4;
                const on_click = is_exposed_geomancy => {
                  if (board_targeting) {
                    const target_id = is_exposed_geomancy ? geomancy_target_id : abode_target_id;
                    if (board_target_ids.has(target_id)) select_board_target(target_id);
                    return;
                  }
                  handleCardClick('center_abode_slots', idx, is_exposed_geomancy ? abode.geomancy_on_top : null, () => {
                    if (isMyTurn && selectedCard?.sub_type === 'GEOMANCY' && is_target) {
                      sendAction('PLAY_GEOMANCY', { cardIndex: selectedHandIdx, abodeSlot: idx });
                      setSelectedHandIdx(null);
                    } else if (!selectedCard && isMyTurn && is_exposed_geomancy && abode.geomancy_on_top.owner_id === role) {
                      setGeomancyActionIndex(idx);
                    }
                  });
                };
                return (
                  <div key={idx} style={{ position: 'relative', width: `${90 + stack_offset}px`, height: `${130 + stack_offset}px`, flexShrink: 0 }}>
                    <GameCard
                      card={abode && { name: abode.base_alignment, image: ABODE_IMAGES[abode.base_alignment] }}
                      gmMode={gmMode}
                      isTarget={is_target}
                      is_board_target={is_abode_target}
                      highlightColor={is_target ? BATTLE_HIGHLIGHTS.LEGAL_DESTINATION : undefined}
                      onClick={!board_targeting || is_abode_target ? () => on_click(false) : undefined}
                    />
                    {geomancy_stack.map((geomancy_card, stack_index) => {
                      const card_offset = (stack_index + 1) * 4;
                      return (
                        <div key={stack_index} style={{ position: 'absolute', top: `${card_offset}px`, left: `${card_offset}px`, zIndex: stack_index + 1 }}>
                          <GameCard
                            card={geomancy_card}
                            gmMode={gmMode}
                            isTarget={is_target}
                            is_board_target={is_geomancy_target && stack_index === geomancy_stack.length - 1}
                            highlightColor={is_target ? BATTLE_HIGHLIGHTS.LEGAL_DESTINATION : undefined}
                            onClick={!board_targeting || (is_geomancy_target && stack_index === geomancy_stack.length - 1)
                              ? () => on_click(stack_index === geomancy_stack.length - 1) : undefined}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* PLAYER AREA */} 
        <div style={{ padding: '10px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <section style={{ border: '1px solid black', padding: '6px', marginBottom: '8px' }}>
            <strong>INVENTORY</strong>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '5px' }}>
              {myState.inventory_items.map((item, index) => (
                <div key={`${item.id || item.name}-${index}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                  <GameCard
                    card={item}
                    onClick={canUseItems
                      && item.type === 'Consumable' && (item.effect_type === 'HEAL'
                        || item.effect_type === 'LEVEL_UP' || item.handler_name === 'handle_funny_flower'
                        || (gameState.current_phase === 'RAISING' && (item.effect_type === 'EXTRA_TURN_DRAFT'
                          || item.handler_name === 'handle_offering_fruit' || item.handler_name === 'handle_looking_glass'
                          || (!is_secret && item.handler_name === 'handle_monster_fan'))))
                      ? () => {
                        if (item.effect_type === 'LEVEL_UP' || item.handler_name === 'handle_funny_flower') {
                          set_raising_choice({ type: item.effect_type === 'LEVEL_UP' ? 'level_up' : 'level_down', item_index: index });
                        } else if (item.handler_name === 'handle_offering_fruit' || item.handler_name === 'handle_looking_glass') {
                          const source = item.handler_name === 'handle_looking_glass' ? 'deck' : 'discard';
                          const cards = source === 'deck' ? gameState.river_deck : gameState.river_discard_pile;
                          if (cards.length === 0) sendAction('USE_ITEM', { index, selected_indices: [] });
                          else set_item_draft({ index, source });
                        } else sendAction('USE_ITEM', { index });
                      }
                      : undefined}
                  />
                </div>
              ))}
              {myState.inventory_items.length === 0 && <span>Empty</span>}
            </div>
          </section>
          {gameState.current_phase === 'RAISING' && is_secret && (
            <SecretRaisingActions game={gameState} player={myState} is_active={isMyTurn} send_action={sendAction}
              on_level_up={() => set_raising_choice({ type: 'level_up' })}
              on_new_alignment={() => set_raising_choice({ type: 'alignment' })} />
          )}
          {gameState.current_phase === 'RAISING' && !is_secret && (
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginBottom: '10px', flexWrap: 'wrap', alignItems: 'center' }}> 
              <button style={{ border: '1px solid #991b1b', padding: '5px', color: '#991b1b', cursor: can_skip_raising ? 'pointer' : 'not-allowed' }} disabled={!can_skip_raising} onClick={() => sendAction('SKIP_RAISING')}>SKIP RAISING PHASE</button>
              <button style={{ border: '1px solid black', padding: '5px', cursor: can_work ? 'pointer' : 'not-allowed' }} disabled={!can_work} onClick={() => sendAction('WORK')}>WORK</button>
              <button style={{ border: '1px solid black', padding: '5px', cursor: can_rest ? 'pointer' : 'not-allowed' }} disabled={!can_rest} onClick={() => sendAction('REST')}>REST</button>
              {isMyTurn && myState.remaining_main_raising_actions === 0 && <strong>Main action used this turn.</strong>}

              <button style={{ border: '1px solid black', padding: '5px', cursor: (can_use_raising_xp_action && myState.experience_points >= gameState.rules.xp_cost_level_up) ? 'pointer' : 'not-allowed', backgroundColor: '#eee' }} disabled={!can_use_raising_xp_action || myState.experience_points < gameState.rules.xp_cost_level_up} onClick={() => set_raising_choice({ type: 'level_up' })}>Level Up ({gameState.rules.xp_cost_level_up} XP)</button>

              <button style={{ border: '1px solid black', padding: '5px', cursor: (can_use_raising_xp_action && myState.experience_points >= gameState.rules.xp_cost_transmutation_alignment) ? 'pointer' : 'not-allowed', backgroundColor: '#eee' }} disabled={!can_use_raising_xp_action || myState.experience_points < gameState.rules.xp_cost_transmutation_alignment} onClick={() => set_raising_choice({ type: 'alignment' })}>New Alignment ({gameState.rules.xp_cost_transmutation_alignment} XP)</button>

              <button style={{ border: '1px solid black', padding: '5px', cursor: can_draft_raising_discard ? 'pointer' : 'not-allowed' }} disabled={!can_draft_raising_discard} onClick={() => setShowDiscard(true)}>DRAFT CARD ({gameState.rules.xp_cost_draft_river_discard} XP)</button>
              <button style={{ border: '1px solid black', padding: '5px', cursor: (can_use_raising_xp_action && myState.experience_points >= gameState.rules.xp_cost_transmutation_full) ? 'pointer' : 'not-allowed' }} disabled={!can_use_raising_xp_action || myState.experience_points < gameState.rules.xp_cost_transmutation_full} onClick={() => setShowTransmute(true)}>NEW MONSTER ({gameState.rules.xp_cost_transmutation_full} XP)</button>
            </div> 
          )}  

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}> 
            {myState.selected_monster && is_secret && gameState.current_phase === 'RAISING' ? (
              <SecretMonsterStats player={myState}
                is_active={isMyTurn && !has_pending_raising_action} send_action={sendAction} />
            ) : myState.selected_monster ? (
              <MonsterStatsPanel player={myState} gmMode={gmMode}
                ability_controls={gameState.current_phase === 'BATTLE' && (
                  <MonsterAbilityControls player={myState} turnNumber={gameState.current_battle_turn_number}
                    isEnabled={isMyTurn && !gameState.pending_interaction} sendAction={sendAction}
                    rules={gameState.rules} />
                )} />
            ) : (
              <div style={{ width: '130px', border: '1px dashed #ccc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: '#999' }}>Selecting...</div>
            )}  

            <div style={{
              display: gameState.current_phase === 'RAISING' ? 'grid' : 'flex',
              gridTemplateColumns: gameState.current_phase === 'RAISING' ? 'repeat(5, 90px)' : undefined,
              gap: '10px',
              overflowX: 'auto',
              flex: gameState.current_phase === 'RAISING' ? '0 0 490px' : 1,
              paddingBottom: '5px',
              width: gameState.current_phase === 'RAISING' ? '490px' : undefined,
              maxWidth: gameState.current_phase === 'RAISING' ? '490px' : undefined
            }}>
              {gameState.current_phase === 'RAISING' 
                ? myState.draft_pool_cards.map((card, idx) => (
                    <GameCard key={idx} card={card} gmMode={gmMode} onClick={() => handleCardClick(`players.${role}.draftPool`, idx, card, null)} />
                  ))
                : myState.field_card_slots.map((card, idx) => {
                    const target_id = `FIELD:${role}:${idx}`;
                    const is_board_target = board_target_ids.has(target_id);
                    const isTarget = !board_targeting && Boolean(selectedBattleOptions?.fieldSlots.includes(idx));
                    return <GameCard
                      key={idx}
                      card={card}
                      isFaceDown={card?.is_face_down}
                      allowFaceDownPreview
                      faceDownImage={myState.face_down_card_back_image}
                      isTarget={isTarget}
                      is_board_target={is_board_target}
                                            highlightColor={isTarget ? BATTLE_HIGHLIGHTS.LEGAL_DESTINATION : undefined}
                      gmMode={gmMode}
                      onClick={board_targeting ? (is_board_target ? () => select_board_target(target_id) : undefined)
                        : () => handleCardClick(`players.${role}.fieldZones`, idx, card, () => {
                        if (!isMyTurn) return;
                        if (card) setFieldActionIndex(idx);
                        else if (isTarget) setPlacementFieldIndex(idx);
                      })}
                    />
                  }) 
              } 
            </div>  

            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}> 
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Heart ({getHeartCount(myState, gameState.current_phase)})</div>
              <ReliquaryHoverPreview cards={myState.reliquary_cards}>
                <button
                  type="button"
                  style={{
                    width: '100%',
                    fontSize: '10px',
                    border: '1px solid black',
                    padding: '5px',
                    textAlign: 'center',
                    backgroundColor: selectedCard ? BATTLE_HIGHLIGHTS.DISCARD_DESTINATION : 'white',
                    cursor: selectedCard && isMyTurn && gameState.current_phase === 'BATTLE' ? 'pointer' : 'default'
                  }}
                  disabled={!selectedCard || !isMyTurn || gameState.current_phase !== 'BATTLE'}
                  onClick={() => {
                    sendAction('DISCARD_HAND_CARD', { cardIndex: selectedHandIdx });
                    setSelectedHandIdx(null);
                  }}
                >
                  Reliquary ({myState.reliquary_cards.length})
                </button>
              </ReliquaryHoverPreview>
            </div> 
          </div>  

          <div style={{ textAlign: 'center', fontSize: '12px', marginTop: '5px' }}> 
            <strong>YOU</strong> | G: {myState.gold_amount} | XP: {myState.experience_points} | Vitality: {renderVitality(myState.stats.current)}
          </div> 
        </div>  

        {/* PLAYER HAND */} 
        {gameState.current_phase === 'BATTLE' && (
          <div style={{ borderTop: '1px solid black', padding: '10px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', overflowX: 'auto', minHeight: '150px' }}>
            <div style={{ display: 'flex', gap: '10px' }}>
              {myState.hand_cards.map((card, idx) => {
                const cardOptions = gameState.battleCardOptions?.[idx];
                const cardCostColor = cardOptions?.canPayCost === false ? UI_COLORS.HP_LOW : undefined;
                return (
                  <GameCard
                    key={card.instance_id}
                    card={card}
                    isSelected={selectedHandIdx === idx}
                    gmMode={gmMode}
                    costColor={cardCostColor}
                    onClick={() => handleCardClick(`players.${role}.hand`, idx, card, () => {
                      if (isMyTurn) setSelectedHandIdx(selectedHandIdx === idx ? null : idx);
                    })}
                  />
                );
              })}
            </div>
            {(board_action_choices.length > 0 || finish_board_choice) && (
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                {board_action_choices.map(option => (
                  <button
                    key={option.id}
                    style={{ border: '2px solid black', padding: '8px 14px', fontWeight: 'bold' }}
                    onClick={() => select_board_target(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
                {finish_board_choice && (
                  <button
                    style={{ border: '2px solid black', padding: '8px 14px', fontWeight: 'bold' }}
                    onClick={() => select_board_target(finish_board_choice.id)}
                  >
                    {finish_board_choice.label}
                  </button>
                )}
              </div>
            )}
            {selectedCard && (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '6px' }}>
                <button
                  disabled={!isMyTurn}
                  style={{ backgroundColor: BATTLE_HIGHLIGHTS.DISCARD_DESTINATION }}
                  onClick={() => {
                    sendAction('DISCARD_HAND_CARD', { cardIndex: selectedHandIdx });
                    setSelectedHandIdx(null);
                  }}
                >
                  Discard to Reliquary
                </button>
                {selectedBattleOptions?.fieldSlots.length === 0 && (
                  <span>All 3 field zones are occupied. Discard one of your field cards to make room.</span>
                )}
              </div>
            )}
          </div>
        )}

        {/* GM FLOATING MOVER PANEL */}
        {gmMode && gmSelectedCard && (
          <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', backgroundColor: '#fff', border: '3px solid red', padding: '15px', zIndex: 100, boxShadow: '0 0 20px rgba(0,0,0,0.5)' }}>
            <h4 style={{ margin: '0 0 10px 0', color: 'red' }}>[GM] Move: {gmSelectedCard.name}</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
              <button onClick={() => moveGmCard('river')}>To River</button>
              <button onClick={() => moveGmCard('itemMarket')}>To Market</button>
              <button onClick={() => moveGmCard(`players.${role}.hand`)}>To P1 Hand</button> 
              <button onClick={() => moveGmCard(`players.${oppRole}.hand`)}>To P2 Hand</button>
              <button onClick={() => moveGmCard(`players.${role}.reliquary`)}>To P1 Reliquary</button>
              <button onClick={() => moveGmCard(`players.${oppRole}.reliquary`)}>To P2 Reliquary</button>
            </div>
            <button style={{ marginTop: '10px', width: '100%', backgroundColor: '#eee', border: '1px solid #ccc', padding: '5px', cursor: 'pointer' }} onClick={() => setGmSelectedCard(null)}>Cancel</button>
          </div>
        )}
      </div>

      <CombatLog combatLog={gameState.combat_log} phase={gameState.current_phase}
        can_end_raising_turn={can_end_raising_turn}
        can_end_battle_turn={can_end_battle_turn} sendAction={sendAction} />

    </div>
  );
}
