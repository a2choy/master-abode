import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { createPortal } from 'react-dom';
import GAME_UI_COLORS from '../../shared/ui-colors.json';

//const SOCKET_SERVER_URL = 'https://master-abode.onrender.com/'; //online
const SOCKET_SERVER_URL = 'http://localhost:3001'; //local testing
// ==========================================
// UI COLOR CONSTANTS (Kept frontend-side to avoid Vite import crashes)
// ==========================================
const UI_COLORS = GAME_UI_COLORS.COLORS;
const BATTLE_HIGHLIGHTS = GAME_UI_COLORS.BATTLE_HIGHLIGHTS;
const GM_MODE_AVAILABLE = import.meta.env.DEV;

const getTestModeRole = (state, currentRole) => {
  const playerIds = ['p1', 'p2'];
  const firstUnreadyPlayer = () => playerIds.find(playerId => !state.players[playerId].ready);
  let nextRole;

  if (state.pendingInteraction?.playerId) {
    nextRole = state.pendingInteraction.playerId;
  } else if (state.phase === 'MONSTER_SELECTION') {
    nextRole = firstUnreadyPlayer();
  } else if (state.phase === 'DECK_BUILDING') {
    if (state.deckBuildingMode === 'INTER_BATTLE'
        && (!state.bonusDraftComplete || !state.battleOrderChoiceComplete)) {
      nextRole = state.battleOrderChooser;
    } else {
      nextRole = firstUnreadyPlayer();
    }
  } else if (state.phase === 'BATTLE_ORDER_SELECTION') {
    nextRole = state.battleOrderChooser;
  } else if (state.phase === 'MATCH_COMPLETE') {
    nextRole = state.matchWinner;
  } else {
    nextRole = state.activePlayer;
  }

  return playerIds.includes(nextRole) ? nextRole : currentRole;
};

// ==========================================
// 1. REUSABLE ATOMIC COMPONENTS
// ==========================================

const AlignmentText = ({ type }) => {
  const color = UI_COLORS[type] || UI_COLORS.TEXT_DEFAULT;
  return <span style={{ color: color, fontWeight: 'bold' }}>{type}</span>;
};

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
              ? <img src={card.image} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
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

const MonsterCard = ({ monster, onSelect }) => (
  <div onClick={onSelect} style={{ border: '2px solid black', padding: '15px', cursor: 'pointer', backgroundColor: 'white', width: '160px', textAlign: 'center' }}>
    <h3 style={{ margin: '0 0 10px 0' }}>{monster.name}</h3>
    <div style={{ fontSize: '12px', marginBottom: '10px' }}><AlignmentText type={monster.alignment} /></div>
    <div style={{ fontSize: '12px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', textAlign: 'left' }}>
      <span>HP: {monster.stats.vitality}</span>
      <span>MP: {monster.stats.mana}</span>
      <span>POW: {monster.stats.power}</span>
      <span>RES: {monster.stats.resolve}</span>
      <span>SPD: {monster.stats.speed}</span>
      <span>FAI: {monster.stats.faith}</span>
    </div>
  </div>
);

const GMStatAdjust = ({ playerId, stat, current, sendAction, gmMode, testMode }) => {
  if (!gmMode) return null;
  const action = testMode ? 'TEST_SET_STAT' : 'GM_ACTION';
  const payload = { overrideType: 'SET_STAT', targetPlayerId: playerId, stat };
  return (
    <span style={{ display: 'inline-flex', gap: '2px', marginLeft: '5px' }}>
      <button style={{padding: '0 4px', fontSize:'10px', cursor:'pointer', backgroundColor:'#fee'}} onClick={(e) => { e.stopPropagation(); sendAction(action, { ...payload, value: current - 1 }); }}>-</button>
      <button style={{padding: '0 4px', fontSize:'10px', cursor:'pointer', backgroundColor:'#efe'}} onClick={(e) => { e.stopPropagation(); sendAction(action, { ...payload, value: current + 1 }); }}>+</button>
    </span>
  );
};

const StatDisplay = ({ label, current, base, playerId, statId, sendAction, gmMode, testMode }) => {
  let color = UI_COLORS.TEXT_DEFAULT;
  if (current > base) color = UI_COLORS.HP_HIGH; 
  if (current < base) color = UI_COLORS.HP_LOW; 
  return (
    <div style={{ color, fontWeight: color !== UI_COLORS.TEXT_DEFAULT ? 'bold' : 'normal', display: 'flex', justifyContent: 'space-between' }}>
      <span>{label}: {current}</span>
      <GMStatAdjust playerId={playerId} stat={statId} current={current} sendAction={sendAction} gmMode={gmMode} testMode={testMode} />
    </div>
  );
};

const renderHP = (stats) => {
  if (!stats) return "0/0";
  const { vitality, maxVitality } = stats;
  const color = vitality > maxVitality ? UI_COLORS.HP_HIGH : (vitality < maxVitality ? UI_COLORS.HP_LOW : UI_COLORS.TEXT_DEFAULT);
  return <><span style={{color, fontWeight:'bold'}}>{vitality}</span>/{maxVitality}</>;
};

const getHeartCount = (player, phase) => (
  phase === 'RAISING' || phase === 'DECK_BUILDING' || phase === 'FREEPLAY_DRAFT'
    ? player.draftPool.length
    : player.monsterHeart.length
);

const hasOpponentDamageTarget = card => card?.subType === 'ATTACK'
  || ['DEAL_SPELL_DAMAGE', 'DISCARD_AND_DAMAGE'].includes(card?.effectType)
  || Boolean(card?.params?.damageDice || card?.params?.endTurnDamageScaling)
  || Boolean(card?.params?.choices?.includes('damage'))
  || /damage/i.test(card?.logTemplate || '');

const MonsterStatsPanel = ({ player, playerId, sendAction, gmMode, testMode }) => {
  if (!player.monster || !player.stats) return null;
  const displayedStats = player.effectiveStats || player.stats;
  const stats = [
    ['POW', 'power'],
    ['RES', 'resolve'],
    ['SPD', 'speed'],
    ['MANA', 'mana'],
    ['FAI', 'faith']
  ];

  return (
    <div style={{ width: '130px', border: '1px solid black', padding: '5px', fontSize: '10px', backgroundColor: 'white' }}>
      <strong>{player.monster.name}</strong> (<AlignmentText type={player.monster.alignment} />)
      {stats.map(([label, stat]) => (
        <StatDisplay
          key={stat}
          label={label}
          current={displayedStats[stat]}
          base={player.monster.stats[stat]}
          playerId={playerId}
          statId={stat}
          sendAction={sendAction}
          gmMode={gmMode}
          testMode={testMode}
        />
      ))}
      {player.monster.name === 'Djinn' && (
        <div>WISH: {player.abilityCounters?.djinnWishesUsed || 0}/3 used</div>
      )}
      {player.monster.id === 'M014' && (
        <div>MO’AI: {player.abilityCounters?.moaiActivations || 0}/5 used</div>
      )}
    </div>
  );
};

const MonsterAbilityControls = ({ player, turnNumber, isEnabled, selectedAlign, onAlignChange, sendAction }) => {
  if (!isEnabled || !player?.monster) return null;
  const monsterName = player.monster.name;
  const alignmentOptions = ['WATER', 'FOREST', 'FIRE', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN'];
  const counters = player.abilityCounters || {};
  const moaiReady = (counters.moaiActivations || 0) < 5
    && counters.moaiLastUsedTurn !== turnNumber
    && counters.moaiLastUsedTurn !== turnNumber - 1;

  if (monsterName === 'Sleyeme') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', margin: '6px' }}>
        <select value={selectedAlign} onChange={event => onAlignChange(event.target.value)}>
          {alignmentOptions.map(element => <option key={element} value={element}>{element}</option>)}
        </select>
        <button onClick={() => sendAction('ACTIVATE_MONSTER_ABILITY', {
          ability: 'CHANGE_ALIGNMENT',
          element: selectedAlign
        })}>Change Alignment</button>
      </div>
    );
  }

  if (monsterName === 'Deva') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', margin: '6px' }}>
        <button disabled={player.stats.faith < 2} onClick={() => sendAction('ACTIVATE_MONSTER_ABILITY', { ability: 'TERRAFORM' })}>
          Terraform an Abode (2 Faith)
        </button>
      </div>
    );
  }

  if (player.monster.id === 'M014') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', margin: '6px' }}>
        <button disabled={!moaiReady} onClick={() => sendAction('ACTIVATE_MONSTER_ABILITY', { ability: 'MOAI' })}>
          Activate Secrets of Mo’ai ({counters.moaiActivations || 0}/5)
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
    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'rgba(255,255,255,0.95)', zIndex: 2000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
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

const DiscardDraftOverlay = ({ discardPile, onSelect, onClose }) => (
  <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'rgba(255,255,255,0.95)', zIndex: 2000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
    <h2 style={{ marginBottom: '20px' }}>DRAFT FROM DISCARD (20 XP)</h2>
    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center', overflowY: 'auto', maxHeight: '60vh', width: '80%' }}>
      {discardPile.map((card, idx) => (
        <GameCard key={idx} card={card} onClick={() => onSelect(idx)} />
      ))}
      {discardPile.length === 0 && <div>Discard pile is empty!</div>}
    </div>
    <button onClick={onClose} style={{ marginTop: '20px', padding: '10px 20px', cursor: 'pointer' }}>Cancel</button>
  </div>
);

