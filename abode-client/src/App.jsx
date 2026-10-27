import React, { useState, useEffect } from 'react';
import { io } from 'socket.io-client';

const SOCKET_SERVER_URL = 'https://master-abode.onrender.com/'; 

// ==========================================
// UI COLOR CONSTANTS (Kept frontend-side to avoid Vite import crashes)
// ==========================================
const UI_COLORS = {
  LOG_BG_P1: '#e0f7fa',
  LOG_BG_P2: '#fce4ec',
  LOG_BG_SYS: '#fdfdfd',
  HP_HIGH: '#16a34a', 
  HP_LOW: '#dc2626',  
  TEXT_DEFAULT: 'black',
  FIRE: '#ef4444', WATER: '#3b82f6', FOREST: '#22c55e', MOUNTAIN: '#78716c',
  STAR: '#f59e0b', MOON: '#8b5cf6', SUN: '#eab308', METAL: '#64748b'
};

// ==========================================
// 1. REUSABLE ATOMIC COMPONENTS
// ==========================================

const AlignmentText = ({ type }) => {
  const color = UI_COLORS[type] || UI_COLORS.TEXT_DEFAULT;
  return <span style={{ color: color, fontWeight: 'bold' }}>{type}</span>;
};

const GameCard = ({ card, isFaceDown, onClick, isSelected, isTarget, gmMode }) => {
  const baseStyle = {
    width: '90px', height: '130px', 
    border: isSelected ? '3px solid black' : isTarget ? '2px dashed black' : (gmMode ? '1px solid red' : '1px solid black'),
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', 
    textAlign: 'center', padding: '5px', boxSizing: 'border-box', cursor: onClick ? 'pointer' : 'default', 
    backgroundColor: isSelected ? '#e0e0e0' : isTarget ? '#f9f9f9' : 'white',
    flexShrink: 0, overflow: 'hidden', position: 'relative'
  };

  if (isFaceDown && !gmMode) {
    return <div onClick={onClick} style={{...baseStyle, backgroundColor: '#222', color: 'white'}}>FACE DOWN</div>;
  }

  return (
    <div onClick={onClick} style={baseStyle}>
      {isFaceDown && gmMode && <div style={{position:'absolute', top:0, fontSize:'8px', color:'red'}}>*HIDDEN*</div>}
      <strong style={{ zIndex: 1 }}>{card ? card.name : 'Empty'}</strong>
      {card?.type && <div style={{ fontSize: '10px', marginTop: '5px' }}>{card.type}</div>}
    </div>
  );
};

const MonsterCard = ({ monster, onSelect }) => (
  <div onClick={onSelect} style={{ border: '2px solid black', padding: '15px', cursor: 'pointer', backgroundColor: 'white', width: '160px', textAlign: 'center' }}>
    <h3 style={{ margin: '0 0 10px 0' }}>{monster.name}</h3>
    <div style={{ fontSize: '12px', marginBottom: '10px' }}><AlignmentText type={monster.alignment} /></div>
    <div style={{ fontSize: '12px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', textAlign: 'left' }}>
      <span>HP: {monster.baseStats.vitality}</span>
      <span>MP: {monster.baseStats.mana}</span>
      <span>POW: {monster.baseStats.power}</span>
      <span>RES: {monster.baseStats.resolve}</span>
      <span>SPD: {monster.baseStats.speed}</span>
      <span>FAI: {monster.baseStats.faith}</span>
    </div>
  </div>
);

const GMStatAdjust = ({ playerId, stat, current, sendAction, gmMode }) => {
  if (!gmMode) return null;
  return (
    <span style={{ display: 'inline-flex', gap: '2px', marginLeft: '5px' }}>
      <button style={{padding: '0 4px', fontSize:'10px', cursor:'pointer', backgroundColor:'#fee'}} onClick={(e) => { e.stopPropagation(); sendAction('GM_ACTION', { overrideType: 'SET_STAT', targetPlayerId: playerId, stat, value: current - 1 }); }}>-</button>
      <button style={{padding: '0 4px', fontSize:'10px', cursor:'pointer', backgroundColor:'#efe'}} onClick={(e) => { e.stopPropagation(); sendAction('GM_ACTION', { overrideType: 'SET_STAT', targetPlayerId: playerId, stat, value: current + 1 }); }}>+</button>
    </span>
  );
};

