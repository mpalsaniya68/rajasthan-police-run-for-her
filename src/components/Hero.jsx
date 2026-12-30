import React, { useState, useEffect } from 'react';
import { Timer, ArrowRight, Search, Calendar, MapPin } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const HERO_SLIDES = [
  {
    src: '/images/marathon_hero_jaipur.jpg',
    alt: 'Rajasthan Police Marathon - Hawa Mahal & Amber Fort Sunrise',
    position: 'center center'
  },
  {
    src: '/images/marathon_hero_slide2.jpg',
    alt: 'Rajasthan Police Marathon - Albert Hall Museum Police & Citizens Run',
    position: 'center 35%'
  },
  {
    src: '/images/marathon_hero_slide3.jpg',
    alt: 'Rajasthan Police Marathon - Women Empowerment Finish Celebration',
    position: 'center 30%'
  },
  {
    src: '/images/marathon_hero_slide4.jpg',
    alt: 'Rajasthan Police Marathon - Udaipur City Palace & Lake Pichola Heritage Run',
    position: 'center 35%'
  },
  {
    src: '/images/marathon_hero_slide5.jpg',
    alt: 'Rajasthan Police Marathon - Jaisalmer Sonar Quila & Chittorgarh Vijay Stambh Unity Run',
    position: 'center 30%'
  }
];

