// Reusable card display and tiled card-selection components.
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import GAME_UI_COLORS from '../../shared/ui-colors.json';

const UI_COLORS = GAME_UI_COLORS.COLORS;
const BATTLE_HIGHLIGHTS = GAME_UI_COLORS.BATTLE_HIGHLIGHTS;

const formatCardCost = (cost) => {
  if (typeof cost === 'string' || typeof cost === 'number') return cost;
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

const GameCard = ({ card, isFaceDown, onClick, isSelected, isTarget, highlightColor, gmMode, testMode, costColor }) => {
  const [preview, setPreview] = useState(null);
  const hoverTimer = useRef(null);
  const cardIsFaceDown = Boolean(isFaceDown || card?.isFaceDown);
  const displayedCost = formatCardCost(card?.cost);
  const displayedType = card?.type || card?.subType;
  const displayedEffect = card?.description || card?.effectText || card?.logTemplate;
  const baseStyle = {
    width: '90px', height: '130px', 
    border: isSelected ? '3px solid black' : isTarget ? '2px dashed black' : (gmMode ? '1px solid red' : '1px solid black'),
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
    if (cardIsFaceDown || !card) return;
    const rect = event.currentTarget.getBoundingClientRect();
    clearHoverTimer();
    hoverTimer.current = setTimeout(() => {
      const width = 280;
      const height = 420;
      setPreview({
        left: Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8)),
        top: Math.max(8, Math.min(rect.top + rect.height / 2 - height / 2, window.innerHeight - height - 8))
      });
    }, 350);
  };
  const handleMouseLeave = () => {
    clearHoverTimer();
    setPreview(null);
  };
  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);

  if (cardIsFaceDown && !gmMode && !testMode) {
    return <div onClick={onClick} style={{...baseStyle, backgroundColor: '#222', color: 'white'}}>FACE DOWN</div>;
  }

  return (
    <>
      <div
        onClick={onClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocus={handleMouseEnter}
        onBlur={handleMouseLeave}
        tabIndex={card && !cardIsFaceDown ? 0 : undefined}
        style={{
          ...baseStyle,
          ...(cardIsFaceDown && testMode ? { backgroundColor: '#e5e7eb', border: '2px solid #9ca3af', color: '#4b5563' } : {})
        }}
      >
      {cardIsFaceDown && testMode && <div style={{position:'absolute', top:0, fontSize:'8px', color:'#6b7280'}}>FACE DOWN</div>}
      {cardIsFaceDown && gmMode && !testMode && <div style={{position:'absolute', top:0, fontSize:'8px', color:'red'}}>*HIDDEN*</div>}
      {card?.image ? (
        <>
          <img
            src={card.image}
            alt={card.name || 'Card'}
            loading="lazy"
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
          {costColor && displayedCost !== null && (
            <strong style={{ position: 'absolute', bottom: '2px', padding: '2px 4px', background: 'white', color: costColor }}>
              {displayedCost}
            </strong>
          )}
        </>
      ) : (
        <>
          <strong style={{ zIndex: 1 }}>{card ? card.name : 'Empty'}</strong>
          {displayedType && <div style={{ fontSize: '10px', marginTop: '5px' }}>{displayedType}</div>}
          {displayedCost !== null && <div style={{ fontSize: '12px', fontWeight: 'bold', marginTop: '5px', color: costColor || UI_COLORS.TEXT_DEFAULT }}>{displayedCost}</div>}
        </>
      )}
      </div>
      {preview && createPortal(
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
          <div style={{ width: '100%', height: '150px', flexShrink: 0, border: '1px dashed #999', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', color: '#777', fontSize: '12px' }}>
            {card.image
              ? <img src={card.image} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              : 'CARD ART'}
          </div>
          <strong style={{ fontSize: '22px', lineHeight: 1.15 }}>{card.name}</strong>
          {displayedType && <div style={{ fontSize: '16px' }}>{displayedType}</div>}
          {displayedCost !== null && <div style={{ fontSize: '18px', fontWeight: 'bold' }}>{displayedCost}</div>}
          {displayedEffect && <div style={{ fontSize: '16px', lineHeight: 1.4 }}>{displayedEffect}</div>}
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
  testMode = false,
  resetKey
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
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 100px))',
        gap: '8px',
        justifyContent: 'center',
        overflowY: 'auto',
        maxHeight: '60vh',
        width: '100%',
        padding: '4px',
        boxSizing: 'border-box'
      }}>
        {cards.map(entry => (
          <GameCard
            key={entry.key}
            card={entry.card}
            testMode={testMode}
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