const StatDisplay = ({ label, current, base, playerId, statId, sendAction, gmMode }) => {
  let color = UI_COLORS.TEXT_DEFAULT;
  if (current > base) color = UI_COLORS.HP_HIGH; 
  if (current < base) color = UI_COLORS.HP_LOW; 
  return (
    <div style={{ color, fontWeight: color !== UI_COLORS.TEXT_DEFAULT ? 'bold' : 'normal', display: 'flex', justifyContent: 'space-between' }}>
      <span>{label}: {current}</span>
      <GMStatAdjust playerId={playerId} stat={statId} current={current} sendAction={sendAction} gmMode={gmMode} />
    </div>
  );
};

const renderHP = (stats) => {
  if (!stats) return "0/0";
  const { vitality, maxVitality } = stats;
  const color = vitality > maxVitality ? UI_COLORS.HP_HIGH : (vitality < maxVitality ? UI_COLORS.HP_LOW : UI_COLORS.TEXT_DEFAULT);
  return <><span style={{color, fontWeight:'bold'}}>{vitality}</span>/{maxVitality}</>;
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

const DeckBuildingOverlay = ({ draftPool, isReady, onSubmit }) => {
  const [selectedCards, setSelectedCards] = useState([]);

  if (isReady) return (
    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'rgba(255,255,255,0.9)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <h2>Waiting for opponent to construct Heart...</h2>
    </div>
  );

  const toggleCard = (idx) => {
    setSelectedCards(prev => prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx]);
  };

  const submit = () => {
    if (selectedCards.length < 8) return alert(`You must select at least 8 cards for your Monster Heart.`);
    const heart = draftPool.filter((_, i) => selectedCards.includes(i));
    const sideboard = draftPool.filter((_, i) => !selectedCards.includes(i));
    onSubmit(heart, sideboard);
  };

  return (
    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'rgba(255,255,255,0.95)', zIndex: 2000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <h2 style={{ marginBottom: '10px' }}>CONSTRUCT YOUR MONSTER HEART</h2>
      <div style={{ marginBottom: '20px' }}>Select at least 8 cards. Selected: <strong>{selectedCards.length}</strong></div>
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center', overflowY: 'auto', maxHeight: '60vh', width: '90%' }}>
        {draftPool.map((card, idx) => (
          <GameCard key={idx} card={card} isSelected={selectedCards.includes(idx)} onClick={() => toggleCard(idx)} />
        ))}
      </div>
      <button onClick={submit} style={{ marginTop: '20px', padding: '10px 30px', border: '2px solid black', backgroundColor: 'black', color: 'white', fontWeight: 'bold', cursor: 'pointer', fontSize: '16px' }}>
        LOCK IN HEART
      </button>
    </div>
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
      {phase === 'BATTLE' && (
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
  const [role, setRole] = useState(null);
  const [gameState, setGameState] = useState(null);
  
  const [selectedHandIdx, setSelectedHandIdx] = useState(null);
  const [gmMode, setGmMode] = useState(false);
  const [gmSelectedCard, setGmSelectedCard] = useState(null);

  const [selectedStat, setSelectedStat] = useState('power');
  const [selectedAlign, setSelectedAlign] = useState('FIRE');
  const [showDiscard, setShowDiscard] = useState(false);
  const [showTransmute, setShowTransmute] = useState(false);

  useEffect(() => {
    const newSocket = io(SOCKET_SERVER_URL);
    setSocket(newSocket);
    newSocket.on('game_state_update', (newState) => {
      setGameState(newState);
      setGmSelectedCard(null);
    });
    return () => newSocket.close();
  }, []);

  const joinRoom = (selectedRole) => {
    if (!roomCode) return alert("Enter a room code");
    setRole(selectedRole);
    socket.emit('join_room', { roomCode, role: selectedRole });
  };

  const sendAction = (action, payload = {}) => {
    socket.emit('player_action', { roomCode, role, action, payload });
  };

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
  const myState = gameState.players[role];
  const oppRole = role === 'p1' ? 'p2' : 'p1';
  const oppState = gameState.players[oppRole];

  return (
    <div style={{ display: 'flex', height: '100vh', width: '100vw', fontFamily: 'monospace', backgroundColor: 'white', color: 'black', margin: 0, padding: 0 }}>
      
      <div 
        style={{ position: 'fixed', bottom: '10px', left: '10px', zIndex: 1000, opacity: gmMode ? 1 : 0.2, cursor: 'pointer', transition: 'opacity 0.2s' }}
        onClick={() => { setGmMode(!gmMode); setGmSelectedCard(null); }}
      >
        {gmMode ? <span style={{ background: 'red', color: 'white', padding: '5px 10px', border: '2px solid darkred', fontWeight: 'bold' }}>GM MODE ACTIVE (CLICK TO CLOSE)</span> : '⚙️'}
      </div>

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
            options={gameState.allMonsters} 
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

        {gameState.phase === 'DECK_BUILDING' && (
          <DeckBuildingOverlay 
            draftPool={myState.draftPool}
            isReady={myState.ready}
            onSubmit={(heart, sideboard) => sendAction('SUBMIT_DECK', { heart, sideboard })}
          />
        )}

        {/* TOP BAR */}
        <div style={{ padding: '10px', borderBottom: '1px solid black', display: 'flex', justifyContent: 'space-between', backgroundColor: gmMode ? '#fff0f0' : 'white' }}>
          <div>
            <span>Phase: {gameState.phase} | Season: {gameState.currentSeason || '-'} | Round: {gameState.currentRound || '-'} | Turn: {gameState.turnNumber || '-'}</span>
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <span style={{ fontWeight: 'bold' }}>{isMyTurn ? 'YOUR TURN' : "OPPONENT'S TURN"}</span>
          </div>
        </div>

        {/* OPPONENT AREA */}
        <div style={{ padding: '10px', borderBottom: '1px solid black', backgroundColor: '#fafafa', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ textAlign: 'center', fontSize: '12px', marginBottom: '5px' }}>
            <strong>OPPONENT</strong> 
            | G: {oppState.gold} <GMStatAdjust playerId={oppRole} stat="gold" current={oppState.gold} sendAction={sendAction} gmMode={gmMode} />
            | XP: {oppState.xp} <GMStatAdjust playerId={oppRole} stat="xp" current={oppState.xp} sendAction={sendAction} gmMode={gmMode} />
            | HP: {renderHP(oppState.stats)} <GMStatAdjust playerId={oppRole} stat="vitality" current={oppState.stats?.vitality} sendAction={sendAction} gmMode={gmMode} />
          </div>
          
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}>
            {oppState.monster ? (
              <div style={{ width: '130px', border: '1px solid black', padding: '5px', fontSize: '10px', backgroundColor: 'white' }}>
                <strong>{oppState.monster.name}</strong> (<AlignmentText type={oppState.monster.alignment} />)
                <StatDisplay label="POW" current={oppState.stats.power} base={oppState.monster.baseStats.power} playerId={oppRole} statId="power" sendAction={sendAction} gmMode={gmMode} />
                <StatDisplay label="RES" current={oppState.stats.resolve} base={oppState.monster.baseStats.resolve} playerId={oppRole} statId="resolve" sendAction={sendAction} gmMode={gmMode} />
                <StatDisplay label="SPD" current={oppState.stats.speed} base={oppState.monster.baseStats.speed} playerId={oppRole} statId="speed" sendAction={sendAction} gmMode={gmMode} />
                <StatDisplay label="MANA" current={oppState.stats.mana} base={oppState.monster.baseStats.mana} playerId={oppRole} statId="mana" sendAction={sendAction} gmMode={gmMode} />
                <StatDisplay label="FAI" current={oppState.stats.faith} base={oppState.monster.baseStats.faith} playerId={oppRole} statId="faith" sendAction={sendAction} gmMode={gmMode} />
              </div>
            ) : (
              <div style={{ width: '130px', border: '1px dashed #ccc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: '#999' }}>Selecting...</div>
            )}
            
            <div style={{ display: 'flex', gap: '5px', overflowX: 'auto', flex: 1, paddingBottom: '5px' }}>
              {gameState.phase === 'RAISING' 
                ? oppState.draftPool.map((card, idx) => (
                    <GameCard key={idx} card={card} isFaceDown={!card.isPublic} gmMode={gmMode} onClick={() => handleCardClick(`players.${oppRole}.draftPool`, idx, card, null)} />
                  ))
                : oppState.fieldZones.map((card, idx) => (
                    <GameCard key={idx} card={card} gmMode={gmMode} onClick={() => handleCardClick(`players.${oppRole}.fieldZones`, idx, card, null)} /> 
                  )) 
              } 
            </div> 
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}> 
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Hand ({oppState.hand.length})</div> 
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Reliquary ({oppState.reliquary.length})</div> 
            </div> 
          </div> 
        </div>  

        {/* CENTER AREA */} 
        <div style={{ padding: '10px', display: 'flex', flexDirection: 'column', justifyContent: 'center', borderBottom: '1px solid black' }}> 
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}> 
            {gameState.phase === 'RAISING' ? ( 
              (gameState.river || []).map((card, idx) => ( 
                <GameCard key={idx} card={card} gmMode={gmMode} onClick={() => handleCardClick('river', idx, card, () => isMyTurn && sendAction('DRAFT_RIVER', { index: idx }))} /> 
              )) 
            ) : ( 
              (gameState.centerAbodes || []).map((abode, idx) => ( 
                <GameCard key={idx} card={abode.geomancyOnTop || { name: abode.baseElement }} gmMode={gmMode} onClick={() => handleCardClick('centerAbodes', idx, abode.geomancyOnTop, null)} /> 
              )) 
            )} 
          </div> 
        </div>  

        {/* PLAYER AREA */} 
        <div style={{ padding: '10px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}> 
          {gameState.phase === 'RAISING' && ( 
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginBottom: '10px', flexWrap: 'wrap', alignItems: 'center' }}> 
              <button style={{ border: '1px solid black', padding: '5px', cursor: isMyTurn ? 'pointer' : 'not-allowed' }} disabled={!isMyTurn} onClick={() => sendAction('WORK')}>WORK</button> 
              <button style={{ border: '1px solid black', padding: '5px', cursor: isMyTurn ? 'pointer' : 'not-allowed' }} disabled={!isMyTurn} onClick={() => sendAction('REST')}>REST</button> 
              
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

              <button style={{ border: '1px solid black', padding: '5px', cursor: (isMyTurn && myState.xp >= 20) ? 'pointer' : 'not-allowed' }} disabled={!isMyTurn || myState.xp < 20} onClick={() => setShowDiscard(true)}>DRAFT CARD (20 XP)</button>
              <button style={{ border: '1px solid black', padding: '5px', cursor: (isMyTurn && myState.xp >= 30) ? 'pointer' : 'not-allowed' }} disabled={!isMyTurn || myState.xp < 30} onClick={() => setShowTransmute(true)}>NEW MONSTER (30 XP)</button> 
            </div> 
          )}  

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', margin: '10px 0', flexWrap: 'nowrap', overflowX: 'auto' }}> 
            {myState.monster ? ( 
              <div style={{ width: '130px', border: '1px solid black', padding: '5px', fontSize: '10px', backgroundColor: 'white' }}> 
                <strong>{myState.monster.name}</strong> (<AlignmentText type={myState.monster.alignment} />) 
                <StatDisplay label="POW" current={myState.stats.power} base={myState.monster.baseStats.power} playerId={role} statId="power" sendAction={sendAction} gmMode={gmMode} /> 
                <StatDisplay label="RES" current={myState.stats.resolve} base={myState.monster.baseStats.resolve} playerId={role} statId="resolve" sendAction={sendAction} gmMode={gmMode} /> 
                <StatDisplay label="SPD" current={myState.stats.speed} base={myState.monster.baseStats.speed} playerId={role} statId="speed" sendAction={sendAction} gmMode={gmMode} /> 
                <StatDisplay label="MANA" current={myState.stats.mana} base={myState.monster.baseStats.mana} playerId={role} statId="mana" sendAction={sendAction} gmMode={gmMode} /> 
                <StatDisplay label="FAI" current={myState.stats.faith} base={myState.monster.baseStats.faith} playerId={role} statId="faith" sendAction={sendAction} gmMode={gmMode} /> 
              </div> 
            ) : (
              <div style={{ width: '130px', border: '1px dashed #ccc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: '#999' }}>Selecting...</div>
            )}  

            <div style={{ display: 'flex', gap: '5px', overflowX: 'auto', flex: 1, paddingBottom: '5px' }}> 
              {gameState.phase === 'RAISING' 
                ? myState.draftPool.map((card, idx) => ( 
                    <GameCard key={idx} card={card} gmMode={gmMode} onClick={() => handleCardClick(`players.${role}.draftPool`, idx, card, null)} />
                  ))
                : myState.fieldZones.map((card, idx) => {
                    const isTarget = selectedHandIdx !== null && !card;
                    return <GameCard key={idx} card={card} isTarget={isTarget} gmMode={gmMode} onClick={() => handleCardClick(`players.${role}.fieldZones`, idx, card, () => isTarget && sendAction('PLAY_CARD', { cardIndex: selectedHandIdx, zoneIndex: idx }))} /> 
                  }) 
              } 
            </div>  

            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}> 
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Heart ({myState.monsterHeart.length})</div> 
              <div style={{ fontSize: '10px', border: '1px solid black', padding: '5px', textAlign: 'center' }}>Reliquary ({myState.reliquary.length})</div> 
            </div> 
          </div>  

          <div style={{ textAlign: 'center', fontSize: '12px', marginTop: '5px' }}> 
            <strong>YOU</strong> | G: {myState.gold} <GMStatAdjust playerId={role} stat="gold" current={myState.gold} sendAction={sendAction} gmMode={gmMode} /> | XP: {myState.xp} <GMStatAdjust playerId={role} stat="xp" current={myState.xp} sendAction={sendAction} gmMode={gmMode} /> | HP: {renderHP(myState.stats)} <GMStatAdjust playerId={role} stat="vitality" current={myState.stats?.vitality} sendAction={sendAction} gmMode={gmMode} /> 
          </div> 
        </div>  

        {/* PLAYER HAND */} 
        {gameState.phase === 'BATTLE' && ( 
          <div style={{ borderTop: '1px solid black', padding: '10px', display: 'flex', justifyContent: 'center', overflowX: 'auto', minHeight: '150px' }}> 
            <div style={{ display: 'flex', gap: '10px' }}> 
              {myState.hand.map((card, idx) => ( 
                <GameCard key={idx} card={card} isSelected={selectedHandIdx === idx} gmMode={gmMode} onClick={() => handleCardClick(`players.${role}.hand`, idx, card, () => {
                   if (isMyTurn) {
                      (card.type === 'SPELL' || card.type === 'INSTANT') ? sendAction('PLAY_CARD', { cardIndex: idx }) : setSelectedHandIdx(selectedHandIdx === idx ? null : idx);
                   }
                 })} 
               />
              ))}
            </div>
          </div>
        )}

        {/* GM FLOATING MOVER PANEL */}
        {gmMode && gmSelectedCard && (
          <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', backgroundColor: '#fff', border: '3px solid red', padding: '15px', zIndex: 100, boxShadow: '0 0 20px rgba(0,0,0,0.5)' }}>
            <h4 style={{ margin: '0 0 10px 0', color: 'red' }}>[GM] Move: {gmSelectedCard.name}</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
              <button onClick={() => moveGmCard('river')}>To River</button>
              <button onClick={() => moveGmCard('market')}>To Market</button>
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