const WorkDistributionOverlay = ({ pendingWork, onSubmit }) => {
  const [gold, setGold] = useState(0);
  const [xp, setXp] = useState(0);
  const [workError, setWorkError] = useState('');

  useEffect(() => {
    if (pendingWork) {
      setXp(pendingWork.totalReward);
      setGold(0);
      setWorkError('');
    }
  }, [pendingWork]);

  if (!pendingWork) return null;

  const handleSubmit = () => {
    if (gold < 0 || xp < 0) return setWorkError("Values cannot be negative.");
    if (gold + xp !== pendingWork.totalReward) return setWorkError(`Values must equal exactly ${pendingWork.totalReward}. Try again.`);
    setWorkError('');
    onSubmit(gold, xp);
  };

  return (
    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 3000 }}>
      <div style={{ backgroundColor: 'white', padding: '30px', border: '4px solid black', display: 'flex', flexDirection: 'column', gap: '15px', alignItems: 'center', minWidth: '300px' }}>
        <h2>DISTRIBUTE WORK</h2>
        <div>You rolled a <strong>{pendingWork.d1}</strong> and a <strong>{pendingWork.d2}</strong>!</div>
        {pendingWork.hpBonus > 0 && <div>Healthy HP Bonus active! (+{pendingWork.hpBonus} per die)</div>}
        <div style={{ fontSize: '18px', margin: '10px 0' }}>Total to Distribute: <strong>{pendingWork.totalReward}</strong></div>
        <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
          <label><strong>XP: </strong> 
            <input type="number" value={xp} onChange={(e) => { let v = Math.min(pendingWork.totalReward, Math.max(0, parseInt(e.target.value)||0)); setXp(v); setGold(pendingWork.totalReward-v); }} style={{ width: '60px', padding: '5px', fontSize: '16px', border: '2px solid black' }}/>
          </label>
          <label><strong>Gold: </strong> 
            <input type="number" value={gold} onChange={(e) => { let v = Math.min(pendingWork.totalReward, Math.max(0, parseInt(e.target.value)||0)); setGold(v); setXp(pendingWork.totalReward-v); }} style={{ width: '60px', padding: '5px', fontSize: '16px', border: '2px solid black' }}/>
          </label>
        </div>
        <div style={{ color: 'red', fontWeight: 'bold', minHeight: '20px' }}>{workError}</div>
        <button onClick={handleSubmit} style={{ padding: '10px 30px', border: '2px solid black', backgroundColor: 'black', color: 'white', fontWeight: 'bold', cursor: 'pointer', fontSize: '16px' }}>CONFIRM</button>
      </div>
    </div>
  );
};

const DeckBuildingOverlay = ({
  draftPool,
  testMode = false,
  minimumSize,
  isReady,
  initialHeartIds = [],
  mandatoryHeartCardId,
  onSubmit,
  deckBuildingMode,
  availableDraftCards,
  canDraftBonus,
  bonusDraftComplete,
  canChooseBattleOrder,
  battleOrderChoiceComplete,
  onDraftBonus,
  onChooseBattleOrder,
  freeplayDraftMode,
  isFreeplayTurn,
  canDraftFreeplayCard,
  isFreeplayWinner,
  onDraftFreeplayCard,
  onEndFreeplayTurn,
  onFinishFreeplayDraft
}) => {
  const [selectedCardIds, setSelectedCardIds] = useState(() => new Set(initialHeartIds));

  if (isReady) return (
    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'rgba(255,255,255,0.9)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <h2>Waiting for opponent to construct Heart...</h2>
    </div>
  );

  const toggleCard = (instanceId) => {
    if (instanceId === mandatoryHeartCardId) return;
    setSelectedCardIds(previous => {
      const next = new Set(previous);
      if (next.has(instanceId)) next.delete(instanceId);
      else next.add(instanceId);
      return next;
    });
  };

  const submit = () => {
    const isInHeart = card => selectedCardIds.has(card.instanceId)
      || card.instanceId === mandatoryHeartCardId;
    const selectedCards = draftPool.filter(isInHeart);
    if (selectedCards.length < minimumSize) return alert(`You must select at least ${minimumSize} cards for your Monster Heart.`);
    const heart = selectedCards;
    const sideboard = draftPool.filter(card => !isInHeart(card));
    onSubmit(heart, sideboard);
  };

  const sourceLabels = { river: 'River', riverDeck: 'River Deck', riverDiscard: 'River Discard' };
  const canSubmit = !freeplayDraftMode
    && (!canDraftBonus && !canChooseBattleOrder)
    && (!deckBuildingMode || deckBuildingMode !== 'INTER_BATTLE'
      || (bonusDraftComplete && battleOrderChoiceComplete));
  const selectedCount = draftPool.filter(card => selectedCardIds.has(card.instanceId)
    || card.instanceId === mandatoryHeartCardId).length;

  return (
    <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(255,255,255,0.97)', zIndex: 2000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', overflowY: 'auto', padding: '10px', boxSizing: 'border-box' }}>
      <h2 style={{ margin: '8px 0' }}>{freeplayDraftMode ? 'FREEPLAY: BUILD YOUR DECK AND DRAFT' : 'CONSTRUCT YOUR MONSTER HEART'}</h2>
      {freeplayDraftMode && (
        <div style={{ width: '94%', maxHeight: '32vh', overflowY: 'auto', border: '1px solid black', padding: '6px', boxSizing: 'border-box' }}>
          <strong>{isFreeplayTurn ? 'Your turn: draft one card or end your turn.' : 'Waiting for the active player to draft or end their turn.'}</strong>
          {Object.entries(availableDraftCards || {}).map(([source, cards]) => (
            <section key={source}>
              <strong>{sourceLabels[source]} ({cards.length})</strong>
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', padding: '5px 0' }}>
                {cards.map((card, index) => (
                  <GameCard
                    key={card.instanceId || `${source}-${index}`}
                    card={card}
                    testMode={testMode}
                    onClick={() => canDraftFreeplayCard && onDraftFreeplayCard(source, index)}
                  />
                ))}
                {cards.length === 0 && <span>Empty</span>}
              </div>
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
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', padding: '5px 0' }}>
                {cards.map((card, index) => (
                  <GameCard
                    key={card.instanceId || `${source}-${index}`}
                    card={card}
                    testMode={testMode}
                    onClick={() => onDraftBonus(source, index)}
                  />
                ))}
              </div>
            </section>
          ))}
          {canChooseBattleOrder && (
            <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
              <button disabled={battleOrderChoiceComplete} onClick={() => onChooseBattleOrder(true)}>I go first</button>
              <button disabled={battleOrderChoiceComplete} onClick={() => onChooseBattleOrder(false)}>I go second</button>
            </div>
          )}
          {!canChooseBattleOrder && !battleOrderChoiceComplete && <div>Waiting for the Battle loser to choose who goes first.</div>}
          {mandatoryHeartCardId && <div>Your bonus card is included in your next Monster Heart.</div>}
        </div>
      )}
      <div style={{ margin: '8px' }}>Select at least {minimumSize} cards. Selected: <strong>{selectedCount}</strong></div>
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center', overflowY: 'auto', maxHeight: freeplayDraftMode ? '40vh' : '60vh', width: '90%' }}>
        {draftPool.map((card, idx) => (
          <GameCard
            key={card.instanceId || idx}
            card={card}
            testMode={testMode}
            isSelected={selectedCardIds.has(card.instanceId) || card.instanceId === mandatoryHeartCardId}
            isTarget={card.instanceId === mandatoryHeartCardId}
            onClick={() => toggleCard(card.instanceId)}
          />
        ))}
      </div>
      {!freeplayDraftMode && (
        <button disabled={!canSubmit || selectedCount < minimumSize} onClick={submit} style={{ marginTop: '10px', padding: '10px 30px', border: '2px solid black', backgroundColor: canSubmit ? 'black' : '#777', color: 'white', fontWeight: 'bold', cursor: canSubmit ? 'pointer' : 'not-allowed', fontSize: '16px' }}>
          LOCK IN HEART
        </button>
      )}
    </div>
  );
};

