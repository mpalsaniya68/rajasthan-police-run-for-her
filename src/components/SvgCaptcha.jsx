import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiGetCaptcha } from '../services/api';

/**
 * Offline In-House SVG CAPTCHA Widget (CSP-Safe, Zero External Dependencies)
 */
export default function SvgCaptcha({
  value = '',
  onChange,
  onTokenChange,
  isHindi = false,
  refreshKey = 0,
}) {
  const [svgDataUri, setSvgDataUri] = useState('');
  const [loading, setLoading] = useState(false);

  const loadCaptcha = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetCaptcha();
      if (res?.success && res.svgDataUri && res.captchaToken) {
        setSvgDataUri(res.svgDataUri);
        onTokenChange?.(res.captchaToken);
        onChange?.('');
      }
    } finally {
      setLoading(false);
    }
  }, [onChange, onTokenChange]);

  useEffect(() => {
    loadCaptcha();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  return (
    <div style={{
      background: '#f8fafc',
      border: '1px solid #cbd5e1',
      borderRadius: '8px',
      padding: '10px 12px',
      marginBottom: '12px'
    }}>
      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
        {isHindi ? 'सुरक्षा कैप्चा (Security Verification):' : 'Security Verification (CAPTCHA):'}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{
          width: '160px',
          height: '48px',
          borderRadius: '6px',
          border: '1px solid #94a3b8',
          background: '#f1f5f9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          flexShrink: 0
        }}>
          {svgDataUri ? (
            <img
              src={svgDataUri}
              alt="Security Captcha"
              style={{ width: '160px', height: '48px', display: 'block', userSelect: 'none' }}
              draggable={false}
            />
          ) : (
            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
              {isHindi ? 'लोड हो रहा...' : 'Loading...'}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={loadCaptcha}
          disabled={loading}
          title={isHindi ? 'नया कैप्चा लोड करें' : 'Refresh Captcha'}
          style={{
            padding: '10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            color: '#0a1c3d',
            cursor: loading ? 'not-allowed' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}
        >
          <RefreshCw size={16} />
        </button>

        <input
          type="text"
          maxLength={5}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange?.(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5))}
          placeholder={isHindi ? 'कोड दर्ज करें' : 'Enter code'}
          style={{
            flex: 1,
            minWidth: '120px',
            padding: '10px 12px',
            borderRadius: '6px',
            border: '1.5px solid #0a1c3d',
            fontSize: '1rem',
            fontWeight: 800,
            fontFamily: 'monospace',
            letterSpacing: '3px',
            textTransform: 'uppercase',
            background: '#ffffff',
            color: '#0f172a'
          }}
        />
      </div>
    </div>
  );
}
