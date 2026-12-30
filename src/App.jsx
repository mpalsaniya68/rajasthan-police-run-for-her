import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';

import { Shield, AlertTriangle } from 'lucide-react';

import { INITIAL_REGISTRATIONS } from './data/mockData';

import { Navbar } from './components/Navbar';

import { Hero } from './components/Hero';

import { InteractiveRoute } from './components/InteractiveRoute';

import { SafetyPledge } from './components/SafetyPledge';

import { ScheduleExpo } from './components/ScheduleExpo';

import { Footer } from './components/Footer';

import { PatronDesk } from './components/PatronDesk';
import { PrizePodiumSection } from './components/PrizePodiumSection';

import { FAQSection } from './components/FAQSection';
import { useLanguage } from './context/LanguageContext';
import { apiGetPublicAnnouncement } from './services/api';
import { sanitizeRegistrationForStorage } from './utils/secureRandom';
import { getOfflineJson, setOfflineJson, hydrateOfflineStore } from './utils/offlineStore';

const REGISTRATION_DEADLINE_MS = Date.parse('2027-01-24T07:00:00+05:30');

const CertificateHub = lazy(() => import('./components/CertificateHub').then(m => ({ default: m.CertificateHub })));
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const AdminLoginPage = lazy(() => import('./components/AdminLoginPage').then(m => ({ default: m.AdminLoginPage })));
const ExpoScannerTerminal = lazy(() => import('./components/ExpoScannerTerminal').then(m => ({ default: m.ExpoScannerTerminal })));
const RegistrationPage = lazy(() => import('./components/RegistrationPage').then(m => ({ default: m.RegistrationPage })));