const PendingInteractionOverlay = ({ interaction, role, hand, onReaction, onResolve, onInterrupt, onMulligan, onAbilityAction }) => {
  if (!interaction) return null;

  const isTargetPlayer = interaction.playerId === role;
  const containerStyle = {
    position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.75)', zIndex: 4000,
    display: 'flex', justifyContent: 'center', alignItems: 'center'
  };
  const panelStyle = {
    backgroundColor: 'white', border: '3px solid black', padding: '24px', maxWidth: '80vw',
    maxHeight: '80vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px'
  };

  return (
    <div style={containerStyle}>
      <div style={panelStyle}>
        {!isTargetPlayer ? (
          <strong>Waiting for the opponent to respond...</strong>
        ) : interaction.type === 'REACTION' ? (
          <ReactionPrompt
            interaction={interaction}
            hand={hand}
            onReaction={onReaction}
            onInterrupt={onInterrupt}
            onAbilityAction={onAbilityAction}
          />
        ) : interaction.type === 'VARIABLE_MANA_COST' ? (
          <VariableManaCostPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'MANA_BURN_STAT_CHOICE' ? (
          <ManaBurnStatPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'EXTINGUISH_VITALITY_CHOICE' ? (
          <ExtinguishVitalityPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'OFFERINGS_CHOICE' ? (
          <OfferingsPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'CHOICE_EFFECT' ? (
          <ChoiceEffectPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'TYPHOON_ABODE_CHOICE' ? (
          <TyphoonAbodePrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'TYPHOON_DISCARD_CHOICE' ? (
          <TyphoonDiscardPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'RESOURCE_CHOICE' ? (
          <ResourceChoicePrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'STAT_CHOICE' ? (
          <StatChoicePrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'TERRAFORM_AND_ALIGN_CHOICE' ? (
          <TerraformAndAlignPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'SHUFFLE_AND_SEARCH_TARGET' ? (
          <ShuffleAndSearchTargetPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'HEART_SEARCH_CHOICE' ? (
          <HeartSearchPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'ADRENALINE_CHOICE' ? (
          <AdrenalineChoicePrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'COUNTER_ATTACK_SEARCH' ? (
          <CounterAttackSearchPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'MULLIGAN_ROLL' ? (
          <MulliganRollPrompt interaction={interaction} onMulligan={onMulligan} />
        ) : interaction.type === 'ITEM_LEVEL_UP' || interaction.type === 'ITEM_LEVEL_DOWN' ? (
          <ItemStatChoicePrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'ITEM_MONSTER_FAN' ? (
          <MonsterFanPrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'ITEM_OFFERING_FRUIT' || interaction.type === 'ITEM_LOOKING_GLASS' ? (
          <ItemCardChoicePrompt interaction={interaction} onResolve={onResolve} />
        ) : interaction.type === 'MIMIC_BATTLE_START'
          || interaction.type === 'ICHOR_CHOICE'
          || interaction.type.startsWith('DJINN_')
          || interaction.type === 'WATER_STAT_CHOICE'
          || interaction.type === 'MONSTER_STAT_CHOICE'
          || interaction.type === 'DEVA_TERRAFORM'
          || interaction.type === 'HORANGI_DISCARD_CHOICE'
          || interaction.type === 'MOAI_DISCARD_CHOICE'
          || interaction.type === 'CARD_FIELD_DISCARD_CHOICE'
          || interaction.type === 'LADDY_DISCARD_CHOICE'
          || interaction.type === 'MOAI_SET_CHOICE'
          || interaction.type === 'SEA_CREATURE_TERRAFORM'
          || interaction.type === 'MUSHROOMIN_TOXIC_SPORES' ? (
          <MonsterAbilityPrompt interaction={interaction} onResolve={onResolve} />
        ) : (
          <TargetSelectionPrompt interaction={interaction} onResolve={onResolve} />
        )}
      </div>
    </div>
  );
};

const ReactionPrompt = ({ interaction, hand, onReaction, onInterrupt }) => (
  <>
    <h2 style={{ margin: 0 }}>INTERRUPT: {interaction.event}</h2>
    <div>{interaction.passOnly
      ? interaction.moaiAvailable
        ? 'No card can interrupt this play. Mo’ai may activate, or pass.'
        : 'No card can interrupt this play. Pass to let the player continue.'
      : 'Choose an eligible card to activate, or pass.'}</div>
    {interaction.counters.map(counter => (
      <button key={counter.index} onClick={() => onReaction(counter.index)}>
        Activate {counter.name}
      </button>
    ))}
    {(interaction.fieldInterrupts || []).map(card => (
      <button key={`field-interrupt-${card.index}`} onClick={() => onReaction(card.index)}>
        Interrupt with {card.name}
      </button>
    ))}
    {interaction.allowInterruptPlays && hand
      .map((card, index) => card.canInterrupt ? (
        <button key={`interrupt-${card.instanceId || card.id || index}`} onClick={() => onInterrupt(index)}>
          Interrupt with {card.name}
        </button>
      ) : null)}
    {interaction.moaiAvailable && (
      <button onClick={() => onAbilityAction()}>Activate Mo’ai</button>
    )}
    <button onClick={() => onReaction(null)}>Pass</button>
  </>
);

const ResourceChoicePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>CHOOSE A RESOURCE</h2>
    <div>Choose the resource to gain from {interaction.card.name}.</div>
    {interaction.choices.map(resource => (
      <button key={resource} onClick={() => onResolve({ resource })}>
        Gain {interaction.card.params.amount ?? 1} {resource === 'faith' ? 'Faith' : 'Mana'}
      </button>
    ))}
  </>
);

const StatChoicePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>CHOOSE A STAT</h2>
    <div>Choose a stat to increase by {interaction.amount} with {interaction.card.name}.</div>
    {interaction.choices.map(stat => (
      <button key={stat} onClick={() => onResolve({ stat })}>
        +{interaction.amount} {stat}
      </button>
    ))}
  </>
);

const TerraformAndAlignPrompt = ({ interaction, onResolve }) => {
  const [element, setElement] = useState(interaction.elements[0] || '');

  return (
    <>
      <h2 style={{ margin: 0 }}>ALCHEMICAL TRANSMUTATION</h2>
      <div>Choose an Abode and an Element. Your Monster will align with that Element.</div>
      <select value={element} onChange={event => setElement(event.target.value)}>
        {interaction.elements.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
      {interaction.targets.map(target => (
        <button key={target.index} onClick={() => onResolve({ abodeSlot: target.index, element })}>
          Change Abode {target.index + 1} ({target.name}) to {element}
        </button>
      ))}
    </>
  );
};

const ShuffleAndSearchTargetPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>WISH ON STAR</h2>
    <div>Choose a Star Abode or Star Geomancy to shuffle away.</div>
    {interaction.targets.map(target => (
      <button
        key={`${target.kind}:${target.index}`}
        onClick={() => onResolve({ kind: target.kind, targetIndex: target.index })}
      >
        {target.kind === 'geomancy' ? 'Return' : 'Shuffle'} {target.name} at Abode {target.index + 1}
      </button>
    ))}
  </>
);

const HeartSearchPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>SEARCH YOUR HEART</h2>
    <div>Choose any card to add to your hand with {interaction.sourceCard.name}.</div>
    {interaction.cards.map(card => (
      <button key={card.index} onClick={() => onResolve({ cardIndex: card.index })}>
        {card.name}
      </button>
    ))}
  </>
);

const MonsterAbilityPrompt = ({ interaction, onResolve }) => {
  const [firstCardIndex, setFirstCardIndex] = useState('');
  const [secondCardIndex, setSecondCardIndex] = useState('');
  const [terraformElement, setTerraformElement] = useState('WATER');
  const stats = interaction.stats || [];

  if (interaction.type === 'ICHOR_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>ICHOR REVIVAL</h2>
        <div>You have reached 0 Vitality. Use Ichor to revive at {interaction.reviveVitality} Vitality?</div>
        <button onClick={() => onResolve({ useIchor: true })}>Use Ichor</button>
        <button onClick={() => onResolve({ useIchor: false })}>Do not use Ichor</button>
      </>
    );
  }

  if (interaction.type === 'MIMIC_BATTLE_START') {
    return (
      <>
        <h2 style={{ margin: 0 }}>MIMIC TREASURE</h2>
        <div>Optionally search your Heart for one card and set it face down.</div>
        {interaction.cards.map(card => interaction.fieldSlots.map(fieldSlot => (
          <button key={`${card.index}:${fieldSlot}`} onClick={() => onResolve({ cardIndex: card.index, fieldSlot })}>
            Set {card.name} in field zone {fieldSlot + 1}
          </button>
        )))}
        <button onClick={() => onResolve({ skip: true })}>Decline</button>
      </>
    );
  }

  if (interaction.type === 'DJINN_DRAW_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>DJINN’S WISH</h2>
        <div>Choose Wish instead of your normal start-of-turn draw, or draw normally.</div>
        <button onClick={() => onResolve({ choice: 'WISH' })}>Use Wish</button>
        <button onClick={() => onResolve({ choice: 'DRAW' })}>Draw normally</button>
      </>
    );
  }

  if (interaction.type === 'DJINN_WISH_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>CHOOSE YOUR WISH</h2>
        <button disabled={!interaction.canSearch} onClick={() => {
          const firstIndex = Number.parseInt(firstCardIndex, 10);
          const secondIndex = Number.parseInt(secondCardIndex, 10);
          if (Number.isInteger(firstIndex) && Number.isInteger(secondIndex) && firstIndex !== secondIndex) {
            onResolve({ choice: 'SEARCH', indices: [firstIndex, secondIndex] });
          }
        }}>Search your Heart for 2 cards</button>
        <select value={firstCardIndex} onChange={event => setFirstCardIndex(event.target.value)}>
          <option value="">First card</option>
          {interaction.cards.map(card => <option key={card.index} value={card.index}>{card.name}</option>)}
        </select>
        <select value={secondCardIndex} onChange={event => setSecondCardIndex(event.target.value)}>
          <option value="">Second card</option>
          {interaction.cards.map(card => <option key={card.index} value={card.index}>{card.name}</option>)}
        </select>
        <button onClick={() => onResolve({ choice: 'STATS' })}>Gain two +1 stat increases</button>
      </>
    );
  }

  if (interaction.type === 'DJINN_STAT_CHOICE'
      || interaction.type === 'MONSTER_STAT_CHOICE'
      || interaction.type === 'WATER_STAT_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>CHOOSE A STAT</h2>
        <div>{interaction.type === 'DJINN_STAT_CHOICE'
          ? `Choose a stat for this +1 (${interaction.remaining} choice(s) remaining).`
          : interaction.type === 'WATER_STAT_CHOICE'
            ? interaction.message
          : interaction.message}</div>
        {stats.map(stat => <button key={stat} onClick={() => onResolve({ stat })}>+1 {stat}</button>)}
      </>
    );
  }

  if (interaction.type === 'DEVA_TERRAFORM') {
    return (
      <>
        <h2 style={{ margin: 0 }}>WORLD SHAPER</h2>
        <div>Pay 2 Faith and choose an Abode and its new Element.</div>
        <select value={terraformElement} onChange={event => setTerraformElement(event.target.value)}>
          {interaction.elements.map(element => <option key={element} value={element}>{element}</option>)}
        </select>
        {interaction.targets.map(target => (
          <button key={target.index} onClick={() => onResolve({ abodeSlot: target.index, element: terraformElement })}>
            Terraform Abode {target.index + 1} ({target.name}) to {terraformElement}
          </button>
        ))}
        <button onClick={() => onResolve({ cancel: true })}>Cancel</button>
      </>
    );
  }

  if (interaction.type === 'HORANGI_DISCARD_CHOICE'
      || interaction.type === 'MOAI_DISCARD_CHOICE'
      || interaction.type === 'CARD_FIELD_DISCARD_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>
          {interaction.type === 'HORANGI_DISCARD_CHOICE'
            ? 'HUNTING EYES'
            : interaction.type === 'MOAI_DISCARD_CHOICE'
              ? 'SECRETS OF MO’AI'
              : interaction.card?.name || 'DISCARD FROM FIELD'}
        </h2>
        <div>
          {interaction.continuation?.type === 'MANA_BOLT_DAMAGE'
            ? 'Discard one card from either Field or an exposed Geomancy, then deal 1d6 Spell damage to the opponent.'
            : 'Choose one card from either Field or an exposed Geomancy to discard.'}
        </div>
        {interaction.targets.map((target, targetIndex) => (
          <button key={`${target.kind}:${target.playerId}:${target.index}`} onClick={() => onResolve({ targetIndex })}>
            Discard {target.name} ({target.kind === 'geomancy' ? 'Exposed Geomancy' : `Player ${target.playerId.slice(1)}`})
          </button>
        ))}
        {interaction.type !== 'CARD_FIELD_DISCARD_CHOICE' && (
          <button onClick={() => onResolve({ skip: true })}>Cancel</button>
        )}
      </>
    );
  }

  if (interaction.type === 'LADDY_DISCARD_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>MONOLITH GUARD</h2>
        <div>Pay 2 Vitality to prevent discarding {interaction.target.name}?</div>
        <button onClick={() => onResolve({ prevent: true })}>Pay 2 Vitality and prevent it</button>
        <button onClick={() => onResolve({ prevent: false })}>Decline</button>
      </>
    );
  }

  if (interaction.type === 'MOAI_SET_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>{interaction.type === 'MOAI_SET_CHOICE' ? 'SET FROM RELIQUARY' : 'MIMIC TREASURE'}</h2>
        {interaction.cards.map(card => interaction.fieldSlots.map(fieldSlot => (
          <button key={`${card.index}:${fieldSlot}`} onClick={() => onResolve({ cardIndex: card.index, fieldSlot })}>
            Set {card.name} face down in field zone {fieldSlot + 1}
          </button>
        )))}
      </>
    );
  }

  if (interaction.type === 'SEA_CREATURE_TERRAFORM') {
    return (
      <>
        <h2 style={{ margin: 0 }}>TIDAL RAVE</h2>
        <div>Change an exposed central Abode or Geomancy to Water before the Attack resolves.</div>
        {interaction.targets.map(target => (
          <button key={target.index} onClick={() => onResolve({ abodeSlot: target.index })}>
            Make Abode {target.index + 1} ({target.name}) Water
          </button>
        ))}
      </>
    );
  }

  if (interaction.type === 'MUSHROOMIN_TOXIC_SPORES') {
    return (
      <>
        <h2 style={{ margin: 0 }}>TOXIC SPORES</h2>
        <div>Choose one effect because an Attack targeted Mushroomin.</div>
        {interaction.targets.map((target, targetIndex) => (
          <button key={`${target.kind}:${target.playerId}:${target.index}`} onClick={() => onResolve({ choice: 'DISCARD', targetIndex })}>
            Discard {target.name}
          </button>
        ))}
        <button onClick={() => onResolve({ choice: 'DRAW_PENALTY' })}>Opponent draws 1 fewer card next turn</button>
        <button onClick={() => onResolve({ choice: 'DAMAGE' })}>Deal 1d4 damage to the opponent</button>
      </>
    );
  }

  return null;
};

const FieldCardActionPrompt = ({ card, canActivate, canAct, onActivate, onDiscard, onClose }) => (
  <>
    <h2 style={{ margin: 0 }}>{card?.isFaceDown ? 'FACE-DOWN CARD' : card?.name}</h2>
    {canActivate && <button disabled={!canAct} onClick={onActivate}>Activate this Tech</button>}
    <button disabled={!canAct} onClick={onDiscard}>Discard to Reliquary</button>
    <button onClick={onClose}>Cancel</button>
  </>
);

const MulliganRollPrompt = ({ interaction, onMulligan }) => (
  <>
    <h2 style={{ margin: 0 }}>MULLIGAN CUBE</h2>
    <div>Reroll one die from your roll/check, or keep the results.</div>
    {interaction.rolls.map((roll, index) => (
      <button key={roll.index} onClick={() => onMulligan(roll.index)}>
        Reroll die {index + 1} (d{roll.sides}): {roll.value}
      </button>
    ))}
    <button onClick={() => onMulligan(null)}>Keep all dice</button>
  </>
);

const ItemStatChoicePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>{interaction.item.name}</h2>
    <div>Choose a stat to {interaction.type === 'ITEM_LEVEL_UP' ? 'increase' : 'decrease'}.</div>
    {['power', 'resolve', 'speed', 'mana', 'faith', 'maxVitality', 'vitality'].map(stat => (
      <button key={stat} onClick={() => onResolve({ stat })}>
        {interaction.type === 'ITEM_LEVEL_UP' ? '+' : '-'}1 {stat.toUpperCase()}
      </button>
    ))}
  </>
);

const MonsterFanPrompt = ({ interaction, onResolve }) => {
  const [selectedIndices, setSelectedIndices] = useState([]);
  const toggleIndex = index => setSelectedIndices(previous => (
    previous.includes(index) ? previous.filter(item => item !== index) : [...previous, index]
  ));

  return (
    <>
      <h2 style={{ margin: 0 }}>MONSTER FAN</h2>
      <div>Select any number of River cards to discard.</div>
      {interaction.targets.map(target => (
        <label key={target.index}>
          <input type="checkbox" checked={selectedIndices.includes(target.index)} onChange={() => toggleIndex(target.index)} />
          {target.name}
        </label>
      ))}
      <button onClick={() => onResolve({ indices: selectedIndices })}>Confirm</button>
    </>
  );
};

const ItemCardChoicePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>{interaction.item.name}</h2>
    <div>Choose a Tech card to draft.</div>
    {interaction.targets.map(target => (
      <button key={target.index} onClick={() => onResolve({ index: target.index })}>
        {target.name}
      </button>
    ))}
  </>
);

const VariableManaCostPrompt = ({ interaction, onResolve }) => {
  const [amount, setAmount] = useState(0);
  return (
    <>
      <h2 style={{ margin: 0 }}>{interaction.card.name}</h2>
      <label>
        Mana to spend: {amount}
        <input type="range" min="0" max={interaction.maxMana} value={amount} onChange={event => setAmount(Number(event.target.value))} />
      </label>
      <button onClick={() => onResolve({ amount })}>Cast</button>
    </>
  );
};

const ManaBurnStatPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>MANA BURN</h2>
    <div>Drain up to {interaction.amount} from one opponent stat.</div>
    {interaction.stats.map(stat => (
      <button key={stat} onClick={() => onResolve({ stat })}>
        Drain {stat.toUpperCase()}
      </button>
    ))}
  </>
);

const ExtinguishVitalityPrompt = ({ interaction, onResolve }) => {
  const [amount, setAmount] = useState(1);
  return (
    <>
      <h2 style={{ margin: 0 }}>EXTINGUISH LIFE</h2>
      <div>Sacrifice Vitality to deal half that amount as Spell damage.</div>
      <label>
        Vitality to sacrifice: {amount}
        <input
          type="range"
          min="1"
          max={interaction.maxVitality}
          value={amount}
          onChange={event => setAmount(Number(event.target.value))}
        />
      </label>
      <button onClick={() => onResolve({ amount })}>Cast</button>
    </>
  );
};

const OfferingsPrompt = ({ interaction, onResolve }) => {
  const [resources, setResources] = useState([]);
  const toggle = resource => setResources(previous => (
    previous.includes(resource)
      ? previous.filter(item => item !== resource)
      : [...previous, resource]
  ));
  return (
    <>
      <h2 style={{ margin: 0 }}>OFFERINGS</h2>
      <div>Choose one or more resources to pay 1 each and draw that many cards.</div>
      {interaction.resources.map(resource => (
        <label key={resource}>
          <input
            type="checkbox"
            checked={resources.includes(resource)}
            onChange={() => toggle(resource)}
          />
          {resource.toUpperCase()}
        </label>
      ))}
      <button disabled={resources.length === 0} onClick={() => onResolve({ resources })}>
        Pay and draw {resources.length}
      </button>
    </>
  );
};

const ChoiceEffectPrompt = ({ interaction, onResolve }) => {
  const [choices, setChoices] = useState([]);
  const toggle = choice => setChoices(previous => (
    previous.includes(choice)
      ? previous.filter(item => item !== choice)
      : previous.length < interaction.count ? [...previous, choice] : previous
  ));
  return (
    <>
      <h2 style={{ margin: 0 }}>{interaction.card.name}</h2>
      <div>Choose {interaction.count} different effects.</div>
      {interaction.choices.map(choice => (
        <label key={choice}>
          <input
            type="checkbox"
            checked={choices.includes(choice)}
            onChange={() => toggle(choice)}
          />
          {choice === 'damage' ? 'Deal 2 Spell damage' : choice.toUpperCase()}
        </label>
      ))}
      <button
        disabled={choices.length !== interaction.count}
        onClick={() => onResolve({ choices })}
      >
        Resolve effects
      </button>
    </>
  );
};

const TyphoonAbodePrompt = ({ interaction, onResolve }) => {
  const [slots, setSlots] = useState([]);
  const toggle = index => setSlots(previous => (
    previous.includes(index)
      ? previous.filter(item => item !== index)
      : previous.length < 2 ? [...previous, index] : previous
  ));
  return (
    <>
      <h2 style={{ margin: 0 }}>TYPHOON</h2>
      <div>Choose one or two Abode slots to shuffle.</div>
      {interaction.targets.map(target => (
        <label key={target.index}>
          <input
            type="checkbox"
            checked={slots.includes(target.index)}
            onChange={() => toggle(target.index)}
          />
          Abode {target.index + 1}: {target.name}
        </label>
      ))}
      <button disabled={slots.length < 1} onClick={() => onResolve({ shuffleSlots: slots })}>
        Shuffle selected Abodes
      </button>
    </>
  );
};

const TyphoonDiscardPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>TYPHOON DISCARD</h2>
    <div>You may discard one card from the Field or an exposed Geomancy.</div>
    {interaction.targets.map((target, targetIndex) => (
      <button key={`${target.kind}:${target.playerId}:${target.index}`} onClick={() => onResolve({ targetIndex })}>
        Discard {target.name}
      </button>
    ))}
    <button onClick={() => onResolve({ skip: true })}>Skip discard</button>
  </>
);

const AdrenalineChoicePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>ADRENALINE</h2>
    <div>Choose one stat to increase by {interaction.damageTaken}.</div>
    {['mana', 'resolve', 'speed'].map(stat => (
      <button key={stat} onClick={() => onResolve({ stat })}>+{interaction.damageTaken} {stat.toUpperCase()}</button>
    ))}
  </>
);

const CounterAttackSearchPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>COUNTER ATTACK</h2>
    <div>Choose an Attack from your Monster Heart to perform off-turn.</div>
    {interaction.attacks.map(attack => (
      <button key={attack.index} onClick={() => onResolve({ index: attack.index })}>{attack.name}</button>
    ))}
  </>
);

const TargetSelectionPrompt = ({ interaction, onResolve }) => {
  const [selectedTargets, setSelectedTargets] = useState([]);
  const toggleTarget = (target) => {
    setSelectedTargets(previous => previous.some(item => JSON.stringify(item) === JSON.stringify(target))
      ? previous.filter(item => JSON.stringify(item) !== JSON.stringify(target))
      : [...previous, target]);
  };
  const isSpaceShooter = interaction.type === 'SPACE_SHOOTER_TARGETS';

  return (
    <>
      <h2 style={{ margin: 0 }}>{isSpaceShooter ? 'SPACE SHOOTER' : 'WIND STORM'}</h2>
      <div>{isSpaceShooter
        ? 'Select any number of exposed Star, Moon, or Sun Abodes/Geomancies. Deal 1 Spell damage for each selected slot.'
        : 'Select Field cards and exposed Geomancies to destroy.'}</div>
      {interaction.targets.map(target => (
        <label key={`${target.playerId || 'center'}:${target.index}`}>
          <input type="checkbox" checked={selectedTargets.some(item => JSON.stringify(item) === JSON.stringify(target))} onChange={() => toggleTarget(target)} />
          {target.name}{target.playerId ? ` (${target.playerId})` : ''}
        </label>
      ))}
      <button onClick={() => onResolve(isSpaceShooter
        ? { indices: selectedTargets.map(target => target.index) }
        : { targets: selectedTargets })}>Confirm</button>
    </>
  );
};

