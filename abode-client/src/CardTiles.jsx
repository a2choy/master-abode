// Reusable card display and tiled card-selection components.
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import GAME_UI_COLORS from '../../shared/ui-colors.json';
import UI_SETTINGS from '../../shared/ui-settings.json';

const UI_COLORS = GAME_UI_COLORS.COLORS;
const BATTLE_HIGHLIGHTS = GAME_UI_COLORS.BATTLE_HIGHLIGHTS;
const FACE_DOWN_IMAGE = '/images/facedown/cardback_map_1.webp';

const formatCardCost = (cost) => {
  if (typeof cost === 'number') return `${cost}G`;
  if (typeof cost === 'string') return cost;
  if (!cost || typeof cost !== 'object') return null;

  const resources = ['mana', 'faith', 'vitality'];
  const parts = resources.flatMap(resource => {
    const amount = cost[resource];
    if (amount === undefined) return [];
    return [`${typeof amount === 'number' ? `${amount} ` : ''}${resource[0].toUpperCase()}${resource.slice(1)}`];
  });
  if (Array.isArray(cost.multi)) parts.push(cost.multi.map(resource => (
    `${resource[0].toUpperCase()}${resource.slice(1)}`
  )).join(' + '));
  return parts.length ? parts.join(', ') : 'Special cost';
};

const GameCard = ({ card, isFaceDown, faceDownImage = FACE_DOWN_IMAGE, onClick, isSelected, isTarget, is_board_target, highlightColor, gmMode, costColor, allowFaceDownPreview, disablePreview = false }) => {
  const [preview, setPreview] = useState(null);
  const hoverTimer = useRef(null);
  const cardIsFaceDown = Boolean(isFaceDown || card?.is_face_down);
  const displayedCost = formatCardCost(card?.cost);
  const displayedType = card?.type || card?.sub_type;
  const displayedEffect = card?.description || card?.effect_text || card?.log_template;
  const crystal_terrarium_alignment = card?.id === 'T034'
    ? card.chosen_alignment
    : null;
  const alignment_badge = crystal_terrarium_alignment ? (
    <div style={{
      position: 'absolute',
      left: '4px',
      right: '4px',
      bottom: '4px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '4px',
      padding: '2px 4px',
      border: '2px solid black',
      backgroundColor: 'white',
      color: UI_COLORS[crystal_terrarium_alignment] || UI_COLORS.TEXT_DEFAULT,
      fontSize: '10px',
      fontWeight: 'bold'
    }}>
      <img
        src={`/images/icons/${crystal_terrarium_alignment.toLowerCase()}.png`}
        alt=""
        style={{ width: '18px', height: '18px', objectFit: 'contain' }}
      />
      {crystal_terrarium_alignment}
    </div>
  ) : null;
  const baseStyle = {
    width: '90px', height: '130px',
    border: is_board_target ? (isSelected ? '6px solid black' : '4px solid #16a34a') : isSelected ? '3px solid black' : isTarget ? '2px dashed black' : (gmMode ? '1px solid red' : '1px solid black'),
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', 
    textAlign: 'center', padding: '5px', boxSizing: 'border-box', cursor: onClick ? 'pointer' : 'default', 
    backgroundColor: isSelected ? BATTLE_HIGHLIGHTS.SELECTED_CARD : highlightColor || (isTarget ? BATTLE_HIGHLIGHTS.LEGAL_DESTINATION : 'white'),
    flexShrink: 0, overflow: 'hidden', position: 'relative'
  };

  const clearHoverTimer = () => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  };
  const handleMouseEnter = event => {
    if (disablePreview || (cardIsFaceDown && !allowFaceDownPreview) || !card) return;
    const rect = event.currentTarget.getBoundingClientRect();
    clearHoverTimer();
    hoverTimer.current = setTimeout(() => {
      const width = 280;
      const height = 420;
      setPreview({
        card,
        left: Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8)),
        top: Math.max(8, Math.min(rect.top + rect.height / 2 - height / 2, window.innerHeight - height - 8))
      });
    }, UI_SETTINGS.CARD_HOVER_PREVIEW_DELAY_MS);
  };
  const handleMouseLeave = () => {
    clearHoverTimer();
    setPreview(null);
  };
  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, [card?.instance_id, card?.id, card?.name]);

  const is_previewed_card = preview && card
    && preview.card.instance_id === card.instance_id
    && preview.card.id === card.id
    && preview.card.name === card.name;

  if (cardIsFaceDown && !gmMode && !allowFaceDownPreview) {
    return (
      <div onClick={onClick} role={is_board_target ? 'button' : undefined}
        aria-label={is_board_target ? 'Select face-down card' : undefined}
        tabIndex={is_board_target ? 0 : undefined}
        onKeyDown={is_board_target ? event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick(); }
        } : undefined}
        style={{ ...baseStyle, padding: 0, backgroundColor: '#222' }}>
        <img src={faceDownImage} alt="Face-down card" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
    );
  }

  return (
    <>
      <div
        onClick={onClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocus={handleMouseEnter}
        onBlur={handleMouseLeave}
        role={is_board_target ? 'button' : undefined}
        aria-pressed={is_board_target && isSelected !== undefined ? Boolean(isSelected) : undefined}
        aria-label={is_board_target ? `Select ${cardIsFaceDown ? 'face-down card' : card.name}` : undefined}
        tabIndex={is_board_target || (card && (!cardIsFaceDown || allowFaceDownPreview)) ? 0 : undefined}
        onKeyDown={is_board_target ? event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick(); }
        } : undefined}
        style={{
          ...baseStyle,
          padding: 0,
          ...(cardIsFaceDown && gmMode ? { backgroundColor: '#e5e7eb', color: '#4b5563',
            ...(is_board_target ? {} : { border: '2px solid #9ca3af' }) } : {})
        }}
      >
      {cardIsFaceDown ? (
        <img src={faceDownImage} alt="Face-down card" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      ) : card?.image ? (
        <>
          <img
            src={card.image}
            alt={card.name || 'Card'}
            loading="lazy"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </>
      ) : (
        <>
          <strong style={{ zIndex: 1 }}>{card ? card.name : 'Empty'}</strong>
          {displayedType && <div style={{ fontSize: '10px', marginTop: '5px' }}>{displayedType}</div>}
          {displayedCost !== null && <div style={{ fontSize: '12px', fontWeight: 'bold', marginTop: '5px', color: costColor || UI_COLORS.TEXT_DEFAULT }}>{displayedCost}</div>}
        </>
      )}
      {alignment_badge}
      </div>
      {is_previewed_card && createPortal(
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: preview.left,
            top: preview.top,
            width: '280px',
            minHeight: '360px',
            maxHeight: '80vh',
            overflowY: 'auto',
            boxSizing: 'border-box',
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: '10px',
            padding: '14px',
            border: '2px solid black',
            background: 'white',
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
            pointerEvents: 'none'
          }}
        >
          {cardIsFaceDown && !allowFaceDownPreview ? (
            <img src={faceDownImage} alt="Face-down card" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : card.image ? (
            <>
              <img src={card.image} alt={card.name || 'Card'} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              {alignment_badge}
            </>
          ) : (
            <>
              <strong style={{ fontSize: '22px', lineHeight: 1.15 }}>{card.name}</strong>
              {displayedType && <div style={{ fontSize: '16px' }}>{displayedType}</div>}
              {displayedCost !== null && <div style={{ fontSize: '18px', fontWeight: 'bold' }}>{displayedCost}</div>}
              {displayedEffect && <div style={{ fontSize: '16px', lineHeight: 1.4 }}>{displayedEffect}</div>}
              {alignment_badge}
            </>
          )}
        </div>,
        document.body
      )}
    </>
  );
};

