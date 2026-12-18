import React, { useState, useEffect, useRef } from 'react';
import { 
  Shield, QrCode, Search, CheckCircle2, AlertTriangle, PackageCheck, 
  RefreshCw, LogOut, Camera, CameraOff, Volume2, VolumeX, 
  UserCheck, AlertOctagon, Upload, RotateCcw,
  Download, Clock, ClipboardList, Lock, KeyRound, Smartphone, Check
} from 'lucide-react';
import { apiGetVolunteerScans } from '../services/api';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { PoliceEmblem } from './Emblems';
import { isJaipurDistrict } from '../data/mockData';
import { formatCleanDistrictName, formatLocalizedDistrict } from '../utils/localization';
import { useLanguage } from '../context/LanguageContext';
import { secureRandomToken } from '../utils/secureRandom';
import SvgCaptcha from './SvgCaptcha';

// Single-Window Marathon Security Guard: All verified runners valid at Albert Hall, Jaipur
export const checkDistrictMismatch = (runner, currentUser) => {
  return {
    isMismatch: false,
    districtDisplayName: '',
    counterName: 'राजस्थान पुलिस मैराथन (अल्बर्ट हॉल, जयपुर)'
  };
};

// Built-in Web Audio API Synthesizer + Mobile Haptic Feedback (No external MP3 files needed)
const playSound = (type = 'success') => {
  // 1. Mobile Physical Haptic Feedback (Vibration) for noisy marathon expo halls
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      if (type === 'success') {
        navigator.vibrate(60); // Crisp single tap vibration for successful kit handover
      } else if (type === 'duplicate' || type === 'error') {
        navigator.vibrate([120, 70, 180]); // Distinct double-pulse warning vibration for duplicate claims
      }
    }
  } catch (vibErr) {}

  // 2. Audio Tone Synthesis
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();

    if (type === 'success') {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(880, ctx.currentTime);
      osc2.frequency.setValueAtTime(1320, ctx.currentTime + 0.08);

      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);

      osc1.start();
      osc1.stop(ctx.currentTime + 0.1);
      osc2.start(ctx.currentTime + 0.08);
      osc2.stop(ctx.currentTime + 0.35);
    } else if (type === 'error' || type === 'duplicate') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, ctx.currentTime);
      osc.frequency.setValueAtTime(140, ctx.currentTime + 0.15);

      gain.gain.setValueAtTime(0.4, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    }
  } catch (e) {}
};

