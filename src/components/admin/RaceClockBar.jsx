import React from 'react';

const RACE_CLOCK_CATEGORIES = [
  { id: '21k', label: '21 KM Half Marathon' },
  { id: '10k', label: '10 KM Speed' },
  { id: '5k', label: '5 KM Community' },
  { id: '2k', label: '2 KM Family/Senior' }
];

export function RaceClockBar({
  isHindi,
  raceClocks,
  clockLoadStatus,
  clockError,
  startingClockCat,
  sseLiveConnected,
  canManageClock,
  onRetryLoad,
  onStartClock,
  onClearClock
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 14px', marginBottom: '12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <span style={{ fontWeight: 800, fontSize: '0.82rem', color: 'var(--police-navy-900)' }}>
          {isHindi ? 'रेस स्टार्ट टाइम (Gun Start):' : 'Race Start Time (Gun Start):'}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {clockError && (
            <span role="alert" style={{ color: '#b91c1c', fontSize: '0.76rem', fontWeight: 700 }}>
              {clockError}
            </span>
          )}
          {clockLoadStatus === 'error' && (
            <button
              type="button"
              onClick={onRetryLoad}
              style={{ background: '#b91c1c', color: '#ffffff', border: 'none', padding: '4px 10px', borderRadius: '5px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
            >
              {isHindi ? 'फिर कोशिश करें' : 'Retry'}
            </button>
          )}
          {canManageClock && onClearClock && clockLoadStatus === 'loaded' && Boolean(raceClocks?.all?.gunStartIso) && (
            <button
              type="button"
              onClick={() => onClearClock('all')}
              disabled={Boolean(startingClockCat)}
              style={{
                background: '#ffffff',
                color: '#b91c1c',
                border: '1px solid #fecaca',
                padding: '4px 9px',
                borderRadius: '5px',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: startingClockCat ? 'not-allowed' : 'pointer'
              }}
            >
              {isHindi ? 'सभी हटाएं' : 'Clear All'}
            </button>
          )}
          <span aria-live="polite" style={{ fontSize: '0.72rem', fontWeight: 700, padding: '3px 8px', borderRadius: '12px', background: sseLiveConnected ? '#dcfce7' : '#f1f5f9', color: sseLiveConnected ? '#15803d' : '#64748b', border: '1px solid #cbd5e1' }}>
            {sseLiveConnected ? '● LIVE SSE' : '○ SSE Offline'}
          </span>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '8px' }}>
        {RACE_CLOCK_CATEGORIES.map((catClock) => {
          const hasOwnClock = Object.prototype.hasOwnProperty.call(raceClocks, catClock.id);
          const entry = hasOwnClock ? raceClocks[catClock.id] : raceClocks.all;
          const isStarted = Boolean(entry?.gunStartIso);
          const isBusy = startingClockCat === catClock.id;
          return (
            <div
              key={catClock.id}
              style={{
                background: '#ffffff',
                border: `1px solid ${isStarted ? '#a7f3d0' : '#e2e8f0'}`,
                borderRadius: '6px',
                padding: '10px 12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0f172a' }}>{catClock.label}</span>
                {clockLoadStatus === 'loading' ? (
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748b' }}>
                    {isHindi ? 'लोड हो रहा है...' : 'Loading...'}
                  </span>
                ) : clockLoadStatus === 'error' ? (
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#b91c1c' }}>
                    {isHindi ? 'लोड नहीं हो सका' : 'Unavailable'}
                  </span>
                ) : isStarted ? (
                  <span style={{ fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', fontSize: '0.76rem', fontWeight: 700, color: '#047857' }}>
                    {new Date(entry.gunStartIso).toLocaleTimeString('en-IN', { hour12: false, timeZone: 'Asia/Kolkata' })} IST
                  </span>
                ) : (
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748b' }}>
                    {isHindi ? 'शुरू नहीं हुआ' : 'Not Started'}
                  </span>
                )}
              </div>
              {canManageClock && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <button
                    type="button"
                    onClick={() => onStartClock(catClock.id)}
                    disabled={Boolean(startingClockCat) || clockLoadStatus !== 'loaded'}
                    style={{
                      background: (Boolean(startingClockCat) || clockLoadStatus !== 'loaded') ? '#94a3b8' : (isStarted ? '#047857' : '#0a1c3d'),
                      color: '#ffffff',
                      border: 'none',
                      padding: '6px 10px',
                      lineHeight: 1.2,
                      borderRadius: '5px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: (Boolean(startingClockCat) || clockLoadStatus !== 'loaded') ? 'not-allowed' : 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {isBusy ? '...' : (isStarted ? (isHindi ? 'रीसेट' : 'Reset') : (isHindi ? 'शुरू करें' : 'Start'))}
                  </button>
                  {isStarted && onClearClock && (
                    <button
                      type="button"
                      onClick={() => onClearClock(catClock.id)}
                      disabled={Boolean(startingClockCat) || clockLoadStatus !== 'loaded'}
                      style={{
                        background: '#ffffff',
                        color: '#b91c1c',
                        border: '1px solid #fecaca',
                        padding: '5px 8px',
                        lineHeight: 1.2,
                        borderRadius: '5px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: (Boolean(startingClockCat) || clockLoadStatus !== 'loaded') ? 'not-allowed' : 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {isHindi ? 'हटाएं' : 'Clear'}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