const CardTileGrid = ({
  cards,
  minSelectable = 0,
  maxSelectable = 0,
  initialSelection = [],
  selectedKeys,
  onSelectionChange,
  onCardClick,
  onConfirm,
  renderFooter,
  confirmLabel = 'Confirm selection',
  resetKey,
  layout = 'grid'
}) => {
  const cardsIdentity = JSON.stringify([resetKey, cards.map(entry => entry.key)]);
  const [internalSelectionState, setInternalSelectionState] = useState({
    identity: cardsIdentity,
    keys: initialSelection
  });
  const isControlled = Array.isArray(selectedKeys);
  const internalSelectedKeys = internalSelectionState.identity === cardsIdentity
    ? internalSelectionState.keys
    : initialSelection;
  const selection = isControlled ? selectedKeys : internalSelectedKeys;
  const effectiveMax = maxSelectable === 'all'
    ? cards.length
    : Math.min(maxSelectable, cards.length);
  const selectionEnabled = minSelectable > 0 || effectiveMax > 0;
  const selectedCards = cards.filter(entry => selection.includes(entry.key));
  const canConfirm = selectedCards.length >= minSelectable
    && selectedCards.length <= effectiveMax;

  const updateSelection = nextSelection => {
    if (!isControlled) {
      setInternalSelectionState({ identity: cardsIdentity, keys: nextSelection });
    }
    onSelectionChange?.(nextSelection);
  };

  const toggleCard = entry => {
    if (entry.disabled) return;
    if (!selectionEnabled) {
      onCardClick?.(entry);
      return;
    }

    const nextSelection = selection.includes(entry.key)
      ? selection.filter(key => key !== entry.key)
      : selection.length < effectiveMax
        ? [...selection, entry.key]
        : selection;
    updateSelection(nextSelection);
  };

  const confirm = () => {
    if (canConfirm) onConfirm?.(selectedCards);
  };

  return (
    <>
      <div style={{
        display: layout === 'horizontal' ? 'flex' : 'grid',
        ...(layout === 'horizontal'
          ? { flexDirection: 'row', flexWrap: 'nowrap', overflowX: 'auto' }
          : { gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 100px))', overflowY: 'auto' }),
        gap: '8px',
        justifyContent: 'center',
        maxHeight: '60vh',
        width: '100%',
        padding: '4px',
        boxSizing: 'border-box'
      }}>
        {cards.map(entry => (
          <GameCard
            key={entry.key}
            card={entry.card}
            isSelected={selection.includes(entry.key)}
            isTarget={entry.isTarget}
            onClick={() => toggleCard(entry)}
          />
        ))}
        {cards.length === 0 && <span>No cards available.</span>}
      </div>
      {renderFooter
        ? renderFooter({ selectedCards, canConfirm, confirm })
        : onConfirm && (
          <button disabled={!canConfirm} onClick={confirm}>{confirmLabel}</button>
        )}
    </>
  );
};


export { GameCard, CardTileGrid };