const RouteFallback = () => (
  <div style={{ padding: '48px 20px', textAlign: 'center', color: '#475569', fontSize: '0.92rem', fontWeight: 700 }}>
    लोड हो रहा है... / Loading...
  </div>
);

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      let isHi = true;
      try {
        isHi = localStorage.getItem('rpm_lang') !== 'en';
      } catch (e) {}
      return (
        <div style={{ padding: '40px 20px', textAlign: 'center', background: '#f8fafc', minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ maxWidth: '480px', width: '100%', background: '#ffffff', padding: '24px', borderRadius: '8px', border: '1px solid #cbd5e1', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
            <h3 style={{ color: '#dc2626', marginBottom: '10px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
              <AlertTriangle size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{isHi ? 'स्क्रीन लोड करने में समस्या आई' : 'Unable to load screen'}</span>
            </h3>
            <p style={{ color: '#475569', fontSize: '0.88rem', marginBottom: '18px' }}>
              {isHi ? 'कृपया पुनः प्रयास करें या मुख्य पृष्ठ पर जाएं।' : 'Please try again or return to the home page.'}
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button onClick={() => window.location.reload()} style={{ background: '#0b3a75', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '4px', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem' }}>
                {isHi ? 'पेज रिफ्रेश करें' : 'Refresh Page'}
              </button>
              <button 
                onClick={() => {
                  this.setState({ hasError: false, error: null });
                  window.location.hash = '';
                  window.location.href = '/';
                }} 
                style={{ background: '#f1f5f9', color: '#1e293b', border: '1px solid #cbd5e1', padding: '8px 16px', borderRadius: '4px', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem' }}
              >
                {isHi ? 'मुख्य पृष्ठ पर जाएं' : 'Go to Home Page'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const { isHindi } = useLanguage();

  const VALID_PAGES = ['home', 'register', 'find-pass', 'route-schedule', 'certificates', 'pledge-safety', 'admin-login', 'admin', 'expo-terminal'];

  // Active Page State ('home', 'register', 'find-pass', 'route-schedule', 'certificates', 'pledge-safety', 'admin-login', 'admin', 'expo-terminal')
  const [activePage, setActivePage] = useState(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace(/^#\/?/, '');
      const search = new URLSearchParams(window.location.search).get('page');
      const target = hash || search;
      if (VALID_PAGES.includes(target)) {
        return target;
      }
    }
    return 'home';
  });

  // Persistent registrations state (hydrated from IndexedDB)
  const normalizeSavedRegistrations = (parsed) => {
    if (!Array.isArray(parsed) || parsed.length === 0) return INITIAL_REGISTRATIONS;
    const madan = parsed.find(r => r.id === 'P-2fdfdd3a' || r.bibNumber === 'RJ-21K-1009');
    const others = parsed.filter(r => r.id !== 'P-2fdfdd3a' && r.bibNumber !== 'RJ-21K-1009');
    const madanClean = madan
      ? { ...madan, fullName: 'Madan Palsaniya' }
      : INITIAL_REGISTRATIONS[0];
    return [madanClean, ...others];
  };

  const [registrations, setRegistrations] = useState(() => {
    try {
      const saved = getOfflineJson('rpm_registrations', null);
      return saved ? normalizeSavedRegistrations(saved) : INITIAL_REGISTRATIONS;
    } catch {
      return INITIAL_REGISTRATIONS;
    }
  });

  useEffect(() => {
    let active = true;
    void hydrateOfflineStore(['rpm_registrations']).then((loaded) => {
      if (!active) return;
      if (Array.isArray(loaded.rpm_registrations) && loaded.rpm_registrations.length > 0) {
        setRegistrations(normalizeSavedRegistrations(loaded.rpm_registrations));
      }
    });
    return () => { active = false; };
  }, []);

  const [selectedCategoryForModal, setSelectedCategoryForModal] = useState("");
  const [selectedDistrictForRegister, setSelectedDistrictForRegister] = useState("JPR-COMM");
  const [selectedRegTab, setSelectedRegTab] = useState(() => {
    if (typeof window !== 'undefined' && window.location.hash.replace(/^#\/?/, '') === 'find-pass') {
      return 'find';
    }
    return 'register';
  });

  // Single Access Admin States & RBAC Credentials
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(() => {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem('rajpol_admin_auth') === 'true';
  });
  const [homeAnnouncement, setHomeAnnouncement] = useState(null);
  const [isPopupDismissed, setIsPopupDismissed] = useState(false);
  const [isRegistrationClosed, setIsRegistrationClosed] = useState(() => Date.now() >= REGISTRATION_DEADLINE_MS);

  useEffect(() => {
    if (activePage !== 'home') return;
    apiGetPublicAnnouncement().then((res) => {
      if (res?.success) {
        if (typeof res.registrationClosed === 'boolean') {
          setIsRegistrationClosed(res.registrationClosed || Date.now() >= REGISTRATION_DEADLINE_MS);
        }
        const ann = res.announcement;
        if (ann && ann.isActive && (ann.messageHi || ann.messageEn || ann.imageUrl)) {
          const dismissKey = `rajpol_notice_dismissed_${ann.updatedAt || 'v1'}`;
          const alreadyDismissed = typeof sessionStorage !== 'undefined' && sessionStorage.getItem(dismissKey) === '1';
          setHomeAnnouncement(ann);
          setIsPopupDismissed(alreadyDismissed);
        } else {
          setHomeAnnouncement(null);
        }
      }
    });
  }, [activePage]);

  const popupCloseBtnRef = useRef(null);
  const popupPreviousFocusRef = useRef(null);
  const mainContentRef = useRef(null);
  const handleDismissHomePopup = (options = { restoreFocus: true }) => {
    if (homeAnnouncement && typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`rajpol_notice_dismissed_${homeAnnouncement.updatedAt || 'v1'}`, '1');
    }
    setIsPopupDismissed(true);
    if (options?.restoreFocus !== false) {
      const prev = popupPreviousFocusRef.current;
      popupPreviousFocusRef.current = null;
      if (prev && prev.isConnected) {
        requestAnimationFrame(() => prev.focus());
      }
    } else {
      popupPreviousFocusRef.current = null;
    }
  };

  const wasPopupOpenRef = useRef(false);

  useEffect(() => {
    const isPopupOpen = activePage === 'home' && Boolean(homeAnnouncement?.isActive) && !isPopupDismissed;
    if (!isPopupOpen) {
      wasPopupOpenRef.current = false;
      popupPreviousFocusRef.current = null;
      return undefined;
    }
    if (!wasPopupOpenRef.current) {
      wasPopupOpenRef.current = true;
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      popupPreviousFocusRef.current = activeEl instanceof HTMLElement && activeEl !== popupCloseBtnRef.current
        ? activeEl
        : null;
      popupCloseBtnRef.current?.focus();
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleDismissHomePopup({ restoreFocus: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePage, homeAnnouncement, isPopupDismissed]);

  const [adminUser, setAdminUser] = useState(() => {
    try {
      const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('rajpol_admin_user') : null;
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });

  const navigateToPage = (pageId) => {
    if (pageId === 'find-pass') {
      setSelectedRegTab('find');
    } else if (pageId === 'register') {
      setSelectedRegTab('register');
    }
    setActivePage(pageId);
    if (typeof window !== 'undefined') {
      if (pageId === 'home') {
        const searchParams = new URLSearchParams(window.location.search);
        searchParams.delete('page');
        const searchStr = searchParams.toString();
        const homeUrl = window.location.pathname + (searchStr ? `?${searchStr}` : '');
        window.history.pushState(null, '', homeUrl);
      } else {
        window.location.hash = pageId;
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const handleHashChange = () => {
      const rawHash = window.location.hash.replace(/^#\/?/, '');
      const hash = rawHash === '' ? 'home' : rawHash;
      if (VALID_PAGES.includes(hash)) {
        if (hash === 'find-pass') setSelectedRegTab('find');
        else if (hash === 'register') setSelectedRegTab('register');
        setActivePage(hash);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('popstate', handleHashChange);
    };
  }, []);

  const handleOpenAdminTrigger = () => {
    if (sessionStorage.getItem('rajpol_admin_auth') === 'true') {
      if (adminUser?.role === 'EXPO_VOLUNTEER' || adminUser?.role === 'GATE_MARSHAL') {
        navigateToPage('expo-terminal');
      } else {
        navigateToPage('admin');
      }
    } else {
      navigateToPage('admin-login');
    }
  };

  // Global Keyboard Shortcut: [Ctrl + Shift + A] / [Cmd + Shift + A]
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        handleOpenAdminTrigger();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [adminUser]);

  const handleAdminLoginSuccess = (user) => {

    setIsAdminAuthenticated(true);

    setAdminUser(user);

    if (user?.role === 'EXPO_VOLUNTEER' || user?.role === 'GATE_MARSHAL') {

      navigateToPage('expo-terminal');

    } else {

      navigateToPage('admin');

    }

  };

  const handleAdminLogout = () => {
    const token = sessionStorage.getItem('rajpol_admin_token');

    sessionStorage.removeItem('rajpol_admin_auth');
    sessionStorage.removeItem('rajpol_admin_user');
    sessionStorage.removeItem('rajpol_admin_token');
    setIsAdminAuthenticated(false);
    setAdminUser(null);
    navigateToPage('home');

    if (token) {
      fetch('/api/admin/logout', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      }).catch(() => {});
    }
  };

  // Sync with LocalStorage

  useEffect(() => {

    try {

      const safeRegistrations = Array.isArray(registrations) ? registrations.map(sanitizeRegistrationForStorage) : [];
      setOfflineJson('rpm_registrations', safeRegistrations);

    } catch (e) {

      console.error("LocalStorage write error:", e);

    }

  }, [registrations]);

  const handleRegisterSuccess = (newRecord) => {
    // Keep Madan Palsaniya permanently pinned at index 0, place new test registration right after
    setRegistrations(prev => {
      const madan = prev.find(r => r.id === 'P-2fdfdd3a' || r.bibNumber === 'RJ-21K-1009') || INITIAL_REGISTRATIONS[0];
      const others = prev.filter(r => r.id !== 'P-2fdfdd3a' && r.bibNumber !== 'RJ-21K-1009' && r.id !== newRecord.id);
      return [madan, newRecord, ...others];
    });
  };

  const handleUpdateRegistration = (updatedRecord) => {

    setRegistrations(prev => prev.map(r => r.id === updatedRecord.id ? updatedRecord : r));

  };

  const openRegisterModalWithCat = (catId = "") => {
    setSelectedCategoryForModal(catId);
    setSelectedRegTab("register");
    navigateToPage('register');
  };

  const handleOpenFindPass = () => {
    setSelectedRegTab("find");
    navigateToPage('find-pass');
  };

  return (

    <div className="app-root" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>

      {/* WCAG Accessible Skip Link */}

      <a href="#main-content" className="skip-to-content">

        मुख्य सामग्री पर जाएं (Skip to main content)

      </a>

            {/* Official Top Navbar with Page Tabs */}
      <Navbar
        onOpenRegister={() => openRegisterModalWithCat(selectedCategoryForModal)}
        onOpenFindPass={handleOpenFindPass}
        activePage={activePage}
        onNavigate={navigateToPage}
        isAdminAuthenticated={isAdminAuthenticated}
        adminUser={adminUser}
        onLogout={handleAdminLogout}
      />

      {/* Main Content View Container */}

      <main id="main-content" ref={mainContentRef} tabIndex="-1" style={{ flex: 1, outline: 'none' }}>
        <ErrorBoundary>
          <Suspense fallback={<RouteFallback />}>

        {/* 0. DEDICATED FULL-PAGE ONLINE RUNNER REGISTRATION & E-PASS SEARCH */}

        {(activePage === 'register' || activePage === 'find-pass') && (

          <div id="page-register">

            <RegistrationPage

              initialCategory={selectedCategoryForModal}

              initialDistrict={selectedDistrictForRegister}

              initialTab={activePage === 'find-pass' ? 'find' : selectedRegTab}

              isRegistrationClosed={isRegistrationClosed}

              onTabChange={(tab) => {
                setSelectedRegTab(tab);
                const targetPage = tab === 'find' ? 'find-pass' : 'register';
                setActivePage(targetPage);
                if (typeof window !== 'undefined') {
                  window.location.hash = targetPage;
                }
              }}

              onNavigate={navigateToPage}

              onRegisterSuccess={handleRegisterSuccess}

            />

          </div>

        )}

        {/* 1. HOME PAGE */}

        {activePage === 'home' && (

          <div id="page-home">

            <Hero

              onOpenRegister={() => openRegisterModalWithCat(selectedCategoryForModal)}

              onOpenFindPass={handleOpenFindPass}

              totalRegistered="1000+"

            />

            <PatronDesk />

            <PrizePodiumSection

              onOpenRegister={(catId) => openRegisterModalWithCat(catId || selectedCategoryForModal)}

            />

            <FAQSection

              onNavigate={navigateToPage}

            />

          </div>
        )}

        {/* 2. ROUTE & SCHEDULE EXPO PAGE */}
        {activePage === 'route-schedule' && (

          <div id="page-route-schedule">

            <div className="no-print" style={{ background: '#ffffff', borderBottom: '1px solid var(--border-subtle)', padding: '12px 0' }}>

              <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>

                  <button onClick={() => navigateToPage('home')} style={{ background: 'none', border: 'none', color: 'var(--police-navy-800)', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
                    {isHindi ? 'मुख्य पृष्ठ' : 'Home'}
                  </button>

                  <span>/</span>

                  <span style={{ color: 'var(--crimson-600)', fontWeight: 800 }}>
                    {isHindi ? 'रूट व एक्सपो' : 'Route & Expo'}
                  </span>

                </div>

                <span className="badge-gold">
                  {isHindi ? 'फ्लैग-ऑफ: 24 जनवरी 2027, सुबह 06:00 बजे' : 'Flag-Off: 24 January 2027, 06:00 AM'}
                </span>

              </div>

            </div>

            <InteractiveRoute />

            <ScheduleExpo />

          </div>

        )}

        {/* 5. FINISHER CERTIFICATES & LEDGER VERIFICATION PAGE */}

        {activePage === 'certificates' && (

          <div id="page-certificates">

            <div className="no-print" style={{ background: '#ffffff', borderBottom: '1px solid var(--border-subtle)', padding: '12px 0' }}>

              <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>

                  <button onClick={() => navigateToPage('home')} style={{ background: 'none', border: 'none', color: 'var(--police-navy-800)', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
                    {isHindi ? 'मुख्य पृष्ठ' : 'Home'}
                  </button>

                  <span>/</span>

                  <span style={{ color: 'var(--crimson-600)', fontWeight: 800 }}>
                    {isHindi ? 'सर्टिफिकेट' : 'Certificate'}
                  </span>

                </div>

                <span className="badge-gold">
                  {isHindi ? 'राजस्थान पुलिस सर्टिफिकेट' : 'Rajasthan Police Certificate'}
                </span>

              </div>

            </div>

            <CertificateHub registrations={registrations} />

          </div>

        )}

        {/* 6. WOMEN SAFETY PLEDGE & 24x7 HELPLINE DIRECTORY PAGE */}

        {activePage === 'pledge-safety' && (

          <div id="page-pledge-safety">

            <div className="no-print" style={{ background: '#ffffff', borderBottom: '1px solid var(--border-subtle)', padding: '12px 0' }}>

              <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>

                  <button onClick={() => navigateToPage('home')} style={{ background: 'none', border: 'none', color: 'var(--police-navy-800)', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
                    {isHindi ? 'मुख्य पृष्ठ' : 'Home'}
                  </button>

                  <span>/</span>

                  <span style={{ color: 'var(--crimson-600)', fontWeight: 800 }}>
                    {isHindi ? 'सुरक्षा संकल्प' : 'Safety Pledge'}
                  </span>

                </div>

                <span className="badge-pink">
                  {isHindi ? 'महिला हेल्पलाइन: 1090 / 112' : 'Women Helpline: 1090 / 112'}
                </span>

              </div>

            </div>

            <SafetyPledge />

          </div>

        )}

        {/* 9. DEDICATED FULL-PAGE ADMINISTRATIVE LOGIN */}

        {activePage === 'admin-login' && (

          <div id="page-admin-login">

            <AdminLoginPage

              onNavigate={navigateToPage}

              onLoginSuccess={handleAdminLoginSuccess}

            />

          </div>

        )}

        {/* 10. DEDICATED FULL-PAGE ADMINISTRATIVE COMMAND DESK */}

        {activePage === 'admin' && (

          <div id="page-admin">

            {isAdminAuthenticated ? (
              (adminUser?.role === 'EXPO_VOLUNTEER' || adminUser?.role === 'GATE_MARSHAL') ? (
                <div style={{
                  minHeight: '80vh',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '24px',
                  background: '#f8fafc'
                }}>
                  <div style={{
                    maxWidth: '480px',
                    width: '100%',
                    background: '#ffffff',
                    borderRadius: '12px',
                    border: '1.5px solid #ef4444',
                    padding: '32px 24px',
                    textAlign: 'center',
                    boxShadow: '0 4px 20px rgba(0,0,0,0.08)'
                  }}>
                    <div style={{
                      width: '56px',
                      height: '56px',
                      borderRadius: '50%',
                      background: '#fee2e2',
                      color: '#dc2626',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      margin: '0 auto 16px'
                    }}>
                      <Shield size={30} color="#dc2626" />
                    </div>
                    <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#991b1b', margin: '0 0 8px' }}>
                      {isHindi ? 'अनधिकृत प्रशासनिक पहुंच (403 Access Denied)' : 'Unauthorized Admin Access (403)'}
                    </h2>
                    <p style={{ fontSize: '0.88rem', color: '#475569', lineHeight: 1.5, margin: '0 0 20px' }}>
                      {isHindi
                        ? <>आप वर्तमान में <strong>एक्सपो स्टेशन ऑपरेटर ({adminUser?.fullName || 'वॉलंटियर'})</strong> के रूप में लॉगिन हैं। आपके पास <strong>राज्य स्तरीय पुलिस कमान (PHQ)</strong> का प्रशासनिक डेटा देखने का अधिकार नहीं है।</>
                        : <>You are signed in as an <strong>Expo Station Operator ({adminUser?.fullName || 'Volunteer'})</strong> and do not have permission to access <strong>State Police Command (PHQ)</strong> admin data.</>}
                    </p>
                    <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
                      <button
                        onClick={() => navigateToPage('expo-terminal')}
                        style={{
                          background: '#047857',
                          color: '#ffffff',
                          padding: '10px 20px',
                          borderRadius: '8px',
                          border: 'none',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {isHindi ? '📦 एक्सपो स्टेशन पर जाएं' : '📦 Go to Expo Station'}
                      </button>
                      <button
                        onClick={handleAdminLogout}
                        style={{
                          padding: '10px 18px',
                          border: '1px solid #cbd5e1',
                          borderRadius: '8px',
                          background: '#ffffff',
                          cursor: 'pointer',
                          fontWeight: 700,
                          color: '#64748b'
                        }}
                      >
                        {isHindi ? 'लॉगआउट करें' : 'Log Out'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <AdminDashboard
                  isFullPage={true}
                  isOpen={true}
                  currentUser={adminUser}
                  onNavigate={navigateToPage}
                  onClose={() => navigateToPage('home')}
                  onLogout={handleAdminLogout}
                  registrations={registrations}
                  onUpdateRegistration={handleUpdateRegistration}
                />
              )
            ) : (

              <AdminLoginPage

                onNavigate={navigateToPage}

                onLoginSuccess={handleAdminLoginSuccess}

              />

            )}

          </div>

        )}

        {/* 11. DEDICATED FULL-PAGE EXPO KIT & RACE-DAY SCANNER TERMINAL */}

        {activePage === 'expo-terminal' && (

          <div id="page-expo-terminal">

            {isAdminAuthenticated ? (

              <ExpoScannerTerminal

                currentUser={adminUser}

                onLogout={handleAdminLogout}

                onNavigate={navigateToPage}

              />

            ) : (

              <AdminLoginPage

                onNavigate={navigateToPage}

                onLoginSuccess={handleAdminLoginSuccess}

              />

            )}

          </div>

        )}

          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Dynamic Admin-Controlled Home Page Popup Announcement (Rajasthan Govt Portal Style, Responsive) */}
      {activePage === 'home' && homeAnnouncement?.isActive && !isPopupDismissed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-announcement-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleDismissHomePopup();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(10, 22, 46, 0.72)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 'clamp(10px, 3vw, 24px)'
          }}
        >
          {(() => {
            const sev = homeAnnouncement.severity || 'info';
            const barColorMap = {
              urgent: '#991b1b',
              warning: '#b45309',
              success: '#15803d',
              info: '#0c348c'
            };
            const topBarBg = barColorMap[sev] || '#0c348c';
            const title = isHindi ? (homeAnnouncement.titleHi || homeAnnouncement.titleEn) : (homeAnnouncement.titleEn || homeAnnouncement.titleHi);
            const message = isHindi ? (homeAnnouncement.messageHi || homeAnnouncement.messageEn) : (homeAnnouncement.messageEn || homeAnnouncement.messageHi);
            const ctaLabel = isHindi ? (homeAnnouncement.ctaLabelHi || homeAnnouncement.ctaLabelEn || 'आगे देखें') : (homeAnnouncement.ctaLabelEn || homeAnnouncement.ctaLabelHi || 'View Details');
            return (
              <div style={{
                width: 'min(94vw, 720px)',
                maxHeight: '90vh',
                background: '#ffffff',
                borderRadius: '10px',
                boxShadow: '0 24px 60px rgba(0,0,0,0.38)',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column'
              }}>
                {/* Slim Govt-Style Top Navy Header Bar with Circular White Close Button */}
                <div style={{
                  background: topBarBg,
                  minHeight: '40px',
                  padding: '6px 12px 6px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexShrink: 0
                }}>
                  <span
                    id={!title ? 'home-announcement-title' : undefined}
                    style={{
                      color: '#ffffff',
                      fontSize: '0.84rem',
                      fontWeight: 700,
                      letterSpacing: '0.01em',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {title || (isHindi ? 'राजस्थान पुलिस मैराथन 2027 • सूचना' : 'Rajasthan Police Marathon 2027 • Notice')}
                  </span>
                  <button
                    ref={popupCloseBtnRef}
                    type="button"
                    onClick={handleDismissHomePopup}
                    aria-label={isHindi ? 'बंद करें' : 'Close'}
                    style={{
                      background: '#ffffff',
                      border: 'none',
                      color: topBarBg,
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      cursor: 'pointer',
                      fontWeight: 900,
                      fontSize: '0.85rem',
                      lineHeight: 1,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      boxShadow: '0 1px 4px rgba(0,0,0,0.2)'
                    }}
                  >
                    ✕
                  </button>
                </div>

                {/* Clean Spacious White Body (Responsive Scrollable) */}
                <div style={{
                  padding: 'clamp(16px, 3vw, 28px)',
                  overflowY: 'auto',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '14px'
                }}>
                  {homeAnnouncement.imageUrl && (
                    <img
                      src={homeAnnouncement.imageUrl}
                      alt={title || 'Official Notice'}
                      style={{
                        maxWidth: '100%',
                        maxHeight: '52vh',
                        width: 'auto',
                        height: 'auto',
                        objectFit: 'contain',
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0'
                      }}
                    />
                  )}
                  {title && (
                    <h3
                      id="home-announcement-title"
                      style={{
                        margin: 0,
                        fontSize: 'clamp(1.02rem, 2.2vw, 1.25rem)',
                        fontWeight: 800,
                        color: '#0f172a',
                        lineHeight: 1.35
                      }}
                    >
                      {title}
                    </h3>
                  )}
                  {message && (
                    <p style={{
                      margin: 0,
                      maxWidth: '580px',
                      fontSize: 'clamp(0.88rem, 1.8vw, 0.98rem)',
                      lineHeight: 1.65,
                      color: '#334155',
                      whiteSpace: 'pre-line',
                      fontWeight: 500
                    }}>
                      {message}
                    </p>
                  )}
                  {(homeAnnouncement.ctaPage || !homeAnnouncement.imageUrl) && (
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
                      {homeAnnouncement.ctaPage && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = homeAnnouncement.ctaPage;
                            handleDismissHomePopup({ restoreFocus: false });
                            navigateToPage(target);
                            requestAnimationFrame(() => mainContentRef.current?.focus());
                          }}
                          style={{
                            background: topBarBg,
                            color: '#ffffff',
                            border: 'none',
                            padding: '10px 22px',
                            borderRadius: '6px',
                            fontWeight: 800,
                            fontSize: '0.88rem',
                            cursor: 'pointer'
                          }}
                        >
                          {ctaLabel}
                        </button>
                      )}
                      {!homeAnnouncement.imageUrl && (
                        <button
                          type="button"
                          onClick={handleDismissHomePopup}
                          style={{
                            background: '#f1f5f9',
                            color: '#0f172a',
                            border: '1px solid #cbd5e1',
                            padding: '10px 20px',
                            borderRadius: '6px',
                            fontWeight: 700,
                            fontSize: '0.86rem',
                            cursor: 'pointer'
                          }}
                        >
                          {isHindi ? 'बंद करें' : 'Close'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Footer with Helpline Matrix & Quick Page Navigation */}

      <Footer onNavigate={navigateToPage} />

    </div>

  );

}