export function Hero({ onOpenRegister, onOpenFindPass }) {
  const { t, isHindi } = useLanguage();
  // Live Countdown logic strictly targeted to 24 January 2027, 06:00:00 AM IST
  const TARGET_TIMESTAMP = Date.parse('2027-01-24T06:00:00+05:30');

  const calculateTimeLeft = () => {
    const diff = TARGET_TIMESTAMP - Date.now();
    if (diff <= 0) {
      return { days: 0, hours: 0, minutes: 0, seconds: 0, isPassed: true };
    }
    return {
      days: Math.floor(diff / (1000 * 60 * 60 * 24)),
      hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
      minutes: Math.floor((diff / (1000 * 60)) % 60),
      seconds: Math.floor((diff / 1000) % 60),
      isPassed: false
    };
  };

  const [timeLeft, setTimeLeft] = useState(calculateTimeLeft);
  const [activeSlide, setActiveSlide] = useState(0);
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    setTimeLeft(calculateTimeLeft());
    const timer = setInterval(() => {
      setTimeLeft(calculateTimeLeft());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const slideCount = HERO_SLIDES.length;

  // Auto-advance 5-slide background carousel unless reduced-motion is preferred
  useEffect(() => {
    if (prefersReducedMotion) return undefined;
    const slideTimer = setTimeout(() => {
      setActiveSlide((prev) => (prev + 1) % slideCount);
    }, 4500);
    return () => clearTimeout(slideTimer);
  }, [activeSlide, slideCount, prefersReducedMotion]);

  const countdownItems = [
    { key: 'days', label: t('days'), val: String(timeLeft.days).padStart(2, '0') },
    { key: 'hours', label: t('hours'), val: String(timeLeft.hours).padStart(2, '0') },
    { key: 'mins', label: t('mins'), val: String(timeLeft.minutes).padStart(2, '0') },
    { key: 'secs', label: t('secs'), val: String(timeLeft.seconds).padStart(2, '0') }
  ];

  return (
    <section id="hero" className="hero-section">
      {/* 0. 3-Slide Cinematic Crossfade + Ken Burns Background Layers */}
      <div className="hero-slides-stage" aria-hidden="true">
        {HERO_SLIDES.map((slide, index) => {
          const isActive = index === activeSlide;
          return (
            <div
              key={slide.src}
              className={`hero-slide-layer ${isActive ? 'is-active' : ''}`}
              style={{
                backgroundImage: `url('${slide.src}')`,
                backgroundPosition: slide.position
              }}
            />
          );
        })}
      </div>

      {/* 1. Soft Center Radial Scrim (Keeps forts & runners vivid while making center text razor-sharp) */}
      <div className="hero-radial-scrim" aria-hidden="true" />

      {/* 2. Hero Content Wrapper */}
      <div style={{ position: 'relative', zIndex: 2 }}>
        <div className="container">
          <div style={{ textAlign: 'center', maxWidth: '880px', margin: '0 auto' }}>
            {/* Official Event Insignia Emblem */}
            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '8px 20px', background: '#ffffff', borderRadius: '14px', border: '1px solid rgba(255, 255, 255, 0.8)', boxShadow: '0 6px 24px rgba(5, 17, 38, 0.32)', marginBottom: '16px' }}>
              <img
                src="/images/run_for_her_official_logo.jpg"
                alt="Rajasthan Police Marathon - Run For Her Official Logo"
                style={{
                  height: 'clamp(68px, 11vw, 100px)',
                  width: 'auto',
                  objectFit: 'contain',
                  display: 'block'
                }}
              />
            </div>

            {/* Top Event Super-Title */}
            <div style={{
              fontFamily: 'var(--font-heading)',
              fontSize: 'clamp(0.78rem, 1.6vw, 1rem)',
              fontWeight: 800,
              color: '#fde68a',
              letterSpacing: '0.18em',
              textTransform: 'uppercase',
              marginBottom: '8px',
              textShadow: '0 2px 12px rgba(5, 17, 38, 0.85)'
            }}>
              {t('superTitle')}
            </div>

            {/* Brand Hero Title (Locked against auto-translation) */}
            <h1
              translate="no"
              className="notranslate"
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: 'clamp(2.6rem, 6.8vw, 5rem)',
                fontWeight: 900,
                lineHeight: 1.04,
                letterSpacing: '0.03em',
                color: '#ffffff',
                textTransform: 'uppercase',
                margin: '0 0 16px 0',
                textShadow: '0 6px 28px rgba(5, 17, 38, 0.72), 0 2px 6px rgba(0, 0, 0, 0.45)'
              }}
            >
              RUN FOR HER
            </h1>

            {/* Solid Crimson Slogan Banner */}
            <div style={{ width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', marginBottom: '16px' }}>
              <div className="hero-slogan-wrap" style={{
                background: '#a10f2d',
                border: '1px solid rgba(255, 255, 255, 0.35)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: '10px 24px',
                borderRadius: '6px',
                boxShadow: '0 4px 14px rgba(5, 17, 38, 0.35)',
                maxWidth: '94%',
                margin: '0 auto'
              }}>
                <span style={{
                  fontSize: 'clamp(0.88rem, 2vw, 1.14rem)',
                  fontWeight: 800,
                  color: '#ffffff',
                  letterSpacing: '0.02em',
                  lineHeight: 1.2,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center'
                }}>
                  {t('slogan')}
                </span>
              </div>
            </div>

            {/* Above-the-fold Event Anchor Strip (Date & Venue) */}
            <div className="hero-event-anchors">
              <span className="hero-anchor-item">
                <Calendar size={14} color="#fde68a" aria-hidden="true" />
                <span>{isHindi ? '24 जनवरी 2027' : '24 January 2027'}</span>
              </span>
              <span className="hero-anchor-dot" aria-hidden="true">•</span>
              <span className="hero-anchor-item">
                <MapPin size={14} color="#fde68a" aria-hidden="true" />
                <span>{isHindi ? 'अल्बर्ट हॉल, जयपुर' : 'Albert Hall, Jaipur'}</span>
              </span>
            </div>

            {/* Action CTAs */}
            <div className="hero-cta-group">
              <button
                onClick={onOpenRegister}
                className="hero-btn-primary"
                title={isHindi ? "ऑनलाइन पंजीकरण पोर्टल" : "Online Registration Portal"}
              >
                <span>{isHindi ? 'पंजीकरण करें' : 'Register Now'}</span>
                <ArrowRight size={18} style={{ flexShrink: 0 }} />
              </button>

              <button
                onClick={onOpenFindPass}
                className="hero-btn-glass"
                title={isHindi ? "ई-पास खोजें व पुनः डाउनलोड करें" : "Find & Download E-Pass"}
              >
                <Search size={17} style={{ flexShrink: 0 }} />
                <span>{isHindi ? 'ई-पास खोजें' : 'Find E-Pass'}</span>
              </button>
            </div>

            {/* Countdown Boxes */}
            <div className="hero-countdown-card">
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                color: '#fde68a',
                fontFamily: 'var(--font-heading)',
                fontWeight: 800,
                fontSize: '0.8rem',
                letterSpacing: isHindi ? '0.04em' : '0.16em',
                textTransform: isHindi ? 'none' : 'uppercase',
                marginBottom: '12px',
                textShadow: '0 2px 8px rgba(0, 0, 0, 0.75)'
              }}>
                <Timer size={15} color="#fde68a" aria-hidden="true" />
                <span>{isHindi ? 'दौड़ शुरू होने में शेष समय' : 'RACE DAY COUNTDOWN'}</span>
              </div>

              <div className="hero-countdown-row">
                {countdownItems.map((item, idx) => (
                  <React.Fragment key={item.key}>
                    <div className="hero-countdown-box">
                      <div className="hero-countdown-val">{item.val}</div>
                      <div className="hero-countdown-lbl">{item.label}</div>
                    </div>
                    {idx < countdownItems.length - 1 && (
                      <span className="hero-countdown-sep" aria-hidden="true">:</span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>

            {/* Slide Indicator Dots */}
            <div className="hero-slide-controls">
              <div className="hero-slide-dots" role="tablist" aria-label={isHindi ? "स्लाइड चुनें" : "Hero background slides"}>
                {HERO_SLIDES.map((slide, idx) => {
                  const isActive = idx === activeSlide;
                  return (
                    <button
                      key={slide.src}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={isHindi ? `स्लाइड ${idx + 1}` : `Slide ${idx + 1}`}
                      onClick={() => setActiveSlide(idx)}
                      className={`hero-slide-dot ${isActive ? 'is-active' : ''}`}
                    >
                      <span className="hero-slide-dot-visual" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Cinematic Slider, Radial Contrast & Liquid Glass Styles */}
      <style>{`
        .hero-section {
          position: relative;
          overflow: hidden;
          background-color: #051126;
          color: #ffffff;
          border-bottom: 1px solid var(--border-subtle);
          padding-top: 52px;
          padding-bottom: 42px;
          min-height: 540px;
          display: flex;
          flex-direction: column;
          justify-content: center;
        }

        .hero-slides-stage {
          position: absolute;
          inset: 0;
          z-index: 0;
          overflow: hidden;
          pointer-events: none;
        }

        .hero-slide-layer {
          position: absolute;
          inset: 0;
          background-size: cover;
          background-repeat: no-repeat;
          opacity: 0;
          transform: scale(1.0);
          transition: opacity 1.3s ease-in-out, transform 6.5s ease-out;
          will-change: opacity, transform;
        }

        .hero-slide-layer.is-active {
          opacity: 1;
          transform: scale(1.06);
        }

        /* Soft Center Radial Scrim: preserves bright edges/landmarks while giving center text crisp contrast */
        .hero-radial-scrim {
          position: absolute;
          inset: 0;
          z-index: 1;
          pointer-events: none;
          background:
            radial-gradient(ellipse 68% 76% at 50% 48%, rgba(5, 17, 38, 0.52) 0%, rgba(5, 17, 38, 0.24) 58%, rgba(5, 17, 38, 0.08) 100%),
            linear-gradient(180deg, rgba(5, 17, 38, 0.22) 0%, rgba(5, 17, 38, 0.08) 50%, rgba(5, 17, 38, 0.28) 100%);
        }

        .hero-slogan-wrap {
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          text-align: center !important;
          margin: 0 auto !important;
        }

        .hero-event-anchors {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-wrap: wrap;
          gap: 10px;
          background: rgba(5, 17, 38, 0.84);
          border: 1px solid rgba(253, 230, 138, 0.45);
          border-radius: 6px;
          padding: 8px 16px;
          margin: 0 auto 24px auto;
          font-size: 0.86rem;
          font-weight: 700;
          color: #f8fafc;
        }

        .hero-anchor-item {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }

        .hero-anchor-dot {
          color: #fde68a;
          opacity: 0.8;
        }

        .hero-cta-group {
          display: flex;
          justify-content: center;
          align-items: center;
          gap: 14px;
          flex-wrap: wrap;
          margin-bottom: 30px;
        }

        .hero-btn-primary {
          background: #b91c1c;
          color: #ffffff;
          border: 1px solid #991b1b;
          height: auto;
          min-height: 48px;
          padding: 0 28px;
          border-radius: 6px;
          font-size: 0.98rem;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          line-height: 1;
          text-align: center;
          gap: 8px;
          cursor: pointer;
          box-shadow: 0 2px 8px rgba(5, 17, 38, 0.32);
          transition: background 0.2s ease, border-color 0.2s ease;
          box-sizing: border-box;
        }

        .hero-btn-primary span {
          display: inline-flex;
          align-items: center;
          line-height: 1;
        }

        .hero-btn-primary svg {
          display: block;
          flex-shrink: 0;
        }

        .hero-btn-primary:hover {
          background: #991b1b;
          border-color: #7f1d1d;
        }

        .hero-btn-glass {
          background: #0a1c3d;
          color: #ffffff;
          border: 1.5px solid #fde68a;
          height: auto;
          min-height: 48px;
          padding: 0 26px;
          border-radius: 6px;
          font-size: 0.95rem;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          line-height: 1;
          text-align: center;
          gap: 8px;
          cursor: pointer;
          box-shadow: 0 2px 8px rgba(5, 17, 38, 0.32);
          transition: background 0.2s ease, border-color 0.2s ease;
          box-sizing: border-box;
        }

        .hero-btn-glass span {
          display: inline-flex;
          align-items: center;
          line-height: 1;
        }

        .hero-btn-glass svg {
          display: block;
          flex-shrink: 0;
        }

        .hero-btn-glass:hover {
          background: #0f2b5c;
          border-color: #ffffff;
        }

        .hero-countdown-card {
          max-width: 580px;
          margin: 0 auto;
          padding: 4px 0 0 0;
          background: transparent;
          border: none;
          box-shadow: none;
          color: #ffffff;
        }

        .hero-countdown-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 12px;
        }

        .hero-countdown-box {
          flex: 1;
          min-width: 0;
          background: rgba(5, 17, 38, 0.36);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          border-radius: 10px;
          padding: 14px 8px;
          border: 1px solid rgba(255, 255, 255, 0.24);
          box-shadow: 0 8px 24px rgba(5, 17, 38, 0.22);
          text-align: center;
        }

        .hero-countdown-val {
          font-family: var(--font-heading);
          font-variant-numeric: tabular-nums;
          font-size: clamp(1.95rem, 4vw, 2.9rem);
          font-weight: 900;
          color: #ffffff;
          line-height: 1;
          text-shadow: 0 3px 16px rgba(5, 17, 38, 0.85), 0 1px 3px rgba(0, 0, 0, 0.75);
        }

        .hero-countdown-lbl {
          font-family: var(--font-heading);
          font-size: 0.75rem;
          color: #fde68a;
          font-weight: 800;
          letter-spacing: 0.08em;
          margin-top: 7px;
        }

        .hero-countdown-sep {
          font-family: var(--font-heading);
          font-size: 1.8rem;
          font-weight: 900;
          color: rgba(253, 230, 138, 0.85);
          line-height: 1;
          margin-top: -14px;
        }

        .hero-slide-controls {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 12px;
          margin-top: 18px;
          flex-wrap: wrap;
        }

        .hero-slide-dots {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 2px;
        }

        .hero-slide-dot {
          width: 44px;
          height: 44px;
          background: transparent;
          border: none;
          padding: 0;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }

        .hero-slide-dot-visual {
          width: 10px;
          height: 10px;
          border-radius: 9999px;
          background: rgba(255, 255, 255, 0.55);
          border: 1px solid rgba(255, 255, 255, 0.75);
          transition: width 0.25s ease, background-color 0.25s ease;
        }

        .hero-slide-dot.is-active .hero-slide-dot-visual {
          width: 26px;
          background: #fde68a;
          border-color: #fde68a;
        }

        /* Mobile Specific Responsive Optimization (< 768px) */
        @media (max-width: 767px) {
          .hero-section {
            padding-top: 24px !important;
            padding-bottom: 30px !important;
            min-height: 460px !important;
          }

          .hero-slogan-wrap {
            padding: 8px 18px !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            text-align: center !important;
          }

          .hero-cta-group {
            flex-direction: column !important;
            width: 100% !important;
            max-width: 340px !important;
            margin: 0 auto 22px auto !important;
            gap: 10px !important;
          }

          .hero-cta-group button {
            width: 100% !important;
            justify-content: center !important;
            align-items: center !important;
            padding: 13px 18px !important;
            font-size: 0.94rem !important;
            min-height: 48px !important;
            text-align: center !important;
          }

          .hero-countdown-card {
            padding: 4px 0 !important;
          }

          .hero-countdown-row {
            gap: 6px !important;
          }

          .hero-countdown-box {
            padding: 10px 4px !important;
            border-radius: 9px !important;
          }

          .hero-countdown-val {
            font-size: 1.5rem !important;
          }

          .hero-countdown-lbl {
            font-size: 0.62rem !important;
            letter-spacing: 0.08em !important;
            margin-top: 5px !important;
          }

          .hero-countdown-sep {
            display: none !important;
          }
        }
      `}</style>
    </section>
  );
}
