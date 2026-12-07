import React, { useEffect, useRef, useState } from 'react';

const SPEEDS = {
  slow: 1500,
  normal: 750,
  fast: 250
};

export function ReplayLoader({ socket, onLoaded, onError }) {
  const load_file = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const replay_file = JSON.parse(await file.text());
      socket.timeout(5000).emit(
        'load_replay',
        replay_file,
        (error, result) => {
          if (error || !result?.success) {
            onError(error?.message || result?.message || 'Could not load replay.');
            return;
          }
          onLoaded(result);
        }
      );
    } catch (error) {
      onError(error.message);
    }
  };

  return (
    <label style={{
      border: '1px solid black',
      padding: '8px',
      cursor: 'pointer',
      background: 'white'
    }}>
      Load Replay File
      <input
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={load_file}
      />
    </label>
  );
}

export default function ReplayControls({
  socket,
  position,
  event_count,
  onPositionChange,
  onError
}) {
  const [playback_mode, set_playback_mode] = useState('step');
  const [speed, set_speed] = useState('normal');
  const position_ref = useRef(position);

  useEffect(() => {
    position_ref.current = position;
  }, [position]);

  const seek = next_position => {
    socket.timeout(5000).emit(
      'seek_replay',
      next_position,
      (error, result) => {
        if (error || !result?.success) {
          set_playback_mode('step');
          onError(error?.message || result?.message || 'Replay step failed.');
          return;
        }
        onPositionChange(result.position, result.event_count);
      }
    );
  };

  useEffect(() => {
    if (playback_mode !== 'auto' || position >= event_count) return undefined;
    const timer = window.setTimeout(
      () => seek(position_ref.current + 1),
      SPEEDS[speed]
    );
    return () => window.clearTimeout(timer);
  }, [playback_mode, speed, position, event_count]);

  return (
    <div style={{
      position: 'fixed',
      left: '50%',
      bottom: '12px',
      transform: 'translateX(-50%)',
      zIndex: 6000,
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      padding: '10px',
      border: '2px solid black',
      background: 'white'
    }}>
      <strong>REPLAY {position}/{event_count}</strong>
      <button
        type="button"
        disabled={position === 0}
        onClick={() => {
          set_playback_mode('step');
          seek(position - 1);
        }}
      >
        Previous
      </button>
      <button
        type="button"
        disabled={position >= event_count}
        onClick={() => {
          set_playback_mode('step');
          seek(position + 1);
        }}
      >
        Next
      </button>
      <select
        aria-label="Replay playback speed"
        value={speed}
        onChange={event => set_speed(event.target.value)}
      >
        <option value="slow">Slow</option>
        <option value="normal">Normal</option>
        <option value="fast">Fast</option>
      </select>
      <button
        type="button"
        disabled={position >= event_count}
        onClick={() => set_playback_mode(current => (
          current === 'auto' ? 'step' : 'auto'
        ))}
      >
        {playback_mode === 'auto' ? 'Pause' : 'Auto'}
      </button>
    </div>
  );
}