const CombatLog = ({ combatLog, phase, isMyTurn, sendAction }) => {
  return (
    <div style={{ width: '300px', borderLeft: '1px solid black', padding: '10px', display: 'flex', flexDirection: 'column', backgroundColor: UI_COLORS.LOG_BG_SYS }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid black', paddingBottom: '5px', marginBottom: '10px' }}>
        <h3 style={{ margin: 0 }}>COMBAT LOG</h3>
        {phase === 'BATTLE' && (
          <button style={{ border: '1px solid black', padding: '2px 5px', cursor: isMyTurn ? 'pointer' : 'not-allowed' }} onClick={() => sendAction('DRAW_CARD')} disabled={!isMyTurn}>Draw</button>
        )}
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
          
          if (logText.includes('-') && logText.includes('HP')) style.color = UI_COLORS.HP_LOW;
          if (logText.includes('+') && logText.includes('HP')) style.color = UI_COLORS.HP_HIGH;
          
          return <div key={i} style={style}>{logText}</div>
        })}
      </div>
      {(phase === 'RAISING' || phase === 'BATTLE') && (
         <button style={{ border: '2px solid black', padding: '10px', marginTop: '10px', fontWeight: 'bold', cursor: isMyTurn ? 'pointer' : 'not-allowed', backgroundColor: isMyTurn ? 'white' : '#eee' }} onClick={() => sendAction('END_TURN')} disabled={!isMyTurn}>END TURN</button>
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
  const [selectedRole, setSelectedRole] = useState(null);
  const [gameState, setGameState] = useState(null);
  const role = gameState?.testMode ? getTestModeRole(gameState, selectedRole) : selectedRole;
  
  const [selectedHandIdx, setSelectedHandIdx] = useState(null);
  const [placementFieldIndex, setPlacementFieldIndex] = useState(null);
  const [fieldActionIndex, setFieldActionIndex] = useState(null);
  const [geomancyActionIndex, setGeomancyActionIndex] = useState(null);
  const [gmMode, setGmMode] = useState(false);
  const [gmSelectedCard, setGmSelectedCard] = useState(null);

  const [selectedStat, setSelectedStat] = useState('power');
  const [selectedAlign, setSelectedAlign] = useState('FIRE');
  const [showDiscard, setShowDiscard] = useState(false);
  const [showTransmute, setShowTransmute] = useState(false);
  const [resetStatus, setResetStatus] = useState('');
  const [actionError, setActionError] = useState('');
  const [testLibraryOpen, setTestLibraryOpen] = useState(false);
  const [testLibrarySearch, setTestLibrarySearch] = useState('');
  const [testPileKey, setTestPileKey] = useState(null);
  const [testAbodeIndex, setTestAbodeIndex] = useState(null);

  useEffect(() => {
    const newSocket = io(SOCKET_SERVER_URL);
    setSocket(newSocket);
    newSocket.on('game_state_update', (newState) => {
      setGameState(newState);
      setGmSelectedCard(null);
    });
    newSocket.on('connect_error', () => setActionError('Could not connect to the game server.'));
    newSocket.on('join_error', ({ message }) => setActionError(message || 'Could not join that room.'));
    return () => newSocket.close();
  }, []);

  const joinRoom = (selectedRole) => {
    if (!roomCode.trim()) return alert("Enter a room code");
    if (!socket?.connected) {
      setActionError('Not connected to the game server.');
      return;
    }
    setActionError('');
    setSelectedRole(selectedRole);
    const normalizedRoomCode = roomCode.trim();
    setRoomCode(normalizedRoomCode);
    socket.emit('join_room', { roomCode: normalizedRoomCode, role: selectedRole });
  };

  const sendAction = (action, payload = {}) => {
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

  const resetGame = () => sendConfirmedAction(
    'RESET_GAME',
    'Start a new game in this room? Both players will return to monster selection.',
    'Resetting game...',
    'Game reset. Choose a monster to begin.',
    'Reset was not acknowledged. Restart the game server and try again.'
  );

  const undoTurn = () => sendConfirmedAction(
    'UNDO_TURN',
    'Undo this turn and restore the game to its start-of-turn state?',
    'Undoing turn...',
    'Turn restored. You can replay it now.',
    'Undo was not acknowledged. Check that the game server is running.'
  );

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
        <input style={{ padding: '5px', border: '1px solid black', marginBottom: '10px' }} placeholder="Enter Room Code" value={roomCode} onChange={(e) => setRoomCode(e.target.value)} />
        <div style={{ display: 'flex', gap: '10px' }}>
          <button style={{ border: '1px solid black', padding: '5px', cursor: 'pointer' }} onClick={() => joinRoom('p1')}>Player 1</button>
          <button style={{ border: '1px solid black', padding: '5px', cursor: 'pointer' }} onClick={() => joinRoom('p2')}>Player 2</button>
        </div>
      </div>
    );
  }

  const isMyTurn = gameState.activePlayer === role;
  const testMode = Boolean(gameState.testMode);
  const myState = gameState.players[role];
  const oppRole = role === 'p1' ? 'p2' : 'p1';
  const oppState = gameState.players[oppRole];
  const canTakeMainAction = isMyTurn && !myState.mainActionTaken;
  const canDraftThisTurn = canTakeMainAction && !myState.draftedThisTurn;
  const transmutationOptions = (gameState.allMonsters || []).filter(monster => (
    !['p1', 'p2'].some(playerId => gameState.players[playerId].monster?.id === monster.id)
  ));
  const canUseItems = ['RAISING', 'BATTLE'].includes(gameState.phase);
  const canEditTestItems = testMode
    && isMyTurn
    && canUseItems
    && !gameState.pendingInteraction;
  const selectedBattleOptions = selectedHandIdx === null
    ? null
    : gameState.battleCardOptions?.[selectedHandIdx];
  const selectedCard = selectedHandIdx === null ? null : myState.hand[selectedHandIdx];
  const selectedDamageTarget = Boolean(selectedCard
    && selectedBattleOptions?.canPlay
    && ['ATTACK', 'SPELL', 'INSTANT'].includes(selectedCard.subType)
    && hasOpponentDamageTarget(selectedCard));
  const testPiles = testMode ? [
    { key: 'monsterDeck', label: 'Monster Deck', drawFromEnd: false },
    { key: 'riverDeck', label: 'River Deck', drawFromEnd: false },
    { key: 'river', label: 'River', drawFromEnd: false },
    { key: 'riverDiscard', label: 'River Discard', drawFromEnd: false },
    { key: 'itemDeck', label: 'Item Deck', drawFromEnd: true },
    { key: 'itemMarket', label: 'Item Market', drawFromEnd: false },
    { key: 'itemDiscard', label: 'Item Discard', drawFromEnd: false },
    { key: 'abodeDeck', label: 'Abode Deck', drawFromEnd: false },
    ...['p1', 'p2'].flatMap(playerId => [
      { key: `players.${playerId}.monsterHeart`, label: `P${playerId.slice(1)} Heart`, drawFromEnd: true },
      { key: `players.${playerId}.reliquary`, label: `P${playerId.slice(1)} Reliquary`, drawFromEnd: false },
      { key: `players.${playerId}.hand`, label: `P${playerId.slice(1)} Hand`, drawFromEnd: false },
      { key: `players.${playerId}.inventory`, label: `P${playerId.slice(1)} Inventory`, drawFromEnd: false },
      { key: `players.${playerId}.draftPool`, label: `P${playerId.slice(1)} Draft Pool`, drawFromEnd: false },
      { key: `players.${playerId}.sideboard`, label: `P${playerId.slice(1)} Sideboard`, drawFromEnd: false },
      { key: `players.${playerId}.monsterOptions`, label: `P${playerId.slice(1)} Monster Options`, drawFromEnd: false }
    ])
  ] : [];
  const readTestPile = path => path.split('.').reduce((value, key) => value?.[key], gameState);
  const inspectedPile = testPiles.find(pile => pile.key === testPileKey);
  const inspectedPileCards = inspectedPile
    ? (readTestPile(inspectedPile.key) || [])
      .slice()
      .map(card => typeof card === 'string' ? { name: card, type: 'Abode' } : card)
      .filter(Boolean)
    : [];
  if (inspectedPile?.drawFromEnd) inspectedPileCards.reverse();
  const inspectedInventoryPlayerId = inspectedPile?.key.match(/^players\.(p[12])\.inventory$/)?.[1];
  const inspectedItemPile = ['itemDeck', 'itemMarket', 'itemDiscard'].includes(inspectedPile?.key);
  const testCards = (gameState.testCardCatalog || []).filter(card => (
    `${card.name} ${card.subType} ${card.effectType}`.toLowerCase().includes(testLibrarySearch.toLowerCase())
  ));

  return (
    <div style={{ display: 'flex', height: '100vh', width: '100vw', fontFamily: 'monospace', backgroundColor: 'white', color: 'black', margin: 0, padding: 0 }}>
      
      {testMode && testLibraryOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 7000, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '16px' }}>
          <section style={{ width: 'min(1000px, 96vw)', maxHeight: '90vh', overflowY: 'auto', background: 'white', border: '3px solid #7c2d12', padding: '16px', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0 }}>TEST CARD LIBRARY</h2>
                <div>Add a card to P{role.slice(1)}’s hand, then play it normally on their turn.</div>
              </div>
              <button onClick={() => setTestLibraryOpen(false)}>Close</button>
            </div>
            <input
              aria-label="Search test cards"
              placeholder="Search cards"
              value={testLibrarySearch}
              onChange={event => setTestLibrarySearch(event.target.value)}
              style={{ margin: '12px 0', padding: '8px', width: 'min(400px, 90%)' }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
              {testCards.map(card => (
                <GameCard
                  key={card.id}
                  card={card}
                  testMode
                  onClick={() => {
                    sendAction('TEST_ADD_CARD', { cardId: card.id });
                    setTestLibraryOpen(false);
                  }}
                />
              ))}
              {testCards.length === 0 && <span>No cards match that search.</span>}
            </div>
          </section>
        </div>
      )}

      {testMode && testPileKey && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 7100, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '16px' }}>
          <section style={{ width: 'min(1000px, 96vw)', maxHeight: '90vh', overflowY: 'auto', background: 'white', border: '3px solid #7c2d12', padding: '16px', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0 }}>{inspectedPile?.label || 'Pile'} ({inspectedPileCards.length})</h2>
                <div>Shown left to right, then top to bottom. For draw piles, the first card is drawn next; Reliquaries are shuffled before redrawing.</div>
              </div>
              <button onClick={() => setTestPileKey(null)}>Close</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', gap: '8px', marginTop: '12px' }}>
              {inspectedPileCards.map((card, index) => (
                <div key={card.instanceId || `${card.id || card.name}-${index}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                  <span>{index + 1}</span>
                  <GameCard card={card} testMode />
                  {inspectedItemPile && (
                    <button
                      disabled={!canEditTestItems}
                      onClick={() => sendAction('TEST_MOVE_ITEM', {
                        sourcePath: inspectedPile.key,
                        sourceIndex: inspectedPile.drawFromEnd
                          ? inspectedPileCards.length - index - 1
                          : index,
                        targetPath: `players.${role}.inventory`
                      })}
                    >
                      Add to P{role.slice(1)} inventory
                    </button>
                  )}
                  {inspectedInventoryPlayerId === role && (
                    <button
                      disabled={!canEditTestItems}
                      onClick={() => sendAction('TEST_MOVE_ITEM', {
                        sourcePath: inspectedPile.key,
                        sourceIndex: inspectedPile.drawFromEnd
                          ? inspectedPileCards.length - index - 1
                          : index,
                        targetPath: 'itemDiscard'
                      })}
                    >
                      Remove from inventory
                    </button>
                  )}
                </div>
              ))}
              {inspectedPileCards.length === 0 && <span>This pile is empty.</span>}
            </div>
          </section>
        </div>
      )}

      {testMode && testAbodeIndex !== null && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 7200, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <section style={{ background: 'white', border: '3px solid #7c2d12', padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <strong>Set Abode {testAbodeIndex + 1} Element</strong>
            {selectedBattleOptions?.abodeSlots.includes(testAbodeIndex) && selectedCard?.subType === 'GEOMANCY' && (
              <button
                onClick={() => {
                  sendAction('PLAY_GEOMANCY', { cardIndex: selectedHandIdx, abodeSlot: testAbodeIndex });
                  setSelectedHandIdx(null);
                  setTestAbodeIndex(null);
                }}
              >
                Play selected Geomancy here normally
              </button>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
              {['WATER', 'FOREST', 'FIRE', 'MOUNTAIN', 'METAL', 'STAR', 'MOON', 'SUN'].map(element => (
                <button
                  key={element}
                  onClick={() => {
                    sendAction('TEST_SET_ABODE', { abodeSlot: testAbodeIndex, element });
                    setTestAbodeIndex(null);
                  }}
                >
                  {element}
                </button>
              ))}
            </div>
            <button onClick={() => setTestAbodeIndex(null)}>Cancel</button>
          </section>
        </div>
      )}

      {GM_MODE_AVAILABLE && (
        <div
          style={{ position: 'fixed', bottom: '10px', left: '10px', zIndex: 1000, opacity: gmMode ? 1 : 0.2, cursor: 'pointer', transition: 'opacity 0.2s' }}
          onClick={() => { setGmMode(!gmMode); setGmSelectedCard(null); }}
        >
          {gmMode ? <span style={{ background: 'red', color: 'white', padding: '5px 10px', border: '2px solid darkred', fontWeight: 'bold' }}>GM MODE ACTIVE (CLICK TO CLOSE)</span> : '⚙️'}
        </div>
      )}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative' }}>
        
        {/* OVERLAYS */}
        {gameState.phase === 'MONSTER_SELECTION' && (
          <MonsterSelectionOverlay 
            options={myState.monsterOptions} 
            isReady={myState.ready}
            onSelect={(monster) => sendAction('SELECT_MONSTER', { index: myState.monsterOptions.findIndex(m => m.id === monster.id) })} 
          />
        )}

        {showTransmute && (
          <MonsterSelectionOverlay 
            title="TRANSMUTE NEW MONSTER (30 XP)"
            options={transmutationOptions}
            canCancel={true}
            onCancel={() => setShowTransmute(false)}
            onSelect={(monster) => { sendAction('TRANSMUTE_MONSTER', { monsterId: monster.id }); setShowTransmute(false); }} 
          />
        )}

        {showDiscard && (
           <DiscardDraftOverlay 
             discardPile={gameState.riverDiscard} 
             onClose={() => setShowDiscard(false)} 
             onSelect={(idx) => { sendAction('DRAFT_DISCARD', { index: idx }); setShowDiscard(false); }} 
           />
        )}

        <WorkDistributionOverlay 
          pendingWork={myState.pendingWork} 
          onSubmit={(g, x) => sendAction('DISTRIBUTE_WORK', { gold: g, xp: x })} 
        />

        {(gameState.phase === 'DECK_BUILDING' || (gameState.phase === 'FREEPLAY_DRAFT' && gameState.freeplay)) && (
          <DeckBuildingOverlay 
            key={gameState.freeplay
              ? `FREEPLAY:${gameState.battleNumber || 0}`
              : `${gameState.deckBuildingMode || 'INITIAL'}:${gameState.battleNumber || 0}:${(myState.selectedHeartIds || []).join(',')}`}
            draftPool={myState.draftPool}
            testMode={testMode}
            minimumSize={gameState.minMonsterHeartSize}
            isReady={myState.ready}
            initialHeartIds={myState.selectedHeartIds || []}
            mandatoryHeartCardId={myState.bonusHeartCardId}
            deckBuildingMode={gameState.deckBuildingMode}
            availableDraftCards={{
              river: gameState.river || [],
              riverDeck: gameState.riverDeck || [],
              riverDiscard: gameState.riverDiscard || []
            }}
            canDraftBonus={gameState.deckBuildingMode === 'INTER_BATTLE'
              && gameState.bonusDraftPlayer === role
              && !gameState.bonusDraftComplete}
            bonusDraftComplete={gameState.bonusDraftComplete}
            canChooseBattleOrder={gameState.deckBuildingMode === 'INTER_BATTLE'
              && gameState.battleOrderChooser === role
              && !gameState.battleOrderChoiceComplete}
            battleOrderChoiceComplete={gameState.battleOrderChoiceComplete}
            onDraftBonus={(source, index) => sendAction('DRAFT_BONUS_CARD', { source, index })}
            onChooseBattleOrder={goFirst => sendAction('CHOOSE_BATTLE_ORDER', { goFirst })}
            freeplayDraftMode={gameState.phase === 'FREEPLAY_DRAFT'}
            isFreeplayTurn={gameState.phase === 'FREEPLAY_DRAFT' && gameState.activePlayer === role}
            canDraftFreeplayCard={gameState.phase === 'FREEPLAY_DRAFT'
              && gameState.activePlayer === role
              && !myState.draftedThisTurn}
            isFreeplayWinner={role === gameState.matchWinner}
            onDraftFreeplayCard={(source, index) => sendAction('DRAFT_FREEPLAY_CARD', { source, index })}
            onEndFreeplayTurn={() => sendAction('END_TURN')}
            onFinishFreeplayDraft={() => sendAction('FINISH_FREEPLAY_DRAFT')}
            onSubmit={(heart, sideboard) => sendAction('SUBMIT_DECK', { heart, sideboard })}
          />
        )}

        {gameState.phase === 'BATTLE_ORDER_SELECTION' && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.96)', zIndex: 3000, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: '12px' }}>
            <h2>Battle order roll-off</h2>
            {(gameState.battleOrderRolls || []).map(result => (
              <div key={result.round}>
                Roll {result.round}: Player 1 rolled {result.p1}; Player 2 rolled {result.p2}
              </div>
            ))}
            {gameState.battleOrderChooser === role ? (
              <>
                <strong>You won the roll-off. Choose your turn order.</strong>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button onClick={() => sendAction('CHOOSE_BATTLE_ORDER', { goFirst: true })}>Go first</button>
                  <button onClick={() => sendAction('CHOOSE_BATTLE_ORDER', { goFirst: false })}>Go second</button>
                </div>
              </>
            ) : <strong>Waiting for the roll-off winner to choose turn order...</strong>}
          </div>
        )}

        {gameState.phase === 'MATCH_COMPLETE' && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.96)', zIndex: 3000, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: '12px' }}>
            <h2>Player {gameState.matchWinner === 'p1' ? '1' : '2'} won the match!</h2>
            <div>Final score: {gameState.matchWins.p1}–{gameState.matchWins.p2}</div>
            {role === gameState.matchWinner ? (
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={() => sendAction('CONTINUE_FREEPLAY')}>Continue playing</button>
                <button onClick={() => sendAction('RESET_GAME')}>Start a new game</button>
              </div>
            ) : <strong>Waiting for the winner to choose what happens next...</strong>}
          </div>
        )}

        <PendingInteractionOverlay
          key={gameState.pendingInteraction
            ? `${gameState.pendingInteraction.type}:${gameState.pendingInteraction.card?.instanceId || gameState.pendingInteraction.card?.id || gameState.pendingInteraction.damageTaken || ''}`
            : 'no-interaction'}
          interaction={gameState.pendingInteraction}
          role={role}
          hand={myState.hand}
          onReaction={counterIndex => sendAction('REACTION_RESPONSE', { counterIndex })}
          onResolve={payload => sendAction('RESOLVE_INTERACTION', payload)}
          onInterrupt={cardIndex => sendAction('PLAY_INTERRUPT_CARD', { cardIndex })}
          onMulligan={rollIndex => sendAction('MULLIGAN_RESPONSE', { rollIndex })}
          onAbilityAction={() => sendAction('ACTIVATE_MONSTER_ABILITY')}
        />
        {placementFieldIndex !== null && selectedCard && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 6000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <div style={{ background: 'white', border: '2px solid black', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <strong>Place {selectedCard.name} in field zone {placementFieldIndex + 1}</strong>
              <button disabled={!isMyTurn || gameState.pendingInteraction || !selectedBattleOptions?.fieldSlots.includes(placementFieldIndex) || (selectedCard.subType !== 'TREASURE' && selectedCard.type !== 'TREASURE')} onClick={() => {
                sendAction('PLACE_CARD', { cardIndex: selectedHandIdx, zoneIndex: placementFieldIndex, faceUp: true });
                setPlacementFieldIndex(null);
                setSelectedHandIdx(null);
              }}>Place face up</button>
              <button disabled={!isMyTurn || gameState.pendingInteraction || !selectedBattleOptions?.fieldSlots.includes(placementFieldIndex)} onClick={() => {
                sendAction('PLACE_CARD', { cardIndex: selectedHandIdx, zoneIndex: placementFieldIndex, faceUp: false });
                setPlacementFieldIndex(null);
                setSelectedHandIdx(null);
              }}>Place face down</button>
              {selectedCard.subType !== 'TREASURE' && selectedCard.type !== 'TREASURE' && (
                <span>Only Treasures may be placed face up. Other cards must be face down to remain on the field.</span>
              )}
              <button onClick={() => setPlacementFieldIndex(null)}>Cancel</button>
            </div>
          </div>
        )}
        {fieldActionIndex !== null && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 6000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <div style={{ background: 'white', border: '2px solid black', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <FieldCardActionPrompt
                card={myState.fieldZones[fieldActionIndex]}
                canActivate={gameState.activatableFieldSlots?.includes(fieldActionIndex)}
                canAct={isMyTurn && gameState.phase === 'BATTLE' && !gameState.pendingInteraction}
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
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 6000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <div style={{ background: 'white', border: '2px solid black', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <strong>{gameState.centerAbodes[geomancyActionIndex]?.geomancyOnTop?.name}</strong>
              <button
                disabled={!isMyTurn || gameState.pendingInteraction}
                onClick={() => {
                  sendAction('DISCARD_GEOMANCY', { abodeSlot: geomancyActionIndex });
                  setGeomancyActionIndex(null);
                }}
              >
                Discard your Geomancy
              </button>
              <button onClick={() => setGeomancyActionIndex(null)}>Cancel</button>
            </div>
          </div>
        )}

        {/* TOP BAR */}
        <div style={{ position: 'relative', zIndex: 5000, padding: '10px', borderBottom: '1px solid black', display: 'flex', justifyContent: 'space-between', backgroundColor: testMode ? '#fff7ed' : gmMode ? '#fff0f0' : 'white' }}>
          <div>
            <span>
              Phase: {gameState.phase} | Season: {gameState.currentSeason || '-'} | Round: {gameState.currentRound || '-'} | Turn: {gameState.turnNumber || '-'}
              {gameState.matchWins && ` | Battle wins: ${gameState.matchWins.p1}-${gameState.matchWins.p2} (first to ${gameState.matchWinTarget})`}
            </span>
            {actionError && <div role="alert" style={{ color: UI_COLORS.HP_LOW, fontWeight: 'bold' }}>{actionError}</div>}
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            {testMode && (
              <>
                <strong style={{ color: '#9a3412' }}>TEST MODE</strong>
                <span>Controlling: Player {role.slice(1)}</span>
                <button
                  disabled={gameState.phase !== 'BATTLE' || !isMyTurn || Boolean(gameState.pendingInteraction)}
                  onClick={() => { setTestLibrarySearch(''); setTestLibraryOpen(true); }}
                  title="Add a card to the active player's hand to test it using normal game rules."
                >
                  PLAY CARD
                </button>
                {gameState.phase === 'RAISING' && (
                  <button
                    disabled={!gameState.players.p1.monster
                      || !gameState.players.p2.monster
                      || Boolean(gameState.pendingInteraction)}
                    onClick={() => sendAction('TEST_START_BATTLE')}
                  >
                    START TEST BATTLE
                  </button>
                )}
              </>
            )}
            <span style={{ fontWeight: 'bold' }}>
              {gameState.phase === 'BATTLE_ORDER_SELECTION'
                ? (gameState.battleOrderChooser === role ? 'YOUR CHOICE' : 'WAITING FOR ORDER CHOICE')
                : gameState.phase === 'MATCH_COMPLETE'
                  ? (gameState.matchWinner === role ? 'MATCH WINNER' : 'MATCH COMPLETE')
                  : isMyTurn ? 'YOUR TURN' : "OPPONENT'S TURN"}
            </span>
            {['RAISING', 'BATTLE'].includes(gameState.phase) && (
              <button
                style={{ border: '1px solid #92400e', padding: '5px', color: '#92400e' }}
                onClick={undoTurn}
              >
                UNDO TURN
              </button>
            )}
            {(testMode || role === 'p1') && gameState.phase !== 'MATCH_COMPLETE' && (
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

        {testMode && (
          <section aria-label="Test pile inspector" style={{ padding: '7px 10px', borderBottom: '1px solid #fdba74', background: '#fff7ed', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <strong>TEST PILES:</strong>
            {testPiles.map(pile => {
              const cards = readTestPile(pile.key);
              return (
                <button key={pile.key} onClick={() => setTestPileKey(pile.key)}>
                  {pile.label} ({Array.isArray(cards) ? cards.length : 0})
                </button>
              );
            })}
            <span style={{ fontSize: '11px' }}>Click a pile to inspect its order; face-down cards are shown in gray.</span>
          </section>
        )}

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
            | G: {oppState.gold} <GMStatAdjust playerId={oppRole} stat="gold" current={oppState.gold} sendAction={sendAction} gmMode={gmMode || testMode} testMode={testMode} />
            | XP: {oppState.xp} <GMStatAdjust playerId={oppRole} stat="xp" current={oppState.xp} sendAction={sendAction} gmMode={gmMode || testMode} testMode={testMode} />
            | HP: {renderHP(oppState.stats)} <GMStatAdjust playerId={oppRole} stat="vitality" current={oppState.stats?.vitality} sendAction={sendAction} gmMode={gmMode || testMode} testMode={testMode} />
          </div>
          
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}>
            {oppState.monster ? (
              <MonsterStatsPanel player={oppState} playerId={oppRole} sendAction={sendAction} gmMode={gmMode || testMode} testMode={testMode} />
            ) : (
              <div style={{ width: '130px', border: '1px dashed #ccc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: '#999' }}>Selecting...</div>
            )}
            
            <div style={{ display: 'flex', gap: '5px', overflowX: 'auto', flex: 1, paddingBottom: '5px' }}>
              {gameState.phase === 'RAISING' 
                ? oppState.draftPool.map((card, idx) => (
                    <GameCard key={idx} card={card} isFaceDown={!card.isPublic} gmMode={gmMode} testMode={testMode} onClick={() => handleCardClick(`players.${oppRole}.draftPool`, idx, card, null)} />
                  ))
                : oppState.fieldZones.map((card, idx) => (
                    <GameCard key={idx} card={card} gmMode={gmMode} testMode={testMode} onClick={() => handleCardClick(`players.${oppRole}.fieldZones`, idx, card, null)} />
                  )) 
              } 
            </div> 
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}> 
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Heart ({getHeartCount(oppState, gameState.phase)})</div>
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Reliquary ({oppState.reliquary.length})</div> 
            </div> 
          </div> 
        </div>  

        {/* CENTER AREA */}
        <div style={{ padding: '10px', display: 'flex', flexDirection: 'column', justifyContent: 'center', borderBottom: '1px solid black', gap: '10px' }}>
          {gameState.phase === 'RAISING' ? (
            <>
              <section style={{ border: '2px solid black', padding: '8px' }}>
                <strong>TECH CARDS</strong>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}>
                  {(gameState.river || []).map((card, idx) => (
                    <GameCard key={card.instanceId || idx} card={card} gmMode={gmMode} testMode={testMode} onClick={() => handleCardClick('river', idx, card, () => canDraftThisTurn && sendAction('DRAFT_RIVER', { index: idx }))} />
                  ))}
                </div>
              </section>
              <section style={{ border: '2px solid black', padding: '8px' }}>
                <strong>ITEMS</strong>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}>
                  {(gameState.itemMarket || []).map((item, idx) => {
                    const itemCost = Number.parseInt(item.cost, 10);
                    const canAfford = myState.gold >= itemCost && myState.inventory.length < gameState.maxInventoryItems;
                    return (
                      <GameCard
                        key={item.id}
                        card={item}
                        testMode={testMode}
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
              {(gameState.centerAbodes || []).map((abode, idx) => (
                <GameCard
                  key={idx}
                  card={abode.geomancyOnTop || { name: abode.baseElement }}
                  gmMode={gmMode}
                  testMode={testMode}
                  isTarget={Boolean(selectedBattleOptions?.abodeSlots.includes(idx))}
                  highlightColor={selectedBattleOptions?.abodeSlots.includes(idx) ? BATTLE_HIGHLIGHTS.LEGAL_DESTINATION : undefined}
                  onClick={() => {
                    if (testMode) {
                      setTestAbodeIndex(idx);
                    } else {
                      handleCardClick('centerAbodes', idx, abode.geomancyOnTop, () => {
                        if (isMyTurn && abode.geomancyOnTop?.controllerId === role) {
                          setGeomancyActionIndex(idx);
                        }
                      });
                    }
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* PLAYER AREA */} 
        <div style={{ padding: '10px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}> 
          <section style={{ border: '1px solid black', padding: '6px', marginBottom: '8px' }}>
            <strong>INVENTORY</strong>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '5px' }}>
              {myState.inventory.map((item, index) => (
                <div key={`${item.id || item.name}-${index}`} style={{ display: 'flex' }}>
                  <button
                    disabled={!canUseItems || item.type !== 'Consumable' || item.id === 'I014'}
                    onClick={() => sendAction('USE_ITEM', { index })}
                    style={{ border: '1px solid black', padding: '5px', backgroundColor: 'white', cursor: canUseItems && item.type === 'Consumable' && item.id !== 'I014' ? 'pointer' : 'default' }}
                  >
                    {item.id === 'I014' ? `${item.name} (REACTION)` : item.type === 'Consumable' ? `USE ${item.name}` : item.name}
                  </button>
                  {testMode && (
                    <button
                      disabled={!canEditTestItems}
                      onClick={() => sendAction('TEST_MOVE_ITEM', {
                        sourcePath: `players.${role}.inventory`,
                        sourceIndex: index,
                        targetPath: 'itemDiscard'
                      })}
                      aria-label={`Remove ${item.name} from inventory`}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
              {myState.inventory.length === 0 && <span>Empty</span>}
            </div>
          </section>
          {gameState.phase === 'RAISING' && ( 
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginBottom: '10px', flexWrap: 'wrap', alignItems: 'center' }}> 
              {!testMode && (
                <button style={{ border: '1px solid #991b1b', padding: '5px', color: '#991b1b' }} onClick={() => sendAction('SKIP_RAISING')}>SKIP RAISING PHASE</button>
              )}
              <button style={{ border: '1px solid black', padding: '5px', cursor: canTakeMainAction ? 'pointer' : 'not-allowed' }} disabled={!canTakeMainAction} onClick={() => sendAction('WORK')}>WORK</button>
              <button style={{ border: '1px solid black', padding: '5px', cursor: canTakeMainAction ? 'pointer' : 'not-allowed' }} disabled={!canTakeMainAction} onClick={() => sendAction('REST')}>REST</button>
              {myState.mainActionTaken && <strong>Main action used this turn.</strong>}

              <div style={{ display: 'flex', border: '1px solid black' }}>
                <select value={selectedStat} onChange={(e) => setSelectedStat(e.target.value)} style={{ border: 'none', outline: 'none', padding: '5px' }}>
                  <option value="power">POW</option>
                  <option value="resolve">RES</option>
                  <option value="speed">SPD</option>
                  <option value="mana">MANA</option>
                  <option value="faith">FAI</option>
                  <option value="maxVitality">MAX HP</option>
                </select>
                <button style={{ borderLeft: '1px solid black', border: 'none', padding: '5px', cursor: (isMyTurn && myState.xp >= 10) ? 'pointer' : 'not-allowed', backgroundColor: '#eee' }} disabled={!isMyTurn || myState.xp < 10} onClick={() => sendAction('LEVEL_UP', {stat: selectedStat})}>+1 STAT (10 XP)</button>
              </div>

              <div style={{ display: 'flex', border: '1px solid black' }}>
                <select value={selectedAlign} onChange={(e) => setSelectedAlign(e.target.value)} style={{ border: 'none', outline: 'none', padding: '5px' }}>
                  {['FIRE', 'WATER', 'FOREST', 'MOUNTAIN', 'STAR', 'MOON', 'SUN', 'METAL'].map(el => <option key={el} value={el}>{el}</option>)}
                </select>
                <button style={{ borderLeft: '1px solid black', border: 'none', padding: '5px', cursor: (isMyTurn && myState.xp >= 15) ? 'pointer' : 'not-allowed', backgroundColor: '#eee' }} disabled={!isMyTurn || myState.xp < 15} onClick={() => sendAction('TRANSMUTE_ALIGN', { element: selectedAlign })}>NEW ALIGNMENT (15 XP)</button>
              </div>

              <button style={{ border: '1px solid black', padding: '5px', cursor: (canDraftThisTurn && myState.xp >= 20) ? 'pointer' : 'not-allowed' }} disabled={!canDraftThisTurn || myState.xp < 20} onClick={() => setShowDiscard(true)}>DRAFT CARD (20 XP)</button>
              <button style={{ border: '1px solid black', padding: '5px', cursor: (isMyTurn && myState.xp >= 30) ? 'pointer' : 'not-allowed' }} disabled={!isMyTurn || myState.xp < 30} onClick={() => setShowTransmute(true)}>NEW MONSTER (30 XP)</button> 
            </div> 
          )}  

          {gameState.phase === 'BATTLE' && (
            <MonsterAbilityControls
              player={myState}
              turnNumber={gameState.turnNumber}
              isEnabled={isMyTurn && !gameState.pendingInteraction}
              selectedAlign={selectedAlign}
              onAlignChange={setSelectedAlign}
              sendAction={sendAction}
            />
          )}

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}> 
            {myState.monster ? ( 
              <MonsterStatsPanel player={myState} playerId={role} sendAction={sendAction} gmMode={gmMode || testMode} testMode={testMode} />
            ) : (
              <div style={{ width: '130px', border: '1px dashed #ccc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: '#999' }}>Selecting...</div>
            )}  

            <div style={{ display: 'flex', gap: '5px', overflowX: 'auto', flex: 1, paddingBottom: '5px' }}> 
              {gameState.phase === 'RAISING' 
                ? myState.draftPool.map((card, idx) => ( 
                    <GameCard key={idx} card={card} gmMode={gmMode} testMode={testMode} onClick={() => handleCardClick(`players.${role}.draftPool`, idx, card, null)} />
                  ))
                : myState.fieldZones.map((card, idx) => {
                    const isTarget = Boolean(selectedBattleOptions?.fieldSlots.includes(idx));
                    return <GameCard
                      key={idx}
                      card={card}
                      isFaceDown={card?.isFaceDown}
                      isTarget={isTarget}
                      testMode={testMode}
                      highlightColor={isTarget ? BATTLE_HIGHLIGHTS.LEGAL_DESTINATION : undefined}
                      gmMode={gmMode}
                      onClick={() => handleCardClick(`players.${role}.fieldZones`, idx, card, () => {
                        if (!isMyTurn) return;
                        if (card) setFieldActionIndex(idx);
                        else if (isTarget) setPlacementFieldIndex(idx);
                      })}
                    />
                  }) 
              } 
            </div>  

            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}> 
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Heart ({getHeartCount(myState, gameState.phase)})</div>
              <button
                type="button"
                style={{
                  fontSize: '10px',
                  border: '1px solid black',
                  padding: '5px',
                  textAlign: 'center',
                  backgroundColor: selectedCard ? BATTLE_HIGHLIGHTS.DISCARD_DESTINATION : 'white',
                  cursor: selectedCard && isMyTurn && gameState.phase === 'BATTLE' ? 'pointer' : 'default'
                }}
                disabled={!selectedCard || !isMyTurn || gameState.phase !== 'BATTLE'}
                onClick={() => {
                  sendAction('DISCARD_HAND_CARD', { cardIndex: selectedHandIdx });
                  setSelectedHandIdx(null);
                }}
              >
                Reliquary ({myState.reliquary.length}){selectedCard ? ' - Discard selected card' : ''}
              </button>
            </div> 
          </div>  

          <div style={{ textAlign: 'center', fontSize: '12px', marginTop: '5px' }}> 
            <strong>YOU</strong> | G: {myState.gold}{' '}
            <GMStatAdjust playerId={role} stat="gold" current={myState.gold} sendAction={sendAction} gmMode={gmMode || testMode} testMode={testMode} /> | XP: {myState.xp}{' '}
            <GMStatAdjust playerId={role} stat="xp" current={myState.xp} sendAction={sendAction} gmMode={gmMode || testMode} testMode={testMode} /> | HP: {renderHP(myState.stats)}{' '}
            <GMStatAdjust playerId={role} stat="vitality" current={myState.stats?.vitality} sendAction={sendAction} gmMode={gmMode || testMode} testMode={testMode} />
          </div> 
        </div>  

        {/* PLAYER HAND */} 
        {gameState.phase === 'BATTLE' && ( 
          <div style={{ borderTop: '1px solid black', padding: '10px', display: 'flex', justifyContent: 'center', overflowX: 'auto', minHeight: '150px' }}> 
            <div style={{ display: 'flex', gap: '10px' }}> 
              {myState.hand.map((card, idx) => {
                const cardOptions = gameState.battleCardOptions?.[idx];
                const cardCostColor = cardOptions?.canPayCost === false ? UI_COLORS.HP_LOW : undefined;
                return (
                <GameCard
                  key={card.instanceId || idx}
                  card={card}
                  isSelected={selectedHandIdx === idx}
                  gmMode={gmMode}
                  testMode={testMode}
                  costColor={cardCostColor}
                  onClick={() => handleCardClick(`players.${role}.hand`, idx, card, () => {
                    if (isMyTurn) setSelectedHandIdx(selectedHandIdx === idx ? null : idx);
                  })}
                />
                );
              })}
            </div>
            {selectedCard && (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '6px' }}>
                <strong>{selectedCard.name}</strong>
                {['ATTACK', 'SPELL', 'INSTANT'].includes(selectedCard.subType) && (
                  <button
                    disabled={!selectedBattleOptions?.canPlay}
                    style={{ backgroundColor: BATTLE_HIGHLIGHTS.DAMAGE_TARGET }}
                    onClick={() => {
                      sendAction('PLAY_CARD', { cardIndex: selectedHandIdx });
                      setSelectedHandIdx(null);
                    }}
                  >
                    {hasOpponentDamageTarget(selectedCard)
                      ? 'Play (target opponent)'
                      : 'Play'}
                  </button>
                )}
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
                <button onClick={() => setSelectedHandIdx(null)}>Cancel selection</button>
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

      <CombatLog combatLog={gameState.combatLog} phase={gameState.phase} isMyTurn={isMyTurn} sendAction={sendAction} />

    </div>
  );
}