export function ExpoScannerTerminal({ currentUser, onLogout, onNavigate }) {
  const { isHindi } = useLanguage();
  // Operating Mode: 'expo' (Kit & T-Shirt Handover) or 'gate' (Race Day Morning Entry)
  const [terminalMode, setTerminalMode] = useState(() => {
    return currentUser?.counterId?.startsWith('gate_') ? 'gate' : 'expo';
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [scannedRunner, setScannedRunner] = useState(null);
  const [scanStatus, setScanStatus] = useState(null); // 'SUCCESS', 'ALREADY_COLLECTED', 'INVALID', 'GATE_APPROVED', 'GATE_ALREADY_ENTERED'
  const [statusMessage, setStatusMessage] = useState('');
  const [isHandingOver, setIsHandingOver] = useState(false);

  // Smart Handover Verification States (Runner Registered Mobile OTP)
  const [handoverVerification, setHandoverVerification] = useState({
    verified: false,
    mode: null, // 'OTP'
    token: null,
    runnerBib: null
  });
  const [handoverOtpInput, setHandoverOtpInput] = useState('');
  const [isSendingHandoverOtp, setIsSendingHandoverOtp] = useState(false);
  const [isVerifyingHandoverOtp, setIsVerifyingHandoverOtp] = useState(false);
  const [handoverOtpSent, setHandoverOtpSent] = useState(false);
  const [handoverOtpCountdown, setHandoverOtpCountdown] = useState(0);
  const [handoverOtpError, setHandoverOtpError] = useState('');
  const [handoverOtpSuccess, setHandoverOtpSuccess] = useState('');
  const [simulatedHandoverOtp, setSimulatedHandoverOtp] = useState('');
  const [handoverCaptchaToken, setHandoverCaptchaToken] = useState('');
  const [handoverCaptchaText, setHandoverCaptchaText] = useState('');
  const [handoverCaptchaRefresh, setHandoverCaptchaRefresh] = useState(0);
  // Dynamic Physical Bib Number assigned at Expo Counter (Event Company RFID Bib e.g. 2101)
  const [physicalBibInput, setPhysicalBibInput] = useState('');

  // 60-second OTP resend countdown timer
  useEffect(() => {
    let timer;
    if (handoverOtpCountdown > 0) {
      timer = setInterval(() => {
        setHandoverOtpCountdown(prev => (prev > 1 ? prev - 1 : 0));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [handoverOtpCountdown]);

  const otpSendGenRef = useRef(0);
  const otpVerifyGenRef = useRef(0);
  const activeHandoverOpIdRef = useRef(0);
  const inFlightHandoverBibsRef = useRef(new Set());
  const inFlightGateBibsRef = useRef(new Map());
  const gateAdmissionsDuringLoadRef = useRef(null);
  const offlineRetryTimerRef = useRef(null);
  const offlineRetryAttemptRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (offlineRetryTimerRef.current) {
        clearTimeout(offlineRetryTimerRef.current);
        offlineRetryTimerRef.current = null;
      }
    };
  }, []);

  const resetHandoverVerification = () => {
    otpSendGenRef.current += 1;
    otpVerifyGenRef.current += 1;
    activeHandoverOpIdRef.current += 1;
    setHandoverVerification({ verified: false, mode: null, token: null, runnerBib: null });
    setHandoverOtpInput('');
    setHandoverOtpSent(false);
    setHandoverOtpCountdown(0);
    setHandoverOtpError('');
    setHandoverOtpSuccess('');
    setSimulatedHandoverOtp('');
    setPhysicalBibInput('');
    setPickupBy('');
    setIsSendingHandoverOtp(false);
    setIsVerifyingHandoverOtp(false);
    setIsHandingOver(false);
  };

  const getPendingOfflineHandover = (bibOrQuery) => {
    const key = String(bibOrQuery || '').trim().toUpperCase();
    if (!key) return null;
    try {
      const q = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]');
      return q.find(it => it && !it.needsCorrection && String(it.bibNumber || '').trim().toUpperCase() === key) || null;
    } catch {
      return null;
    }
  };

  const getCachedGateAdmitted = (bibOrQuery) => {
    const key = String(bibOrQuery || '').trim().toUpperCase();
    if (!key) return false;
    try {
      const cachedGate = JSON.parse(localStorage.getItem('rpm_gate_cache') || '[]');
      return cachedGate.some(entry => String(entry?.bib || '').trim().toUpperCase() === key && Boolean(entry?.gate));
    } catch {
      return false;
    }
  };

  const markGateCacheAdmitted = (bib, cat = '') => {
    const key = String(bib || '').trim().toUpperCase();
    if (!key) return false;
    if (gateAdmissionsDuringLoadRef.current) {
      gateAdmissionsDuringLoadRef.current.add(key);
    }
    try {
      const cachedGate = JSON.parse(localStorage.getItem('rpm_gate_cache') || '[]');
      let found = false;
      const nextCache = cachedGate.map(entry => {
        if (String(entry?.bib || '').trim().toUpperCase() === key) {
          found = true;
          return entry.gate ? entry : { ...entry, gate: true };
        }
        return entry;
      });
      if (!found) {
        nextCache.push({ bib: key, qr: '', cat: String(cat || ''), gate: true });
      }
      localStorage.setItem('rpm_gate_cache', JSON.stringify(nextCache));
      setGateCacheCount(nextCache.length);
      return true;
    } catch {
      return false;
    }
  };

  const createQueueId = () => (
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : `q_${Date.now()}_${secureRandomToken(8).toLowerCase()}`
  );

  const getLocalGateAdmitted = (bibOrQuery) => {
    const key = String(bibOrQuery || '').trim().toUpperCase();
    if (!key) return null;
    try {
      const map = JSON.parse(localStorage.getItem('rpm_local_gate_admitted') || '{}');
      if (map[key]) return map[key];
      const q = JSON.parse(localStorage.getItem('rpm_offline_gate_queue') || '[]');
      const queued = q.find(item => String(item?.bibNumber || '').trim().toUpperCase() === key);
      if (queued) return { time: queued.queuedAt || 'ऑफलाइन कतार' };
    } catch {}
    return null;
  };

  const recordLocalGateAdmitted = (bib, entryTime) => {
    const key = String(bib || '').trim().toUpperCase();
    if (!key) return;
    const map = JSON.parse(localStorage.getItem('rpm_local_gate_admitted') || '{}');
    map[key] = { time: entryTime || new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) };
    localStorage.setItem('rpm_local_gate_admitted', JSON.stringify(map));
  };

  const clearLocalGateAdmitted = (bibs) => {
    try {
      const map = JSON.parse(localStorage.getItem('rpm_local_gate_admitted') || '{}');
      let changed = false;
      for (const b of bibs) {
        const key = String(b || '').trim().toUpperCase();
        if (key && map[key]) {
          delete map[key];
          changed = true;
        }
      }
      if (changed) localStorage.setItem('rpm_local_gate_admitted', JSON.stringify(map));
    } catch {}
  };

  // Counter Statistics
  const [counterStats, setCounterStats] = useState({
    myCounterKits: 0,
    totalKitsDistributed: 0,
    totalGateEntries: 0,
    pendingKits: 0
  });

  // Camera Scanner States
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isCameraStarting, setIsCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [availableCameras, setAvailableCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');

  const html5QrCodeRef = useRef(null);
  const inputSearchRef = useRef(null);
  const fileInputRef = useRef(null);
  const isProcessingScanRef = useRef(false);

  // Sound toggle & Continuous scan mode
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [continuousScan, setContinuousScan] = useState(false);
  const continuousScanRef = useRef(false);
  const lastCameraScanRef = useRef({ text: '', ts: 0 });
  const verifyReqIdRef = useRef(0);
  const scannedRunnerRef = useRef(null);
  scannedRunnerRef.current = scannedRunner;
  const isSyncingQueuesRef = useRef(false);
  const resyncRequestedRef = useRef(false);
  const [gateCacheComplete, setGateCacheComplete] = useState(() => {
    try { return localStorage.getItem('rpm_gate_cache_complete') === 'true'; } catch { return false; }
  });
  const gateCacheCompleteRef = useRef(gateCacheComplete);
  gateCacheCompleteRef.current = gateCacheComplete;
  const handleVerifyRunnerRef = useRef(null);
  const [handoverConflicts, setHandoverConflicts] = useState(() => {
    try {
      const q = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]');
      return q.filter(item => item && item.needsCorrection);
    } catch { return []; }
  });
  const [pickupBy, setPickupBy] = useState('');
  const [tshirtStock, setTshirtStock] = useState([]);
  const [offlineHandoverCount, setOfflineHandoverCount] = useState(() => {
    try { return JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]').length; } catch { return 0; }
  });
  const [offlineGateCount, setOfflineGateCount] = useState(() => {
    try { return JSON.parse(localStorage.getItem('rpm_offline_gate_queue') || '[]').length; } catch { return 0; }
  });
  const [gateCacheCount, setGateCacheCount] = useState(() => {
    try { return JSON.parse(localStorage.getItem('rpm_gate_cache') || '[]').length; } catch { return 0; }
  });

  useEffect(() => {
    continuousScanRef.current = continuousScan;
  }, [continuousScan]);

  // Volunteer Logged-in Operator Distribution & Scan History
  const [volunteerScans, setVolunteerScans] = useState([]);
  const [counterRoster, setCounterRoster] = useState([]);
  const [isLoadingScans, setIsLoadingScans] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [historyFilter, setHistoryFilter] = useState("all"); // 'all' | 'collected' | 'pending' | 'activity'

  // Fetch logged-in volunteer's scanned & distributed runners from API & local storage
  const fetchVolunteerHistory = async () => {
    setIsLoadingScans(true);
    try {
      const res = await apiGetVolunteerScans(currentUser?.counterId);
      if (res && res.success) {
        setVolunteerScans(res.scans || []);
        if (res.roster && Array.isArray(res.roster)) {
          setCounterRoster(res.roster);

          // Auto-reconcile client cache with central server authoritative truth
          try {
            const storedKits = JSON.parse(localStorage.getItem('rpm_collected_kits') || '{}');
            const pendingQueue = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]');
            const pendingHandoverBibs = new Set(
              (Array.isArray(pendingQueue) ? pendingQueue : [])
                .filter(it => it && !it.needsCorrection)
                .map(it => String(it.bibNumber || '').trim().toUpperCase())
                .filter(Boolean)
            );
            let cacheChanged = false;
            res.roster.forEach(r => {
              const bib = (r.bibNumber || '').toUpperCase();
              if (bib && !r.kitCollected && storedKits[bib] && !pendingHandoverBibs.has(bib)) {
                delete storedKits[bib];
                cacheChanged = true;
              }
            });
            if (cacheChanged) {
              localStorage.setItem('rpm_collected_kits', JSON.stringify(storedKits));
            }
          } catch (cacheErr) {
            console.warn('Roster cache reconciliation note:', cacheErr);
          }
        }
        if (Array.isArray(res.tshirtStock)) {
          setTshirtStock(res.tshirtStock);
        }
        if (res.stats) {
          setCounterStats(prev => ({
            ...prev,
            myCounterKits: res.stats.myKitsDistributed !== undefined ? res.stats.myKitsDistributed : prev.myCounterKits,
            totalGateEntries: res.stats.myGateEntries !== undefined ? res.stats.myGateEntries : prev.totalGateEntries,
            totalKitsDistributed: res.stats.totalCollected !== undefined ? res.stats.totalCollected : prev.totalKitsDistributed,
            pendingKits: res.stats.totalPending !== undefined ? res.stats.totalPending : prev.pendingKits
          }));
        }
      }
    } catch (err) {
      console.warn("fetchVolunteerHistory note:", err);
    } finally {
      setIsLoadingScans(false);
    }
  };

  useEffect(() => {
    fetchVolunteerHistory();
  }, [currentUser?.counterId, currentUser?.username]);

  // Load Initial Counter Statistics
  const fetchStats = async () => {
    const token = sessionStorage.getItem('rajpol_admin_token');
    if (!token) return;
    try {
      const res = await fetch(`/api/expo/stats?counterId=${encodeURIComponent(currentUser?.counterId || '')}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success && data.stats) {
        setCounterStats(data.stats);
      }
    } catch (e) {}
  };

  useEffect(() => {
    fetchStats();
    const interval = setInterval(fetchStats, 15000);
    return () => clearInterval(interval);
  }, [currentUser]);

  // Keep input focused for Hardware Barcode / QR Scanner Gun
  useEffect(() => {
    if (!isCameraActive && inputSearchRef.current) {
      inputSearchRef.current.focus();
    }
  }, [isCameraActive, scannedRunner]);

  // Stop scanner instance cleanly
  const stopScannerInstance = async () => {
    if (html5QrCodeRef.current) {
      try {
        const scanner = html5QrCodeRef.current;
        html5QrCodeRef.current = null;
        if (scanner.isScanning) {
          await scanner.stop();
        }
        try {
          scanner.clear();
        } catch (e) {}
      } catch (e) {
        console.warn('Scanner stop note:', e);
      }
    }
    const el = document.getElementById('interactive-qr-scanner');
    if (el) {
      el.innerHTML = '';
    }
  };

  // Enumerate cameras in background once camera stream is active or permitted
  const populateAvailableCameras = () => {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices().then(devices => {
        const videoDevs = (devices || []).filter(d => d.kind === 'videoinput');
        if (videoDevs.length > 0) {
          setAvailableCameras(videoDevs.map((d, idx) => ({
            id: d.deviceId,
            label: d.label || `कैमरा ${idx + 1}`
          })));
        }
      }).catch(() => {});
    }
  };

  // Robust multi-device camera starter (Windows, Mac, Android, iOS)
  const startCamera = async (targetCameraId = null) => {
    setIsCameraStarting(true);
    setCameraError('');
    isProcessingScanRef.current = false;
    await stopScannerInstance();

    // Check mediaDevices support in current browser context
    if (typeof window === 'undefined' || !navigator?.mediaDevices?.getUserMedia) {
      setIsCameraStarting(false);
      const isSec = window.isSecureContext || window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      if (!isSec) {
        setCameraError('ब्राउज़र सुरक्षा प्रतिबंध: कैमरा केवल सुरक्षित HTTPS अथवा localhost पर ही कार्य करता है। [Error: Insecure Context]');
      } else {
        setCameraError('आपका ब्राउज़र वेबकैम API का समर्थन नहीं करता है। कृपया Google Chrome या MS Edge का प्रयोग करें। [Error: mediaDevices not supported]');
      }
      return;
    }

    const el = document.getElementById('interactive-qr-scanner');
    if (!el) {
      setIsCameraStarting(false);
      return;
    }

    const config = {
      fps: 25, // 25 FPS scan rate for millisecond-fast response
      qrbox: (viewfinderWidth, viewfinderHeight) => {
        // Broad scan zone (88% of viewfinder) so QR is captured instantly without precise centering
        const edge = Math.min(viewfinderWidth, viewfinderHeight);
        const size = Math.max(220, Math.floor(edge * 0.88));
        return { width: size, height: size };
      },
      aspectRatio: 1.0,
      disableFlip: false
    };

    // Instant callback upon detecting QR code: Zero-latency execution
    const onScanSuccess = (decodedText) => {
      if (!decodedText || isProcessingScanRef.current) return;
      if (/google\.com\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(decodedText)) {
        // Ignore venue Google Maps QR in live camera so scanner stays open for the Runner QR
        setStatusMessage('⚠️ यह वेन्यू (Google Maps) का QR है — कृपया ई-पास पर ऊपर वाला धावक (Runner) QR कैमरे के सामने लाएँ।');
        return;
      }
      const nowTs = Date.now();
      if (lastCameraScanRef.current.text === decodedText && nowTs - lastCameraScanRef.current.ts < 1800) {
        return;
      }
      lastCameraScanRef.current = { text: decodedText, ts: nowTs };
      isProcessingScanRef.current = true;

      // 1. Instant audio feedback
      if (soundEnabled) playSound('success');

      // 2. Immediately trigger runner verification & instant UI display
      const verifyPromise = handleVerifyRunnerRef.current
        ? handleVerifyRunnerRef.current(decodedText)
        : handleVerifyRunner(decodedText);

      // 3. Keep camera open in Continuous Scan mode, otherwise close tracks cleanly
      if (continuousScanRef.current) {
        Promise.resolve(verifyPromise).finally(() => {
          isProcessingScanRef.current = false;
        });
      } else {
        setTimeout(() => {
          stopScannerInstance().catch(() => {});
          setIsCameraActive(false);
        }, 50);
      }
    };

    // Helper to start with fresh, hardware-accelerated scanner instance
    const tryStartWith = async (cameraConfig) => {
      await stopScannerInstance();
      const freshScanner = new Html5Qrcode('interactive-qr-scanner', {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128
        ],
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true
        },
        verbose: false
      });
      html5QrCodeRef.current = freshScanner;
      await freshScanner.start(cameraConfig, config, onScanSuccess, () => {});
      return freshScanner;
    };

    const isMobile = /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
    const primaryFacing = isMobile ? 'environment' : 'user';
    const secondaryFacing = isMobile ? 'user' : 'environment';

    try {
      // Attempt 1: If specific camera ID was selected from dropdown, try that ID
      const specificCam = targetCameraId || selectedCameraId;
      if (specificCam) {
        try {
          await tryStartWith(specificCam);
          setIsCameraStarting(false);
          populateAvailableCameras();
          return;
        } catch (specErr) {
          console.warn('Specific camera ID failed, proceeding to platform default:', specErr);
          await stopScannerInstance();
          await new Promise(r => setTimeout(r, 350));
        }
      }

      // Attempt 2: Platform-aware facing mode (PC/Laptop = 'user' webcam; Mobile = 'environment' rear cam)
      // Note: html5-qrcode start() only accepts { facingMode } or { deviceId }; extra constraints cause OverconstrainedError on mobile.
      try {
        await tryStartWith({ facingMode: primaryFacing });
        setIsCameraStarting(false);
        populateAvailableCameras();
        return;
      } catch (primaryErr) {
        console.warn(`Primary camera (${primaryFacing}) failed, testing fallback (${secondaryFacing}):`, primaryErr);
        await stopScannerInstance();
        await new Promise(r => setTimeout(r, 350));
      }

      // Attempt 3: Secondary facing mode fallback
      try {
        await tryStartWith({ facingMode: secondaryFacing });
        setIsCameraStarting(false);
        populateAvailableCameras();
        return;
      } catch (secondaryErr) {
        console.warn('Secondary facingMode failed, checking direct device enumeration fallback:', secondaryErr);
        await stopScannerInstance();
        await new Promise(r => setTimeout(r, 350));
      }

      // Attempt 4: Fallback to first enumerated video input device if available
      try {
        if (navigator.mediaDevices?.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoDevs = (devices || []).filter(d => d.kind === 'videoinput');
          if (videoDevs.length > 0 && videoDevs[0].deviceId) {
            await tryStartWith(videoDevs[0].deviceId);
            setIsCameraStarting(false);
            populateAvailableCameras();
            return;
          }
        }
      } catch (enumErr) {
        console.warn('Device enumeration fallback failed:', enumErr);
      }

      throw new Error('No working camera stream could be established.');

    } catch (finalErr) {
      setIsCameraStarting(false);
      console.error('Camera startup exception:', finalErr);

      const errStr = String(finalErr?.message || finalErr?.name || finalErr || '');
      const errLower = errStr.toLowerCase();

      let friendlyMsg = 'कैमरा चालू नहीं हो सका।';
      let actionHint = 'कृपया कैमरा अनुमति जांचें अथवा नीचे दिए गए "📁 QR फोटो / फाइल चुनें" बटन से सीधे फोटो चुनें या बिब नंबर दर्ज करें।';

      if (!window.isSecureContext && window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
        friendlyMsg = 'असुरक्षित HTTP कनेक्शन प्रतिबंध।';
        actionHint = 'मोबाइल ब्राउज़र में कैमरा केवल HTTPS (https://) पर ही चलता है। कृपया लाइव HTTPS पोर्टल खोलें या नीचे दिए गए "फोटो से QR स्कैन करें" बटन का उपयोग करें।';
      } else if (errLower.includes('notallowed') || errLower.includes('permission') || errLower.includes('denied') || errLower.includes('dismissed')) {
        friendlyMsg = 'कैमरा अनुमति (Permission) अवरुद्ध (Blocked) है।';
        actionHint = 'ब्राउज़र के URL बार में बायीं तरफ ताले 🔒 अथवा कैमरा आइकन पर क्लिक करें, Camera को "Allow" (अनुमति दें) करें, फिर "पुनः प्रयास करें" दबाएं।';
      } else if (errLower.includes('notreadable') || errLower.includes('could not start video source') || errLower.includes('trackstart') || errLower.includes('busy') || errLower.includes('in use')) {
        friendlyMsg = 'कैमरा हार्डवेयर किसी अन्य ऍप में व्यस्त है (Device In Use)।';
        actionHint = 'आपका वेबकैम किसी अन्य प्रोग्राम (उदा. Zoom, Teams, Skype या ब्राउज़र के दूसरे टैब) में खुला है। कृपया अन्य ऍप्स बंद करके "पुनः प्रयास करें"।';
      } else if (errLower.includes('notfound') || errLower.includes('devicesnotfound') || errLower.includes('overconstrained') || errLower.includes('no functional') || errLower.includes('no working')) {
        friendlyMsg = 'कोई चालू वेबकैम / कैमरा नहीं मिला।';
        actionHint = 'कृपया सुनिश्चित करें कि आपका वेबकैम कनेक्टेड है, अथवा नीचे दिए गए "📁 QR फोटो / फाइल चुनें" बटन से सीधे ई-पास की फोटो स्कैन करें।';
      }

      setCameraError(`${friendlyMsg} ${actionHint} [तकनीकी विवरण: ${errStr.slice(0, 100)}]`);
    }
  };

  // Toggle Camera
  const toggleCamera = () => {
    isProcessingScanRef.current = false;
    setCameraError('');
    setIsCameraActive(prev => !prev);
  };

  // Switch camera when user selects different device
  const handleSwitchCamera = async (camId) => {
    setSelectedCameraId(camId);
    if (isCameraActive) {
      await startCamera(camId);
    }
  };

  // Camera Lifecycle hook
  useEffect(() => {
    let timer;
    if (isCameraActive) {
      timer = setTimeout(() => {
        startCamera();
      }, 100);
    } else {
      stopScannerInstance();
    }
    return () => {
      clearTimeout(timer);
      stopScannerInstance();
    };
  }, [isCameraActive, terminalMode]);

  // File Upload QR Code Scanner Handler
  const handleFileScan = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fileReqId = verifyReqIdRef.current;
    setIsSearching(true);
    setScanStatus(null);
    setStatusMessage('');

    const isVenueMapQr = (txt) => /google\.com\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(String(txt || ''));

    const scanCroppedRegions = async (imgFile) => {
      const imgUrl = URL.createObjectURL(imgFile);
      try {
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = imgUrl;
        });

        // 1. Native BarcodeDetector returns ALL QR codes in the image at once
        if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
          try {
            const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
            const detected = await detector.detect(img);
            const runnerHit = (detected || []).find((b) => b?.rawValue && !isVenueMapQr(b.rawValue));
            if (runnerHit) {
              return runnerHit.rawValue;
            }
          } catch {
            // Fall through to cropped Html5Qrcode scan
          }
        }

        // 2. Targeted upper-half & mid-band regions (covers both 1200x1015 PNG E-Pass & mobile/browser screenshots)
        const regions = [
          { x: 0.70, y: 0.12, w: 0.30, h: 0.42 }, // Desktop E-Pass PNG exact Runner QR area
          { x: 0.50, y: 0.0, w: 0.50, h: 0.54 },  // Upper-right quadrant
          { x: 0.0, y: 0.0, w: 1.0, h: 0.54 },    // Full upper half
          { x: 0.0, y: 0.0, w: 0.55, h: 0.54 },   // Upper-left quadrant
          { x: 0.15, y: 0.15, w: 0.70, h: 0.50 }, // Center-upper band (mobile E-Pass screenshot)
          { x: 0.0, y: 0.22, w: 1.0, h: 0.45 }    // Mid-upper band (full-page browser screenshot)
        ];
        for (const reg of regions) {
          const sx = Math.floor(img.naturalWidth * reg.x);
          const sy = Math.floor(img.naturalHeight * reg.y);
          const sw = Math.max(50, Math.floor(img.naturalWidth * reg.w));
          const sh = Math.max(50, Math.floor(img.naturalHeight * reg.h));
          // Upscale smaller/dense QR crops for crisp ZXing/Html5Qrcode decoding
          const scale = Math.max(1, Math.min(2.5, 650 / Math.min(sw, sh)));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(sw * scale);
          canvas.height = Math.round(sh * scale);
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
          if (!blob) continue;
          const cropFile = new File([blob], 'epass-crop.png', { type: 'image/png' });
          const cropScanner = new Html5Qrcode('qr-file-scanner-temp', {
            formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
            experimentalFeatures: { useBarCodeDetectorIfSupported: true },
            verbose: false
          });
          try {
            const text = await cropScanner.scanFile(cropFile, false);
            try { await cropScanner.clear(); } catch {}
            if (text && !isVenueMapQr(text)) {
              return text;
            }
          } catch {
            try { await cropScanner.clear(); } catch {}
          }
        }
      } finally {
        URL.revokeObjectURL(imgUrl);
      }
      return null;
    };

    try {
      const html5Qr = new Html5Qrcode('qr-file-scanner-temp', {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        verbose: false
      });
      let decodedText = '';
      try {
        decodedText = await html5Qr.scanFile(file, false);
      } catch {
        decodedText = '';
      }
      try { await html5Qr.clear(); } catch {}

      if (!decodedText || isVenueMapQr(decodedText)) {
        const runnerQr = await scanCroppedRegions(file);
        if (runnerQr) {
          decodedText = runnerQr;
        }
      }

      if (!decodedText) {
        throw new Error('NO_QR_FOUND');
      }

      if (fileReqId !== verifyReqIdRef.current) return;
      setIsSearching(false);
      handleVerifyRunner(decodedText);
    } catch (err) {
      if (fileReqId !== verifyReqIdRef.current) return;
      setIsSearching(false);
      console.error('File QR scan error:', err);
      alert('इस फोटो में कोई मान्य धावक QR कोड नहीं पहचाना जा सका। कृपया स्पष्ट फोटो चुनें अथवा नीचे बिब नंबर दर्ज करें।');
    }
    e.target.value = '';
  };

  // Clear and immediately reopen camera for the next runner
  const handleScanNextRunner = async () => {
    verifyReqIdRef.current += 1;
    setIsSearching(false);
    isProcessingScanRef.current = false;
    setScannedRunner(null);
    setScanStatus(null);
    setStatusMessage('');
    setSearchQuery('');
    setCameraError('');
    setIsCameraActive(true);
  };

  // Main Verification Function (Works with QR string, Bib, Phone, or Barcode Gun)
  const handleVerifyRunner = async (rawInput) => {
    if (!rawInput || !rawInput.trim()) return;
    const reqId = ++verifyReqIdRef.current;
    const clean = rawInput.trim();
    if (/google\.com\/maps/i.test(clean)) {
      if (soundEnabled) playSound('error');
      setIsSearching(false);
      setScanStatus('INVALID');
      setStatusMessage('⚠️ यह वेन्यू (Google Maps) का QR है। कृपया ई-पास पर ऊपर वाला धावक (Runner) QR स्कैन करें।');
      setScannedRunner(null);
      resetHandoverVerification();
      return;
    }
    setIsSearching(true);
    setScanStatus(null);
    setStatusMessage('');

    // 1. Try to extract structured JSON data from QR payload if present
    let parsedQr = null;
    let targetBibOrQuery = clean;

    const firstBrace = clean.indexOf('{');
    const lastBrace = clean.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      try {
        parsedQr = JSON.parse(clean.slice(firstBrace, lastBrace + 1));
        if (parsedQr.bib) targetBibOrQuery = String(parsedQr.bib).trim();
        else if (parsedQr.certId) targetBibOrQuery = String(parsedQr.certId).trim();
        else if (parsedQr.mobile) targetBibOrQuery = String(parsedQr.mobile).trim();
      } catch (e) {
        console.warn('QR JSON parse note:', e);
      }
    }

    const prevBibUpper = String(scannedRunnerRef.current?.bibNumber || '').trim().toUpperCase();
    const targetUpper = targetBibOrQuery.toUpperCase();
    if (prevBibUpper !== targetUpper) {
      resetHandoverVerification();
    }

    // Set search box to clean bib number so user sees "RJ-21K-1048" instead of raw JSON
    setSearchQuery(targetBibOrQuery);

    let initialFound = null;

    // 🚀 ULTRA-FAST OPTIMISTIC PATH 1: Instant (< 5ms) hydration
    const cleanLower = targetBibOrQuery.toLowerCase();
    const rawCleanLower = clean.toLowerCase();
    const queryDigits = targetBibOrQuery.replace(/\D/g, '');
    const foundInRoster = counterRoster.find(r => {
      const rMobDigits = (r.mobile || r.maskedMobile || '').replace(/\D/g, '');
      return (
        (r.bibNumber && r.bibNumber.toLowerCase() === cleanLower) ||
        (r.bibNumber && r.bibNumber.toLowerCase() === rawCleanLower) ||
        (r.id && r.id.toLowerCase() === cleanLower) ||
        (queryDigits.length >= 10 && rMobDigits.length >= 10 && rMobDigits.slice(-10) === queryDigits.slice(-10))
      );
    });

    if (foundInRoster) {
      const rosterBib = foundInRoster.bibNumber || targetBibOrQuery.toUpperCase();
      const pendingOff = getPendingOfflineHandover(rosterBib);
      const isColl = Boolean(foundInRoster.kitCollected || foundInRoster.kit_collected || pendingOff);
      initialFound = {
        id: foundInRoster.id,
        bibNumber: rosterBib,
        fullName: foundInRoster.fullName,
        categoryName: foundInRoster.categoryName,
        districtId: foundInRoster.districtId || foundInRoster.district_id,
        districtName: foundInRoster.districtName || foundInRoster.district_name,
        venueType: foundInRoster.venueType || foundInRoster.venue_type,
        tshirtSize: foundInRoster.tshirtSize,
        bloodGroup: foundInRoster.bloodGroup || 'B+',
        medicalCondition: 'सामान्य (Fit)',
        kitCollected: isColl,
        kitCollectedAt: isColl ? (foundInRoster.kitCollectedAt || (pendingOff ? 'ऑफलाइन कतार' : null)) : null,
        collectedBy: isColl ? (foundInRoster.collectedBy || pendingOff?.counterName || pendingOff?.operatorName || null) : null,
        mobile: foundInRoster.maskedMobile || foundInRoster.mobile || '',
        rfidTagId: foundInRoster.rfidTagId || `RFID-${foundInRoster.bibNumber}`
      };
    } else if (parsedQr && parsedQr.bib) {
      const bibUpper = String(parsedQr.bib).toUpperCase();
      const collectedKits = JSON.parse(localStorage.getItem('rpm_collected_kits') || '{}');
      const pendingOff = getPendingOfflineHandover(bibUpper);
      const isLocallyCollected = Boolean(collectedKits[bibUpper] || pendingOff);
      const collInfo = collectedKits[bibUpper];

      initialFound = {
        id: parsedQr.certId || `run_${bibUpper}`,
        bibNumber: bibUpper,
        fullName: parsedQr.name || 'Rajasthan Police Marathon Runner',
        categoryName: parsedQr.category || '21 KM Half Marathon',
        districtId: parsedQr.districtId || parsedQr.distId || parsedQr.district,
        districtName: parsedQr.district || parsedQr.districtName || 'जयपुर',
        venueType: parsedQr.venueType || (isJaipurDistrict(parsedQr.districtId || parsedQr.distId, parsedQr.district) ? 'jaipur' : 'district'),
        tshirtSize: (!isJaipurDistrict(parsedQr.districtId, parsedQr.district) || parsedQr.tshirt === 'N/A') ? 'N/A' : (parsedQr.tshirt || 'M').toUpperCase(),
        bloodGroup: parsedQr.bloodGroup || 'B+',
        medicalCondition: parsedQr.medicalAlert || 'सामान्य (Fit)',
        mobile: parsedQr.mobile || '',
        kitCollected: isLocallyCollected,
        kitCollectedAt: collInfo?.time || (pendingOff ? 'ऑफलाइन कतार' : null),
        collectedBy: collInfo?.by || pendingOff?.counterName || pendingOff?.operatorName || null,
        rfidTagId: `RFID-${bibUpper}`
      };
    } else {
      // Check local storage registry for bib / mobile lookup (< 1ms)
      try {
        const saved = localStorage.getItem('rpm_registrations');
        const list = saved ? JSON.parse(saved) : [];

        const foundLocal = list.find(r => {
          const rMobDigits = (r.mobile || '').replace(/\D/g, '');
          return (
            (r.bibNumber && r.bibNumber.toLowerCase() === cleanLower) ||
            (r.bibNumber && r.bibNumber.toLowerCase() === rawCleanLower) ||
            (r.id && r.id.toLowerCase() === cleanLower) ||
            (r.certificateId && r.certificateId.toLowerCase() === cleanLower) ||
            (queryDigits.length >= 10 && rMobDigits.length >= 10 && rMobDigits.slice(-10) === queryDigits.slice(-10))
          );
        });

        if (foundLocal) {
          const collectedKits = JSON.parse(localStorage.getItem('rpm_collected_kits') || '{}');
          const isCollected = !!(foundLocal.kitCollected || foundLocal.bibCollected || collectedKits[foundLocal.bibNumber?.toUpperCase()]);
          const collInfo = collectedKits[foundLocal.bibNumber?.toUpperCase()];

          initialFound = {
            id: foundLocal.id || foundLocal.certificateId || `run_${Date.now()}`,
            bibNumber: foundLocal.bibNumber || targetBibOrQuery.toUpperCase(),
            fullName: foundLocal.fullName || 'Rajasthan Police Runner',
            categoryName: foundLocal.categoryName || '21 KM Half Marathon',
            districtId: foundLocal.districtId || foundLocal.district_id,
            districtName: foundLocal.districtName || foundLocal.district_name || 'जयपुर',
            venueType: foundLocal.venueType || foundLocal.venue_type || (isJaipurDistrict(foundLocal.districtId, foundLocal.districtName) ? 'jaipur' : 'district'),
            tshirtSize: (!isJaipurDistrict(foundLocal.districtId, foundLocal.districtName) || foundLocal.tshirtSize === 'N/A') ? 'N/A' : (foundLocal.tshirtSize || 'M').toUpperCase(),
            bloodGroup: foundLocal.bloodGroup || 'B+',
            medicalCondition: foundLocal.medicalCondition || 'सामान्य (Fit)',
            kitCollected: isCollected,
            kitCollectedAt: collInfo?.time || foundLocal.kitCollectedAt || null,
            collectedBy: collInfo?.by || foundLocal.collectedBy || null,
            mobile: foundLocal.mobile || '',
            rfidTagId: foundLocal.rfidTagId || `RFID-${foundLocal.bibNumber || targetBibOrQuery}`
          };
        }
      } catch (localErr) {
        console.warn('Local registry lookup note:', localErr);
      }
    }

    // ⚡️ IMMEDIATELY SHOW RUNNER ON SCREEN WITHOUT WAITING FOR SERVER (< 5ms response time!)
    if (initialFound) {
      const { isMismatch, districtDisplayName } = checkDistrictMismatch(initialFound, currentUser);
      initialFound.isDistrictMismatch = isMismatch;
      initialFound.districtDisplayName = districtDisplayName;
      setScannedRunner(initialFound);

      if (isMismatch) {
        if (soundEnabled) playSound('duplicate');
        setScanStatus('DISTRICT_MISMATCH');
        setStatusMessage(`⚠️ अन्य जिले का पंजीकरण (स्थानीय विवरण)! यह धावक "${districtDisplayName}" के लिए पंजीकृत है। केंद्रीय डेटाबेस से सत्यापन जारी है...`);
        // Note: Do not early return so the authoritative database lookup can verify and reconcile.
      } else if (terminalMode === 'gate') {
        const localGateMarker = getLocalGateAdmitted(initialFound.bibNumber);
        if (initialFound.gate_entered || localGateMarker) {
          if (soundEnabled) playSound('duplicate');
          setScanStatus('GATE_ALREADY_ENTERED');
          setStatusMessage(`⚠️ पूर्व में प्रवेशित! यह धावक पहले ही ${initialFound.gate_entry_time || localGateMarker?.time || 'गेट'} पर प्रवेश ले चुका है।`);
        } else {
          setStatusMessage('गेट प्रवेश स्थिति का केंद्रीय डेटाबेस से सत्यापन जारी है...');
        }
      } else {
        if (initialFound.kitCollected) {
          if (soundEnabled) playSound('duplicate');
          setScanStatus('ALREADY_COLLECTED');
          setStatusMessage(`⚠️ पूर्व में वितरित! यह किट ${initialFound.collectedBy || 'अन्य काउंटर'} द्वारा ${initialFound.kitCollectedAt || 'पूर्व में'} सौंपी जा चुकी है।`);
        } else {
          setScanStatus('SUCCESS');
          setStatusMessage('धावक सत्यापन पूर्ण! कृपया टी-शर्ट साइज़ की पुष्टि कर किट सुपुर्द करें।');
        }
      }
    }

    // 🚀 ULTRA-FAST PATH 2: Background Central Database Verification & Reconciliation
    const token = sessionStorage.getItem('rajpol_admin_token');
    let centralUnavailable = false;
    try {
      const res = await fetch(`/api/expo/runner?q=${encodeURIComponent(targetBibOrQuery)}`, {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });

      if (reqId !== verifyReqIdRef.current) return;

      if (res.ok) {
        const data = await res.json();
        if (reqId !== verifyReqIdRef.current) return;
        if (data.success && data.runner) {
          const dbRunner = data.runner;
          const resolvedBibUpper = String(dbRunner.bibNumber || dbRunner.bib_number || initialFound?.bibNumber || targetBibOrQuery).toUpperCase();
          if (String(scannedRunnerRef.current?.bibNumber || '').toUpperCase() !== resolvedBibUpper) {
            resetHandoverVerification();
          }
          // Central DB is the authoritative source of truth for kit collection
          const isCollectedInDb = Boolean(
            dbRunner.kitCollected || 
            dbRunner.kit_collected
          );
          const dbCollectedAt = isCollectedInDb ? (dbRunner.kitCollectedAt || dbRunner.kit_collected_at) : null;
          const dbCollectedBy = isCollectedInDb ? (dbRunner.collectedBy || dbRunner.collected_by) : null;

          // Reconcile client cache with central server truth (preserving pending offline handovers)
          const bibKey = (dbRunner.bibNumber || dbRunner.bib_number || targetBibOrQuery).toUpperCase();
          const pendingOffline = getPendingOfflineHandover(bibKey);
          try {
            const collectedKits = JSON.parse(localStorage.getItem('rpm_collected_kits') || '{}');
            if (!isCollectedInDb && !pendingOffline) {
              if (collectedKits[bibKey]) {
                delete collectedKits[bibKey];
                localStorage.setItem('rpm_collected_kits', JSON.stringify(collectedKits));
              }
            } else if (isCollectedInDb) {
              collectedKits[bibKey] = { time: dbCollectedAt || 'पूर्व में', by: dbCollectedBy || 'काउंटर' };
              localStorage.setItem('rpm_collected_kits', JSON.stringify(collectedKits));
            }
          } catch (cacheErr) {
            console.warn('Cache reconciliation error:', cacheErr);
          }

          const effectiveCollected = isCollectedInDb || Boolean(pendingOffline);
          const effectiveCollectedAt = isCollectedInDb ? dbCollectedAt : (pendingOffline?.queuedAt ? 'ऑफलाइन कतार' : null);
          const effectiveCollectedBy = isCollectedInDb ? dbCollectedBy : (pendingOffline?.counterName || pendingOffline?.operatorName || null);

          const updatedRunner = {
            id: dbRunner.id || initialFound?.id,
            bibNumber: dbRunner.bibNumber || dbRunner.bib_number || initialFound?.bibNumber,
            fullName: dbRunner.fullName || dbRunner.full_name || initialFound?.fullName,
            categoryName: dbRunner.categoryName || dbRunner.category_name || initialFound?.categoryName,
            districtId: dbRunner.districtId || dbRunner.district_id || initialFound?.districtId,
            districtName: dbRunner.districtName || dbRunner.district_name || initialFound?.districtName,
            venueType: dbRunner.venueType || dbRunner.venue_type || initialFound?.venueType,
            tshirtSize: (!isJaipurDistrict(dbRunner.districtId || dbRunner.district_id, dbRunner.districtName || dbRunner.district_name) || dbRunner.tshirtSize === 'N/A' || dbRunner.tshirt_size === 'N/A') ? 'N/A' : (dbRunner.tshirtSize || dbRunner.tshirt_size || initialFound?.tshirtSize || 'M').toUpperCase(),
            bloodGroup: dbRunner.bloodGroup || dbRunner.blood_group || initialFound?.bloodGroup,
            medicalCondition: dbRunner.medicalCondition || dbRunner.medical_condition || initialFound?.medicalCondition,
            mobile: dbRunner.maskedMobile || dbRunner.masked_mobile || initialFound?.mobile,
            kitCollected: effectiveCollected,
            kit_collected: effectiveCollected,
            kitCollectedAt: effectiveCollectedAt,
            kit_collected_at: effectiveCollectedAt,
            collectedBy: effectiveCollectedBy,
            collected_by: effectiveCollectedBy,
            rfidTagId: dbRunner.rfidTagId || dbRunner.rfid_tag_id || initialFound?.rfidTagId
          };

          const { isMismatch, districtDisplayName } = checkDistrictMismatch(updatedRunner, currentUser);
          updatedRunner.isDistrictMismatch = isMismatch;
          updatedRunner.districtDisplayName = districtDisplayName;
          setScannedRunner(updatedRunner);

          if (isMismatch) {
            if (soundEnabled) playSound('duplicate');
            setScanStatus('DISTRICT_MISMATCH');
            setStatusMessage('⚠️ धावक पंजीकरण विवरण की जाँच करें।');
            return;
          }

          if (terminalMode === 'gate') {
            const localGateMarker = getLocalGateAdmitted(updatedRunner.bibNumber);
            const isGateEntered = Boolean(dbRunner.gate_entered || dbRunner.gateEntered || localGateMarker);
            if (isGateEntered) {
              if (soundEnabled) playSound('duplicate');
              setScanStatus('GATE_ALREADY_ENTERED');
              setStatusMessage(`⚠️ पूर्व में प्रवेशित! यह धावक पहले ही ${dbRunner.gate_entry_time || localGateMarker?.time || 'गेट'} पर प्रवेश ले चुका है।`);
            } else {
              await handleApproveGateEntry(updatedRunner, reqId);
            }
          } else {
            if (effectiveCollected) {
              if (soundEnabled) playSound('duplicate');
              setScanStatus('ALREADY_COLLECTED');
              setStatusMessage(`⚠️ पूर्व में वितरित! यह किट ${effectiveCollectedBy || 'अन्य काउंटर'} द्वारा ${effectiveCollectedAt || 'पूर्व में'} सौंपी जा चुकी है।`);
            } else {
              if (soundEnabled && scanStatus !== 'SUCCESS') playSound('success');
              setScanStatus('SUCCESS');
              setStatusMessage('धावक सत्यापन पूर्ण! कृपया टी-शर्ट साइज़ की पुष्टि कर किट सुपुर्द करें।');
            }
          }
          return;
        }
      } else if (res.status === 404) {
        if (reqId !== verifyReqIdRef.current) return;
        // Anti-Fraud: If central DB confirms runner record DOES NOT exist, immediately invalidate pass!
        if (soundEnabled) playSound('error');
        setScanStatus('INVALID');
        setStatusMessage(`अमान्य ई-पास! बिब ("${targetBibOrQuery}") के लिए कोई वैध पंजीकरण नहीं मिला।`);
        setScannedRunner(null);
        resetHandoverVerification();
        return;
      } else if (!res.ok) {
        centralUnavailable = true;
      }
    } catch (apiErr) {
      centralUnavailable = true;
      console.warn('Server background sync note:', apiErr);
    } finally {
      if (reqId === verifyReqIdRef.current) {
        setIsSearching(false);
      }
    }

    if (reqId !== verifyReqIdRef.current) return;

    // Check Gate Marshal offline cache in gate mode for BOTH JSON QR and plain-bib input
    if (terminalMode === 'gate' && (centralUnavailable || !initialFound)) {
      try {
        const cachedGate = JSON.parse(localStorage.getItem('rpm_gate_cache') || '[]');
        const resolvedLookupBib = String(initialFound?.bibNumber || targetBibOrQuery).trim().toUpperCase();
        const localMarker = getLocalGateAdmitted(resolvedLookupBib);
        const match = cachedGate.find(item =>
          (item.bib && item.bib.toUpperCase() === resolvedLookupBib) ||
          (item.qr && item.qr === targetBibOrQuery)
        );
        if (match) {
          const offlineRunner = initialFound || {
            id: match.bib,
            bibNumber: match.bib,
            fullName: `Bib ${match.bib} (ऑफलाइन कैश)`,
            categoryId: match.cat,
            categoryName: match.cat ? match.cat.toUpperCase() : 'Marathon',
            districtName: 'जयपुर',
            gate_entered: match.gate
          };
          setScannedRunner(offlineRunner);
          const matchMarker = getLocalGateAdmitted(match.bib) || localMarker;
          if (match.gate || matchMarker) {
            if (soundEnabled) playSound('duplicate');
            setScanStatus('GATE_ALREADY_ENTERED');
            setStatusMessage(`⚠️ पूर्व में प्रवेशित (ऑफलाइन कैश)! Bib ${match.bib} पहले ही प्रवेश ले चुका है।`);
          } else {
            await handleApproveGateEntry(offlineRunner, reqId);
          }
          return;
        }
        if (localMarker) {
          const enteredRunner = initialFound || {
            id: null,
            bibNumber: resolvedLookupBib,
            fullName: `Bib ${resolvedLookupBib}`,
            categoryName: 'Marathon',
            districtName: 'जयपुर',
            gate_entered: true
          };
          setScannedRunner(enteredRunner);
          if (soundEnabled) playSound('duplicate');
          setScanStatus('GATE_ALREADY_ENTERED');
          setStatusMessage(`⚠️ पूर्व में प्रवेशित (ऑफलाइन लॉग)! Bib ${resolvedLookupBib} पहले ही ${localMarker.time} पर प्रवेश ले चुका है।`);
          return;
        }
        if (!gateCacheCompleteRef.current) {
          const unknownRunner = initialFound || {
            id: null,
            bibNumber: resolvedLookupBib,
            fullName: `Bib ${resolvedLookupBib} (ऑफलाइन स्थिति अज्ञात)`,
            categoryName: 'ऑफलाइन कैश अपूर्ण',
            districtName: 'जयपुर'
          };
          setScannedRunner(unknownRunner);
          if (soundEnabled) playSound('duplicate');
          setScanStatus('GATE_UNKNOWN');
          setStatusMessage(`⚠️ ऑफलाइन कैश में Bib "${resolvedLookupBib}" नहीं मिला (कैश अधूरा हो सकता है)। कृपया मैन्युअल जांच के बाद प्रवेश स्वीकृत करें।`);
          return;
        }
        if (initialFound && gateCacheCompleteRef.current) {
          if (soundEnabled) playSound('error');
          setScanStatus('INVALID');
          setStatusMessage(`अमान्य ई-पास! पूर्ण गेट कैश में बिब ("${targetBibOrQuery}") नहीं मिला।`);
          setScannedRunner(null);
          return;
        }
      } catch {}
    }

    // If neither local cache nor central server found the runner
    if (!initialFound) {
      if (soundEnabled) playSound('error');
      setScanStatus('INVALID');
      setStatusMessage(`❌ धावक रिकॉर्ड नहीं मिला ("${targetBibOrQuery}")। कृपया ई-पास या बिब पुनः जांचें।`);
      setScannedRunner(null);
    }
    setIsSearching(false);
  };
  handleVerifyRunnerRef.current = handleVerifyRunner;

  // Smart Handover Verification Handlers
  const handleSendHandoverOtp = async () => {
    if (!scannedRunner) return;
    if (!handoverCaptchaText.trim()) {
      setHandoverOtpError('कृपया सुरक्षा कैप्चा (CAPTCHA) दर्ज करें।');
      return;
    }
    const targetBib = String(scannedRunner.bibNumber || '').trim().toUpperCase();
    const sendGen = ++otpSendGenRef.current;
    const isCurrentOtpSend = () => (
      sendGen === otpSendGenRef.current &&
      String(scannedRunnerRef.current?.bibNumber || '').trim().toUpperCase() === targetBib
    );
    setIsSendingHandoverOtp(true);
    setHandoverOtpError('');
    setHandoverOtpSuccess('');
    const token = sessionStorage.getItem('rajpol_admin_token');

    try {
      const res = await fetch('/api/expo/handover-otp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          bibNumber: scannedRunner.bibNumber,
          captchaToken: handoverCaptchaToken,
          captchaText: handoverCaptchaText.trim()
        })
      });
      const data = await res.json();
      if (!isCurrentOtpSend()) {
        if (sendGen === otpSendGenRef.current) setIsSendingHandoverOtp(false);
        return;
      }
      setIsSendingHandoverOtp(false);

      if (res.ok && data.success) {
        setHandoverOtpSent(true);
        setHandoverOtpCountdown(60);
        if (data.simulatedOtp) {
          setSimulatedHandoverOtp(String(data.simulatedOtp));
        }
        setHandoverOtpSuccess(data.message || `OTP भेजा गया (+91 ${data.maskedMobile || ''})`);
      } else {
        setHandoverCaptchaRefresh((k) => k + 1);
        setHandoverOtpError(data.error || 'OTP भेजने में त्रुटि।');
      }
    } catch (e) {
      if (!isCurrentOtpSend()) {
        if (sendGen === otpSendGenRef.current) setIsSendingHandoverOtp(false);
        return;
      }
      setIsSendingHandoverOtp(false);
      setHandoverCaptchaRefresh((k) => k + 1);
      setHandoverOtpError('सर्वर से संपर्क नहीं हो सका।');
    }
  };

  const handleVerifyHandoverOtp = async () => {
    if (!scannedRunner || !handoverOtpInput || handoverOtpInput.trim().length < 6) {
      setHandoverOtpError('कृपया 6-अंकीय OTP दर्ज करें।');
      return;
    }
    const targetBib = String(scannedRunner.bibNumber || '').trim().toUpperCase();
    const verifyGen = ++otpVerifyGenRef.current;
    const isCurrentOtpVerify = () => (
      verifyGen === otpVerifyGenRef.current &&
      String(scannedRunnerRef.current?.bibNumber || '').trim().toUpperCase() === targetBib
    );
    setIsVerifyingHandoverOtp(true);
    setHandoverOtpError('');
    setHandoverOtpSuccess('');
    const token = sessionStorage.getItem('rajpol_admin_token');

    try {
      const res = await fetch('/api/expo/handover-otp/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          bibNumber: scannedRunner.bibNumber,
          otp: handoverOtpInput.trim()
        })
      });
      const data = await res.json();
      if (!isCurrentOtpVerify()) {
        if (verifyGen === otpVerifyGenRef.current) setIsVerifyingHandoverOtp(false);
        return;
      }
      setIsVerifyingHandoverOtp(false);

      if (res.ok && data.success && data.verificationToken) {
        setHandoverVerification({
          verified: true,
          mode: 'OTP',
          token: data.verificationToken,
          runnerBib: targetBib
        });
        setHandoverOtpSuccess('✓ OTP सत्यापित! किट हैंडओवर अनलॉक।');
        if (soundEnabled) playSound('success');
      } else {
        setHandoverOtpError(data.error || 'गलत OTP! पुनः प्रयास करें।');
        if (soundEnabled) playSound('duplicate');
      }
    } catch (e) {
      if (!isCurrentOtpVerify()) {
        if (verifyGen === otpVerifyGenRef.current) setIsVerifyingHandoverOtp(false);
        return;
      }
      setIsVerifyingHandoverOtp(false);
      setHandoverOtpError('सत्यापन सर्वर से संपर्क नहीं हो सका।');
    }
  };

  // Handover Execution
  const handleHandoverKit = async () => {
    const handoverTarget = scannedRunner;
    if (!handoverTarget) return;
    if (handoverTarget.kitCollected || handoverTarget.kit_collected || scanStatus === 'ALREADY_COLLECTED') {
      alert("⚠️ यह किट पूर्व में ही वितरित की जा चुकी है! पुनः वितरण प्रतिबंधित है।");
      return;
    }
    const currentBibUpper = String(handoverTarget.bibNumber || '').trim().toUpperCase();
    if (!currentBibUpper || inFlightHandoverBibsRef.current.has(currentBibUpper)) {
      return;
    }
    if (getPendingOfflineHandover(currentBibUpper)) {
      alert("⚠️ इस धावक की किट हैंडओवर पहले से ऑफलाइन कतार में लंबित है। कृपया पहले सिंक/सत्यापन पूरा करें।");
      return;
    }
    if (!handoverVerification.verified || handoverVerification.runnerBib !== currentBibUpper) {
      alert("⚠️ किट सुपुर्दगी से पूर्व वर्तमान धावक के पंजीकृत मोबाइल पर OTP सत्यापित करना अनिवार्य है।");
      return;
    }

    let token = '';
    try {
      token = sessionStorage.getItem('rajpol_admin_token') || '';
    } catch (storageReadErr) {
      console.error('Admin token read failed:', storageReadErr);
      setScanStatus('INVALID');
      setStatusMessage('❌ सत्र टोकन पढ़ने में त्रुटि! कृपया पुनः लॉगिन कर प्रयास करें।');
      return;
    }

    const handoverOpId = ++activeHandoverOpIdRef.current;
    const isSameDisplayedBib = () => String(scannedRunnerRef.current?.bibNumber || '').trim().toUpperCase() === currentBibUpper;
    const isCurrentOp = () => handoverOpId === activeHandoverOpIdRef.current && isSameDisplayedBib();
    const nowStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    const operatorStr = `${currentUser?.counterName || 'काउंटर-01'} [${currentUser?.fullName || 'वॉलंटियर'}]`;
    const assignedPhysicalBib = physicalBibInput.trim().toUpperCase();
    const resolvedRfidTag = assignedPhysicalBib ? `RFID-${assignedPhysicalBib}` : `RFID-${handoverTarget.bibNumber}`;
    const handoverToken = handoverVerification.token || undefined;
    const handoverPickupBy = pickupBy.trim() || undefined;

    inFlightHandoverBibsRef.current.add(currentBibUpper);
    setIsHandingOver(true);

    const markLocalKitCollected = (details = null) => {
      try {
        const collectedKits = JSON.parse(localStorage.getItem('rpm_collected_kits') || '{}');
        const existingKit = collectedKits[currentBibUpper] || {};
        const recTime = details ? (details.time ?? existingKit.time ?? handoverTarget.kitCollectedAt ?? null) : nowStr;
        const recBy = details ? (details.by ?? existingKit.by ?? handoverTarget.collectedBy ?? null) : operatorStr;
        const recPhysBib = details ? (details.physicalBibNumber ?? existingKit.physicalBibNumber ?? handoverTarget.physicalBibNumber ?? null) : (assignedPhysicalBib || null);
        collectedKits[currentBibUpper] = { time: recTime, by: recBy, physicalBibNumber: recPhysBib };
        localStorage.setItem('rpm_collected_kits', JSON.stringify(collectedKits));

        const saved = localStorage.getItem('rpm_registrations');
        const list = saved ? JSON.parse(saved) : [];
        const updated = list.map(r => {
          if (r.id === handoverTarget.id || (r.bibNumber && r.bibNumber.toUpperCase() === currentBibUpper)) {
            return {
              ...r,
              kitCollected: true,
              kit_collected: true,
              bibCollected: true,
              physicalBibNumber: recPhysBib || r.physicalBibNumber || null,
              kitCollectedAt: recTime || r.kitCollectedAt || null,
              collectedBy: recBy || r.collectedBy || null
            };
          }
          return r;
        });
        localStorage.setItem('rpm_registrations', JSON.stringify(updated));
      } catch (e) {
        console.warn('Local handover storage error:', e);
      }
    };

    // 2. Sync with Central Server API
    try {
      const res = await fetch('/api/expo/handover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          runnerId: handoverTarget.id,
          bibNumber: handoverTarget.bibNumber,
          physicalBibNumber: assignedPhysicalBib || undefined,
          rfidTagId: resolvedRfidTag,
          pickupBy: handoverPickupBy,
          operatorName: currentUser?.fullName || 'वॉलंटियर',
          counterName: currentUser?.counterName || 'काउंटर-01',
          verificationToken: handoverToken
        })
      });

      if (res.status >= 500 || res.status === 429) {
        throw new Error(`Retryable handover HTTP ${res.status}`);
      }
      const data = await res.json().catch(() => ({}));
      if (handoverOpId === activeHandoverOpIdRef.current) {
        setIsHandingOver(false);
      }

      if (data.alreadyCollected || !data.success || res.status === 409) {
        if (data.alreadyCollected) {
          const rColl = data.runner || {};
          const confirmedAt = rColl.kitCollectedAt || rColl.kit_collected_at || handoverTarget.kitCollectedAt || null;
          const confirmedBy = rColl.collectedBy || rColl.collected_by || handoverTarget.collectedBy || null;
          markLocalKitCollected({
            time: confirmedAt,
            by: confirmedBy,
            physicalBibNumber: rColl.physicalBibNumber || rColl.physical_bib_number || null
          });
          setCounterRoster(prev => prev.map(r => {
            if (r.id === handoverTarget.id || (r.bibNumber && r.bibNumber.toUpperCase() === currentBibUpper)) {
              return {
                ...r,
                kitCollected: true,
                kit_collected: true,
                kitCollectedAt: confirmedAt || r.kitCollectedAt || null,
                collectedBy: confirmedBy || r.collectedBy || null
              };
            }
            return r;
          }));
          try {
            const offlineQ = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]');
            const nextQ = offlineQ.filter(it => String(it?.bibNumber || '').trim().toUpperCase() !== currentBibUpper);
            if (nextQ.length !== offlineQ.length) {
              localStorage.setItem('rpm_offline_handover_queue', JSON.stringify(nextQ));
              setOfflineHandoverCount(nextQ.length);
              setHandoverConflicts(nextQ.filter(it => it && it.needsCorrection));
            }
          } catch {}
        }
        if (isCurrentOp()) {
          if (soundEnabled) playSound('duplicate');
          if (data.alreadyCollected) {
            setScanStatus('ALREADY_COLLECTED');
            const rColl = data.runner || {};
            resetHandoverVerification();
            setScannedRunner(prev => ({
              ...prev,
              kitCollected: true,
              kit_collected: true,
              kitCollectedAt: rColl.kitCollectedAt || rColl.kit_collected_at || prev?.kitCollectedAt || null,
              collectedBy: rColl.collectedBy || rColl.collected_by || prev?.collectedBy || null
            }));
          } else {
            setScanStatus('INVALID');
          }
          setStatusMessage(data.error || data.message || `⚠️ पूर्व में वितरित! यह किट पहले ही सौंपी जा चुकी है।`);
        }
        return;
      }

      const sizeText = (handoverTarget.tshirtSize && handoverTarget.tshirtSize !== 'N/A') ? ` • साइज ${handoverTarget.tshirtSize}` : '';
      const bibText = assignedPhysicalBib ? ` • फिजिकल बिब #${assignedPhysicalBib}` : '';
      const defaultSuccessMsg = `✅ किट व RFID बिब सफलतापूर्वक हैंडओवर! (${handoverTarget.fullName}${bibText}${sizeText})`;

      if (data.success) {
        markLocalKitCollected();
        try {
          const offlineQ = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]');
          const nextQ = offlineQ.filter(it => String(it?.bibNumber || '').trim().toUpperCase() !== currentBibUpper);
          if (nextQ.length !== offlineQ.length) {
            localStorage.setItem('rpm_offline_handover_queue', JSON.stringify(nextQ));
            setOfflineHandoverCount(nextQ.length);
            setHandoverConflicts(nextQ.filter(it => it && it.needsCorrection));
          }
        } catch {}
        if (isCurrentOp()) {
          if (soundEnabled) playSound('success');
          setStatusMessage(data.message || defaultSuccessMsg);
          resetHandoverVerification();
          setScanStatus('SUCCESS_HANDED_OVER');
          setScannedRunner(prev => ({
            ...prev,
            kitCollected: true,
            kit_collected: true,
            physicalBibNumber: data?.runner?.physicalBibNumber || assignedPhysicalBib || null,
            rfidTagId: data?.runner?.rfidTagId || resolvedRfidTag,
            kitCollectedAt: data?.runner?.kitCollectedAt || data?.runner?.kit_collected_at || nowStr,
            collectedBy: data?.runner?.collectedBy || data?.runner?.collected_by || operatorStr
          }));
        }
        const newRecord = {
          id: `kit_${Date.now()}_${handoverTarget.bibNumber}`,
          type: "KIT_HANDOVER",
          bibNumber: handoverTarget.bibNumber,
          physicalBibNumber: data?.runner?.physicalBibNumber || assignedPhysicalBib || null,
          fullName: handoverTarget.fullName,
          gender: handoverTarget.gender || "-",
          categoryName: handoverTarget.categoryName,
          districtName: handoverTarget.districtName || "जयपुर",
          tshirtSize: handoverTarget.tshirtSize || "N/A",
          rfidTagId: resolvedRfidTag,
          timestamp: new Date().toISOString(),
          operatorInfo: operatorStr,
          statusLabel: "किट हैंडओवर पूर्ण"
        };
        setVolunteerScans(prev => [newRecord, ...prev.filter(x => x.bibNumber !== handoverTarget.bibNumber)]);
        setCounterRoster(prev => prev.map(r => {
          if (r.id === handoverTarget.id || (r.bibNumber && r.bibNumber.toUpperCase() === currentBibUpper)) {
            return { ...r, kitCollected: true, kitCollectedAt: new Date().toISOString(), collectedBy: operatorStr };
          }
          return r;
        }));
        setCounterStats(prev => ({
          ...prev,
          myCounterKits: (prev.myCounterKits || 0) + 1,
          totalKitsDistributed: (prev.totalKitsDistributed || 0) + 1,
          pendingKits: Math.max(0, (prev.pendingKits || 1) - 1)
        }));
        fetchStats();
        fetchVolunteerHistory();
      }
    } catch (err) {
      if (handoverOpId === activeHandoverOpIdRef.current) {
        setIsHandingOver(false);
      }
      let persistedOffline = false;
      try {
        const offlineQ = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]');
        const nextItem = {
          queueId: createQueueId(),
          runnerId: handoverTarget.id,
          bibNumber: handoverTarget.bibNumber,
          physicalBibNumber: assignedPhysicalBib || undefined,
          rfidTagId: resolvedRfidTag,
          pickupBy: handoverPickupBy,
          operatorName: currentUser?.fullName || 'वॉलंटियर',
          counterName: currentUser?.counterName || 'काउंटर-01',
          verificationToken: handoverToken,
          queuedAt: new Date().toISOString()
        };
        const existingIdx = offlineQ.findIndex(it => it?.needsCorrection && String(it?.bibNumber || '').trim().toUpperCase() === currentBibUpper);
        if (existingIdx !== -1) {
          offlineQ[existingIdx] = { ...nextItem, queueId: offlineQ[existingIdx].queueId || nextItem.queueId };
        } else {
          offlineQ.push(nextItem);
        }
        localStorage.setItem('rpm_offline_handover_queue', JSON.stringify(offlineQ));
        setOfflineHandoverCount(offlineQ.length);
        setHandoverConflicts(offlineQ.filter(it => it && it.needsCorrection));
        persistedOffline = true;
      } catch (storageErr) {
        console.error('Offline handover queue persistence failed:', storageErr);
      }
      if (!persistedOffline) {
        if (isCurrentOp()) {
          if (soundEnabled) playSound('error');
          setScanStatus('INVALID');
          setStatusMessage('❌ ऑफलाइन स्टोरेज में सहेजने में विफल! ब्राउज़र स्टोरेज पूर्ण/अवरुद्ध है, कृपया नेटवर्क बहाल कर पुनः प्रयास करें।');
        }
        return;
      }
      markLocalKitCollected();
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        scheduleOfflineRetry(true);
      }
      const sizeText = (handoverTarget.tshirtSize && handoverTarget.tshirtSize !== 'N/A') ? ` • साइज ${handoverTarget.tshirtSize}` : '';
      if (isCurrentOp()) {
        if (soundEnabled) playSound('success');
        setStatusMessage(`ऑफलाइन कतार में सहेजा गया (नेट आते ही सिंक होगा): ${handoverTarget.fullName}${sizeText}`);
        resetHandoverVerification();
        setScanStatus('SUCCESS_HANDED_OVER');
        setScannedRunner(prev => ({
          ...prev,
          kitCollected: true,
          kitCollectedAt: nowStr,
          collectedBy: operatorStr
        }));
      }
      const newRecord = {
        id: `kit_${Date.now()}_${handoverTarget.bibNumber}`,
        type: "KIT_HANDOVER",
        bibNumber: handoverTarget.bibNumber,
        fullName: handoverTarget.fullName,
        gender: handoverTarget.gender || "-",
        categoryName: handoverTarget.categoryName,
        districtName: handoverTarget.districtName || "जयपुर",
        tshirtSize: handoverTarget.tshirtSize || "N/A",
        rfidTagId: resolvedRfidTag,
        timestamp: new Date().toISOString(),
        operatorInfo: operatorStr,
        statusLabel: "ऑफलाइन सहेजा गया (Sync Pending)"
      };
      setVolunteerScans(prev => [newRecord, ...prev.filter(x => x.bibNumber !== handoverTarget.bibNumber)]);
      setCounterRoster(prev => prev.map(r => {
        if (r.id === handoverTarget.id || (r.bibNumber && r.bibNumber.toUpperCase() === currentBibUpper)) {
          return { ...r, kitCollected: true, kitCollectedAt: nowStr, collectedBy: operatorStr };
        }
        return r;
      }));
      setCounterStats(prev => ({
        ...prev,
        myCounterKits: (prev.myCounterKits || 0) + 1,
        totalKitsDistributed: (prev.totalKitsDistributed || 0) + 1,
        pendingKits: Math.max(0, (prev.pendingKits || 1) - 1)
      }));
    } finally {
      inFlightHandoverBibsRef.current.delete(currentBibUpper);
    }
  };

  // Select runner directly from bottom table / roster
  const handleSelectRunnerFromList = (runner) => {
    if (!runner) return;
    const reqId = ++verifyReqIdRef.current;
    setIsSearching(false);
    const pendingOffline = getPendingOfflineHandover(runner.bibNumber);
    const isCollected = Boolean(runner.kitCollected || runner.kit_collected || pendingOffline);
    const collectedAt = (runner.kitCollected || runner.kit_collected)
      ? (runner.kitCollectedAt || runner.kit_collected_at)
      : (pendingOffline ? 'ऑफलाइन कतार' : null);
    const collectedBy = (runner.kitCollected || runner.kit_collected)
      ? (runner.collectedBy || runner.collected_by)
      : (pendingOffline?.counterName || pendingOffline?.operatorName || null);

    const targetBibUpper = String(runner.bibNumber || '').trim().toUpperCase();
    if (String(scannedRunnerRef.current?.bibNumber || '').trim().toUpperCase() !== targetBibUpper) {
      resetHandoverVerification();
    }

    if (!isCollected && runner.bibNumber) {
      // Purge any stale optimistic cache for this runner
      try {
        const stored = JSON.parse(localStorage.getItem('rpm_collected_kits') || '{}');
        const bibKey = runner.bibNumber.toUpperCase();
        if (stored[bibKey]) {
          delete stored[bibKey];
          localStorage.setItem('rpm_collected_kits', JSON.stringify(stored));
        }
      } catch (cacheErr) {
        console.warn('Cache clear note:', cacheErr);
      }
    }

    const selectedRunnerObj = {
      id: runner.id,
      bibNumber: runner.bibNumber,
      physicalBibNumber: runner.physicalBibNumber || null,
      fullName: runner.fullName,
      categoryName: runner.categoryName,
      districtName: runner.districtName,
      tshirtSize: runner.tshirtSize,
      bloodGroup: runner.bloodGroup || 'B+',
      medicalCondition: 'सामान्य (Fit)',
      kitCollected: isCollected,
      kit_collected: isCollected,
      kitCollectedAt: isCollected ? collectedAt : null,
      kit_collected_at: isCollected ? collectedAt : null,
      collectedBy: isCollected ? collectedBy : null,
      collected_by: isCollected ? collectedBy : null,
      mobile: runner.maskedMobile || runner.mobile || '',
      rfidTagId: runner.rfidTagId || `RFID-${runner.bibNumber}`,
      gate_entered: Boolean(runner.gate_entered || runner.gateEntered)
    };
    setScannedRunner(selectedRunnerObj);
    setSearchQuery(runner.bibNumber);
    if (terminalMode === 'gate') {
      const localMarker = getLocalGateAdmitted(targetBibUpper);
      const cachedAdmitted = !localMarker && getCachedGateAdmitted(targetBibUpper);
      if (selectedRunnerObj.gate_entered || localMarker || cachedAdmitted) {
        if (soundEnabled) playSound('duplicate');
        setScanStatus('GATE_ALREADY_ENTERED');
        setStatusMessage(`⚠️ पूर्व में प्रवेशित! Bib ${runner.bibNumber} पहले ही प्रवेश ले चुका है।`);
      } else {
        setScanStatus('GATE_PENDING');
        setStatusMessage(`गेट प्रवेश सत्यापन जारी (${runner.fullName})...`);
        void handleApproveGateEntry(selectedRunnerObj, reqId);
      }
    } else if (isCollected) {
      if (soundEnabled) playSound('duplicate');
      setScanStatus('ALREADY_COLLECTED');
      setStatusMessage(`⚠️ पूर्व में वितरित! यह किट ${collectedBy || 'काउंटर'} द्वारा ${collectedAt ? `(${collectedAt}) ` : ''}सुपुर्द की जा चुकी है।`);
    } else {
      if (soundEnabled) playSound('success');
      setScanStatus('SUCCESS');
      setStatusMessage(`धावक विवरण चयनित (${runner.fullName})! कृपया टी-शर्ट साइज़ की पुष्टि कर किट सुपुर्द करें।`);
    }
    const el = document.getElementById('scanned-runner-details-card');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      window.scrollTo({ top: 350, behavior: 'smooth' });
    }
  };

  // Gate Entry Execution (Race Day Mode)
  const handleApproveGateEntry = async (runner, expectedReqId = null) => {
    const target = runner || scannedRunner;
    if (!target) return;
    const bibKey = String(target.bibNumber || '').trim().toUpperCase();
    if (!bibKey) return;
    const existingInFlight = inFlightGateBibsRef.current.get(bibKey);
    if (existingInFlight) {
      existingInFlight.latestReqId = expectedReqId;
      await existingInFlight.promise;
      return;
    }
    const flightEntry = { latestReqId: expectedReqId, promise: null };
    const isCurrentCard = () => flightEntry.latestReqId === null || flightEntry.latestReqId === verifyReqIdRef.current;
    const runApproval = async () => {
    try {
      const localMarker = getLocalGateAdmitted(bibKey);
      const cachedAdmitted = !localMarker && getCachedGateAdmitted(bibKey);
      if (localMarker || cachedAdmitted) {
        if (isCurrentCard()) {
          if (soundEnabled) playSound('duplicate');
          setScanStatus('GATE_ALREADY_ENTERED');
          setStatusMessage(localMarker
            ? `⚠️ पूर्व में प्रवेशित (ऑफलाइन लॉग)! Bib ${target.bibNumber} पहले ही ${localMarker.time} पर प्रवेश ले चुका है।`
            : `⚠️ पूर्व में प्रवेशित (ऑफलाइन कैश)! Bib ${target.bibNumber} पहले ही प्रवेश ले चुका है।`);
        }
        return;
      }
      const token = sessionStorage.getItem('rajpol_admin_token');

      try {
        const res = await fetch('/api/expo/gate-entry', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            runnerId: target.id,
            bibNumber: target.bibNumber,
            gateName: currentUser?.counterName || 'अल्बर्ट हॉल मुख्य प्रवेश गेट',
            marshalName: currentUser?.fullName || 'गेट मार्शल'
          })
        });
        if (res.status >= 500 || res.status === 429) {
          throw new Error(`Retryable gate HTTP ${res.status}`);
        }
        const data = await res.json().catch(() => ({}));
        if (data.status === 'ALREADY_ENTERED') {
          markGateCacheAdmitted(target.bibNumber, target.categoryId);
          if (isCurrentCard()) {
            if (soundEnabled) playSound('duplicate');
            setScanStatus('GATE_ALREADY_ENTERED');
            setStatusMessage(data.message || `⚠️ पूर्व में प्रवेशित! Bib ${target.bibNumber} पहले ही प्रवेश ले चुका है।`);
          }
          return;
        }
        if (!res.ok || !data.success) {
          if (isCurrentCard()) {
            if (soundEnabled) playSound('error');
            setScanStatus('INVALID');
            setStatusMessage(data.message || data.error || `❌ गेट प्रवेश अस्वीकृत (HTTP ${res.status})`);
          }
          return;
        }
        markGateCacheAdmitted(target.bibNumber, target.categoryId);
        if (isCurrentCard()) {
          if (soundEnabled) playSound('success');
          setScanStatus('GATE_APPROVED');
          setStatusMessage(`✓ गेट प्रवेश स्वीकृत: ${target.fullName} (Bib: ${target.bibNumber})`);
        }
        const newGateRecord = {
          id: `gate_${Date.now()}_${target.bibNumber}`,
          type: "GATE_ENTRY",
          bibNumber: target.bibNumber,
          fullName: target.fullName,
          gender: target.gender || "-",
          categoryName: target.categoryName || "प्रवेश द्वार",
          districtName: target.districtName || "जयपुर",
          tshirtSize: "N/A",
          rfidTagId: "-",
          timestamp: new Date().toISOString(),
          operatorInfo: currentUser?.counterName || "गेट स्टेशन",
          statusLabel: "गेट प्रवेश अधिकृत"
        };
        setVolunteerScans(prev => [newGateRecord, ...prev.filter(x => !(x.type === "GATE_ENTRY" && String(x.bibNumber || '').toUpperCase() === bibKey))]);
        setCounterStats(prev => ({
          ...prev,
          totalGateEntries: prev.totalGateEntries + 1
        }));
        fetchStats();
      } catch (e) {
        let persistedGateOffline = false;
        const queuedAt = new Date().toISOString();
        const queueId = createQueueId();
        try {
          const offlineGateQ = JSON.parse(localStorage.getItem('rpm_offline_gate_queue') || '[]');
          offlineGateQ.push({
            queueId,
            runnerId: target.id,
            bibNumber: target.bibNumber,
            gateName: currentUser?.counterName || 'अल्बर्ट हॉल मुख्य प्रवेश गेट',
            marshalName: currentUser?.fullName || 'गेट मार्शल',
            queuedAt
          });
          localStorage.setItem('rpm_offline_gate_queue', JSON.stringify(offlineGateQ));
          setOfflineGateCount(offlineGateQ.length);
          persistedGateOffline = true;
        } catch (storageErr) {
          console.error('Offline gate queue persistence failed:', storageErr);
        }
        if (!persistedGateOffline) {
          if (isCurrentCard()) {
            if (soundEnabled) playSound('error');
            setScanStatus('INVALID');
            setStatusMessage('❌ ऑफलाइन गेट प्रवेश सहेजने में विफल! ब्राउज़र स्टोरेज पूर्ण/अवरुद्ध है, कृपया पुनः प्रयास करें।');
          }
          return;
        }
        try {
          recordLocalGateAdmitted(target.bibNumber, new Date(queuedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }));
        } catch {}
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          scheduleOfflineRetry(true);
        }
        const pendingGateRecord = {
          id: `gate_offline_${queueId}`,
          type: "GATE_ENTRY",
          bibNumber: target.bibNumber,
          fullName: target.fullName,
          gender: target.gender || "-",
          categoryName: target.categoryName || "प्रवेश द्वार",
          districtName: target.districtName || "जयपुर",
          tshirtSize: "N/A",
          rfidTagId: "-",
          timestamp: queuedAt,
          operatorInfo: currentUser?.counterName || "गेट स्टेशन",
          statusLabel: "ऑफलाइन सहेजा गया (Sync Pending)"
        };
        setVolunteerScans(prev => [pendingGateRecord, ...prev.filter(x => !(x.type === "GATE_ENTRY" && String(x.bibNumber || '').toUpperCase() === bibKey))]);
        if (isCurrentCard()) {
          if (soundEnabled) playSound('success');
          setScanStatus('GATE_APPROVED');
          setStatusMessage(`✓ गेट प्रवेश (ऑफलाइन सहेजा गया): ${target.fullName} (Bib: ${target.bibNumber})`);
        }
        setCounterStats(prev => ({ ...prev, totalGateEntries: (prev.totalGateEntries || 0) + 1 }));
      }
    } finally {
      if (inFlightGateBibsRef.current.get(bibKey) === flightEntry) {
        inFlightGateBibsRef.current.delete(bibKey);
      }
    }
    };
    inFlightGateBibsRef.current.set(bibKey, flightEntry);
    flightEntry.promise = runApproval();
    await flightEntry.promise;
  };

  const scheduleOfflineRetry = (resetAttempts = false) => {
    if (!isMountedRef.current) return;
    if (resetAttempts) {
      offlineRetryAttemptRef.current = 0;
    }
    if (offlineRetryAttemptRef.current >= 5) return;
    if (offlineRetryTimerRef.current) return;
    const delayMs = Math.min(60000, 3000 * (2 ** offlineRetryAttemptRef.current));
    offlineRetryAttemptRef.current += 1;
    offlineRetryTimerRef.current = setTimeout(() => {
      offlineRetryTimerRef.current = null;
      if (!isMountedRef.current) return;
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void syncOfflineQueues();
      }
    }, delayMs);
  };

  // Preload Gate Marshal cache & auto-sync offline queues when online
  const syncOfflineQueues = async () => {
    const token = sessionStorage.getItem('rajpol_admin_token');
    if (!token) return;
    if (isSyncingQueuesRef.current) {
      resyncRequestedRef.current = true;
      return;
    }
    isSyncingQueuesRef.current = true;
    try {
      const getItemId = (it) => it?.queueId || `${it?.bibNumber || ''}_${it?.queuedAt || ''}`;
      const rawHQueue = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]');
      if (rawHQueue.length > 0) {
        const ackedIds = new Set();
        const itemMetaUpdates = new Map();
        for (const item of rawHQueue) {
          const itemId = getItemId(item);
          if (item?.needsCorrection) continue;
          try {
            const res = await fetch('/api/expo/handover', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
              body: JSON.stringify(item)
            });
            if (res.ok) {
              const okData = await res.json().catch(() => ({}));
              if (okData.success === true || okData.alreadyCollected === true) {
                ackedIds.add(itemId);
              }
            } else if (res.status === 409) {
              const errData = await res.json().catch(() => ({}));
              if (errData.alreadyCollected === true) {
                ackedIds.add(itemId);
              } else {
                itemMetaUpdates.set(itemId, {
                  needsCorrection: true,
                  conflictType: 'PHYSICAL_BIB_CONFLICT',
                  lastError: errData.error || 'फिजिकल बिब नंबर पहले से आवंटित है (409)। कृपया नया बिब दर्ज करें।'
                });
              }
            } else if (res.status === 403) {
              const errData = await res.json().catch(() => ({}));
              const errMsg = String(errData.error || '');
              const isTokenIssue = /टोकन|OTP|token|expired/i.test(errMsg);
              itemMetaUpdates.set(itemId, {
                needsCorrection: true,
                conflictType: isTokenIssue ? 'TOKEN_EXPIRED' : 'PERMISSION_DENIED',
                lastError: errMsg || (isTokenIssue
                  ? 'OTP सत्यापन टोकन की समय-सीमा समाप्त हो गई (403)। कृपया पुनः OTP सत्यापित करें।'
                  : 'अधिकार अस्वीकृत (403 Forbidden)।')
              });
            }
          } catch {}
        }
        const latestHQueue = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]');
        const nextHQueue = latestHQueue
          .filter(it => !ackedIds.has(getItemId(it)))
          .map(it => {
            const meta = itemMetaUpdates.get(getItemId(it));
            return meta ? { ...it, ...meta } : it;
          });
        localStorage.setItem('rpm_offline_handover_queue', JSON.stringify(nextHQueue));
        setOfflineHandoverCount(nextHQueue.length);
        setHandoverConflicts(nextHQueue.filter(it => it && it.needsCorrection));
        if (ackedIds.size > 0) fetchVolunteerHistory();
      }

      const rawGQueue = JSON.parse(localStorage.getItem('rpm_offline_gate_queue') || '[]');
      if (rawGQueue.length > 0) {
        const ackedGateIds = new Set();
        const ackedGateBibSet = new Set();
        const gateMetaUpdates = new Map();
        for (const item of rawGQueue) {
          const itemId = getItemId(item);
          if (item?.needsCorrection) continue;
          try {
            const res = await fetch('/api/expo/gate-entry', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
              body: JSON.stringify(item)
            });
            if (res.status >= 500 || res.status === 429) {
              continue;
            }
            const data = await res.json().catch(() => ({}));
            if (data.success === true || data.status === 'ALREADY_ENTERED') {
              ackedGateIds.add(itemId);
              const bUpper = String(item?.bibNumber || '').trim().toUpperCase();
              if (bUpper) ackedGateBibSet.add(bUpper);
            } else if (!res.ok || data.success === false) {
              gateMetaUpdates.set(itemId, {
                needsCorrection: true,
                lastError: data.message || data.error || `गेट प्रवेश अस्वीकृत (HTTP ${res.status})`
              });
            }
          } catch {}
        }
        let cachePersisted = ackedGateBibSet.size === 0;
        if (ackedGateBibSet.size > 0) {
          if (gateAdmissionsDuringLoadRef.current) {
            for (const ackBib of ackedGateBibSet) {
              gateAdmissionsDuringLoadRef.current.add(ackBib);
            }
          }
          try {
            const cachedGate = JSON.parse(localStorage.getItem('rpm_gate_cache') || '[]');
            const seenBibs = new Set();
            const nextCache = cachedGate.map(entry => {
              const eBib = String(entry?.bib || '').trim().toUpperCase();
              if (eBib) seenBibs.add(eBib);
              if (eBib && ackedGateBibSet.has(eBib) && !entry.gate) {
                return { ...entry, gate: true };
              }
              return entry;
            });
            for (const ackBib of ackedGateBibSet) {
              if (!seenBibs.has(ackBib)) {
                nextCache.push({ bib: ackBib, qr: '', cat: '', gate: true });
              }
            }
            localStorage.setItem('rpm_gate_cache', JSON.stringify(nextCache));
            setGateCacheCount(nextCache.length);
            cachePersisted = true;
          } catch {
            cachePersisted = false;
          }
        }
        if (cachePersisted && (ackedGateIds.size > 0 || gateMetaUpdates.size > 0)) {
          const latestGQueue = JSON.parse(localStorage.getItem('rpm_offline_gate_queue') || '[]');
          const nextGQueue = latestGQueue
            .filter(it => !ackedGateIds.has(getItemId(it)))
            .map(it => {
              const meta = gateMetaUpdates.get(getItemId(it));
              return meta ? { ...it, ...meta } : it;
            });
          localStorage.setItem('rpm_offline_gate_queue', JSON.stringify(nextGQueue));
          setOfflineGateCount(nextGQueue.length);
          if (ackedGateBibSet.size > 0) {
            clearLocalGateAdmitted(Array.from(ackedGateBibSet));
            fetchVolunteerHistory();
          }
        }
      }
    } catch {} finally {
      isSyncingQueuesRef.current = false;
      if (resyncRequestedRef.current) {
        resyncRequestedRef.current = false;
        void syncOfflineQueues();
      } else {
        try {
          const remH = JSON.parse(localStorage.getItem('rpm_offline_handover_queue') || '[]').some(it => it && !it.needsCorrection);
          const remG = JSON.parse(localStorage.getItem('rpm_offline_gate_queue') || '[]').some(it => it && !it.needsCorrection);
          if ((remH || remG) && isMountedRef.current && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
            scheduleOfflineRetry(false);
          } else if (!remH && !remG) {
            offlineRetryAttemptRef.current = 0;
          }
        } catch {}
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadAdmissions = new Set();
    const loadGateCache = async () => {
      if (terminalMode !== 'gate') return;
      const token = sessionStorage.getItem('rajpol_admin_token');
      if (!token) return;
      gateAdmissionsDuringLoadRef.current = loadAdmissions;
      try {
        const allEntries = [];
        let afterId = '';
        let hasMore = true;
        while (hasMore) {
          if (cancelled || gateAdmissionsDuringLoadRef.current !== loadAdmissions) return;
          const res = await fetch(`/api/expo/gate-cache?limit=10000&afterId=${encodeURIComponent(afterId)}`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          if (!res.ok) {
            throw new Error(`gate-cache HTTP ${res.status}`);
          }
          const data = await res.json();
          if (!data.success || !Array.isArray(data.entries)) {
            throw new Error('gate-cache invalid payload');
          }
          allEntries.push(...data.entries);
          hasMore = Boolean(data.hasMore && data.nextAfterId);
          afterId = String(data.nextAfterId || '');
          if (data.entries.length === 0) break;
        }
        if (cancelled || gateAdmissionsDuringLoadRef.current !== loadAdmissions) return;
        // Merge only pending/in-flight local admissions recorded during download or unsynced locally
        const admittedBibs = new Set(loadAdmissions);
        try {
          const localAdmitted = JSON.parse(localStorage.getItem('rpm_local_gate_admitted') || '{}');
          for (const b of Object.keys(localAdmitted)) {
            if (b) admittedBibs.add(String(b).trim().toUpperCase());
          }
          const gQueue = JSON.parse(localStorage.getItem('rpm_offline_gate_queue') || '[]');
          for (const q of gQueue) {
            if (q && !q.needsCorrection && q.bibNumber) {
              admittedBibs.add(String(q.bibNumber).trim().toUpperCase());
            }
          }
        } catch {}
        const seenInSnapshot = new Set();
        const mergedEntries = allEntries.map(entry => {
          const b = String(entry?.bib || '').trim().toUpperCase();
          if (b) seenInSnapshot.add(b);
          if (b && admittedBibs.has(b) && !entry.gate) {
            return { ...entry, gate: true };
          }
          return entry;
        });
        for (const b of admittedBibs) {
          if (!seenInSnapshot.has(b)) {
            mergedEntries.push({ bib: b, qr: '', cat: '', gate: true });
          }
        }
        if (cancelled || gateAdmissionsDuringLoadRef.current !== loadAdmissions) return;
        localStorage.setItem('rpm_gate_cache', JSON.stringify(mergedEntries));
        localStorage.setItem('rpm_gate_cache_complete', 'true');
        setGateCacheCount(mergedEntries.length);
        setGateCacheComplete(true);
      } catch {
        if (cancelled || gateAdmissionsDuringLoadRef.current !== loadAdmissions) return;
        localStorage.setItem('rpm_gate_cache_complete', 'false');
        setGateCacheComplete(false);
      } finally {
        if (gateAdmissionsDuringLoadRef.current === loadAdmissions) {
          gateAdmissionsDuringLoadRef.current = null;
        }
      }
    };
    loadGateCache();
    syncOfflineQueues();
    const onOnline = () => {
      offlineRetryAttemptRef.current = 0;
      void syncOfflineQueues();
    };
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      if (gateAdmissionsDuringLoadRef.current === loadAdmissions) {
        gateAdmissionsDuringLoadRef.current = null;
      }
      window.removeEventListener('online', onOnline);
      if (offlineRetryTimerRef.current) {
        clearTimeout(offlineRetryTimerRef.current);
        offlineRetryTimerRef.current = null;
      }
    };
  }, [terminalMode]);

  // Reset to Ready State
  const handleClear = () => {
    verifyReqIdRef.current += 1;
    setIsSearching(false);
    isProcessingScanRef.current = false;
    setScannedRunner(null);
    setScanStatus(null);
    setStatusMessage('');
    setSearchQuery('');
    setPickupBy('');
    resetHandoverVerification();
    if (inputSearchRef.current) {
      inputSearchRef.current.focus();
    }
  };

  // Robust status check: ensures duplicate handover button NEVER appears if kit is already given
  const isKitAlreadyHandedOver = Boolean(
    scannedRunner?.kitCollected || 
    scannedRunner?.kit_collected || 
    scanStatus === 'ALREADY_COLLECTED' || 
    scanStatus === 'SUCCESS_HANDED_OVER'
  );

  return (
    <div style={{
      minHeight: '100vh',
      background: '#f1f5f9',
      color: '#0f172a',
      display: 'flex',
      flexDirection: 'column',
      fontFamily: 'var(--font-sans)'
    }}>
      {/* Hidden File Scanner DOM target */}
      <div id="qr-file-scanner-temp" style={{ display: 'none' }}></div>

      {/* 1. Official Terminal Top Header (Vibrant Police Blue Theme) */}
      <header style={{
        background: 'linear-gradient(90deg, #0d3b82 0%, #1d4ed8 45%, #2563eb 100%)',
        color: '#ffffff',
        borderBottom: '3.5px solid #f59e0b',
        padding: '12px 20px',
        boxShadow: '0 4px 18px rgba(13, 59, 130, 0.35)',
        position: 'sticky',
        top: 0,
        zIndex: 50
      }}>
        <div style={{
          maxWidth: '1200px',
          margin: '0 auto',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          {/* Left: Station Identity */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <PoliceEmblem size={42} />
            <div>
              <div style={{ fontSize: '0.72rem', color: '#fde68a', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                राजस्थान पुलिस मुख्यालय • मैराथन 2027
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#ffffff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>{currentUser?.counterName || "एक्सपो किट व बिब डेस्क"}</span>
                <span style={{
                  fontSize: '0.7rem',
                  background: terminalMode === 'gate' ? '#ef4444' : '#10b981',
                  color: '#ffffff',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  fontWeight: 800
                }}>
                  {terminalMode === 'gate' ? '⚡ गेट एंट्री मोड' : '📦 एक्सपो किट मोड'}
                </span>
              </div>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                अधिकृत ऑपरेटर: <strong style={{ color: '#f1f5f9' }}>{currentUser?.fullName || "वॉलंटियर"}</strong>
              </div>
            </div>
          </div>

          {/* Right: Operational Quick Stats & Action Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {/* Counter Tally Pill */}
            <div style={{
              background: 'rgba(255, 255, 255, 0.1)',
              border: '1px solid rgba(212, 175, 55, 0.4)',
              padding: '6px 14px',
              borderRadius: '8px',
              textAlign: 'center'
            }}>
              <div style={{ fontSize: '0.65rem', color: '#fde68a', fontWeight: 700 }}>
                {terminalMode === 'gate' ? 'इस गेट से प्रविष्ट' : 'आपके काउंटर से वितरित'}
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#ffffff', lineHeight: 1 }}>
                {terminalMode === 'gate' ? counterStats.totalGateEntries : counterStats.myCounterKits}
              </div>
            </div>

            {/* Mode Switcher Toggle */}
            <button
              onClick={() => {
                setTerminalMode(prev => prev === 'expo' ? 'gate' : 'expo');
                handleClear();
              }}
              style={{
                background: terminalMode === 'gate' ? '#334155' : '#047857',
                color: '#ffffff',
                border: '1px solid rgba(255,255,255,0.2)',
                padding: '8px 12px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
              title="मोड बदलें (एक्सपो किट ⇄ गेट एंट्री)"
            >
              <RefreshCw size={14} />
              <span>{terminalMode === 'expo' ? 'गेट एंट्री मोड पर जाएं' : 'एक्सपो किट मोड पर जाएं'}</span>
            </button>

            {/* Sound Toggle */}
            <button
              onClick={() => setSoundEnabled(prev => !prev)}
              style={{
                background: soundEnabled ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                border: `1px solid ${soundEnabled ? '#22c55e' : '#ef4444'}`,
                color: '#ffffff',
                padding: '8px 10px',
                borderRadius: '6px',
                cursor: 'pointer'
              }}
              title={soundEnabled ? "ऑडियो बीप सक्रिय" : "ऑडियो म्यूट"}
            >
              {soundEnabled ? <Volume2 size={16} color="#4ade80" /> : <VolumeX size={16} color="#f87171" />}
            </button>

            {/* Public Portal Switch */}
            {onNavigate && (
              <button
                onClick={() => onNavigate('home')}
                style={{
                  background: 'rgba(255, 255, 255, 0.12)',
                  border: '1px solid rgba(255,255,255,0.3)',
                  color: '#ffffff',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                मुख्य साइट
              </button>
            )}

            {/* Logout */}
            <button
              onClick={onLogout}
              style={{
                background: 'rgba(239, 68, 68, 0.2)',
                border: '1px solid #ef4444',
                color: '#fca5a5',
                padding: '8px 12px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <LogOut size={14} />
              <span>{isHindi ? 'लॉगआउट' : 'Logout'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. Main Terminal Workspace */}
      <main style={{ flex: 1, maxWidth: '1100px', width: '100%', margin: '0 auto', padding: '16px' }}>
        {/* Top Control Bar: Camera Scanner & Hardware Gun Input */}
        <div style={{
          background: '#ffffff',
          borderRadius: '10px',
          border: '1px solid #cbd5e1',
          padding: '16px 20px',
          marginBottom: '16px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
        }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            marginBottom: '14px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <QrCode size={22} color="#0a1c3d" />
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0a1c3d' }}>
                {terminalMode === 'gate' ? 'अल्बर्ट हॉल गेट स्कैनर' : 'धावक ई-पास व बिब स्कैनर'}
              </h2>
            </div>

            {/* Action Buttons: Camera Toggle & File Upload */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={toggleCamera}
                style={{
                  background: isCameraActive ? '#ef4444' : '#0b3a75',
                  color: '#ffffff',
                  border: 'none',
                  padding: '9px 18px',
                  borderRadius: '6px',
                  fontSize: '0.86rem',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.15)'
                }}
              >
                {isCameraActive ? <CameraOff size={18} /> : <Camera size={18} />}
                <span>{isCameraActive ? 'कैमरा बंद करें' : '📷 मोबाइल / वेबकैम QR चालू करें'}</span>
              </button>

              <button
                type="button"
                onClick={() => setContinuousScan(prev => !prev)}
                style={{
                  background: continuousScan ? '#0f766e' : '#ffffff',
                  color: continuousScan ? '#ffffff' : '#0f172a',
                  border: continuousScan ? '1.5px solid #0f766e' : '1.5px solid #cbd5e1',
                  padding: '9px 14px',
                  borderRadius: '6px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
                title="लगातार QR स्कैन करने के लिए (प्रत्येक स्कैन के बाद कैमरा बंद नहीं होगा)"
              >
                {continuousScan ? 'लगातार स्कैन: चालू' : 'लगातार स्कैन: बंद'}
              </button>

              {(offlineHandoverCount > 0 || offlineGateCount > 0) && (
                <button
                  type="button"
                  onClick={syncOfflineQueues}
                  style={{
                    background: handoverConflicts.length > 0 ? '#dc2626' : '#b45309',
                    color: '#ffffff',
                    border: 'none',
                    padding: '9px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                  title={handoverConflicts.length > 0 ? handoverConflicts.map(c => `${c.bibNumber}: ${c.lastError}`).join('\n') : 'ऑफलाइन कतार सिंक करें'}
                >
                  ऑफलाइन सिंक ({offlineHandoverCount + offlineGateCount}){handoverConflicts.length > 0 ? ` • ${handoverConflicts.length} सुधार आवश्यक` : ''}
                </button>
              )}
              {handoverConflicts.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const first = handoverConflicts[0];
                    if (first?.bibNumber) {
                      void handleVerifyRunner(first.bibNumber);
                    }
                  }}
                  style={{
                    background: '#fef2f2',
                    color: '#991b1b',
                    border: '1px solid #fecaca',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                  title={handoverConflicts[0]?.lastError || 'सुधार के लिए धावक खोलें'}
                >
                  ⚠️ सुधारें: {handoverConflicts[0]?.bibNumber}
                </button>
              )}

              {terminalMode === 'gate' && gateCacheCount > 0 && (
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#047857', background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '6px 10px', borderRadius: '6px' }}>
                  गेट ऑफलाइन कैश: {gateCacheCount}
                </span>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={{
                  background: '#047857',
                  color: '#ffffff',
                  border: 'none',
                  padding: '9px 16px',
                  borderRadius: '6px',
                  fontSize: '0.86rem',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.15)'
                }}
                title="गैलरी या फोटो से QR कोड स्कैन करें"
              >
                <Upload size={16} />
                <span>📁 QR फोटो / फाइल चुनें</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileScan}
                style={{ display: 'none' }}
              />
            </div>
          </div>

          {/* Camera View Box */}
          <div style={{
            display: isCameraActive ? 'block' : 'none',
            background: '#0a1c3d',
            borderRadius: '8px',
            padding: '14px',
            marginBottom: '16px',
            textAlign: 'center',
            position: 'relative'
          }}>
            {/* Camera Selector (if multiple available e.g. front & back) */}
            {availableCameras.length > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginBottom: '10px' }}>
                <span style={{ fontSize: '0.78rem', color: '#fde68a', fontWeight: 700 }}>कैमरा चुनें:</span>
                <select
                  value={selectedCameraId}
                  onChange={(e) => handleSwitchCamera(e.target.value)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '4px',
                    fontSize: '0.8rem',
                    background: '#ffffff',
                    color: '#0f172a',
                    border: '1px solid #cbd5e1',
                    cursor: 'pointer',
                    maxWidth: '260px'
                  }}
                >
                  {availableCameras.map((cam, idx) => (
                    <option key={cam.id} value={cam.id}>
                      {cam.label || `कैमरा ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div style={{ fontSize: '0.82rem', color: '#fde68a', fontWeight: 800, marginBottom: '8px' }}>
              {isCameraStarting ? 'कैमरा चालू हो रहा है...' : 'ई-पास का QR कोड कैमरे के सामने लाएं (स्वतः स्कैन होगा)'}
            </div>

            <style>{`
              #interactive-qr-scanner video {
                width: 100% !important;
                height: 100% !important;
                object-fit: cover !important;
                border-radius: 8px !important;
                transform: translateZ(0);
                backface-visibility: hidden;
              }
              #interactive-qr-scanner img[alt="Info icon"] { display: none !important; }
            `}</style>

            <div 
              id="interactive-qr-scanner" 
              style={{ 
                width: '100%', 
                maxWidth: '420px', 
                margin: '0 auto', 
                borderRadius: '8px',
                overflow: 'hidden',
                background: '#000000',
                minHeight: isCameraActive ? '260px' : '0'
              }}
            ></div>

            {/* Camera Error / Troubleshooting Card */}
            {cameraError && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1.5px solid #ef4444',
                borderRadius: '8px',
                padding: '12px 16px',
                marginTop: '12px',
                maxWidth: '520px',
                marginInline: 'auto',
                textAlign: 'left'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#fca5a5', fontWeight: 800, fontSize: '0.9rem', marginBottom: '4px' }}>
                  <AlertTriangle size={18} color="#ef4444" />
                  <span>कैमरा सूचना (Camera Notice)</span>
                </div>
                <div style={{ color: '#ffffff', fontSize: '0.84rem', lineHeight: 1.5 }}>
                  {cameraError}
                </div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => startCamera(selectedCameraId)}
                    style={{
                      background: '#ffffff',
                      color: '#0f172a',
                      border: 'none',
                      padding: '6px 14px',
                      borderRadius: '4px',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <RotateCcw size={14} />
                    <span>पुनः प्रयास करें (Retry)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      background: '#10b981',
                      color: '#ffffff',
                      border: 'none',
                      padding: '6px 14px',
                      borderRadius: '4px',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <Upload size={14} />
                    <span>📁 फोटो से QR स्कैन करें</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Barcode Gun / Keyboard Input Bar */}
          <form 
            onSubmit={(e) => {
              e.preventDefault();
              handleVerifyRunner(searchQuery);
            }}
            style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
          >
            <div style={{ flex: 1, position: 'relative' }}>
              <input
                ref={inputSearchRef}
                type="text"
                placeholder="यहाँ बिब नंबर दर्ज करें या 2D बारकोड गन से ट्रिगर दबाएं (उदा. RJ-21K-1048)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: '100%',
                  padding: '12px 14px 12px 42px',
                  borderRadius: '6px',
                  border: '2px solid #0b3a75',
                  fontSize: '1rem',
                  fontWeight: 700,
                  color: '#0a1c3d',
                  outline: 'none',
                  background: '#f8fafc'
                }}
              />
              <Search size={20} color="#0b3a75" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)' }} />
            </div>

            <button
              type="submit"
              disabled={isSearching}
              style={{
                background: '#0a1c3d',
                color: '#ffffff',
                border: 'none',
                padding: '12px 24px',
                borderRadius: '6px',
                fontSize: '0.92rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <Search size={16} />
              <span>{isSearching ? 'जाँच हो रही है...' : 'सत्यापित करें'}</span>
            </button>

            {(scannedRunner || scanStatus) && (
              <button
                type="button"
                onClick={handleClear}
                style={{
                  background: '#e2e8f0',
                  color: '#475569',
                  border: 'none',
                  padding: '12px 16px',
                  borderRadius: '6px',
                  fontSize: '0.9rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                ✕ रीसेट
              </button>
            )}
          </form>

          {/* Quick Demo Test Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px', flexWrap: 'wrap', fontSize: '0.78rem' }}>
            <span style={{ color: '#64748b', fontWeight: 700 }}>त्वरित टेस्ट डेटा:</span>
            {[
              { bib: 'RJ-21K-1048', name: 'पूजा चौधरी (21K - Size M)' },
              { bib: 'RJ-10K-3419', name: 'विक्रम सिंह (10K - Size L)' },
              { bib: 'RJ-05K-5012', name: 'सुनीता शर्मा (5K - Size S)' }
            ].map(test => (
              <button
                key={test.bib}
                type="button"
                onClick={() => {
                  setSearchQuery(test.bib);
                  handleVerifyRunner(test.bib);
                }}
                style={{
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  padding: '3px 8px',
                  fontSize: '0.75rem',
                  color: '#0f172a',
                  cursor: 'pointer'
                }}
              >
                {test.name}
              </button>
            ))}
          </div>
        </div>

        {/* 3. Status Alert Banner */}
        {statusMessage && (
          <div style={{
            borderRadius: '8px',
            padding: '14px 18px',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            background: 
              scanStatus === 'SUCCESS' || scanStatus === 'SUCCESS_HANDED_OVER' || scanStatus === 'GATE_APPROVED' ? '#ecfdf5' :
              scanStatus === 'ALREADY_COLLECTED' || scanStatus === 'GATE_ALREADY_ENTERED' ? '#fffbeb' : '#fef2f2',
            border: `1.5px solid ${
              scanStatus === 'SUCCESS' || scanStatus === 'SUCCESS_HANDED_OVER' || scanStatus === 'GATE_APPROVED' ? '#10b981' :
              scanStatus === 'ALREADY_COLLECTED' || scanStatus === 'GATE_ALREADY_ENTERED' ? '#f59e0b' : '#ef4444'
            }`
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {scanStatus === 'SUCCESS' || scanStatus === 'SUCCESS_HANDED_OVER' || scanStatus === 'GATE_APPROVED' ? (
                <CheckCircle2 size={24} color="#059669" />
              ) : scanStatus === 'ALREADY_COLLECTED' || scanStatus === 'GATE_ALREADY_ENTERED' ? (
                <AlertTriangle size={24} color="#d97706" />
              ) : (
                <AlertOctagon size={24} color="#dc2626" />
              )}
              <span style={{
                fontSize: '0.95rem',
                fontWeight: 800,
                color: 
                  scanStatus === 'SUCCESS' || scanStatus === 'SUCCESS_HANDED_OVER' || scanStatus === 'GATE_APPROVED' ? '#065f46' :
                  scanStatus === 'ALREADY_COLLECTED' || scanStatus === 'GATE_ALREADY_ENTERED' ? '#92400e' : '#991b1b'
              }}>
                {statusMessage}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {(scanStatus === 'INVALID' || scanStatus === 'DISTRICT_MISMATCH') && (
                <button
                  type="button"
                  onClick={handleScanNextRunner}
                  style={{
                    background: '#dc2626',
                    color: '#ffffff',
                    border: 'none',
                    padding: '8px 16px',
                    borderRadius: '5px',
                    fontSize: '0.84rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <RotateCcw size={15} />
                  <span>📷 नया स्कैन करें (Next Scan)</span>
                </button>
              )}

              <button
                onClick={() => setStatusMessage('')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', fontSize: '0.9rem' }}
                title="बंद करें"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* 4. EXPO MODE: Runner Verification Card & T-Shirt Handover */}
        {scannedRunner && terminalMode === 'expo' && (
          scannedRunner.isDistrictMismatch ? (
            /* Dedicated Warning Card for Out-of-District Runners (Anti-Fraud / Anti-Leak) */
            <div style={{
              background: '#ffffff',
              borderRadius: '10px',
              border: '2px solid #ef4444',
              padding: '32px 24px',
              boxShadow: '0 8px 30px rgba(239, 68, 68, 0.12)',
              textAlign: 'center'
            }}>
              <div style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: '#fee2e2',
                color: '#dc2626',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '16px'
              }}>
                <AlertTriangle size={36} />
              </div>

              <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#991b1b', marginBottom: '8px' }}>
                ⚠️ किट वितरण प्रतिबंधित — अन्य जिले का पंजीकरण
              </div>

              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0a1c3d', marginBottom: '12px' }}>
                यह धावक <span style={{ color: '#dc2626', background: '#fee2e2', padding: '3px 10px', borderRadius: '4px', border: '1px solid #fca5a5' }}>{scannedRunner.districtDisplayName || scannedRunner.districtName || 'अन्य जिला'}</span> के लिए पंजीकृत है
              </div>

              <div style={{ fontSize: '0.9rem', color: '#475569', maxWidth: '620px', margin: '0 auto 20px', lineHeight: 1.6 }}>
                यह एक्सपो काउंटर <strong>राजस्थान पुलिस मैराथन (अल्बर्ट हॉल, जयपुर)</strong> किट वितरण हेतु अधिकृत है।
              </div>

              {/* Minimal identity verification block so volunteer can politely confirm with citizen */}
              <div style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
                padding: '14px 18px',
                maxWidth: '520px',
                margin: '0 auto 22px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '12px',
                textAlign: 'left',
                fontSize: '0.84rem'
              }}>
                <div>
                  <span style={{ color: '#64748b', fontSize: '0.74rem', fontWeight: 700 }}>धावक का नाम:</span>
                  <div style={{ fontWeight: 800, color: '#0a1c3d' }}>{scannedRunner.fullName}</div>
                </div>
                <div>
                  <span style={{ color: '#64748b', fontSize: '0.74rem', fontWeight: 700 }}>पंजीकरण संख्या (Bib):</span>
                  <div style={{ fontWeight: 800, color: '#0a1c3d', fontFamily: 'monospace' }}>{scannedRunner.bibNumber}</div>
                </div>
                <div>
                  <span style={{ color: '#64748b', fontSize: '0.74rem', fontWeight: 700 }}>पंजीकृत जिला:</span>
                  <div style={{ fontWeight: 800, color: '#dc2626' }}>{scannedRunner.districtDisplayName || scannedRunner.districtName}</div>
                </div>
                <div>
                  <span style={{ color: '#64748b', fontSize: '0.74rem', fontWeight: 700 }}>दौड़ श्रेणी:</span>
                  <div style={{ fontWeight: 800, color: '#0a1c3d' }}>{scannedRunner.categoryName}</div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleScanNextRunner}
                style={{
                  background: '#0a1c3d',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '12px 28px',
                  fontSize: '0.92rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 12px rgba(10,28,61,0.2)'
                }}
              >
                <RotateCcw size={16} />
                <span>📷 अगला ई-पास / बिब स्कैन करें (Scan Next)</span>
              </button>
            </div>
          ) : (
            <div style={{
              background: '#ffffff',
              borderRadius: '10px',
              border: '2px solid #0a1c3d',
              padding: '24px',
              boxShadow: '0 8px 30px rgba(0,0,0,0.08)'
            }}>
            {/* T-Shirt Size Giant Visual Banner */}
            <div style={{
              background: isKitAlreadyHandedOver ? '#fef2f2' : '#eff6ff',
              border: `2px solid ${isKitAlreadyHandedOver ? '#f87171' : '#3b82f6'}`,
              borderRadius: '8px',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              marginBottom: '20px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '10px',
                  background: (scannedRunner.tshirtSize && scannedRunner.tshirtSize !== 'N/A') ? (isKitAlreadyHandedOver ? '#dc2626' : '#1e40af') : '#e2e8f0',
                  color: (scannedRunner.tshirtSize && scannedRunner.tshirtSize !== 'N/A') ? '#ffffff' : '#64748b',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: (scannedRunner.tshirtSize && scannedRunner.tshirtSize !== 'N/A') ? '2rem' : '1.3rem',
                  fontFamily: 'monospace',
                  boxShadow: '0 4px 10px rgba(0,0,0,0.15)'
                }}>
                  {scannedRunner.tshirtSize && scannedRunner.tshirtSize !== 'N/A' ? scannedRunner.tshirtSize : 'N/A'}
                </div>
                <div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>
                    {scannedRunner.tshirtSize && scannedRunner.tshirtSize !== 'N/A' ? 'टी-शर्ट साइज (Official T-Shirt Size)': 'टी-शर्ट पात्रता (T-Shirt Eligibility)'}
                  </div>
                  <div style={{ fontSize: (scannedRunner.tshirtSize && scannedRunner.tshirtSize !== 'N/A') ? '1.4rem' : '1.05rem', fontWeight: 900, color: '#0a1c3d' }}>
                    {scannedRunner.tshirtSize && scannedRunner.tshirtSize !== 'N/A' ? (
                      `साइज: ${scannedRunner.tshirtSize} (${
                        scannedRunner.tshirtSize === 'S' ? 'Small' :
                        scannedRunner.tshirtSize === 'M' ? 'Medium' :
                        scannedRunner.tshirtSize === 'L' ? 'Large' :
                        scannedRunner.tshirtSize === 'XL' ? 'Extra Large' : 'XXL'
                      })`
                    ) : (
                      <span style={{ color: '#475569' }}>
                        N/A
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Status Badge */}
              <div style={{ textAlign: 'right' }}>
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 16px',
                  borderRadius: '20px',
                  fontSize: '0.88rem',
                  fontWeight: 800,
                  background: isKitAlreadyHandedOver ? '#fee2e2' : '#dcfce7',
                  color: isKitAlreadyHandedOver ? '#991b1b' : '#166534',
                  border: `1.5px solid ${isKitAlreadyHandedOver ? '#f87171' : '#86efac'}`
                }}>
                  {isKitAlreadyHandedOver ? (
                    <>⚠️ किट पूर्व में सुपुर्द (Kit Already Handed Over)</>
                  ) : (
                    <>✓ किट वितरण हेतु लंबित (Ready for Handover)</>
                  )}
                </span>
                {isKitAlreadyHandedOver && (scannedRunner.collectedBy || scannedRunner.kitCollectedAt) && (
                  <div style={{ fontSize: '0.75rem', color: '#991b1b', marginTop: '5px', fontWeight: 700 }}>
                    हस्तांतरण: {scannedRunner.collectedBy || 'काउंटर'} {scannedRunner.kitCollectedAt ? `(${(() => {
                      const str = String(scannedRunner.kitCollectedAt).trim();
                      if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
                        const d = new Date(str);
                        if (!isNaN(d.getTime())) {
                          return d.toLocaleString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: true
                          });
                        }
                      }
                      return str;
                    })()})` : ''}
                  </div>
                )}
              </div>
            </div>

            {/* Runner Profile Grid */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '16px',
              padding: '16px',
              background: '#f8fafc',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
              marginBottom: '20px'
            }}>
              <div>
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>धावक का नाम (Full Name):</span>
                <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#0a1c3d' }}>
                  {scannedRunner.fullName}
                </div>
              </div>

              <div>
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>पंजीकरण संख्या (Registration ID):</span>
                <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#0a1c3d', fontFamily: 'monospace' }}>
                  {scannedRunner.bibNumber}
                </div>
                {scannedRunner.physicalBibNumber && (
                  <div style={{
                    display: 'inline-block',
                    marginTop: '4px',
                    padding: '2px 8px',
                    background: '#fef2f2',
                    border: '1px solid #fca5a5',
                    borderRadius: '4px',
                    fontSize: '0.82rem',
                    fontWeight: 900,
                    color: '#b91c1c',
                    fontFamily: 'monospace'
                  }}>
                    🏷️ फिजिकल बिब: #{scannedRunner.physicalBibNumber}
                  </div>
                )}
              </div>

              <div>
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>दौड़ श्रेणी (Category):</span>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a' }}>
                  {scannedRunner.categoryName}
                </div>
              </div>

              <div>
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>जिला / यूनिट (District):</span>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#0f172a' }}>
                  {scannedRunner.districtName || 'समस्त राजस्थान'}
                </div>
              </div>

              <div>
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>ब्लड ग्रुप / मेडिकल:</span>
                <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#b91c1c' }}>
                  {scannedRunner.bloodGroup || 'O+'} (मेडिकल: {scannedRunner.medicalCondition || 'सामान्य'})
                </div>
              </div>

              <div>
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>मोबाइल नंबर (Mobile):</span>
                <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0f172a', fontFamily: 'monospace' }}>
                  {scannedRunner.mobile ? scannedRunner.mobile.slice(0, 6) + 'XXXX' : 'XXXXXXXXXX'}
                </div>
              </div>
            </div>

            {/* Smart Handover Security Verification Box (Only shown when pending handover) */}
            {!isKitAlreadyHandedOver && (
              <div style={{
                background: handoverVerification.verified ? '#f0fdf4' : '#ffffff',
                border: `1.5px solid ${handoverVerification.verified ? '#10b981' : '#cbd5e1'}`,
                borderRadius: '8px',
                padding: '16px',
                marginBottom: '20px',
                boxShadow: handoverVerification.verified ? '0 2px 10px rgba(16,185,129,0.1)' : '0 2px 8px rgba(0,0,0,0.04)'
              }}>
                {handoverVerification.verified ? (
                  /* State: Verified & Authorized */
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '50%',
                        background: '#dcfce7',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#15803d'
                      }}>
                        <Check size={22} strokeWidth={3} />
                      </div>
                      <div>
                        <div style={{ fontSize: '1rem', fontWeight: 900, color: '#166534' }}>
                          सत्यापित (Verified) ✓
                        </div>
                        <div style={{ fontSize: '0.82rem', color: '#15803d', marginTop: '2px' }}>
                          माध्यम: <strong>मोबाइल OTP</strong>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={resetHandoverVerification}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #86efac',
                        color: '#15803d',
                        padding: '6px 14px',
                        borderRadius: '6px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      Re-verify
                    </button>
                  </div>
                ) : (
                  /* State: Pending Verification - Mobile OTP Only */
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Lock size={18} color="#0a1c3d" />
                        <span style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0a1c3d' }}>
                          हैंडओवर सत्यापन (Handover Verification)
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#ecfdf5', color: '#065f46', padding: '4px 10px', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 800, border: '1px solid #a7f3d0' }}>
                        <Smartphone size={14} />
                        <span>मोबाइल OTP</span>
                      </div>
                    </div>

                    <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '0.84rem', color: '#475569', marginBottom: '10px' }}>
                        पंजीकृत मोबाइल (<strong>+91 {scannedRunner.mobile ? (scannedRunner.mobile.slice(0, 6) + 'XXXX') : (scannedRunner.maskedMobile || 'XXXXXX7165')}</strong>) पर OTP भेजें:
                      </div>

                      {!handoverOtpSent ? (
                        <div>
                          <SvgCaptcha
                            value={handoverCaptchaText}
                            onChange={setHandoverCaptchaText}
                            onTokenChange={setHandoverCaptchaToken}
                            isHindi={isHindi}
                            refreshKey={handoverCaptchaRefresh}
                          />
                          <button
                            type="button"
                            onClick={handleSendHandoverOtp}
                            disabled={isSendingHandoverOtp}
                          style={{
                            background: '#0a1c3d',
                            color: '#ffffff',
                            border: 'none',
                            padding: '10px 20px',
                            borderRadius: '6px',
                            fontSize: '0.88rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '8px'
                          }}
                        >
                          <KeyRound size={16} />
                          <span>{isSendingHandoverOtp ? 'भेजा जा रहा है...' : '📲 OTP भेजें (Send OTP)'}</span>
                        </button>
                        </div>
                      ) : (
                        <div>
                          {/* Simulated OTP badge for dev/demo/test mode */}
                          {simulatedHandoverOtp && (
                            <div style={{
                              background: '#eff6ff',
                              border: '1px solid #bfdbfe',
                              borderRadius: '6px',
                              padding: '8px 12px',
                              marginBottom: '12px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              flexWrap: 'wrap',
                              gap: '8px',
                              fontSize: '0.82rem'
                            }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#1e40af' }}>
                                <KeyRound size={15} />
                                <span>डेमो कोड: <strong style={{ letterSpacing: '1px' }}>{simulatedHandoverOtp}</strong></span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setHandoverOtpInput(simulatedHandoverOtp);
                                  if (handoverOtpError) setHandoverOtpError('');
                                }}
                                style={{
                                  background: '#2563eb',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: '4px',
                                  padding: '4px 10px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  cursor: 'pointer'
                                }}
                              >
                                स्वतः भरें (Auto-Fill)
                              </button>
                            </div>
                          )}

                          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={handoverOtpInput}
                              onChange={e => {
                                const val = e.target.value.replace(/\D/g, '');
                                setHandoverOtpInput(val);
                                if (handoverOtpError) setHandoverOtpError('');
                              }}
                              placeholder="6-अंक OTP"
                              style={{
                                padding: '10px 14px',
                                fontSize: '1.1rem',
                                fontWeight: 800,
                                fontFamily: 'monospace',
                                letterSpacing: '3px',
                                border: '2px solid #0a1c3d',
                                borderRadius: '6px',
                                width: '150px',
                                textAlign: 'center',
                                outline: 'none'
                              }}
                            />

                            <button
                              type="button"
                              onClick={handleVerifyHandoverOtp}
                              disabled={isVerifyingHandoverOtp || handoverOtpInput.length < 6}
                              style={{
                                background: handoverOtpInput.length === 6 ? '#047857' : '#94a3b8',
                                color: '#ffffff',
                                border: 'none',
                                padding: '11px 20px',
                                borderRadius: '6px',
                                fontSize: '0.9rem',
                                fontWeight: 800,
                                cursor: handoverOtpInput.length === 6 ? 'pointer' : 'not-allowed',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px'
                              }}
                            >
                              <Check size={16} />
                              <span>{isVerifyingHandoverOtp ? 'सत्यापित हो रहा है...' : 'सत्यापित करें (Verify)'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleSendHandoverOtp}
                              disabled={handoverOtpCountdown > 0 || isSendingHandoverOtp}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: handoverOtpCountdown > 0 ? '#94a3b8' : '#2563eb',
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                cursor: handoverOtpCountdown > 0 ? 'default' : 'pointer',
                                textDecoration: 'underline'
                              }}
                            >
                              {handoverOtpCountdown > 0 ? `Resend (${handoverOtpCountdown}s)` : 'Resend OTP'}
                            </button>
                          </div>
                        </div>
                      )}

                      {handoverOtpSuccess && (
                        <div style={{ color: '#059669', fontSize: '0.82rem', fontWeight: 700, marginTop: '8px' }}>
                          {handoverOtpSuccess}
                        </div>
                      )}
                      {handoverOtpError && (
                        <div style={{ color: '#dc2626', fontSize: '0.82rem', fontWeight: 700, marginTop: '8px' }}>
                          ⚠️ {handoverOtpError}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Dynamic Physical Bib Number Tagging Box (Event Company RFID Bib Mapping) */}
            {!isKitAlreadyHandedOver && (
              <div style={{
                background: '#eff6ff',
                border: '1.5px solid #93c5fd',
                borderRadius: '8px',
                padding: '14px 16px',
                marginBottom: '18px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                  <label
                    htmlFor="expo-physical-bib-input"
                    style={{ fontSize: '0.9rem', fontWeight: 900, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    🏷️ फिजिकल बिब नंबर दर्ज करें (Assign Bib No.)
                  </label>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#1d4ed8', background: '#dbeafe', padding: '2px 8px', borderRadius: '4px' }}>
                    Bib Tagging
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    id="expo-physical-bib-input"
                    type="text"
                    value={physicalBibInput}
                    onChange={(e) => setPhysicalBibInput(e.target.value.toUpperCase())}
                    placeholder="उदा. 2101, 10045 (स्कैन या दर्ज करें)"
                    style={{
                      flex: 1,
                      minWidth: '240px',
                      padding: '10px 14px',
                      borderRadius: '6px',
                      border: '2px solid #3b82f6',
                      background: '#ffffff',
                      fontSize: '1.05rem',
                      fontWeight: 900,
                      fontFamily: 'monospace',
                      color: '#0a1c3d',
                      letterSpacing: '1px',
                      outline: 'none'
                    }}
                  />
                  {physicalBibInput.trim() && (
                    <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#065f46', background: '#d1fae5', padding: '8px 12px', borderRadius: '6px', border: '1px solid #6ee7b7' }}>
                      ✓ लिंक: {scannedRunner.bibNumber} ⇄ Bib #{physicalBibInput.trim()}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '6px' }}>
                  धावक को दिए जा रहे फिजिकल बिब का नंबर दर्ज करें (पंजीकरण ID: <strong>{scannedRunner.bibNumber}</strong> से लिंक होगा)।
                </div>
              </div>
            )}

            {/* Anti-Fraud RFID Kit Handover Action */}
            <div style={{ 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center', 
              flexWrap: 'wrap', 
              gap: '12px',
              paddingTop: '16px',
              borderTop: '1px solid #e2e8f0'
            }}>
              <div style={{ fontSize: '0.85rem', color: '#64748b', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                <span>सुरक्षा जांच: <strong style={{ color: '#0a1c3d' }}>बिब टैग ({physicalBibInput.trim() ? `Bib #${physicalBibInput.trim().toUpperCase()}` : `Bib #${scannedRunner.bibNumber}`})</strong></span>
                {!isKitAlreadyHandedOver && (
                  <input
                    type="text"
                    value={pickupBy}
                    onChange={(e) => setPickupBy(e.target.value)}
                    placeholder="प्रतिनिधि / ग्रुप पिकअप (Optional: Picked up by)"
                    maxLength={80}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.8rem',
                      minWidth: '230px',
                      color: '#0f172a'
                    }}
                  />
                )}
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={handleClear}
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #cbd5e1',
                    color: '#475569',
                    padding: '11px 18px',
                    borderRadius: '6px',
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  ✕ रीसेट (Clear)
                </button>

                {isKitAlreadyHandedOver ? (
                  <div style={{
                    background: '#fee2e2',
                    color: '#991b1b',
                    border: '1.5px solid #f87171',
                    padding: '11px 18px',
                    borderRadius: '6px',
                    fontSize: '0.92rem',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <span>⚠️ किट पूर्व में सुपुर्द की जा चुकी है (पुनः हैंडओवर अक्षम)</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleHandoverKit}
                    disabled={isHandingOver || !handoverVerification.verified}
                    style={{
                      background: handoverVerification.verified ? '#047857' : '#94a3b8',
                      color: '#ffffff',
                      border: 'none',
                      padding: '12px 28px',
                      borderRadius: '6px',
                      fontSize: '0.98rem',
                      fontWeight: 900,
                      cursor: handoverVerification.verified ? 'pointer' : 'not-allowed',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '10px',
                      boxShadow: handoverVerification.verified ? '0 4px 12px rgba(4, 120, 87, 0.25)' : 'none',
                      opacity: isHandingOver ? 0.7 : 1
                    }}
                  >
                    <PackageCheck size={20} />
                    <span>
                      {isHandingOver ? 'वितरण दर्ज हो रहा है...' : (handoverVerification.verified ? '✓ किट व RFID बिब हैंडओवर करें (Confirm Delivery)' : '🔒 सत्यापन प्रतीक्षित (Verify Mobile OTP First)')}
                    </span>
                  </button>
                )}

                {/* Prominent Volunteer Action: Scan Next Runner */}
                <button
                  type="button"
                  onClick={handleScanNextRunner}
                  style={{
                    background: isKitAlreadyHandedOver ? '#047857' : '#0a1c3d',
                    color: '#ffffff',
                    border: 'none',
                    padding: '12px 26px',
                    borderRadius: '6px',
                    fontSize: '0.98rem',
                    fontWeight: 900,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '10px',
                    boxShadow: isKitAlreadyHandedOver ? '0 4px 14px rgba(4, 120, 87, 0.35)' : '0 4px 12px rgba(10, 28, 61, 0.25)'
                  }}
                >
                  <Camera size={19} />
                  <span>📷 अगला धावक स्कैन करें (Scan Next Runner) &rarr;</span>
                </button>
              </div>
            </div>
          </div>
        )
      )}

        {/* 5. GATE ENTRY MODE: Race Day Morning Verification */}
        {scannedRunner && terminalMode === 'gate' && (
          scannedRunner.isDistrictMismatch ? (
            <div style={{
              background: '#ffffff',
              borderRadius: '10px',
              border: '3px solid #dc2626',
              padding: '32px 24px',
              textAlign: 'center',
              boxShadow: '0 8px 30px rgba(220,38,38,0.1)'
            }}>
              <div style={{
                display: 'inline-flex',
                padding: '6px 16px',
                borderRadius: '20px',
                background: '#dc2626',
                color: '#ffffff',
                fontSize: '0.95rem',
                fontWeight: 900,
                marginBottom: '14px'
              }}>
                ⛔ GATE ENTRY DENIED
              </div>
              <h2 style={{ fontSize: '1.6rem', fontWeight: 900, color: '#991b1b', margin: '0 0 10px 0' }}>
                अन्य जिले का पंजीकरण ({scannedRunner.districtDisplayName || scannedRunner.districtName})
              </h2>
              <p style={{ color: '#475569', fontSize: '0.95rem', maxWidth: '540px', margin: '0 auto 20px' }}>
                यह गेट <strong>राजस्थान पुलिस मैराथन (अल्बर्ट हॉल, जयपुर)</strong> प्रतिभागियों के प्रवेश हेतु अधिकृत है।
              </p>
              <button
                type="button"
                onClick={handleScanNextRunner}
                style={{
                  background: '#0a1c3d',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '12px 28px',
                  fontSize: '0.92rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <Camera size={18} />
                <span>📷 अगला धावक स्कैन करें &rarr;</span>
              </button>
            </div>
          ) : (
            <div style={{
              background: '#ffffff',
              borderRadius: '10px',
              border: `3px solid ${
                scanStatus === 'GATE_APPROVED' ? '#16a34a'
                : scanStatus === 'INVALID' ? '#dc2626'
                : scanStatus === 'GATE_ALREADY_ENTERED' ? '#f59e0b'
                : scanStatus === 'GATE_UNKNOWN' ? '#d97706'
                : '#64748b'
              }`,
              padding: '32px 24px',
              textAlign: 'center',
              boxShadow: '0 8px 30px rgba(0,0,0,0.1)'
            }}>
              <div style={{
                display: 'inline-flex',
                padding: '6px 16px',
                borderRadius: '20px',
                background:
                  scanStatus === 'GATE_APPROVED' ? '#16a34a'
                  : scanStatus === 'INVALID' ? '#dc2626'
                  : scanStatus === 'GATE_ALREADY_ENTERED' ? '#d97706'
                  : scanStatus === 'GATE_UNKNOWN' ? '#b45309'
                  : '#475569',
                color: '#ffffff',
                fontSize: '0.95rem',
                fontWeight: 900,
                marginBottom: '14px'
              }}>
                {scanStatus === 'GATE_APPROVED' ? '✓ GATE ENTRY GRANTED'
                  : scanStatus === 'GATE_ALREADY_ENTERED' ? '⚠️ PREVIOUSLY ENTERED'
                  : scanStatus === 'INVALID' ? '⛔ GATE ENTRY DENIED'
                  : scanStatus === 'GATE_UNKNOWN' ? '⚠️ OFFLINE STATUS UNKNOWN'
                  : (scanStatus === 'GATE_PENDING' || isSearching) ? '⏳ VERIFYING GATE ENTRY...'
                  : '⏸️ GATE CHECK READY'}
              </div>

              <h1 style={{ fontSize: '2.4rem', fontWeight: 900, color: '#0a1c3d', margin: '0 0 6px 0' }}>
                {scannedRunner.fullName}
              </h1>

              <div style={{
                fontSize: '1.8rem',
                fontWeight: 900,
                fontFamily: 'monospace',
                color: '#dc2626',
                marginBottom: '12px'
              }}>
                BIB: {scannedRunner.bibNumber}
              </div>

              <div style={{
                fontSize: '1.2rem',
                fontWeight: 800,
                color: '#1e3a8a',
                background: '#ffffff',
                display: 'inline-block',
                padding: '8px 24px',
                borderRadius: '8px',
                border: '2px solid #93c5fd',
                marginBottom: '20px'
              }}>
                👉 अधिकृत कॉरिडोर: <strong>{scannedRunner.categoryName}</strong>
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                {scanStatus === 'GATE_UNKNOWN' && (
                  <button
                    type="button"
                    onClick={() => handleApproveGateEntry(scannedRunner, verifyReqIdRef.current)}
                    style={{
                      background: '#16a34a',
                      color: '#ffffff',
                      border: 'none',
                      padding: '12px 24px',
                      borderRadius: '6px',
                      fontSize: '1rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    ✓ मैन्युअल गेट प्रवेश स्वीकृत करें
                  </button>
                )}
                <button
                  onClick={handleScanNextRunner}
                  style={{
                    background: '#0a1c3d',
                    color: '#ffffff',
                    border: 'none',
                    padding: '12px 32px',
                    borderRadius: '6px',
                    fontSize: '1rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}
                >
                  <Camera size={18} />
                  <span>📷 अगला धावक स्कैन करें (Next Runner) &rarr;</span>
                </button>
              </div>
            </div>
          )
        )}

        {/* 6. Idle Empty State Notice */}
        {!scannedRunner && !scanStatus && (
          <div style={{
            background: '#ffffff',
            borderRadius: '10px',
            border: '2px dashed #cbd5e1',
            padding: '36px 20px',
            textAlign: 'center',
            color: '#64748b',
            marginBottom: '20px'
          }}>
            <div style={{
              display: 'inline-flex',
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              background: '#eff6ff',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '10px'
            }}>
              <QrCode size={28} color="#1d4ed8" />
            </div>
            <h3 style={{ margin: '0 0 4px 0', color: '#0a1c3d', fontSize: '1.1rem', fontWeight: 800 }}>
              स्कैनर तैयार है (Terminal Ready)
            </h3>
            <p style={{ margin: 0, fontSize: '0.86rem', maxWidth: '520px', marginInline: 'auto' }}>
              ऊपर दिए गए बटन से मोबाइल कैमरा चालू करें अथवा '📁 QR फोटो / फाइल चुनें' या USB बारकोड गन से धावक के ई-पास का QR कोड स्कैन करें।
            </p>
          </div>
        )}

        {/* 7. VOLUNTEER ACTIVITY SUMMARY DATA CARDS (List se pehle ka data format) */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '14px',
          marginBottom: '20px'
        }}>
          {/* Card 1: Total Scans */}
          <div style={{
            background: '#ffffff',
            borderRadius: '10px',
            border: '1.5px solid #bfdbfe',
            borderLeft: '4.5px solid #2563eb',
            padding: '16px 18px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            display: 'flex',
            alignItems: 'center',
            gap: '14px'
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '10px',
              background: '#eff6ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <QrCode size={24} color="#1d4ed8" />
            </div>
            <div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700 }}>
                कुल स्कैन व सत्यापन (Total Scans)
              </div>
              <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#0f172a', lineHeight: 1.1, marginTop: '2px' }}>
                {counterStats.myCounterKits + counterStats.totalGateEntries}
              </div>
              <div style={{ fontSize: '0.68rem', color: '#2563eb', fontWeight: 600, marginTop: '2px' }}>
                आपके काउंटर द्वारा वेरीफाईड
              </div>
            </div>
          </div>

          {/* Card 2: Kits Distributed */}
          <div style={{
            background: '#ffffff',
            borderRadius: '10px',
            border: '1.5px solid #bbf7d0',
            borderLeft: '4.5px solid #16a34a',
            padding: '16px 18px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            display: 'flex',
            alignItems: 'center',
            gap: '14px'
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '10px',
              background: '#f0fdf4',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <PackageCheck size={24} color="#16a34a" />
            </div>
            <div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700 }}>
                सफलतापूर्वक किट वितरित (Kits Handed Over)
              </div>
              <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#166534', lineHeight: 1.1, marginTop: '2px' }}>
                {counterStats.myCounterKits}
              </div>
              <div style={{ fontSize: '0.68rem', color: '#15803d', fontWeight: 600, marginTop: '2px' }}>
                RFID चिप व बिब हैंडओवर
              </div>
            </div>
          </div>

          {/* Card 3: Gate Entries */}
          <div style={{
            background: '#ffffff',
            borderRadius: '10px',
            border: '1.5px solid #fde68a',
            borderLeft: '4.5px solid #d97706',
            padding: '16px 18px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            display: 'flex',
            alignItems: 'center',
            gap: '14px'
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '10px',
              background: '#fffbeb',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <UserCheck size={24} color="#d97706" />
            </div>
            <div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700 }}>
                गेट प्रवेश अधिकृत (Gate Entries)
              </div>
              <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#92400e', lineHeight: 1.1, marginTop: '2px' }}>
                {counterStats.totalGateEntries}
              </div>
              <div style={{ fontSize: '0.68rem', color: '#b45309', fontWeight: 600, marginTop: '2px' }}>
                स्टेडियम व ट्रैक प्रवेश सत्यापित
              </div>
            </div>
          </div>

          {/* Card 4: Station Info */}
          <div style={{
            background: '#ffffff',
            borderRadius: '10px',
            border: '1.5px solid #cbd5e1',
            borderLeft: '4.5px solid #0a1c3d',
            padding: '16px 18px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            display: 'flex',
            alignItems: 'center',
            gap: '14px'
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '10px',
              background: '#f8fafc',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <Shield size={24} color="#0a1c3d" />
            </div>
            <div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700 }}>
                आवंटित ड्यूटी स्टेशन (Assigned Station)
              </div>
              <div style={{ fontSize: '0.96rem', fontWeight: 900, color: '#0f172a', lineHeight: 1.2, marginTop: '2px' }}>
                {currentUser?.counterName?.split('(')[0]?.trim() || "काउंटर-01"}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#16a34a', fontWeight: 700, marginTop: '3px' }}>
                🟢 ऑन-ड्यूटी: {currentUser?.fullName || "वॉलंटियर"}
              </div>
            </div>
          </div>
        </div>

        {/* 8. SCANNED & DISTRIBUTED RUNNERS LIVE ROSTER (Volunteer Scans Table) */}
        <div style={{
          background: '#ffffff',
          borderRadius: '10px',
          border: '1.5px solid #cbd5e1',
          boxShadow: '0 4px 15px rgba(0,0,0,0.04)',
          overflow: 'hidden',
          marginBottom: '24px'
        }}>
          {/* Table Header & Controls Bar */}
          <div style={{
            padding: '16px 20px',
            background: 'linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)',
            borderBottom: '2px solid #e2e8f0',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: '#1d4ed8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff'
              }}>
                <ClipboardList size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>
                  {(currentUser?.role === 'EXPO_VOLUNTEER' || currentUser?.role === 'GATE_MARSHAL')
                    ? 'काउंटर किट वितरण सूची (Counter Kit Distribution Log)'
                    : 'धावक सूची एवं किट वितरण स्थिति (Runners Roster & Kit Status)'}
                </h3>
                {currentUser?.role !== 'EXPO_VOLUNTEER' && currentUser?.role !== 'GATE_MARSHAL' && tshirtStock.length > 0 && (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {tshirtStock.map((st) => (
                      <span key={st.size} style={{ fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '4px', background: st.remaining <= 10 ? '#fef2f2' : '#f1f5f9', color: st.remaining <= 10 ? '#b91c1c' : '#334155', border: '1px solid #cbd5e1' }}>
                        {st.size}: {st.remaining} शेष ({st.collected}/{st.total})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Controls: Search, Filter, Refresh */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {/* Search Bar */}
              <div style={{ position: 'relative', width: '220px' }}>
                <input
                  type="text"
                  placeholder="बिब, नाम या मोबाइल से खोजें..."
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px 7px 30px',
                    borderRadius: '6px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '0.82rem',
                    color: '#0f172a',
                    outline: 'none',
                    background: '#ffffff',
                    boxSizing: 'border-box'
                  }}
                />
                <Search size={14} color="#64748b" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              </div>

              {/* Filter Pills */}
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {((currentUser?.role === 'EXPO_VOLUNTEER' || currentUser?.role === 'GATE_MARSHAL')
                  ? [
                      { id: 'all', label: `सभी स्कैन (${volunteerScans.length})` },
                      { id: 'collected', label: `किट वितरित (${volunteerScans.filter(s => s.type === 'KIT_HANDOVER').length})` }
                    ]
                  : [
                      { id: 'all', label: `📋 समस्त धावक (${counterRoster.length || volunteerScans.length})` },
                      { id: 'collected', label: `✅ किट दी गई (${counterRoster.length > 0 ? counterRoster.filter(r => r.kitCollected).length : volunteerScans.filter(s => s.type === 'KIT_HANDOVER').length})` },
                      { id: 'pending', label: `⏳ किट शेष (${counterRoster.filter(r => !r.kitCollected).length})` },
                      { id: 'activity', label: `⏱️ हालिया स्कैन लॉग (${volunteerScans.length})` }
                    ]
                ).map(f => (
                  <button
                    key={f.id}
                    onClick={() => setHistoryFilter(f.id)}
                    style={{
                      padding: '5px 11px',
                      fontSize: '0.75rem',
                      fontWeight: historyFilter === f.id ? 800 : 600,
                      borderRadius: '5px',
                      border: historyFilter === f.id ? '1px solid #1d4ed8' : '1px solid #cbd5e1',
                      background: historyFilter === f.id ? '#1d4ed8' : '#ffffff',
                      color: historyFilter === f.id ? '#ffffff' : '#475569',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Refresh Button */}
              <button
                onClick={fetchVolunteerHistory}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '6px 12px',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#1e293b',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
                title="रोस्टर रिफ्रेश करें"
              >
                <RefreshCw size={13} className={isLoadingScans ? 'animate-spin' : ''} />
                <span>रिफ्रेश</span>
              </button>

              {/* Export CSV Button (Admin Only — Volunteers see only their own scan log) */}
              {currentUser?.role !== 'EXPO_VOLUNTEER' && currentUser?.role !== 'GATE_MARSHAL' && (counterRoster.length > 0 || volunteerScans.length > 0) && (
                <button
                  onClick={() => {
                    const csvRows = [
                      ["#", "Bib Number", "Runner Name", "Category", "T-Shirt Size", "Mobile", "District", "Status", "Handover Time", "Collected By"].join(",")
                    ];
                    const exportItems = historyFilter === 'activity' 
                      ? volunteerScans 
                      : (counterRoster.length > 0 ? counterRoster : volunteerScans);
                    exportItems.forEach((s, idx) => {
                      csvRows.push([
                        idx + 1,
                        `"${s.bibNumber || ''}"`,
                        `"${s.fullName || ''}"`,
                        `"${s.categoryName || ''}"`,
                        `"${s.tshirtSize || 'N/A'}"`,
                        `"${s.mobile || ''}"`,
                        `"${s.districtName || ''}"`,
                        `"${s.kitCollected ? 'KIT_COLLECTED' : 'PENDING'}"`,
                        `"${s.kitCollectedAt || s.timestamp ? new Date(s.kitCollectedAt || s.timestamp).toLocaleString('en-IN') : ''}"`,
                        `"${s.collectedBy || s.operatorInfo || ''}"`
                      ].join(","));
                    });
                    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvRows.join("\n")], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = `RPM2027_Expo_Roster_${currentUser?.username || 'counter'}.csv`;
                    link.click();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '6px 12px',
                    borderRadius: '5px',
                    border: '1px solid #16a34a',
                    background: '#f0fdf4',
                    color: '#15803d',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                  title="वर्तमान सूची की CSV डाउनलोड करें"
                >
                  <Download size={13} />
                  <span>CSV</span>
                </button>
              )}
            </div>
          </div>

          {/* Table Container */}
          {isLoadingScans && counterRoster.length === 0 && volunteerScans.length === 0 ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#64748b' }}>
              <RefreshCw size={22} className="animate-spin" style={{ margin: '0 auto 8px' }} />
              <div>धावक सूची लोड हो रही है...</div>
            </div>
          ) : (() => {
            let baseList = [];
            const isVolunteerRole = currentUser?.role === 'EXPO_VOLUNTEER' || currentUser?.role === 'GATE_MARSHAL';
            if (isVolunteerRole) {
              baseList = historyFilter === 'collected'
                ? volunteerScans.filter(s => s.type === 'KIT_HANDOVER')
                : volunteerScans;
            } else if (historyFilter === 'activity') {
              baseList = volunteerScans;
            } else if (counterRoster.length > 0) {
              if (historyFilter === 'collected') {
                baseList = counterRoster.filter(r => r.kitCollected);
              } else if (historyFilter === 'pending') {
                baseList = counterRoster.filter(r => !r.kitCollected);
              } else {
                baseList = counterRoster;
              }
            } else {
              baseList = volunteerScans;
            }

            const q = historySearch.toLowerCase().trim();
            const displayList = q ? baseList.filter(s => {
              const matchBib = (s.bibNumber || '').toLowerCase().includes(q);
              const matchPhysBib = (s.physicalBibNumber || '').toLowerCase().includes(q);
              const matchName = (s.fullName || '').toLowerCase().includes(q);
              const matchCat = (s.categoryName || '').toLowerCase().includes(q);
              const matchDist = (s.districtName || '').toLowerCase().includes(q);
              const matchMob = (s.mobile || '').toLowerCase().includes(q);
              return matchBib || matchPhysBib || matchName || matchCat || matchDist || matchMob;
            }) : baseList;

            if (displayList.length === 0) {
              return (
                <div style={{ padding: '40px 20px', textAlign: 'center', color: '#64748b' }}>
                  <PackageCheck size={36} color="#cbd5e1" style={{ margin: '0 auto 10px' }} />
                  <div style={{ fontSize: '0.96rem', fontWeight: 700, color: '#1e293b' }}>
                    {historySearch ? 'खोज के अनुसार कोई रिकॉर्ड नहीं मिला' : 'इस फिल्टर के अंतर्गत कोई धावक नहीं है'}
                  </div>
                  <p style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '4px', maxWidth: '460px', marginInline: 'auto' }}>
                    जैसे ही आप धावक का ई-पास अथवा बारकोड स्कैन करेंगे, या ऊपर दिए गए फिल्टर बदलेंगे, रिकॉर्ड प्रदर्शित हो जाएगा।
                  </p>
                </div>
              );
            }

            return (
              <div style={{ overflowX: 'auto', maxHeight: '460px', overflowY: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
                  <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                    <tr style={{ background: '#f1f5f9', borderBottom: '2px solid #e2e8f0' }}>
                      <th style={{ padding: '10px 12px', fontWeight: 800, color: '#334155', width: '45px' }}>#</th>
                      <th style={{ padding: '10px 12px', fontWeight: 800, color: '#334155' }}>धावक का नाम व जिला</th>
                      <th style={{ padding: '10px 12px', fontWeight: 800, color: '#334155', width: '130px' }}>बिब नंबर</th>
                      <th style={{ padding: '10px 12px', fontWeight: 800, color: '#334155' }}>दौड़ श्रेणी (Category)</th>
                      <th style={{ padding: '10px 12px', fontWeight: 800, color: '#334155', width: '75px', textAlign: 'center' }}>टी-शर्ट</th>
                      <th style={{ padding: '10px 12px', fontWeight: 800, color: '#334155', width: '180px' }}>वितरण स्थिति</th>
                      <th style={{ padding: '10px 12px', fontWeight: 800, color: '#334155', width: '120px', textAlign: 'right' }}>कार्रवाई</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayList.map((s, idx) => {
                      const isCollected = Boolean(s.kitCollected || s.type === 'KIT_HANDOVER');
                      const isGate = s.type === 'GATE_ENTRY';
                      const handoverTime = s.kitCollectedAt || s.timestamp;
                      const formattedTime = handoverTime 
                        ? new Date(handoverTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) 
                        : null;

                      return (
                        <tr 
                          key={s.id || idx}
                          style={{
                            borderBottom: '1px solid #f1f5f9',
                            background: idx % 2 === 0 ? '#ffffff' : '#f8fafc',
                            transition: 'background 0.15s ease'
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = '#eff6ff'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = idx % 2 === 0 ? '#ffffff' : '#f8fafc'; }}
                        >
                          {/* Index */}
                          <td style={{ padding: '10px 12px', color: '#64748b', fontWeight: 700 }}>
                            {idx + 1}
                          </td>

                          {/* Runner Name & District */}
                          <td style={{ padding: '10px 12px' }}>
                            <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.88rem' }}>
                              {s.fullName}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '1px' }}>
                              <span>{s.districtName || 'राजस्थान'}</span>
                              {s.mobile && (
                                <span style={{ marginLeft: '6px', color: '#475569', fontFamily: 'monospace' }}>
                                  ({s.mobile})
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Registration ID & Assigned Physical Bib */}
                          <td style={{ padding: '10px 12px' }}>
                            <span style={{
                              fontFamily: 'monospace',
                              fontWeight: 800,
                              fontSize: '0.82rem',
                              background: '#eff6ff',
                              color: '#1d4ed8',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              border: '1px solid #bfdbfe',
                              display: 'inline-block'
                            }}>
                              {s.bibNumber || 'RJ-RUN'}
                            </span>
                            {s.physicalBibNumber && (
                              <div style={{
                                marginTop: '4px',
                                fontFamily: 'monospace',
                                fontWeight: 900,
                                fontSize: '0.78rem',
                                background: '#fef2f2',
                                color: '#b91c1c',
                                padding: '1px 7px',
                                borderRadius: '4px',
                                border: '1px solid #fecaca',
                                display: 'inline-block'
                              }}>
                                Bib #{s.physicalBibNumber}
                              </div>
                            )}
                          </td>

                          {/* Race Category */}
                          <td style={{ padding: '10px 12px' }}>
                            <span style={{
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              color: '#334155',
                              background: '#f1f5f9',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              border: '1px solid #e2e8f0',
                              display: 'inline-block'
                            }}>
                              {s.categoryName}
                            </span>
                          </td>

                          {/* T-Shirt Size */}
                          <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                            <span style={{
                              fontWeight: 900,
                              fontSize: '0.82rem',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: (s.tshirtSize && s.tshirtSize !== 'N/A') ? '#1e40af' : '#e2e8f0',
                              color: (s.tshirtSize && s.tshirtSize !== 'N/A') ? '#ffffff' : '#64748b'
                            }}>
                              {s.tshirtSize || 'N/A'}
                            </span>
                          </td>

                          {/* Kit Status */}
                          <td style={{ padding: '10px 12px' }}>
                            {isGate ? (
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 8px',
                                borderRadius: '12px',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                background: '#fef3c7',
                                color: '#92400e',
                                border: '1px solid #fde68a'
                              }}>
                                🚪 गेट अधिकृत {formattedTime ? `(${formattedTime})` : ''}
                              </span>
                            ) : isCollected ? (
                              <div>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  fontSize: '0.72rem',
                                  fontWeight: 800,
                                  background: '#dcfce7',
                                  color: '#15803d',
                                  border: '1px solid #86efac'
                                }}>
                                  ✓ किट दी गई
                                </span>
                                {formattedTime && (
                                  <div style={{ fontSize: '0.70rem', color: '#64748b', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                    <Clock size={10} />
                                    <span>{formattedTime}</span>
                                    {s.collectedBy && (
                                      <span style={{ maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.collectedBy}>
                                        • {s.collectedBy}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '2px 8px',
                                borderRadius: '12px',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                background: '#fff7ed',
                                color: '#c2410c',
                                border: '1px solid #fed7aa'
                              }}>
                                ⏳ किट शेष (Pending)
                              </span>
                            )}
                          </td>

                          {/* Action Button */}
                          <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                            {!isCollected ? (
                              <button
                                onClick={() => handleSelectRunnerFromList(s)}
                                style={{
                                  background: '#2563eb',
                                  color: '#ffffff',
                                  border: 'none',
                                  padding: '4px 10px',
                                  borderRadius: '5px',
                                  fontSize: '0.75rem',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  boxShadow: '0 1px 2px rgba(37,99,235,0.2)'
                                }}
                                title="इस धावक को किट हैंडओवर हेतु ऊपर लोड करें"
                              >
                                <PackageCheck size={13} />
                                <span>किट दें</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => handleSelectRunnerFromList(s)}
                                style={{
                                  background: '#f1f5f9',
                                  color: '#475569',
                                  border: '1px solid #cbd5e1',
                                  padding: '3px 8px',
                                  borderRadius: '5px',
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px'
                                }}
                                title="विवरण देखें"
                              >
                                <span>विवरण</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      </main>
    </div>
  );
}
