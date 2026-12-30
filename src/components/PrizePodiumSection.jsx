import React from 'react';
import { Trophy, Medal, Award, Shirt, UtensilsCrossed, ArrowRight } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

function DivisionPills({ isHindi }) {
  const pills = [
    { label: isHindi ? 'पुरुष' : 'Men', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
    { label: isHindi ? 'महिला' : 'Women', bg: '#fff1f2', color: '#be123c', border: '#fecdd3' },
    { label: isHindi ? 'से.नि. पुलिस' : 'Retd. Police', bg: '#fefce8', color: '#a16207', border: '#fde68a' }
  ];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569', whiteSpace: 'nowrap' }}>
        {isHindi ? 'प्रति वर्ग:' : 'Per category:'}
      </span>
      {pills.map((p) => (
        <span
          key={p.label}
          style={{
            fontSize: '0.75rem',
            fontWeight: 800,
            padding: '2px 8px',
            borderRadius: '999px',
            background: p.bg,
            color: p.color,
            border: `1px solid ${p.border}`,
            lineHeight: 1.35,
            whiteSpace: 'nowrap'
          }}
        >
          {p.label}
        </span>
      ))}
    </div>
  );
}

export function PrizePodiumSection({ onOpenRegister }) {
  const { t, isHindi } = useLanguage();

  return (
    <section 
      id="prizes-showcase" 
      style={{ 
        position: 'relative', 
        background: '#ffffff', 
        padding: '64px 0',
        borderBottom: '1px solid var(--border-subtle)'
      }}
    >
      <div className="container">
        {/* Section Header */}
        <div className="section-header" style={{ marginBottom: '36px', textAlign: 'center' }}>
          <h2 style={{ fontSize: 'clamp(1.5rem, 3vw, 2.1rem)', color: 'var(--police-navy-950)', margin: '0 0 8px 0', fontWeight: 800 }}>
            {t('prizesHeading')}
          </h2>
        </div>

        {/* 3-Column Prize Cards Grid */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: '24px',
          marginBottom: '20px'
        }}>
          
          {/* CARD 1: 21 KM Half Marathon */}
          <div style={{
            background: '#ffffff',
            borderRadius: '12px',
            border: '1px solid var(--border-medium)',
            borderTop: '4px solid #d4af37',
            boxShadow: 'var(--shadow-sm)',
            padding: '24px 20px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            position: 'relative'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '18px' }}>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--police-navy-950)', margin: 0 }}>
                  {isHindi ? '21 KM हाफ मैराथन' : '21 KM Half Marathon'}
                </h3>
                <DivisionPills isHindi={isHindi} />
              </div>

              {/* Podium Breakdown */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    <Trophy size={18} color="#d4af37" strokeWidth={2.2} />
                    <span>{isHindi ? 'प्रथम पुरस्कार' : '1st Prize'}</span>
                  </div>
                  <span style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--police-navy-950)', fontVariantNumeric: 'tabular-nums' }}>
                    ₹51,000
                  </span>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    <Medal size={18} color="#64748b" strokeWidth={2.2} />
                    <span>{isHindi ? 'द्वितीय पुरस्कार' : '2nd Prize'}</span>
                  </div>
                  <span style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--police-navy-950)', fontVariantNumeric: 'tabular-nums' }}>
                    ₹31,000
                  </span>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    <Award size={18} color="#b45309" strokeWidth={2.2} />
                    <span>{isHindi ? 'तृतीय पुरस्कार' : '3rd Prize'}</span>
                  </div>
                  <span style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--police-navy-950)', fontVariantNumeric: 'tabular-nums' }}>
                    ₹21,000
                  </span>
                </div>
              </div>
              <p style={{ margin: '12px 0 0 0', fontSize: '0.82rem', color: '#475569', fontWeight: 600 }}>
                {isHindi ? 'शामिल: ड्राई-फिट टी-शर्ट, RFID बिब, फिनिशर मेडल और रिफ्रेशमेंट' : 'Includes: Dry-Fit T-shirt, RFID bib, finisher medal & refreshments'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenRegister && onOpenRegister('21k')}
              className="btn-navy"
              style={{ width: '100%', marginTop: '16px', justifyContent: 'center' }}
            >
              <span>{isHindi ? '21 KM के लिए रजिस्टर करें' : 'Register for 21 KM'}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>

          {/* CARD 2: 10 KM Speed Run */}
          <div style={{
            background: '#ffffff',
            borderRadius: '12px',
            border: '1px solid var(--border-medium)',
            borderTop: '4px solid #64748b',
            boxShadow: 'var(--shadow-sm)',
            padding: '24px 20px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            position: 'relative'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '18px' }}>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--police-navy-950)', margin: 0 }}>
                  {isHindi ? '10 KM स्पीड रन' : '10 KM Speed Run'}
                </h3>
                <DivisionPills isHindi={isHindi} />
              </div>

              {/* Podium Breakdown */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    <Trophy size={18} color="#d4af37" strokeWidth={2.2} />
                    <span>{isHindi ? 'प्रथम पुरस्कार' : '1st Prize'}</span>
                  </div>
                  <span style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--police-navy-950)', fontVariantNumeric: 'tabular-nums' }}>
                    ₹21,000
                  </span>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    <Medal size={18} color="#64748b" strokeWidth={2.2} />
                    <span>{isHindi ? 'द्वितीय पुरस्कार' : '2nd Prize'}</span>
                  </div>
                  <span style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--police-navy-950)', fontVariantNumeric: 'tabular-nums' }}>
                    ₹11,000
                  </span>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    <Award size={18} color="#b45309" strokeWidth={2.2} />
                    <span>{isHindi ? 'तृतीय पुरस्कार' : '3rd Prize'}</span>
                  </div>
                  <span style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--police-navy-950)', fontVariantNumeric: 'tabular-nums' }}>
                    ₹5,100
                  </span>
                </div>
              </div>
              <p style={{ margin: '12px 0 0 0', fontSize: '0.82rem', color: '#475569', fontWeight: 600 }}>
                {isHindi ? 'शामिल: ड्राई-फिट टी-शर्ट, RFID बिब, फिनिशर मेडल और रिफ्रेशमेंट' : 'Includes: Dry-Fit T-shirt, RFID bib, finisher medal & refreshments'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenRegister && onOpenRegister('10k')}
              className="btn-navy"
              style={{ width: '100%', marginTop: '16px', justifyContent: 'center' }}
            >
              <span>{isHindi ? '10 KM के लिए रजिस्टर करें' : 'Register for 10 KM'}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>

          {/* CARD 3: 5K & 2K Fun Run */}
          <div style={{
            background: '#ffffff',
            borderRadius: '12px',
            border: '1px solid var(--border-medium)',
            borderTop: '4px solid #b45309',
            boxShadow: 'var(--shadow-sm)',
            padding: '24px 20px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            position: 'relative'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--police-navy-950)', margin: 0 }}>
                  {isHindi ? '5 KM व 2 KM फन रन' : '5K & 2K Fun Run'}
                </h3>
              </div>

              {/* Perks Highlights Box */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)',
                  gap: '12px'
                }}>
                  <Medal size={18} color="#d4af37" strokeWidth={2.2} />
                  <div style={{ fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    {isHindi ? 'फिनिशर मेडल' : 'Finisher Medal'}
                  </div>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)',
                  gap: '12px'
                }}>
                  <Shirt size={18} color="var(--police-navy-800)" strokeWidth={2.2} />
                  <div style={{ fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    {isHindi ? 'ड्राई-फिट रनिंग टी-शर्ट' : 'Dry-Fit Running T-Shirt'}
                  </div>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-subtle)',
                  gap: '12px'
                }}>
                  <UtensilsCrossed size={18} color="var(--police-navy-800)" strokeWidth={2.2} />
                  <div style={{ fontWeight: 700, color: 'var(--police-navy-900)', fontSize: '0.92rem' }}>
                    {isHindi ? 'पोस्ट-रन अल्पाहार व हाइड्रेशन' : 'Post-Run Refreshments & Hydration'}
                  </div>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenRegister && onOpenRegister('5k')}
              className="btn-primary"
              style={{ width: '100%', marginTop: '16px', justifyContent: 'center' }}
            >
              <span>{isHindi ? '5 KM / 2 KM के लिए रजिस्टर करें' : 'Register for 5K / 2K'}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>

        </div>
      </div>
    </section>
  );
}
