import React from 'react';

export default function SecretMonsterSelection({ options, on_select, is_ready, title = 'SELECT YOUR MONSTER', on_cancel }) {
  if (is_ready) {
    return <div style={{ position: 'fixed', inset: 0, background: 'rgba(255,255,255,0.95)', zIndex: 7000, display: 'grid', placeItems: 'center' }}><h2>Waiting for opponent...</h2></div>;
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(255,255,255,0.95)', zIndex: 7000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <h2>{title}</h2>
      <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', justifyContent: 'center', overflowY: 'auto', maxHeight: '70vh' }}>
        {options.map(monster => (
          <button key={monster.id} type="button" onClick={() => on_select(monster)} style={{ border: '2px solid black', cursor: 'pointer', background: 'white', width: '160px', height: '230px', overflow: 'hidden' }}>
            {monster.image
              ? <img src={monster.image} alt={monster.name} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <strong>{monster.name}</strong>}
          </button>
        ))}
      </div>
      {on_cancel && <button type="button" onClick={on_cancel}>Cancel</button>}
    </div>
  );
}
