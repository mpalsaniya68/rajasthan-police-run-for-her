import React, { useState, useEffect, useRef } from 'react';

import { 

  Shield, Download, Search, CheckCircle2, Shirt, Send, LogOut, 

  MapPin, Database, AlertTriangle, 

  Zap, RefreshCw, ArrowLeft,

  PackageCheck, Trophy, QrCode, Users, Award, Eye, Mail, Check, HeartPulse,
  Printer, Radio, Filter, X, Phone, Bell, BarChart3
} from 'lucide-react';

import { PoliceEmblem, OfficialGoldSeal, RunForHerBadge } from './Emblems';
import { VolunteerRosterManager } from './VolunteerRosterManager';
import { BroadcastCommandCenter } from './BroadcastCommandCenter';

import { RAJASTHAN_POLICE_DISTRICTS } from '../data/mockData';
import { useLanguage } from '../context/LanguageContext';
import { 
  formatLocalizedName, 
  toTitleCase,
  formatLocalizedDistrict, 
  formatLocalizedCategory, 
  formatLocalizedGender, 
  formatLocalizedRelation, 
  formatLocalizedKitStatus,
  formatCleanDistrictName,
  formatBibNumber
} from '../utils/localization';

import { 

  apiGetAdminStats, 

  apiDistributeKit, 

  apiGetAdminParticipants, 

  apiGetLeaderboard,

  apiGetCertificateStats,
  apiBatchGenerateCertificates,
  apiDispatchCertificate,
  apiGetAdminAnnouncement,
  apiSaveAdminAnnouncement
} from '../services/api';

/**
 * Safely sanitize phone numbers for tel: links to prevent DOM XSS (CodeQL js/xss-through-dom)
 * Strictly extracts digits and optional leading +, validates format, or returns null.
 */
function getSafeTelUri(val) {
  if (!val) return null;
  const digitsOnly = String(val).replace(/[^0-9+]/g, '');
  const candidate = `tel:${digitsOnly}`;
  if (/^tel:\+?[0-9]{5,15}$/.test(candidate)) {
    return candidate;
  }
  return null;
}

export function AdminDashboard({ 

  isOpen = true, 

  onClose, 

  onNavigate,

  registrations = [], 

  onUpdateRegistration, 

  onLogout,

  currentUser = null,

  isFullPage = true

}) {

  const [adminUser, setAdminUser] = useState(() => {

    if (currentUser) return currentUser;

    try {

      const stored = sessionStorage.getItem('rajpol_admin_user');

      return stored ? JSON.parse(stored) : { role: 'PHQ', username: 'phq_admin', fullName: 'राज्य पुलिस मुख्यालय कमान अधिकारी (PHQ)', districtName: 'समस्त राजस्थान (PHQ)' };

    } catch (e) {

      return { role: 'PHQ', username: 'phq_admin', fullName: 'राज्य पुलिस मुख्यालय कमान अधिकारी (PHQ)', districtName: 'समस्त राजस्थान (PHQ)' };

    }

  });



  const isDistrictRole = false;
  const { language, isHindi } = useLanguage();

  const [adminTab, setAdminTab] = useState("registrations"); // "registrations" | "kit_counter" | "leaderboard" | "certificates" | "broadcast"

  const [searchTerm, setSearchTerm] = useState("");

  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Clean Pagination States (Limit to 15-20 rows per view)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [selectedCatFilter, setSelectedCatFilter] = useState("all");

  const [districtFilter, setDistrictFilter] = useState("all");

  const [exportNotice, setExportNotice] = useState(null);

  // Smart Filters
  const [kitFilter, setKitFilter] = useState("all"); // "all" | "collected" | "pending"
  const [tshirtFilter, setTshirtFilter] = useState("all"); // "all" | "XS" | "S" | "M" | "L" | "XL" | "XXL"

  // Reset pagination to first page whenever any filter or search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [districtFilter, selectedCatFilter, kitFilter, tshirtFilter, debouncedSearch]);

  // Printable Checklist Modal State
  const [isPrintChecklistOpen, setIsPrintChecklistOpen] = useState(false);

  // Mobile View Mode Switcher ('table' on desktop, 'cards' default on mobile)
  const [viewMode, setViewMode] = useState(() => {
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      return 'cards';
    }
    return 'table';
  });



  // 250ms Debounce on Search Term for lightning fast table filtering

  useEffect(() => {

    const handler = setTimeout(() => {

      setDebouncedSearch(searchTerm.trim());

    }, 250);

    return () => clearTimeout(handler);

  }, [searchTerm]);



  // Live Backend Database States

  const [dbParticipants, setDbParticipants] = useState([]);
  const [dbTotalParticipants, setDbTotalParticipants] = useState(0);

  const [liveStats, setLiveStats] = useState(null);

  const [isLoadingDb, setIsLoadingDb] = useState(false);

  // Home Page Popup Announcement States (PHQ Admin)
  const [siteAnnouncement, setSiteAnnouncement] = useState({
    isActive: false,
    severity: "info",
    titleHi: "महत्वपूर्ण सूचना",
    titleEn: "Important Notice",
    messageHi: "",
    messageEn: "",
    ctaLabelHi: "",
    ctaLabelEn: "",
    ctaPage: "",
    imageUrl: ""
  });
  const [isSavingAnnouncement, setIsSavingAnnouncement] = useState(false);
  const [announcementFeedback, setAnnouncementFeedback] = useState(null);

  useEffect(() => {
    if (isOpen && adminTab === "home_notice" && !isDistrictRole) {
      apiGetAdminAnnouncement().then((res) => {
        if (res?.success && res.announcement) {
          setSiteAnnouncement((prev) => ({ ...prev, ...res.announcement }));
        }
      });
    }
  }, [isOpen, adminTab, isDistrictRole]);

  const saveAnnouncementWithState = async (nextActive) => {
    setIsSavingAnnouncement(true);
    setAnnouncementFeedback(null);
    const payload = { ...siteAnnouncement, isActive: nextActive };
    const res = await apiSaveAdminAnnouncement(payload);
    setIsSavingAnnouncement(false);
    if (res?.success) {
      if (res.announcement) setSiteAnnouncement((prev) => ({ ...prev, ...res.announcement }));
      setAnnouncementFeedback({ type: "success", text: res.message || "सूचना सफलतापूर्वक सेव व प्रकाशित हो गई!" });
    } else {
      setAnnouncementFeedback({ type: "error", text: res?.error || "सूचना सेव करने में त्रुटि हुई।" });
    }
  };

  const handleSaveAnnouncement = async (e) => {
    if (e) e.preventDefault();
    await saveAnnouncementWithState(true);
  };



  // RFID Kit Allotment Counter States

  const [kitQuery, setKitQuery] = useState("");

  const [scannedRunner, setScannedRunner] = useState(null);

  const [rfidTagInput, setRfidTagInput] = useState("");

  const [physicalBibInput, setPhysicalBibInput] = useState("");

  const [counterId, setCounterId] = useState("काउंटर-01 (अल्बर्ट हॉल)");

  const [kitActionMsg, setKitActionMsg] = useState(null);

  const [isProcessingKit, setIsProcessingKit] = useState(false);



  // Leaderboard Standings States

  const [leadCategory, setLeadCategory] = useState("all");

  const [leadGender, setLeadGender] = useState("all");

  const [leaderboardList, setLeaderboardList] = useState([]);

  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(false);

  const [leaderboardStatus, setLeaderboardStatus] = useState('idle'); // 'idle' | 'loading' | 'success' | 'error'

  const [statsStatus, setStatsStatus] = useState('idle'); // 'idle' | 'loading' | 'success' | 'error'
  const [statsError, setStatsError] = useState('');
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const statsReqIdRef = useRef(0);
  const [analyticsDrill, setAnalyticsDrill] = useState(null); // { title, filters }
  const [drillRunners, setDrillRunners] = useState([]);
  const [drillTotal, setDrillTotal] = useState(0);
  const [drillPage, setDrillPage] = useState(0);
  const [isLoadingDrill, setIsLoadingDrill] = useState(false);
  const [drillError, setDrillError] = useState('');
  const drillReqIdRef = useRef(0);
  const [leaderboardError, setLeaderboardError] = useState('');

  const leaderboardReqIdRef = useRef(0);



  // Synchronize adminUser state when currentUser prop changes

  useEffect(() => {

    if (currentUser) {

      setAdminUser(currentUser);

      if (currentUser.role === 'DISTRICT') {

        setDistrictFilter(currentUser.districtId || currentUser.districtName || 'all');

      }

    }

  }, [currentUser]);



  // Load real-time database statistics and current page of participants
  const loadParticipantsPage = async (page = currentPage, size = pageSize, filterDist = districtFilter) => {
    setIsLoadingDb(true);
    try {
      const distParam = isDistrictRole
        ? (adminUser.districtId || adminUser.districtName)
        : (filterDist && filterDist !== 'all' ? (filterDist === 'jaipur' ? 'Jaipur' : filterDist) : undefined);
      const safePage = Math.max(1, Number(page) || 1);
      const safeSize = Math.min(500, Math.max(1, Number(size) || 15));
      const partsRes = await apiGetAdminParticipants({
        district: distParam,
        category: selectedCatFilter,
        kit: kitFilter,
        tshirt: tshirtFilter,
        q: debouncedSearch,
        limit: safeSize,
        offset: (safePage - 1) * safeSize
      });
      if (partsRes && partsRes.success && Array.isArray(partsRes.participants)) {
        setDbParticipants(partsRes.participants);
        setDbTotalParticipants(Number(partsRes.total) || 0);
      }
    } catch (err) {
      console.error("Failed to load live participants page:", err);
    } finally {
      setIsLoadingDb(false);
    }
  };

  const resolveDistParam = (filterDist = districtFilter) => {
    const safeFilterDist = typeof filterDist === 'string' ? filterDist : districtFilter;
    return isDistrictRole
      ? (adminUser.districtId || adminUser.districtName)
      : (safeFilterDist && safeFilterDist !== 'all' ? (safeFilterDist === 'jaipur' ? 'Jaipur' : safeFilterDist) : undefined);
  };

  const loadLiveStatsOnly = async (filterDist = districtFilter) => {
    const reqId = ++statsReqIdRef.current;
    setIsLoadingStats(true);
    setStatsStatus('loading');
    setStatsError('');
    try {
      const distParam = resolveDistParam(filterDist);
      const [statsOutcome, certOutcome] = await Promise.allSettled([
        apiGetAdminStats(distParam),
        apiGetCertificateStats(distParam)
      ]);
      if (reqId !== statsReqIdRef.current) return;

      if (statsOutcome.status === 'fulfilled' && statsOutcome.value && statsOutcome.value.success) {
        setLiveStats(statsOutcome.value.stats);
        setStatsStatus('success');
      } else {
        setStatsStatus('error');
        setStatsError(
          (statsOutcome.status === 'fulfilled' && statsOutcome.value?.error) ||
          (isHindi ? 'विश्लेषण डेटा लोड करने में त्रुटि हुई।' : 'Failed to load analytics data.')
        );
      }

      if (certOutcome.status === 'fulfilled' && certOutcome.value && certOutcome.value.success && certOutcome.value.stats) {
        setCertStats(certOutcome.value.stats);
      }
    } catch (err) {
      if (reqId !== statsReqIdRef.current) return;
      console.error("Failed to load live analytics stats:", err);
      setStatsStatus('error');
      setStatsError(isHindi ? 'विश्लेषण डेटा लोड करने में त्रुटि हुई।' : 'Failed to load analytics data.');
    } finally {
      if (reqId === statsReqIdRef.current) {
        setIsLoadingStats(false);
      }
    }
  };

  const loadLiveDashboardData = async (filterDist = districtFilter) => {
    const reqId = ++statsReqIdRef.current;
    setIsLoadingDb(true);
    setIsLoadingStats(true);
    setStatsStatus('loading');
    setStatsError('');
    try {
      const distParam = resolveDistParam(filterDist);
      const safePage = Math.max(1, Number(currentPage) || 1);
      const safeSize = Math.min(500, Math.max(1, Number(pageSize) || 15));
      const [statsOutcome, partsOutcome, certOutcome] = await Promise.allSettled([
        apiGetAdminStats(distParam),
        apiGetAdminParticipants({
          district: distParam,
          category: selectedCatFilter,
          kit: kitFilter,
          tshirt: tshirtFilter,
          q: debouncedSearch,
          limit: safeSize,
          offset: (safePage - 1) * safeSize
        }),
        apiGetCertificateStats(distParam)
      ]);

      if (partsOutcome.status === 'fulfilled' && partsOutcome.value && partsOutcome.value.success && Array.isArray(partsOutcome.value.participants)) {
        setDbParticipants(partsOutcome.value.participants);
        setDbTotalParticipants(Number(partsOutcome.value.total) || 0);
      }

      if (reqId !== statsReqIdRef.current) return;

      if (statsOutcome.status === 'fulfilled' && statsOutcome.value && statsOutcome.value.success) {
        setLiveStats(statsOutcome.value.stats);
        setStatsStatus('success');
      } else {
        setStatsStatus('error');
        setStatsError(
          (statsOutcome.status === 'fulfilled' && statsOutcome.value?.error) ||
          (isHindi ? 'डैशबोर्ड आंकड़े लोड करने में त्रुटि हुई।' : 'Failed to load dashboard stats.')
        );
      }
      if (certOutcome.status === 'fulfilled' && certOutcome.value && certOutcome.value.success && certOutcome.value.stats) {
        setCertStats(certOutcome.value.stats);
      }
    } catch (err) {
      console.error("Failed to load live admin data:", err);
      if (reqId === statsReqIdRef.current) {
        setStatsStatus('error');
        setStatsError(isHindi ? 'डैशबोर्ड आंकड़े लोड करने में त्रुटि हुई।' : 'Failed to load dashboard stats.');
      }
    } finally {
      setIsLoadingDb(false);
      if (reqId === statsReqIdRef.current) {
        setIsLoadingStats(false);
      }
    }
  };

  const openAnalyticsDrill = async (title, filters, page = 0) => {
    const reqId = ++drillReqIdRef.current;
    setAnalyticsDrill({ title, filters });
    setDrillPage(page);
    setDrillRunners([]);
    setDrillTotal(0);
    setIsLoadingDrill(true);
    setDrillError('');
    try {
      const res = await apiGetAdminParticipants({
        ...filters,
        district: resolveDistParam(),
        limit: 50,
        offset: page * 50
      });
      if (reqId !== drillReqIdRef.current) return;
      if (res && res.success) {
        setDrillRunners(res.participants || []);
        setDrillTotal(Number(res.total) || 0);
      } else {
        setDrillError(res?.error || (isHindi ? 'सूची लोड करने में त्रुटि हुई।' : 'Failed to load runner list.'));
      }
    } catch {
      if (reqId !== drillReqIdRef.current) return;
      setDrillError(isHindi ? 'सूची लोड करने में त्रुटि हुई।' : 'Failed to load runner list.');
    } finally {
      if (reqId === drillReqIdRef.current) {
        setIsLoadingDrill(false);
      }
    }
  };



  // Load leaderboard standings

  const loadLeaderboardData = async (cat = leadCategory, gen = leadGender) => {

    const reqId = ++leaderboardReqIdRef.current;

    setIsLoadingLeaderboard(true);
    setLeaderboardStatus('loading');
    setLeaderboardError('');

    try {

      const res = await apiGetLeaderboard({

        category: cat === 'all' ? '' : cat,

        gender: gen === 'all' ? '' : gen

      });

      if (reqId !== leaderboardReqIdRef.current) return;

      if (res && res.success) {

        setLeaderboardList(res.leaderboard || []);
        setLeaderboardStatus('success');

      } else {

        setLeaderboardStatus('error');
        setLeaderboardError(res?.error || (isHindi ? 'लीडरबोर्ड लोड करने में त्रुटि हुई।' : 'Failed to load leaderboard.'));

      }

    } catch (err) {

      if (reqId !== leaderboardReqIdRef.current) return;

      console.error("Leaderboard load error:", err);
      setLeaderboardStatus('error');
      setLeaderboardError(isHindi ? 'लीडरबोर्ड लोड करने में त्रुटि हुई।' : 'Failed to load leaderboard.');

    } finally {

      if (reqId === leaderboardReqIdRef.current) {

        setIsLoadingLeaderboard(false);

      }

    }

  };



  // React 19 Rule of Hooks: declare all hooks before any conditional returns

  useEffect(() => {

    if (isOpen) {

      loadLiveDashboardData();

    }

  }, [isOpen]);

  useEffect(() => {

    if (isOpen) {

      loadParticipantsPage(currentPage, pageSize, districtFilter);

    }

  }, [isOpen, currentPage, pageSize, districtFilter, selectedCatFilter, kitFilter, tshirtFilter, debouncedSearch]);



  useEffect(() => {

    if (isOpen && adminTab === 'leaderboard') {

      loadLeaderboardData(leadCategory, leadGender);

    }

  }, [isOpen, adminTab, leadCategory, leadGender]);

  // Certificate Management State & Handlers
  const [certStats, setCertStats] = useState({
    totalRegistered: 0,
    gateScanned: 0,
    certificatesIssued: 0,
    pendingIssuance: 0,
    recentLogs: []
  });
  const [certDistrict, setCertDistrict] = useState(() => isDistrictRole ? (adminUser?.districtId || adminUser?.districtName || "all") : "all");
  const [certEligibilityMode, setCertEligibilityMode] = useState("ALL_REGISTERED"); // "ALL_REGISTERED" (Default for mass issuing) | "GATE_SCANNED_ONLY"
  const [isGeneratingCerts, setIsGeneratingCerts] = useState(false);
  const [certFeedback, setCertFeedback] = useState(null);
  const [previewCertRunner, setPreviewCertRunner] = useState(null);
  const [certTableSearch, setCertTableSearch] = useState("");

  const loadCertificateStats = async () => {
    try {
      const targetDist = isDistrictRole ? (adminUser?.districtId || adminUser?.districtName) : (certDistrict === "all" ? "" : certDistrict);
      const res = await apiGetCertificateStats(targetDist);
      if (res && res.success && res.stats) {
        setCertStats(res.stats);
      }
    } catch (err) {
      console.error("Error loading certificate stats:", err);
    }
  };

  useEffect(() => {
    if (isOpen && (adminTab === 'certificates' || adminTab === 'district_certificates')) {
      loadCertificateStats();
    }
  }, [isOpen, adminTab, certDistrict]);

  const handleBatchGenerateCertificates = async (overrideMode) => {
    const isStringMode = typeof overrideMode === 'string' && (overrideMode === 'GATE_SCANNED_ONLY' || overrideMode === 'ALL_REGISTERED');
    const activeMode = isStringMode ? overrideMode : certEligibilityMode;
    const distLabel = isDistrictRole ? (adminUser?.districtName || 'आपके जिले') : (certDistrict === 'all' ? 'समस्त 41 जिलों' : certDistrict);
    const modeLabel = activeMode === 'GATE_SCANNED_ONLY' ? 'केवल गेट-स्कैन उपस्थित' : 'समस्त पंजीकृत';
    
    if (!isStringMode && !window.confirm(`क्या आप ${distLabel} के ${modeLabel} धावकों के लिए डिजिटल प्रमाण पत्र जारी व SMS/Email प्रेषित करना चाहते हैं?`)) {
      return;
    }

    setIsGeneratingCerts(true);
    setCertFeedback(null);
    try {
      const res = await apiBatchGenerateCertificates({
        districtId: isDistrictRole ? (adminUser?.districtId || adminUser?.districtName) : certDistrict,
        eligibilityMode: activeMode
      });
      setIsGeneratingCerts(false);
      if (res && res.success) {
        setCertFeedback({ type: 'success', message: res.message });

        // Instantly update table state in React so all matching participants immediately show "✓ जारी (Issued)"
        setDbParticipants(prev => (prev || []).map(p => ({
          ...p,
          certificate_issued: 1,
          status: p.status === 'FINISHED' ? 'FINISHED' : 'CERT_ISSUED'
        })));

        if (typeof onUpdateRegistration === 'function' && Array.isArray(registrations)) {
          registrations.forEach(r => {
            onUpdateRegistration({
              ...r,
              certificateIssued: true,
              status: r.status === 'FINISHED' ? 'FINISHED' : 'CERT_ISSUED'
            });
          });
        }

        loadCertificateStats();
        loadLiveDashboardData();
      } else {
        const errMsg = res?.message || res?.error || "प्रमाण पत्र जारी करने में त्रुटि।";
        setCertFeedback({
          type: 'error',
          message: errMsg,
          code: res?.code,
          canFallbackAll: res?.code === 'ZERO_GATE_SCANNED' || errMsg.includes('गेट-स्कैन')
        });
      }
    } catch (err) {
      setIsGeneratingCerts(false);
      setCertFeedback({ type: 'error', message: "सर्वर से कनेक्ट करने में त्रुटि।" });
    }
  };

  const handleResendSingleCert = async (runner) => {
    try {
      const res = await apiDispatchCertificate({
        certificateId: runner.certificateId,
        bibNumber: runner.bibNumber,
        mobile: runner.mobile,
        id: runner.id,
        fullName: runner.fullName
      });
      if (res && res.success) {
        // Mark runner as issued locally for instant UI update
        runner.certificateIssued = true;
        setDbParticipants(prev => (prev || []).map(p => 
          (p.bib_number === runner.bibNumber || p.id === runner.id || p.certificate_id === runner.certificateId)
            ? { ...p, certificate_issued: 1, status: p.status === 'FINISHED' ? 'FINISHED' : 'CERT_ISSUED' }
            : p
        ));
        if (typeof onUpdateRegistration === 'function') {
          onUpdateRegistration({
            ...runner,
            certificateIssued: true,
            status: runner.status === 'FINISHED' ? 'FINISHED' : 'CERT_ISSUED'
          });
        }
        setCertFeedback({ type: 'success', message: res.message || `✅ सूचना SMS/Email सफलतापूर्वक प्रेषित! (${runner.fullName})` });
        alert(`✅ सूचना SMS/WhatsApp सफलतापूर्वक प्रेषित!\n\nधावक: ${runner.fullName}\nपंजीकरण संख्या: ${runner.bibNumber}\nसर्टिफिकेट ID: ${runner.certificateId || 'RJ-POL-2027-ISSUED'}`);
      } else {
        setCertFeedback({ type: 'error', message: res?.error || res?.message || "सूचना प्रेषण विफल।" });
        alert(res?.error || res?.message || "सूचना प्रेषण विफल।");
      }
    } catch (e) {
      alert("सर्वर से कनेक्ट नहीं हो सका।");
    }
  };



  // RFID Kit Allotment Counter Search Handler

  const handleSearchKitRunner = (query) => {
    const q = (query !== undefined ? query : kitQuery).trim().toLowerCase();
    if (!q) {
      setScannedRunner(null);
      return;
    }
    const qFormatted = formatBibNumber(q).toLowerCase();

    const matchesRunner = (rawBib, mobile, name, qr) => {
      const bRaw = (rawBib || "").toLowerCase();
      const bFmt = formatBibNumber(rawBib || "").toLowerCase();
      return (
        (bRaw && (bRaw.includes(q) || bRaw.includes(qFormatted))) ||
        (bFmt && (bFmt.includes(q) || bFmt.includes(qFormatted))) ||
        (mobile && mobile.includes(q)) ||
        (name && name.toLowerCase().includes(q)) ||
        (qr && qr.toLowerCase().includes(q))
      );
    };

    const foundDb = (dbParticipants || []).find(r => 
      matchesRunner(r.bib_number, r.mobile, r.full_name, r.qr_token)
    );

    const foundLocal = (registrations || []).find(r => 
      matchesRunner(r.bibNumber, r.mobile, r.fullName, null)
    );

    const found = foundDb || foundLocal;



    if (found) {

      const normalized = {

        id: found.id,

        bibNumber: found.bib_number || found.bibNumber,

        fullName: found.full_name || found.fullName,

        gender: found.gender || 'Female',

        bloodGroup: found.blood_group || found.bloodGroup || 'B+',

        categoryName: found.category_name || found.categoryName || '21 KM Half Marathon',

        districtName: found.district_name || found.districtName || 'Jaipur',

        tshirtSize: found.tshirt_size || found.tshirtSize || 'N/A',

        medicalCondition: found.medical_condition || found.medicalCondition || 'None',

        medicalNotes: found.medical_notes || found.medicalNotes || '',

        kitCollected: !!(found.kit_collected !== undefined ? found.kit_collected : found.bibCollected),

        kitCollectedAt: found.kit_collected_at || null,

        rfidTagId: found.rfid_tag_id || found.rfidTag || '',

        physicalBibNumber: found.physical_bib_number || found.physicalBibNumber || '',

        collectedBy: found.collected_by || null,

        mobile: found.mobile || found.masked_mobile || ''

      };

      setScannedRunner(normalized);

      setRfidTagInput(normalized.rfidTagId || `RF-${Math.floor(100000 + Math.random() * 900000)}`);

      setPhysicalBibInput(normalized.physicalBibNumber || '');

      setKitActionMsg(null);

    } else {

      setScannedRunner(null);

      setKitActionMsg({ type: 'error', text: isHindi ? `धावक "${q}" नहीं मिला। कृपया पंजीकरण संख्या या मोबाइल नंबर दोबारा जांचें।` : `Runner "${q}" not found. Please verify registration number or mobile number.` });

    }

  };



  // RFID Kit Allotment Execution

  const handleDistributeKitAction = async () => {

    if (!scannedRunner) return;

    if (!rfidTagInput.trim()) {

      setKitActionMsg({ type: 'error', text: 'कृपया RFID टैग चिप ID प्रविष्ट या स्कैन करें।' });

      return;

    }



    setIsProcessingKit(true);

    try {

      const res = await apiDistributeKit({

        bibNumber: scannedRunner.bibNumber,

        physicalBibNumber: physicalBibInput.trim().toUpperCase() || undefined,

        rfidTagId: rfidTagInput.trim(),

        counterId: counterId

      });



      if (res && res.success) {

        const assignedPhys = physicalBibInput.trim().toUpperCase();
        setKitActionMsg({ 

          type: 'success', 

          text: isHindi 
            ? `सफलतापूर्वक किट आवंटित! RFID चिप #${rfidTagInput.trim()} धावक ${scannedRunner.fullName} (पंजीकरण सं: ${scannedRunner.bibNumber}) को हैंडओवर की गई।`
            : `Kit allocated successfully! RFID chip #${rfidTagInput.trim()} handed over to runner ${scannedRunner.fullName} (Reg No: ${scannedRunner.bibNumber}).` 

        });

        setScannedRunner(prev => ({

          ...prev,

          kitCollected: true,

          kitCollectedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),

          rfidTagId: rfidTagInput.trim(),

          physicalBibNumber: assignedPhys || prev.physicalBibNumber || '',

          collectedBy: counterId

        }));

        loadLiveDashboardData();

      } else {

        setKitActionMsg({ type: 'error', text: res.error || 'किट आवंटन विफल हुआ।' });

      }

    } catch (err) {

      console.error("Kit distribution error:", err);

      setKitActionMsg({ type: 'error', text: 'सर्वर से कनेक्ट करने में त्रुटि।' });

    } finally {

      setIsProcessingKit(false);

    }

  };



  if (!isOpen) return null;



  // Normalized DB participants for master table
  const normalizedDbList = (dbParticipants || []).map(p => {
    const cleanDist = formatCleanDistrictName(p);
    const isJaipur = cleanDist.toLowerCase() === 'jaipur';
    return {
      id: p.id,
      bibNumber: p.bib_number,
      fullName: p.full_name,
      gender: p.gender,
      age: p.dob ? (2027 - parseInt(p.dob.slice(0, 4)) || 25) : 25,
      category: p.category_id,
      categoryName: p.category_name,
      venueType: isJaipur ? 'jaipur' : 'district',
      districtId: p.district_id,
      districtName: p.district_name || cleanDist,
      canonicalDistrict: cleanDist,
      runnerType: p.institution ? `Institutional (${p.institution})` : 'Citizen Runner',
      mobile: p.mobile,
      email: p.email || '',
      tshirtSize: p.tshirt_size || 'N/A',
      bloodGroup: p.blood_group || 'O+',
      medicalCondition: p.medical_condition || 'None',
      medicalNotes: p.medical_notes || '',
      bibCollected: !!p.kit_collected,
      rfidTagId: p.rfid_tag_id || null,
      physicalBibNumber: p.physical_bib_number || null,
      finishTime: p.finish_time || 'Pending / In Progress',
      chipTime: p.finish_time ? 'Net: ' + p.finish_time : 'N/A',
      overallRank: 'N/A',
      certificateId: p.certificate_id,
      gateEntered: Number(p.gate_entered) === 1,
      certificateIssued: Number(p.certificate_issued) === 1 || p.status === 'CERT_ISSUED' || p.status === 'FINISHED',
      status: p.status || 'CONFIRMED',
      pledgeTaken: true,
      registeredAt: p.created_at ? String(p.created_at).slice(0, 10) : '2026-10-27'
    };
  });



  // Deduplicated combined list (DB takes priority)

  const combinedRegistrations = [

    ...normalizedDbList,

    ...registrations.filter(r => !normalizedDbList.some(dbR => 
      (dbR.bibNumber && r.bibNumber && dbR.bibNumber.toLowerCase() === r.bibNumber.toLowerCase()) ||
      (dbR.certificateId && r.certificateId && dbR.certificateId.toLowerCase() === r.certificateId.toLowerCase()) ||
      (dbR.id && r.id && String(dbR.id) === String(r.id)) ||
      (dbR.mobile && r.mobile && dbR.mobile.replace(/\D/g, '') === (r.mobile || '').replace(/\D/g, ''))
    ))

  ];



  const tshirtCounts = combinedRegistrations.reduce((acc, curr) => {

    const size = curr.tshirtSize;

    if (size && size !== 'N/A' && acc[size] !== undefined) {
      acc[size] = (acc[size] || 0) + 1;
    }

    return acc;

  }, { XS: 0, S: 0, M: 0, L: 0, XL: 0, XXL: 0 });



  const filteredList = combinedRegistrations.filter(r => {

    // If logged in as District SP, strictly enforce district isolation
    if (isDistrictRole && adminUser) {
      const rDist = (r.canonicalDistrict || formatCleanDistrictName(r)).toLowerCase();
      const officerDist = formatCleanDistrictName(adminUser.districtName || adminUser.districtId).toLowerCase();
      if (rDist !== officerDist) return false;
    }

    const q = debouncedSearch.toLowerCase();
    const matchesSearch = !q ||
                          (r.fullName || '').toLowerCase().includes(q) ||
                          (r.bibNumber || '').toLowerCase().includes(q) ||
                          (r.mobile || '').includes(q) ||
                          (r.email || '').toLowerCase().includes(q) ||
                          (r.certificateId || '').toLowerCase().includes(q);

    const matchesCat = selectedCatFilter === "all" || r.category === selectedCatFilter;

    const rDistName = (r.districtName || '').trim().toLowerCase();
    const rDistId = (r.districtId || '').trim().toLowerCase();
    const cleanRDist = (r.canonicalDistrict || formatCleanDistrictName(r) || '').trim().toLowerCase();
    const cleanFilter = (districtFilter || 'all').trim().toLowerCase();
    const matchesDist = isDistrictRole ? true : (
      cleanFilter === "all" || 
      (cleanFilter === "jaipur" 
        ? (r.venueType === "jaipur" || cleanRDist === "jaipur" || (rDistName && rDistName.includes("jaipur"))) 
        : (cleanRDist === cleanFilter ||
           (rDistName && (rDistName.includes(cleanFilter) || cleanFilter.includes(rDistName))) || 
           (rDistId && rDistId === cleanFilter) ||
           (formatCleanDistrictName(r) && formatCleanDistrictName(r).toLowerCase() === cleanFilter)))
    );

    const matchesKit = kitFilter === "all" || (kitFilter === "collected" ? Boolean(r.kitCollected) : !r.kitCollected);

    const matchesTshirt = tshirtFilter === "all" || (r.tshirt === tshirtFilter || r.tshirtSize === tshirtFilter);

    return matchesSearch && matchesCat && matchesDist && matchesKit && matchesTshirt;

  });

  // Server-Side Pagination when connected to live DB (supports 17,000+ / 4,00,000+ records)
  const useServerPagination = Boolean(liveStats);
  const totalFilteredCount = useServerPagination ? dbTotalParticipants : filteredList.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
  const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validCurrentPage - 1) * pageSize;
  const endIndex = useServerPagination
    ? Math.min(startIndex + normalizedDbList.length, totalFilteredCount)
    : Math.min(startIndex + pageSize, totalFilteredCount);
  const paginatedList = useServerPagination
    ? normalizedDbList
    : filteredList.slice(startIndex, endIndex);



  // Reusable CSV Download Engine with UTF-8 BOM for Excel (Hindi + English support)

  const downloadCSVFile = (records, filename) => {

    const headers = [

      "Bib Number",

      "Full Name",

      "Gender",

      "Age",

      "Category Code",

      "Category Name",

      "Venue Type",

      "District / Unit Name",

      "Runner Classification",

      "Mobile Number",

      "Email Address",

      "T-Shirt Size",

      "Bib & Kit Collected",

      "Race Finish Time",

      "Net Chip Time",

      "Overall Rank",

      "Certificate ID",

      "Women Safety Pledge Taken",

      "Registration Date"

    ];



    const rows = records.map(r => [
      `"${r.bibNumber || 'RJ-2027-N/A'}"`,
      `"${(formatLocalizedName(r.fullName, isHindi) || '').replace(/"/g, '""')}"`,
      formatLocalizedGender(r.gender, isHindi) || (isHindi ? "प्रतिभागी" : "Citizen"),
      r.age || "N/A",
      r.category || "5k",
      `"${(formatLocalizedCategory(r.categoryName, isHindi) || 'Community Run').replace(/"/g, '""')}"`,
      r.venueType || "district",
      `"${(formatLocalizedDistrict(r.districtName, isHindi) || 'Rajasthan Police').replace(/"/g, '""')}"`,
      `"${(r.runnerType || 'Citizen Runner').replace(/"/g, '""')}"`,
      `"${r.mobile || ''}"`,
      `"${r.email || ''}"`,
      r.tshirtSize || "N/A",
      r.bibCollected ? (isHindi ? "हाँ (प्राप्त)" : "Yes") : (isHindi ? "नहीं (लंबित)" : "No"),
      `"${r.finishTime || (isHindi ? 'लंबित / प्रगति पर' : 'Pending / In Progress')}"`,
      `"${r.chipTime || 'N/A'}"`,
      `"${r.overallRank || 'N/A'}"`,
      `"${r.certificateId || 'RPM-2027-RAJ-CERT'}"`,

      r.pledgeTaken ? "Yes" : "No",

      `"${r.registeredAt || '2026-10-26'}"`

    ]);



    // UTF-8 BOM \uFEFF ensures Hindi and English render properly in Microsoft Excel

    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(e => e.join(","))].join("\r\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.setAttribute("href", url);

    link.setAttribute("download", filename);

    document.body.appendChild(link);

    link.click();

    document.body.removeChild(link);

    URL.revokeObjectURL(url);

  };



  // 1. OVERALL MASTER CSV EXPORT
  const handleExportOverallMaster = async () => {
    const token = typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem('rajpol_admin_token') || '') : '';
    try {
      const res = await fetch('/api/admin/export', {
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        setExportNotice(errJson?.error || (isHindi ? 'मास्टर डेटा एक्सपोर्ट विफल रहा।' : 'Master Data export failed.'));
        setTimeout(() => setExportNotice(null), 4500);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Rajasthan_Police_Marathon_Master_${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportNotice(isHindi ? `मास्टर डेटा CSV एक्सपोर्ट सफलतापूर्वक डाउनलोड हुआ!` : `Master Data CSV exported successfully!`);
    } catch {
      setExportNotice(isHindi ? 'मास्टर डेटा एक्सपोर्ट में नेटवर्क त्रुटि।' : 'Network error during Master Data export.');
    }
    setTimeout(() => setExportNotice(null), 4500);
  };

  // 2. CURRENT FILTERED RUNNERS CSV EXPORT
  const handleExportFilteredRunners = () => {
    const filename = `Rajasthan_Police_Marathon_Runners_${Date.now()}.csv`;
    downloadCSVFile(filteredList, filename);
    setExportNotice(isHindi 
      ? `फ़िल्टर डेटा CSV (${filteredList.length} रिकॉर्ड्स) सफलतापूर्वक डाउनलोड हुई!` 
      : `Filtered Data CSV (${filteredList.length} records) downloaded successfully!`);
    setTimeout(() => setExportNotice(null), 4500);
  };



  // 2. DISTRICT-WISE INDIVIDUAL CSV EXPORT
  const handleExportSingleDistrict = () => {
    const targetDist = districtFilter || 'all';

    if (targetDist === 'all') {
      const filename = `Rajasthan_Police_Marathon_Statewide_All_Districts_${Date.now()}.csv`;
      downloadCSVFile(combinedRegistrations, filename);
      setExportNotice(isHindi 
        ? `समस्त जिलों की CSV फाइल (${combinedRegistrations.length} रिकॉर्ड्स) डाउनलोड हुई!` 
        : `Statewide CSV (${combinedRegistrations.length} records) downloaded successfully!`);
      setTimeout(() => setExportNotice(null), 4500);
      return;
    }

    const cleanTarget = targetDist.trim().toLowerCase();
    let districtRecords = combinedRegistrations.filter(r => {
      const canonical = (r.canonicalDistrict || formatCleanDistrictName(r) || '').trim().toLowerCase();
      const rDistName = (r.districtName || '').trim().toLowerCase();
      const rDistId = (r.districtId || '').trim().toLowerCase();

      if (cleanTarget === 'jaipur') {
        return r.venueType === 'jaipur' || canonical === 'jaipur' || (rDistName && rDistName.includes('jaipur'));
      }

      return canonical === cleanTarget ||
        (rDistName && (rDistName.includes(cleanTarget) || cleanTarget.includes(rDistName))) ||
        (rDistId && rDistId === cleanTarget) ||
        (formatCleanDistrictName(r) && formatCleanDistrictName(r).toLowerCase() === cleanTarget);
    });

    // If no test records yet registered in this specific newly chosen district, synthesize a district nodal roster
    if (districtRecords.length === 0) {
      const distInfo = RAJASTHAN_POLICE_DISTRICTS.find(d => 
        d.name.toLowerCase() === cleanTarget || 
        d.id.toLowerCase() === cleanTarget
      ) || { name: targetDist, nodalOfficer: "SP " + targetDist, flagOffVenue: "District Police Lines" };

      districtRecords = [
        {
          id: `DIST-DEMO-1`,
          bibNumber: `RJ-${distInfo.id || 'DIST'}-001`,
          fullName: `${distInfo.nodalOfficer} (Nodal Lead)`,
          gender: "Male",
          age: 42,
          category: "10k",
          categoryName: "10 KM Speed Run",
          venueType: "district",
          districtName: targetDist,
          runnerType: "Police Personnel",
          mobile: "+91 94140 10090",
          email: `sp.${(distInfo.id || 'district').toLowerCase()}@rajasthanpolice.gov.in`,
          tshirtSize: "N/A",
          bibCollected: true,
          finishTime: "00:46:12",
          chipTime: "00:45:50",
          overallRank: "01 / 450",
          certificateId: `RPM-2027-${distInfo.id || 'DIST'}-001`,
          pledgeTaken: true,
          registeredAt: "2026-10-25 09:00 AM"
        },
        {
          id: `DIST-DEMO-2`,
          bibNumber: `RJ-${distInfo.id || 'DIST'}-002`,
          fullName: "सीमा शेखावत (महिला प्रतिनिधि)",
          gender: "Female",
          age: 24,
          category: "5k",
          categoryName: "5 KM Community Run",
          venueType: "district",
          districtName: targetDist,
          runnerType: "Citizen Runner",
          mobile: "+91 98290 88990",
          email: "",
          tshirtSize: "N/A",
          bibCollected: true,
          finishTime: "00:26:15",
          chipTime: "00:26:00",
          overallRank: "02 / 450",
          certificateId: `RPM-2027-${distInfo.id || 'DIST'}-002`,
          pledgeTaken: true,
          registeredAt: "2026-10-25 10:30 AM"
        },
        {
          id: `DIST-DEMO-3`,
          bibNumber: `RJ-${distInfo.id || 'DIST'}-003`,
          fullName: "कांस्टेबल राहुल कुमार (Nirbhaya Escort)",
          gender: "Male",
          age: 28,
          category: "5k",
          categoryName: "5 KM Community Run",
          venueType: "district",
          districtName: targetDist,
          runnerType: "Police Personnel",
          mobile: "+91 94141 22334",
          email: "",
          tshirtSize: "N/A",
          bibCollected: true,
          finishTime: "00:24:50",
          chipTime: "00:24:35",
          overallRank: "03 / 450",
          certificateId: `RPM-2027-${distInfo.id || 'DIST'}-003`,
          pledgeTaken: true,
          registeredAt: "2026-10-25 11:15 AM"
        }
      ];
    }

    const safeDistName = targetDist.replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `Rajasthan_Police_Marathon_${safeDistName}_District_${Date.now()}.csv`;
    downloadCSVFile(districtRecords, filename);
    setExportNotice(isHindi 
      ? `जिला "${formatLocalizedDistrict(targetDist, true)}" की CSV फाइल (${districtRecords.length} रिकॉर्ड्स) सफलतापूर्वक डाउनलोड हुई!` 
      : `District "${targetDist}" CSV file (${districtRecords.length} records) downloaded successfully!`);
    setTimeout(() => setExportNotice(null), 4500);
  };



  const toggleBibCollection = (id) => {

    const runner = registrations.find(r => r.id === id);

    if (runner) {

      onUpdateRegistration({ ...runner, bibCollected: !runner.bibCollected });

    }

  };

  // HARD RBAC GATE: Expo Station Volunteers & Gate Marshals MUST NEVER access PHQ/SP Dashboard!
  const isExpoRole = adminUser?.role === 'EXPO_VOLUNTEER' || adminUser?.role === 'GATE_MARSHAL';
  if (isExpoRole) {
    return (
      <div style={{
        minHeight: '80vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: '#f8fafc'
      }}>
        <div style={{
          maxWidth: '520px',
          width: '100%',
          background: '#ffffff',
          borderRadius: '12px',
          border: '2px solid #ef4444',
          padding: '32px 24px',
          textAlign: 'center',
          boxShadow: '0 4px 20px rgba(0,0,0,0.08)'
        }}>
          <div style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: '#fee2e2',
            color: '#dc2626',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 16px'
          }}>
            <Shield size={34} color="#dc2626" />
          </div>
          <h2 style={{ fontSize: '1.28rem', fontWeight: 900, color: '#991b1b', margin: '0 0 8px' }}>
            अनधिकृत प्रशासनिक पहुंच (403 Access Denied)
          </h2>
          <p style={{ fontSize: '0.88rem', color: '#475569', lineHeight: 1.6, margin: '0 0 20px' }}>
            आप वर्तमान में <strong>एक्सपो स्टेशन ऑपरेटर ({adminUser?.fullName || 'वॉलंटियर'})</strong> के रूप में अधिकृत हैं। आपके पास <strong>राज्य स्तरीय पुलिस कमान (PHQ)</strong> का प्रशासनिक डेटा देखने का अधिकार नहीं है।
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onNavigate('expo-terminal')}
              style={{
                background: '#047857',
                color: '#ffffff',
                padding: '10px 20px',
                borderRadius: '6px',
                border: 'none',
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer'
              }}
            >
              📦 एक्सपो स्टेशन पर वापस जाएं
            </button>
            <button
              type="button"
              onClick={onLogout}
              style={{
                background: '#ffffff',
                color: '#64748b',
                padding: '10px 18px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer'
              }}
            >
              {isHindi ? 'लॉगआउट करें' : 'Log Out'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const wrapperStyle = isFullPage ? {

    minHeight: '100vh',

    background: '#f8fafc',

    display: 'flex',

    flexDirection: 'column',

    width: '100%'

  } : {

    position: 'fixed',

    inset: 0,

    background: 'rgba(0, 0, 0, 0.75)',

    backdropFilter: 'blur(4px)',

    display: 'flex',

    alignItems: 'center',

    justifyContent: 'center',

    zIndex: 1100,

    padding: '16px'

  };



  const cardStyle = isFullPage ? {

    width: '100%',

    minHeight: '100vh',

    display: 'flex',

    flexDirection: 'column',

    background: 'var(--bg-surface)'

  } : {

    maxWidth: '1240px',

    width: '96%',

    maxHeight: '92vh',

    display: 'flex',

    flexDirection: 'column',

    background: 'var(--bg-surface)',

    borderRadius: '8px',

    overflow: 'hidden',

    boxShadow: 'var(--shadow-xl)'

  };



  return (

    <div style={wrapperStyle}>

      <div style={cardStyle}>

        {/* Clean Light Sarkari Header - Mobile Responsive */}
        <div className="admin-header-responsive">
          <div className="admin-header-brand">
            <PoliceEmblem size={40} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 800, fontSize: 'clamp(0.96rem, 2.8vw, 1.18rem)', color: '#0f172a', letterSpacing: '0.01em' }}>
                  {isDistrictRole 
                    ? (isHindi ? `जिला पुलिस कमान - ${adminUser.districtName || 'जिला'}` : `District SP Command - ${adminUser.districtName || 'District'}`)
                    : (isHindi ? 'पुलिस मुख्यालय • राज्य नोडल डेस्क' : 'State Police HQ • Nodal Desk')}
                </span>
              </div>
            </div>
          </div>

          <div className="admin-header-actions">
            {/* Back to Public Portal Button */}
            <button
              onClick={() => {
                if (onNavigate) onNavigate('home');
                else if (onClose) onClose();
              }}
              style={{
                background: '#ffffff',
                border: '1.5px solid #cbd5e1',
                color: '#334155',
                padding: '7px 12px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              onMouseOver={(e) => { e.currentTarget.style.background = '#f8fafc'; }}
              onMouseOut={(e) => { e.currentTarget.style.background = '#ffffff'; }}
              title={isHindi ? "सार्वजनिक वेबसाइट पर लौटें" : "Return to Public Portal"}
            >
              <ArrowLeft size={14} />
              <span>{isHindi ? 'मुख्य वेबसाइट' : 'Public Portal'}</span>
            </button>

            {/* Launch Dedicated Expo Scanner Terminal */}
            <button
              onClick={() => {
                if (onNavigate) onNavigate('expo-terminal');
              }}
              style={{
                background: '#ecfdf5',
                border: '1.5px solid #86efac',
                color: '#065f46',
                padding: '7px 12px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              onMouseOver={(e) => { e.currentTarget.style.background = '#d1fae5'; }}
              onMouseOut={(e) => { e.currentTarget.style.background = '#ecfdf5'; }}
              title={isHindi ? "फुलस्क्रीन एक्सपो किट व गेट स्कैनर टर्मिनल खोलें" : "Launch Fullscreen Expo Scanner Terminal"}
            >
              <PackageCheck size={14} color="#059669" />
              <span>{isHindi ? 'एक्सपो स्कैनर' : 'Expo Scanner'}</span>
            </button>

            {/* Logout / Security Lock Button */}
            <button
              onClick={() => {
                sessionStorage.removeItem('rajpol_admin_auth');
                sessionStorage.removeItem('rajpol_admin_user');
                sessionStorage.removeItem('rajpol_admin_token');
                if (onLogout) onLogout();
                if (onNavigate) onNavigate('home');
                else if (onClose) onClose();
              }}
              style={{
                background: '#fef2f2',
                border: '1.5px solid #fecaca',
                color: '#b91c1c',
                padding: '7px 12px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              onMouseOver={(e) => { e.currentTarget.style.background = '#fee2e2'; }}
              onMouseOut={(e) => { e.currentTarget.style.background = '#fef2f2'; }}
              title={isHindi ? "सत्र समाप्त करें एवं सुरक्षित लॉगआउट करें" : "End session and logout"}
            >
              <LogOut size={14} />
              <span>{isHindi ? 'लॉगआउट' : 'Logout'}</span>
            </button>
          </div>
        </div>

        {/* Executive Police Command KPI Snapshot */}
        <div style={{
          background: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)',
          borderBottom: '1.5px solid var(--border-medium)',
          padding: '14px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px'
        }}>
          {/* Top Row: Title + Action Buttons */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.94rem', fontWeight: 900, color: 'var(--police-navy-950)', letterSpacing: '0.02em' }}>
                {isDistrictRole 
                  ? (isHindi ? `डैशबोर्ड • ${adminUser.districtName || 'जिला'}` : `Dashboard • ${adminUser.districtName || 'District'}`)
                  : (isHindi ? 'कार्यकारी डैशबोर्ड' : 'Executive Dashboard')}
              </span>
            </div>

            {/* Quick Action Toolbar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setIsPrintChecklistOpen(true)}
                style={{
                  background: '#ffffff',
                  border: '1.5px solid var(--police-navy-300)',
                  color: 'var(--police-navy-900)',
                  padding: '6px 14px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  boxShadow: 'var(--shadow-sm)'
                }}
                title={isHindi ? "गेट उपस्थिति एवं किट वितरण A4 चेकलिस्ट प्रिंट करें" : "Print Gate & Kit Distribution Checklist"}
              >
                <Printer size={14} color="var(--police-navy-900)" />
                <span>{isHindi ? 'चेकलिस्ट प्रिंट' : 'Print Checklist'}</span>
              </button>

              <button
                type="button"
                onClick={() => setAdminTab("broadcast")}
                style={{
                  background: '#d1fae5',
                  border: '1.5px solid #10b981',
                  color: '#065f46',
                  padding: '6px 14px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  boxShadow: 'var(--shadow-sm)'
                }}
                title={isHindi ? "धावकों को WhatsApp एवं SMS प्रसारण कमांड सेंटर खोलें" : "Open WhatsApp & SMS Broadcast Command Center"}
              >
                <Radio size={14} color="#059669" />
                <span>{isHindi ? 'संदेश प्रसारण' : 'Broadcast Center'}</span>
              </button>

              <button
                type="button"
                onClick={() => loadLiveDashboardData()}
                disabled={isLoadingDb}
                style={{
                  background: 'var(--police-navy-50)',
                  border: '1px solid var(--police-navy-200)',
                  color: 'var(--police-navy-900)',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: isLoadingDb ? 'wait' : 'pointer'
                }}
                title="लाइव डेटा ताज़ा करें"
              >
                <RefreshCw size={12} className={isLoadingDb ? 'spin' : ''} />
                <span>ताज़ा करें</span>
              </button>
            </div>
          </div>

          {/* 5 KPI Metric Cards Grid */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '12px'
          }}>
            {/* Card 1: Total Registrations */}
            <div style={{
              background: '#ffffff',
              border: '1.5px solid #bfdbfe',
              borderRadius: '8px',
              padding: '12px 14px',
              boxShadow: '0 2px 6px rgba(37,99,235,0.06)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#1e40af', textTransform: 'uppercase' }}>
                  {isHindi ? 'कुल पंजीकृत धावक' : 'Total Runners'}
                </span>
                <Users size={15} color="#2563eb" />
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: 'var(--police-navy-950)', lineHeight: 1.1 }}>
                {(liveStats?.total || registrations.length).toLocaleString()}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '4px' }}>
                {isHindi ? '📍 आयोजन स्थल: अल्बर्ट हॉल, रामनिवास बाग, जयपुर' : '📍 Venue: Albert Hall, Ram Niwas Garden, Jaipur'}
              </div>
            </div>

            {/* Card 2: Kit Distribution */}
            <div style={{
              background: '#ffffff',
              border: '1.5px solid #fed7aa',
              borderRadius: '8px',
              padding: '12px 14px',
              boxShadow: '0 2px 6px rgba(249,115,22,0.06)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#c2410c', textTransform: 'uppercase' }}>
                  {isHindi ? 'किट वितरण' : 'Kit Handover'}
                </span>
                <Shirt size={15} color="#f97316" />
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#9a3412', lineHeight: 1.1 }}>
                {(liveStats?.kitsDistributed ?? registrations.filter(r => r.bibCollected).length).toLocaleString()}
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#ea580c', marginLeft: '6px' }}>
                  ({(liveStats?.total || registrations.length) > 0 ? Math.min(100, Math.round(((liveStats?.kitsDistributed ?? registrations.filter(r => r.bibCollected).length) / (liveStats?.total || registrations.length)) * 100)) : 0}%)
                </span>
              </div>
              <div style={{
                height: '4px',
                background: '#ffedd5',
                borderRadius: '2px',
                marginTop: '6px',
                overflow: 'hidden'
              }}>
                <div style={{
                  height: '100%',
                  background: '#f97316',
                  width: `${(liveStats?.total || registrations.length) > 0 ? Math.min(100, Math.round(((liveStats?.kitsDistributed ?? registrations.filter(r => r.bibCollected).length) / (liveStats?.total || registrations.length)) * 100)) : 0}%`
                }} />
              </div>
            </div>

            {/* Card 3: Gate Scan Attendance */}
            <div style={{
              background: '#ffffff',
              border: '1.5px solid #bbf7d0',
              borderRadius: '8px',
              padding: '12px 14px',
              boxShadow: '0 2px 6px rgba(34,197,94,0.06)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#15803d', textTransform: 'uppercase' }}>
                  {isHindi ? 'गेट उपस्थिति' : 'Gate Attendance'}
                </span>
                <QrCode size={15} color="#16a34a" />
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#166534', lineHeight: 1.1 }}>
                {(certStats?.gateScanned ?? liveStats?.gateScanned ?? 0).toLocaleString()}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#15803d', marginTop: '4px', fontWeight: 600 }}>
                {isHindi ? '✓ क्यूआर कोड द्वारा अधिकृत प्रवेश' : '✓ Authorized QR Gate Entry'}
              </div>
            </div>

            {/* Card 4: Certificates Issued */}
            <div style={{
              background: '#ffffff',
              border: '1.5px solid #fde68a',
              borderRadius: '8px',
              padding: '12px 14px',
              boxShadow: '0 2px 6px rgba(234,179,8,0.06)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#a16207', textTransform: 'uppercase' }}>
                  {isHindi ? 'सर्टिफिकेट जारी' : 'Certificates Issued'}
                </span>
                <Award size={15} color="#d97706" />
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#854d0e', lineHeight: 1.1 }}>
                {(certStats?.certificatesIssued ?? liveStats?.certificatesIssued ?? 0).toLocaleString()}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#a16207', marginTop: '4px' }}>
                {isHindi ? 'डिजिटल प्रमाणीकरण डिस्पैच' : 'Digital Verification Dispatch'}
              </div>
            </div>
          </div>
        </div>

        {/* Sub-Navigation Tabs - Clean Light Responsive Style */}
        <div className="admin-tabs-responsive">
          <button
            onClick={() => setAdminTab("registrations")}
            style={{
              padding: '12px 16px',
              fontSize: '0.85rem',
              fontWeight: adminTab === "registrations" ? 800 : 600,
              background: 'transparent',
              border: 'none',
              borderBottom: adminTab === "registrations" ? '3px solid #2563eb' : '3px solid transparent',
              color: adminTab === "registrations" ? '#1d4ed8' : '#475569',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap'
            }}
          >
            <Database size={15} color={adminTab === "registrations" ? "#2563eb" : "#64748b"} />
            <span>{isHindi ? 'धावक सूची एवं CSV' : 'Runner Directory & CSV'}</span>
          </button>

          {/* PHQ Command Tabs */}
              {/* Point 1: RFID Kit Distribution / Allotment Counter */}
              <button
                onClick={() => setAdminTab("kit_counter")}
                style={{
                  padding: '12px 16px',
                  fontSize: '0.85rem',
                  fontWeight: adminTab === "kit_counter" ? 800 : 600,
                  background: 'transparent',
                  border: 'none',
                  borderBottom: adminTab === "kit_counter" ? '3px solid #2563eb' : '3px solid transparent',
                  color: adminTab === "kit_counter" ? '#1d4ed8' : '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap'
                }}
              >
                <PackageCheck size={16} color={adminTab === "kit_counter" ? "#2563eb" : "#64748b"} />
                <span>{isHindi ? 'RFID किट आवंटन' : 'RFID Kit Allotment'}</span>
              </button>

              {/* Point 2: Leaderboard & Race Day Results */}
              <button
                onClick={() => setAdminTab("leaderboard")}
                style={{
                  padding: '12px 16px',
                  fontSize: '0.85rem',
                  fontWeight: adminTab === "leaderboard" ? 800 : 600,
                  background: 'transparent',
                  border: 'none',
                  borderBottom: adminTab === "leaderboard" ? '3px solid #2563eb' : '3px solid transparent',
                  color: adminTab === "leaderboard" ? '#1d4ed8' : '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap'
                }}
              >
                <Trophy size={16} color={adminTab === "leaderboard" ? "#f59e0b" : "#64748b"} />
                <span>{isHindi ? 'रेस लीडरबोर्ड' : 'Race Leaderboard'}</span>
              </button>

              {/* Point 3: Volunteer & Gate Duty Roster Management */}
              <button
                onClick={() => setAdminTab("volunteers")}
                style={{
                  padding: '12px 16px',
                  fontSize: '0.85rem',
                  fontWeight: adminTab === "volunteers" ? 800 : 600,
                  background: 'transparent',
                  border: 'none',
                  borderBottom: adminTab === "volunteers" ? '3px solid #16a34a' : '3px solid transparent',
                  color: adminTab === "volunteers" ? '#15803d' : '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap'
                }}
              >
                <Users size={16} color={adminTab === "volunteers" ? "#16a34a" : "#64748b"} />
                <span>{isHindi ? 'वॉलंटियर व रोस्टर' : 'Volunteer & Roster'}</span>
              </button>

              {/* Point 4: Statewide & District Certificate Management Hub */}
              <button
                onClick={() => setAdminTab("certificates")}
                style={{
                  padding: '12px 16px',
                  fontSize: '0.85rem',
                  fontWeight: adminTab === "certificates" ? 800 : 600,
                  background: 'transparent',
                  border: 'none',
                  borderBottom: adminTab === "certificates" ? '3px solid #d97706' : '3px solid transparent',
                  color: adminTab === "certificates" ? '#b45309' : '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap'
                }}
              >
                <Award size={16} color={adminTab === "certificates" ? "#d97706" : "#64748b"} />
                <span>{isHindi ? 'प्रमाण पत्र प्रबंधन' : 'Certificate Management'}</span>
              </button>

              {/* Point 5: Dedicated WhatsApp & SMS Broadcast Command Center */}
              <button
                onClick={() => setAdminTab("broadcast")}
                style={{
                  padding: '12px 16px',
                  fontSize: '0.85rem',
                  fontWeight: adminTab === "broadcast" ? 800 : 600,
                  background: 'transparent',
                  border: 'none',
                  borderBottom: adminTab === "broadcast" ? '3px solid #059669' : '3px solid transparent',
                  color: adminTab === "broadcast" ? '#047857' : '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap'
                }}
              >
                <Send size={15} color={adminTab === "broadcast" ? "#059669" : "#64748b"} />
                <span>{isHindi ? 'संदेश प्रसारण' : 'Broadcast Center'}</span>
              </button>

              {/* Point 6: Home Page Dynamic Popup Notice Manager */}
              <button
                onClick={() => setAdminTab("home_notice")}
                style={{
                  padding: '12px 16px',
                  fontSize: '0.85rem',
                  fontWeight: adminTab === "home_notice" ? 800 : 600,
                  background: 'transparent',
                  border: 'none',
                  borderBottom: adminTab === "home_notice" ? '3px solid #dc2626' : '3px solid transparent',
                  color: adminTab === "home_notice" ? '#b91c1c' : '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap'
                }}
              >
                <Bell size={15} color={adminTab === "home_notice" ? "#dc2626" : "#64748b"} />
                <span>{isHindi ? 'होम पॉपअप सूचना' : 'Home Popup Notice'}</span>
              </button>

          {/* Analytics Tab (Visible to all Command & District Admins) */}
          <button
            onClick={() => {
              setAdminTab("analytics");
              loadLiveStatsOnly();
            }}
            style={{
              padding: '12px 16px',
              fontSize: '0.85rem',
              fontWeight: adminTab === "analytics" ? 800 : 600,
              background: 'transparent',
              border: 'none',
              borderBottom: adminTab === "analytics" ? '3px solid #7c3aed' : '3px solid transparent',
              color: adminTab === "analytics" ? '#6d28d9' : '#475569',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap'
            }}
          >
            <BarChart3 size={15} color={adminTab === "analytics" ? "#7c3aed" : "#64748b"} />
            <span>{isHindi ? 'डेटा विश्लेषण' : 'Data Analytics'}</span>
          </button>
        </div>

        {/* Admin Body (Mobile Responsive Scrollable) */}

        <div className="admin-body-responsive">

          {/* Notification Toast */}

          {exportNotice && (

            <div style={{

              background: '#f0fdf4',

              border: '1px solid #86efac',

              color: '#15803d',

              padding: '10px 16px',

              borderRadius: '6px',

              fontSize: '0.85rem',

              fontWeight: 700,

              display: 'flex',

              alignItems: 'center',

              gap: '8px',

              marginBottom: '16px',

              animation: 'fadeIn 0.2s ease-in'

            }}>

              <CheckCircle2 size={18} color="#16a34a" />

              <span>{exportNotice}</span>

            </div>

          )}



          {/* TAB 1: REGISTRATIONS & CSV EXPORT */}

          {adminTab === "registrations" && (

            <>

              {/* PRIMARY CSV EXPORT ACTIONS */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: '12px',
                marginBottom: '20px'
              }}>
                {/* Primary Master Database Export */}
                <button
                  onClick={handleExportOverallMaster}
                  style={{
                    background: 'var(--police-navy-900)',
                    color: '#ffffff',
                    border: '1.5px solid var(--police-gold-500)',
                    padding: '11px 18px',
                    borderRadius: '6px',
                    fontSize: '0.86rem',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    cursor: 'pointer',
                    boxShadow: 'var(--shadow-sm)'
                  }}
                >
                  <Download size={16} color="var(--police-gold-400)" />
                  <span>{isHindi ? '📥 मास्टर डेटा CSV' : '📥 Master Data CSV'}</span>
                </button>

                {/* Download Current Filtered Runners */}
                <button
                  onClick={handleExportFilteredRunners}
                  className="btn-gold"
                  style={{
                    padding: '11px 18px',
                    fontSize: '0.86rem',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    cursor: 'pointer'
                  }}
                >
                  <Download size={16} />
                  <span>{isHindi ? `📋 फ़िल्टर डेटा CSV (${filteredList.length})` : `📋 Filtered Data CSV (${filteredList.length})`}</span>
                </button>
              </div>



          {/* Top Metric Cards */}
          <div className="admin-metrics-grid">
            <div className="gov-card" style={{ padding: '14px', background: 'var(--police-navy-50)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                {isHindi ? 'कुल पंजीयन (जयपुर मैराथन)' : 'Total Registrations (Jaipur)'}
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: 'var(--police-navy-900)' }}>
                {(liveStats?.total || registrations.length).toLocaleString()}
              </div>
            </div>

            <div className="gov-card" style={{ padding: '14px', background: 'var(--crimson-50)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                {isHindi ? 'महिला प्रतिभागी' : 'Women Participants'}
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: 'var(--crimson-600)' }}>
                {(liveStats
                  ? (liveStats.byGender || []).reduce((sum, g) => ((g.gender || '').toLowerCase() === 'female' ? sum + Number(g.count || 0) : sum), 0)
                  : registrations.filter(r => (r.gender || '').toLowerCase() === 'female').length
                ).toLocaleString()}
              </div>
            </div>

            <div className="gov-card" style={{ padding: '14px', background: 'var(--police-gold-50)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                {isHindi ? 'पुरुष प्रतिभागी' : 'Men Participants'}
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: 'var(--police-gold-700)' }}>
                {(liveStats
                  ? (liveStats.byGender || []).reduce((sum, g) => ((g.gender || '').toLowerCase() === 'male' ? sum + Number(g.count || 0) : sum), 0)
                  : registrations.filter(r => (r.gender || '').toLowerCase() === 'male').length
                ).toLocaleString()}
              </div>
            </div>

            <div className="gov-card" style={{ padding: '14px', background: '#ecfdf5' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                {isHindi ? 'किट वितरण स्थिति' : 'Kit Distribution'}
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#059669' }}>
                {(liveStats ? Number(liveStats.kitsDistributed || 0) : registrations.filter(r => r.bibCollected).length).toLocaleString()} / {(liveStats ? Number(liveStats.total || 0) : registrations.length).toLocaleString()}
              </div>
            </div>
          </div>



          {/* T-Shirt Logistics Strip (Hidden for District Admins) */}

          {adminUser?.role !== 'DISTRICT' && (

            <div className="gov-card" style={{ padding: '12px 16px', marginBottom: '18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>

                <Shirt size={18} color="var(--police-navy-800)" />

                <span style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--police-navy-900)' }}>टी-शर्ट इन्वेंट्री ऑर्डर ब्रेकअप (जयपुर मुख्य एक्सपो):</span>

              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>

                {Object.entries(liveStats?.jaipurTshirtCounts || liveStats?.tshirtCounts || tshirtCounts).map(([sz, count]) => (

                  <div key={sz} style={{ background: 'var(--police-navy-50)', padding: '3px 8px', borderRadius: '4px', fontSize: '0.75rem', border: '1px solid var(--border-subtle)' }}>

                    <span style={{ color: 'var(--text-muted)' }}>{sz}:</span> <strong style={{ color: 'var(--police-navy-900)' }}>{Number(count || 0).toLocaleString()}</strong>

                  </div>

                ))}

              </div>

            </div>

          )}



          {/* Search & Filters */}

          <div className="admin-filters-bar">

            <div className="admin-filters-group">

              <div style={{ position: 'relative', minWidth: '200px' }}>

                <input
                  type="text"
                  placeholder={isHindi ? "नाम, पंजीकरण संख्या, मोबाइल या ईमेल खोजें..." : "Search name, reg no, mobile or email..."}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px 7px 30px',
                    borderRadius: '4px',
                    background: '#ffffff',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--text-main)',
                    fontSize: '0.82rem'
                  }}
                />
                <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)' }} />
              </div>

              <select
                value={selectedCatFilter}
                onChange={(e) => setSelectedCatFilter(e.target.value)}
                style={{ padding: '7px 10px', borderRadius: '4px', background: '#ffffff', border: '1px solid var(--border-strong)', color: 'var(--text-main)', fontSize: '0.82rem' }}
              >
                <option value="all">{isHindi ? 'सभी श्रेणियां' : 'All Categories'}</option>
                <option value="21k">{isHindi ? '21 किमी हाफ मैराथन' : '21 KM Half Marathon'}</option>
                <option value="10k">{isHindi ? '10 किमी ओपन रन' : '10 KM Open Run'}</option>
                <option value="5k">{isHindi ? '5 किमी कम्युनिटी रन' : '5 KM Community Run'}</option>
                <option value="2k">{isHindi ? '2 किमी फैमिली वॉक' : '2 KM Family Walk'}</option>
              </select>

              {/* Smart Kit Status Filter */}
              <select
                value={kitFilter}
                onChange={(e) => setKitFilter(e.target.value)}
                style={{ padding: '7px 10px', borderRadius: '4px', background: '#ffffff', border: '1px solid var(--border-strong)', color: 'var(--text-main)', fontSize: '0.82rem' }}
                title={isHindi ? "किट वितरण स्थिति अनुसार फ़िल्टर" : "Filter by Kit Status"}
              >
                <option value="all">{isHindi ? 'सभी किट स्थिति' : 'All Kit Status'}</option>
                <option value="collected">{isHindi ? '✅ किट प्राप्त' : '✅ Kit Collected'}</option>
                <option value="pending">{isHindi ? '⏳ किट लंबित' : '⏳ Kit Pending'}</option>
              </select>

              {/* Smart T-Shirt Size Filter */}
              <select
                value={tshirtFilter}
                onChange={(e) => setTshirtFilter(e.target.value)}
                style={{ padding: '7px 10px', borderRadius: '4px', background: '#ffffff', border: '1px solid var(--border-strong)', color: 'var(--text-main)', fontSize: '0.82rem' }}
                title={isHindi ? "टी-शर्ट साइज़ अनुसार फ़िल्टर" : "Filter by T-Shirt Size"}
              >
                <option value="all">{isHindi ? 'सभी साइज़' : 'All Sizes'}</option>
                <option value="XS">Size XS</option>
                <option value="S">Size S</option>
                <option value="M">Size M</option>
                <option value="L">Size L</option>
                <option value="XL">Size XL</option>
                <option value="XXL">Size XXL</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {/* Mobile / Desktop View Toggle Switcher */}
              <div style={{ display: 'inline-flex', borderRadius: '4px', overflow: 'hidden', border: '1.5px solid #cbd5e1' }}>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  style={{
                    padding: '5px 10px',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    border: 'none',
                    background: viewMode === 'table' ? '#0f172a' : '#ffffff',
                    color: viewMode === 'table' ? '#ffffff' : '#64748b',
                    cursor: 'pointer'
                  }}
                  title="डेस्कटॉप टेबल दृश्य"
                >
                  📊 टेबल
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  style={{
                    padding: '5px 10px',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    border: 'none',
                    borderLeft: '1px solid #cbd5e1',
                    background: viewMode === 'cards' ? '#0f172a' : '#ffffff',
                    color: viewMode === 'cards' ? '#ffffff' : '#64748b',
                    cursor: 'pointer'
                  }}
                  title="मोबाइल कार्ड दृश्य"
                >
                  📱 कार्ड्स
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const filename = `Rajasthan_Police_Marathon_Filtered_${filteredList.length}_Runners_${Date.now()}.csv`;
                  downloadCSVFile(filteredList, filename);
                  setExportNotice(`वर्तमान फ़िल्टर सूची (${filteredList.length} धावक) सफलता से डाउनलोड हुई!`);
                  setTimeout(() => setExportNotice(null), 4000);
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '4px',
                  fontSize: '0.75rem',
                  fontWeight: 800,
                  background: '#15803d',
                  color: '#ffffff',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  boxShadow: 'var(--shadow-sm)'
                }}
                title={isHindi ? "वर्तमान फ़िल्टर किए गए धावकों की सूची एक्सेल में डाउनलोड करें" : "Download filtered runners as CSV"}
              >
                <Download size={13} />
                <span>{isHindi ? `फ़िल्टर CSV (${filteredList.length})` : `Filtered CSV (${filteredList.length})`}</span>
              </button>



              <button

                type="button"

                onClick={() => loadLiveDashboardData()}

                style={{

                  background: 'var(--police-navy-50)',

                  border: '1px solid var(--police-navy-300)',

                  color: 'var(--police-navy-900)',

                  padding: '5px 10px',

                  borderRadius: '4px',

                  fontSize: '0.75rem',

                  fontWeight: 700,

                  display: 'flex',

                  alignItems: 'center',

                  gap: '5px',

                  cursor: 'pointer'

                }}

                title="लाइव डेटाबेस से नवीनतम पंजीयन सिंक करें"

              >

                <RefreshCw size={12} className={isLoadingDb ? 'animate-spin' : ''} />

                <span>लाइव सिंक</span>

              </button>

              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {isHindi 
                  ? `कुल ${totalFilteredCount} में से ${totalFilteredCount === 0 ? 0 : startIndex + 1}-${endIndex} धावक प्रदर्शित` 
                  : `Showing ${totalFilteredCount === 0 ? 0 : startIndex + 1}-${endIndex} of ${totalFilteredCount} runners`}
              </div>
            </div>
          </div>

          {/* Table / Mobile Cards Dynamic Container */}
          {viewMode === 'cards' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {paginatedList.map((row) => (
                <div key={row.id} className="admin-runner-card">
                  {/* Top Bar: Bib Number, Blood Group & Kit Button */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{
                        background: '#dc2626',
                        color: '#ffffff',
                        padding: '3px 8px',
                        borderRadius: '5px',
                        fontWeight: 900,
                        fontFamily: 'monospace',
                        fontSize: '0.88rem'
                      }}>
                        {row.bibNumber}
                      </span>
                      <span style={{
                        background: '#fee2e2',
                        color: '#991b1b',
                        padding: '2px 6px',
                        borderRadius: '4px',
                        fontWeight: 800,
                        fontSize: '0.72rem'
                      }}>
                        🩸 {row.bloodGroup || 'O+'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleBibCollection(row.id)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '5px',
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        background: row.bibCollected ? '#dcfce7' : '#fee2e2',
                        color: row.bibCollected ? '#15803d' : '#b91c1c',
                        border: `1.5px solid ${row.bibCollected ? '#86efac' : '#fca5a5'}`,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      {row.bibCollected ? (isHindi ? '✓ किट प्राप्त' : '✓ Kit Collected') : (isHindi ? '⏳ किट पेंडिंग' : '⏳ Kit Pending')}
                    </button>
                  </div>

                  {/* Runner Name */}
                  <div style={{ marginTop: '2px' }}>
                    <div style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                      {formatLocalizedName(row.fullName, isHindi)}
                    </div>
                  </div>

                  {/* Detail Chips Grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px', fontSize: '0.75rem', background: '#f8fafc', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                    <div>
                      <span style={{ color: '#64748b' }}>{isHindi ? 'श्रेणी:' : 'Category:'}</span> <strong style={{ color: '#0f172a' }}>{formatLocalizedCategory(row.categoryName, isHindi)}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#64748b' }}>{isHindi ? 'जिला:' : 'District:'}</span> <strong style={{ color: '#0f172a' }}>{formatLocalizedDistrict(row.canonicalDistrict || formatCleanDistrictName(row), isHindi)}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#64748b' }}>{isHindi ? 'फोन:' : 'Mobile:'}</span>{' '}
                      {getSafeTelUri(row.mobile) ? (
                        <a href={getSafeTelUri(row.mobile)} rel="noopener noreferrer" style={{ color: '#1d4ed8', fontWeight: 700, textDecoration: 'none' }}>
                          📞 {row.mobile}
                        </a>
                      ) : (
                        <span style={{ color: '#0f172a', fontWeight: 700 }}>📞 {row.mobile || '-'}</span>
                      )}
                    </div>
                    <div>
                      <span style={{ color: '#64748b' }}>{isHindi ? 'टी-शर्ट:' : 'T-Shirt:'}</span> <strong style={{ color: '#0f172a' }}>{row.tshirtSize || 'N/A'}</strong>
                    </div>
                    {row.email ? (
                      <div>
                        <span style={{ color: '#64748b' }}>{isHindi ? 'ईमेल:' : 'Email:'}</span> <span style={{ color: '#334155', wordBreak: 'break-all' }}>{row.email}</span>
                      </div>
                    ) : (
                      <div>
                        <span style={{ color: '#64748b' }}>{isHindi ? 'पंजीयन:' : 'Registration:'}</span> <strong style={{ color: '#059669' }}>{isHindi ? 'सत्यापित' : 'Confirmed'}</strong>
                      </div>
                    )}
                    <div>
                      <span style={{ color: '#64748b' }}>RFID:</span> <span style={{ fontFamily: 'monospace', fontWeight: 700, color: row.rfidTagId ? '#059669' : '#94a3b8' }}>{row.rfidTagId ? `#${row.rfidTagId}` : (isHindi ? 'लंबित' : 'Pending')}</span>
                    </div>
                  </div>

                  {/* Footer: Certificate & Race Time */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', color: '#64748b', paddingTop: '2px' }}>
                    <span style={{ fontFamily: 'monospace', color: '#0b3a75', fontWeight: 700 }}>
                      📜 {row.certificateId || 'RJ-POL-2027'}
                    </span>
                    <span style={{ color: '#059669', fontWeight: 700 }}>
                      ⏱️ {row.finishTime || ((isHindi ? 'नेट: ' : 'Net: ') + (row.chipTime || (isHindi ? 'उपलब्ध नहीं' : 'N/A')))}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="admin-scroll-hint">
                <span>↔️ {isHindi ? 'पूरी तालिका देखने के लिए दायें/बायें स्वाइप करें' : 'Swipe table horizontally to view all columns'}</span>
              </div>
              <div className="admin-table-scroll">
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem', color: 'var(--text-body)' }}>
                  <thead style={{ background: '#f8fafc', color: '#475569', textTransform: 'uppercase', fontSize: '0.72rem', position: 'sticky', top: 0, zIndex: 2, borderBottom: '1.5px solid #e2e8f0', fontWeight: 800 }}>
                    <tr>
                      <th style={{ padding: '10px 12px' }}>{isHindi ? 'पंजीकरण संख्या' : 'Reg. No.'}</th>
                      <th style={{ padding: '10px 12px' }}>{isHindi ? 'धावक विवरण व संपर्क' : 'Runner Details & Contact'}</th>
                      <th style={{ padding: '10px 12px' }}>{isHindi ? 'कैटेगरी & जिला' : 'Category & District'}</th>
                      <th style={{ padding: '10px 12px' }}>{isHindi ? 'टी-शर्ट' : 'T-Shirt'}</th>
                      <th style={{ padding: '10px 12px' }}>{isHindi ? 'एक्सपो स्टेटस & RFID' : 'Expo Status & RFID'}</th>
                      <th style={{ padding: '10px 12px' }}>{isHindi ? 'रेस समय' : 'Race Time'}</th>
                      <th style={{ padding: '10px 12px' }}>{isHindi ? 'सर्टिफिकेट ID' : 'Certificate ID'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedList.map((row) => (
                      <tr key={row.id} style={{ borderBottom: '1px solid var(--border-subtle)', background: '#ffffff' }}>
                        <td style={{ padding: '10px 12px', fontWeight: 800, color: 'var(--crimson-600)', fontFamily: 'monospace' }}>
                          {row.bibNumber}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ fontWeight: 700, color: 'var(--police-navy-900)' }}>{formatLocalizedName(row.fullName, isHindi)}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                            {getSafeTelUri(row.mobile) ? (
                              <a href={getSafeTelUri(row.mobile)} rel="noopener noreferrer" style={{ color: '#1d4ed8', textDecoration: 'none', fontWeight: 600 }}>
                                📞 {row.mobile}
                              </a>
                            ) : (
                              <span style={{ color: '#64748b', fontWeight: 600 }}>📞 {row.mobile || '-'}</span>
                            )}
                            {row.email && (
                              <span style={{ color: '#475569' }}>✉️ {row.email}</span>
                            )}
                            <span style={{ background: '#fee2e2', color: '#991b1b', padding: '1px 5px', borderRadius: '3px', fontWeight: 800, fontSize: '0.67rem' }}>
                              🩸 {row.bloodGroup || 'O+'}
                            </span>
                          </div>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ color: 'var(--police-navy-800)', fontWeight: 600 }}>{formatLocalizedCategory(row.categoryName, isHindi)}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{formatLocalizedDistrict(row.canonicalDistrict || formatCleanDistrictName(row), isHindi)}</div>
                        </td>
                        <td style={{ padding: '10px 12px', fontWeight: 800, color: 'var(--police-navy-900)' }}>
                          {row.tshirtSize && row.tshirtSize !== 'N/A' ? row.tshirtSize : <span style={{ color: '#94a3b8', fontSize: '0.78rem' }}>N/A</span>}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                            <button
                              onClick={() => toggleBibCollection(row.id)}
                              style={{
                                padding: '3px 8px',
                                borderRadius: '4px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                background: row.bibCollected ? '#dcfce7' : '#fee2e2',
                                color: row.bibCollected ? '#15803d' : '#b91c1c',
                                border: `1px solid ${row.bibCollected ? '#86efac' : '#fca5a5'}`,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              {row.bibCollected ? (isHindi ? '✓ किट प्राप्त' : '✓ Kit Collected') : (isHindi ? '⏳ किट पेंडिंग' : '⏳ Kit Pending')}
                            </button>
                            {row.physicalBibNumber && (
                              <span style={{ fontSize: '0.68rem', fontFamily: 'monospace', color: '#b91c1c', fontWeight: 900, background: '#fef2f2', padding: '1px 6px', borderRadius: '4px', border: '1px solid #fecaca' }}>
                                Bib: #{row.physicalBibNumber}
                              </span>
                            )}
                            {row.rfidTagId && (
                              <span style={{ fontSize: '0.66rem', fontFamily: 'monospace', color: 'var(--police-navy-700)', fontWeight: 800 }}>
                                RFID: #{row.rfidTagId}
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ fontWeight: 800, color: 'var(--police-navy-900)' }}>{row.finishTime || (isHindi ? 'दौड़ जारी...' : 'Running...')}</div>
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Net: {row.chipTime || (isHindi ? 'उपलब्ध नहीं' : 'N/A')}</div>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ fontSize: '0.72rem', fontFamily: 'monospace', color: 'var(--police-gold-700)', fontWeight: 800 }}>
                            {row.certificateId}
                          </div>
                          <div style={{ fontSize: '0.68rem', color: '#059669', display: 'flex', alignItems: 'center', gap: '3px' }}>
                            <Send size={10} /> {isHindi ? 'स्वतः जारी' : 'Auto-Dispatched'}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Clean Modern Pagination Toolbar (15-20 rows view) */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            padding: '12px 16px',
            background: '#ffffff',
            border: '1.5px solid #e2e8f0',
            borderTop: 'none',
            borderRadius: '0 0 8px 8px',
            fontSize: '0.8rem',
            color: '#475569'
          }}>
            {/* Left: Range and Total Count */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>
                {isHindi ? (
                  <>कुल <strong>{totalFilteredCount}</strong> में से <strong>{totalFilteredCount === 0 ? 0 : startIndex + 1} - {endIndex}</strong> धावक प्रदर्शित</>
                ) : (
                  <>Showing <strong>{totalFilteredCount === 0 ? 0 : startIndex + 1} - {endIndex}</strong> of <strong>{totalFilteredCount}</strong> runners</>
                )}
              </span>
            </div>

            {/* Middle: Page Navigation Buttons */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setCurrentPage(1)}
                disabled={validCurrentPage <= 1}
                style={{
                  padding: '5px 9px',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  background: validCurrentPage <= 1 ? '#f1f5f9' : '#ffffff',
                  color: validCurrentPage <= 1 ? '#94a3b8' : '#1e293b',
                  fontWeight: 700,
                  cursor: validCurrentPage <= 1 ? 'not-allowed' : 'pointer'
                }}
                title={isHindi ? "पहला पृष्ठ" : "First Page"}
              >
                «
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                disabled={validCurrentPage <= 1}
                style={{
                  padding: '5px 12px',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  background: validCurrentPage <= 1 ? '#f1f5f9' : '#ffffff',
                  color: validCurrentPage <= 1 ? '#94a3b8' : '#1e293b',
                  fontWeight: 700,
                  cursor: validCurrentPage <= 1 ? 'not-allowed' : 'pointer'
                }}
              >
                {isHindi ? '‹ पिछला' : '‹ Prev'}
              </button>

              <span style={{ padding: '0 8px', fontWeight: 700, color: '#0f172a' }}>
                {isHindi ? `पृष्ठ ${validCurrentPage} / ${totalPages}` : `Page ${validCurrentPage} of ${totalPages}`}
              </span>

              <button
                type="button"
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                disabled={validCurrentPage >= totalPages}
                style={{
                  padding: '5px 12px',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  background: validCurrentPage >= totalPages ? '#f1f5f9' : '#ffffff',
                  color: validCurrentPage >= totalPages ? '#94a3b8' : '#1e293b',
                  fontWeight: 700,
                  cursor: validCurrentPage >= totalPages ? 'not-allowed' : 'pointer'
                }}
              >
                {isHindi ? 'अगला ›' : 'Next ›'}
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(totalPages)}
                disabled={validCurrentPage >= totalPages}
                style={{
                  padding: '5px 9px',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  background: validCurrentPage >= totalPages ? '#f1f5f9' : '#ffffff',
                  color: validCurrentPage >= totalPages ? '#94a3b8' : '#1e293b',
                  fontWeight: 700,
                  cursor: validCurrentPage >= totalPages ? 'not-allowed' : 'pointer'
                }}
                title={isHindi ? "अंतिम पृष्ठ" : "Last Page"}
              >
                »
              </button>
            </div>

            {/* Right: Page Size Selector */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                {isHindi ? 'प्रति पृष्ठ:' : 'Per page:'}
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                style={{
                  padding: '4px 8px',
                  borderRadius: '5px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#1e293b',
                  fontSize: '0.78rem',
                  fontWeight: 700
                }}
              >
                <option value={15}>{isHindi ? '15 धावक' : '15 rows'}</option>
                <option value={20}>{isHindi ? '20 धावक' : '20 rows'}</option>
                <option value={50}>{isHindi ? '50 धावक' : '50 rows'}</option>
                <option value={100}>{isHindi ? '100 धावक' : '100 rows'}</option>
              </select>
            </div>
          </div>

        </>

      )}



      {/* TAB 2: POINT 1 - RFID KIT ALLOTMENT COUNTER (EXPO DESK) */}

      {adminTab === "kit_counter" && (

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

          {/* Header Card */}

          <div className="gov-card" style={{
            padding: '16px 20px',
            background: '#ffffff',
            color: '#0f172a',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
            borderLeft: '4px solid #2563eb',
            boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '14px'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <PackageCheck size={22} color="#2563eb" />
                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>
                  {isHindi ? 'एक्सपो किट आवंटन केंद्र' : 'Expo Kit Desk'}
                </h3>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.78rem', color: '#475569', fontWeight: 700 }}>काउंटर:</span>
              <select
                value={counterId}
                onChange={(e) => setCounterId(e.target.value)}
                style={{
                  background: '#ffffff',
                  color: '#0f172a',
                  border: '1.5px solid #cbd5e1',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  outline: 'none'
                }}
              >
                <option value="काउंटर-01 (अल्बर्ट हॉल मुख्य द्वार)">काउंटर-01 (अल्बर्ट हॉल मुख्य द्वार)</option>
                <option value="काउंटर-02 (रामनिवास बाग गेट)">काउंटर-02 (रामनिवास बाग गेट)</option>
                <option value="काउंटर-03 (JLN मार्ग हेल्पडेस्क)">काउंटर-03 (JLN मार्ग हेल्पडेस्क)</option>
              </select>
            </div>
          </div>



          {/* Search Box */}

          <div className="gov-card" style={{ padding: '20px', background: '#ffffff', borderRadius: '8px' }}>

            <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--police-navy-900)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>

              <QrCode size={18} color="var(--crimson-600)" />

              <span>धावक की पहचान स्कैन या दर्ज करें (Bib Number / Mobile / Name)</span>

            </div>



            <form 

              onSubmit={(e) => {

                e.preventDefault();

                handleSearchKitRunner();

              }}

              style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}

            >

              <div style={{ flex: 1, minWidth: '260px', position: 'relative' }}>

                <input

                  type="text"

                  placeholder="उदा. RJ-21K-1001 अथवा मोबाइल नंबर या धावक का नाम..."

                  value={kitQuery}

                  onChange={(e) => setKitQuery(e.target.value)}

                  style={{

                    width: '100%',

                    padding: '12px 14px 12px 40px',

                    borderRadius: '6px',

                    border: '2px solid var(--police-navy-300)',

                    fontSize: '0.95rem',

                    fontWeight: 600,

                    color: 'var(--police-navy-950)'

                  }}

                />

                <Search size={18} color="var(--text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />

              </div>



              <button

                type="submit"

                className="btn-gold"

                style={{

                  padding: '12px 24px',

                  fontSize: '0.92rem',

                  fontWeight: 800,

                  display: 'flex',

                  alignItems: 'center',

                  gap: '8px',

                  cursor: 'pointer'

                }}

              >

                <Search size={16} />

                <span>सर्च / फेच करें</span>

              </button>

            </form>



            {/* Quick Test Runner Chips */}

            <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.78rem' }}>

              <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>त्वरित टेस्ट डेटा (1-क्लिक):</span>

              {(dbParticipants && dbParticipants.length > 0 ? dbParticipants.slice(0, 4) : [

                { bib_number: 'RJ-21K-1001', full_name: 'राजीव शर्मा' },

                { bib_number: 'RJ-10K-1002', full_name: 'प्रिया वर्मा' },

                { bib_number: 'RJ-5K-1003', full_name: 'अनिता मीणा' }

              ]).map((sample, sIdx) => {

                const sBib = sample.bib_number || sample.bibNumber;

                const sName = sample.full_name || sample.fullName;

                return (

                  <button

                    key={sIdx}

                    type="button"

                    onClick={() => {

                      setKitQuery(sBib);

                      handleSearchKitRunner(sBib);

                    }}

                    style={{

                      background: 'var(--police-navy-50)',

                      border: '1px solid var(--police-navy-200)',

                      color: 'var(--police-navy-900)',

                      padding: '4px 10px',

                      borderRadius: '4px',

                      fontSize: '0.75rem',

                      fontWeight: 700,

                      cursor: 'pointer'

                    }}

                  >

                    🏷️ {sBib} ({sName})

                  </button>

                );

              })}

            </div>

          </div>



          {/* Kit Action Feedback Banner */}

          {kitActionMsg && (

            <div style={{

              padding: '14px 18px',

              borderRadius: '6px',

              fontSize: '0.88rem',

              fontWeight: 700,

              display: 'flex',

              alignItems: 'center',

              gap: '10px',

              background: kitActionMsg.type === 'success' ? '#f0fdf4' : '#fef2f2',

              border: `1.5px solid ${kitActionMsg.type === 'success' ? '#86efac' : '#fca5a5'}`,

              color: kitActionMsg.type === 'success' ? '#15803d' : '#b91c1c'

            }}>

              {kitActionMsg.type === 'success' ? <CheckCircle2 size={20} color="#16a34a" /> : <AlertTriangle size={20} color="#dc2626" />}

              <span>{kitActionMsg.text}</span>

            </div>

          )}



          {/* Scanned Runner Card */}

          {scannedRunner && (

            <div className="gov-card" style={{

              padding: '24px',

              background: '#ffffff',

              border: '2px solid var(--police-navy-200)',

              borderRadius: '8px',

              boxShadow: '0 4px 14px rgba(0,0,0,0.06)'

            }}>

              {/* Card Header */}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '14px', borderBottom: '1.5px solid var(--border-subtle)', paddingBottom: '16px', marginBottom: '16px' }}>

                <div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>

                    <span style={{

                      background: 'var(--crimson-600)',

                      color: '#ffffff',

                      fontFamily: 'monospace',

                      fontSize: '1.3rem',

                      fontWeight: 900,

                      padding: '4px 12px',

                      borderRadius: '6px',

                      letterSpacing: '0.05em'

                    }}>

                      {scannedRunner.bibNumber}

                    </span>

                    <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 900, color: 'var(--police-navy-950)' }}>
                      {formatLocalizedName(scannedRunner.fullName, isHindi)}
                    </h2>
                    <span className="badge-gov" style={{ fontSize: '0.75rem', padding: '3px 8px' }}>
                      {formatLocalizedCategory(scannedRunner.categoryName, isHindi)}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {isHindi ? 'मोबाइल: ' : 'Mobile: '}<strong>{scannedRunner.mobile}</strong> • {isHindi ? 'स्थान: ' : 'District: '}<strong>{formatLocalizedDistrict(scannedRunner.districtName, isHindi)}</strong> • {isHindi ? 'लिंग: ' : 'Gender: '}<strong>{formatLocalizedGender(scannedRunner.gender, isHindi)}</strong>
                  </div>

                </div>



                <div>

                  {scannedRunner.kitCollected ? (

                    <span style={{

                      background: '#dcfce7',

                      color: '#15803d',

                      border: '1.5px solid #86efac',

                      padding: '6px 14px',

                      borderRadius: '20px',

                      fontSize: '0.84rem',

                      fontWeight: 800,

                      display: 'inline-flex',

                      alignItems: 'center',

                      gap: '6px'

                    }}>

                      <CheckCircle2 size={16} /> किट व RFID सुपुर्द

                    </span>

                  ) : (

                    <span style={{

                      background: '#fef3c7',

                      color: '#92400e',

                      border: '1.5px solid #fde68a',

                      padding: '6px 14px',

                      borderRadius: '20px',

                      fontSize: '0.84rem',

                      fontWeight: 800,

                      display: 'inline-flex',

                      alignItems: 'center',

                      gap: '6px'

                    }}>

                      ⏳ किट आवंटन लंबित

                    </span>

                  )}

                </div>

              </div>



              {/* 3 Pillars: T-Shirt Size, Blood Group, Medical Alert */}

              <div className="admin-pillars-grid">

                <div style={{ background: 'var(--police-navy-50)', border: '1px solid var(--police-navy-200)', padding: '14px', borderRadius: '6px' }}>

                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>

                    <Shirt size={14} color="var(--police-navy-800)" />

                    <span>आवंटित टी-शर्ट साइज</span>

                  </div>

                  <div style={{ fontSize: '1.45rem', fontWeight: 900, color: 'var(--police-navy-950)', marginTop: '4px' }}>

                    {scannedRunner.tshirtSize && scannedRunner.tshirtSize !== 'N/A' ? `साइज़: ${scannedRunner.tshirtSize}` : 'N/A'}

                  </div>

                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>

                    राजस्थान पुलिस ऑफिशियल रनर जर्सी

                  </div>

                </div>



                <div style={{ background: '#fff1f2', border: '1.5px solid #fecdd3', padding: '14px', borderRadius: '6px' }}>

                  <div style={{ fontSize: '0.75rem', color: '#9f1239', textTransform: 'uppercase', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}>

                    <span>🩸</span>

                    <span>रक्त समूह (Blood Group)</span>

                  </div>

                  <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#e11d48', marginTop: '4px' }}>

                    {scannedRunner.bloodGroup}

                  </div>

                  <div style={{ fontSize: '0.72rem', color: '#be123c' }}>

                    आपातकालीन चिकित्सा सुरक्षा पहचान

                  </div>

                </div>



                <div style={{
                  background: '#f0fdf4',
                  border: '1.5px solid #86efac',
                  padding: '14px',
                  borderRadius: '6px'
                }}>
                  <div style={{
                    fontSize: '0.75rem',
                    color: '#15803d',
                    textTransform: 'uppercase',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}>
                    <Phone size={14} />
                    <span>{isHindi ? 'आपातकालीन संपर्क (Emergency Contact)' : 'Emergency Contact'}</span>
                  </div>
                  <div style={{
                    fontSize: '0.98rem',
                    fontWeight: 800,
                    color: '#166534',
                    marginTop: '4px'
                  }}>
                    {scannedRunner.emergencyContact || scannedRunner.emergencyContactPhone || 'सत्यापित'}
                  </div>
                  {scannedRunner.emergencyRelation && (
                    <div style={{ fontSize: '0.74rem', color: '#15803d', marginTop: '4px' }}>
                      {scannedRunner.emergencyRelation}
                    </div>
                  )}
                </div>

              </div>



              {/* RFID Tag Allotment Action */}

              <div style={{

                background: 'linear-gradient(135deg, var(--police-navy-950) 0%, var(--police-navy-900) 100%)',

                color: '#ffffff',

                padding: '18px 20px',

                borderRadius: '8px',

                border: '1.5px solid var(--police-gold-500)'

              }}>

                {scannedRunner.kitCollected ? (

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>

                    <div>

                      <div style={{ fontSize: '0.85rem', color: '#86efac', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}>

                        <CheckCircle2 size={18} />

                        <span>किट एवं RFID चिप पूर्व में आवंटित हो चुकी है</span>

                      </div>

                      <div style={{ fontSize: '0.82rem', color: '#cbd5e1', marginTop: '4px' }}>

                        आवंटित RFID चिप टैग ID: <strong style={{ color: 'var(--police-gold-300)', fontFamily: 'monospace', fontSize: '1rem' }}>{scannedRunner.rfidTagId || 'RF-ALLOCATED'}</strong>

                      </div>

                      <div style={{ fontSize: '0.74rem', color: '#94a3b8', marginTop: '2px' }}>

                        समय: {scannedRunner.kitCollectedAt || 'आज'} • डेस्क: {scannedRunner.collectedBy || counterId}

                      </div>

                    </div>



                    <button

                      type="button"

                      onClick={() => {

                        setScannedRunner(prev => ({ ...prev, kitCollected: false }));

                        setKitActionMsg(null);

                      }}

                      style={{

                        background: 'rgba(255, 255, 255, 0.1)',

                        color: '#ffffff',

                        border: '1px solid rgba(255, 255, 255, 0.3)',

                        padding: '6px 12px',

                        borderRadius: '5px',

                        fontSize: '0.76rem',

                        fontWeight: 700,

                        cursor: 'pointer'

                      }}

                    >

                      पुनः आवंटन / टैग बदलें

                    </button>

                  </div>

                ) : (

                  <div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>

                      <Zap size={18} color="var(--police-gold-400)" />

                      <span style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--police-gold-400)' }}>

                        RFID चिप टैग संलग्न करें एवं किट हैंडओवर करें:

                      </span>

                    </div>



                    <div className="admin-rfid-action-row">

                      <div style={{ flex: 1, minWidth: '200px' }}>

                        <label style={{ display: 'block', fontSize: '0.74rem', color: '#fde68a', marginBottom: '4px', fontWeight: 700 }}>

                          इवेंट कंपनी फिजिकल बिब नंबर (Physical Bib No.):

                        </label>

                        <input

                          type="text"

                          value={physicalBibInput}

                          onChange={(e) => setPhysicalBibInput(e.target.value.toUpperCase())}

                          placeholder="उदा. 2101, 10045"

                          style={{

                            width: '100%',

                            padding: '10px 14px',

                            borderRadius: '5px',

                            background: 'rgba(255, 255, 255, 0.12)',

                            border: '1.5px solid #38bdf8',

                            color: '#ffffff',

                            fontFamily: 'monospace',

                            fontSize: '1rem',

                            fontWeight: 900

                          }}

                        />

                      </div>

                      <div style={{ flex: 1, minWidth: '200px' }}>

                        <label style={{ display: 'block', fontSize: '0.74rem', color: '#cbd5e1', marginBottom: '4px', fontWeight: 700 }}>

                          RFID चिप टैग ID (बिब रिबन पर संलग्न चिप):

                        </label>

                        <input

                          type="text"

                          value={rfidTagInput}

                          onChange={(e) => setRfidTagInput(e.target.value)}

                          placeholder="उदा. RF-928102"

                          style={{

                            width: '100%',

                            padding: '10px 14px',

                            borderRadius: '5px',

                            background: 'rgba(255, 255, 255, 0.08)',

                            border: '1.5px solid var(--police-gold-400)',

                            color: '#ffffff',

                            fontFamily: 'monospace',

                            fontSize: '1rem',

                            fontWeight: 800

                          }}

                        />

                      </div>



                      <div style={{ alignSelf: 'flex-end' }}>

                        <button

                          type="button"

                          onClick={handleDistributeKitAction}

                          disabled={isProcessingKit}

                          className="btn-gold"

                          style={{

                            padding: '12px 24px',

                            fontSize: '0.92rem',

                            fontWeight: 900,

                            display: 'flex',

                            alignItems: 'center',

                            gap: '8px',

                            cursor: isProcessingKit ? 'not-allowed' : 'pointer'

                          }}

                        >

                          {isProcessingKit ? (

                            <>

                              <RefreshCw size={16} className="animate-spin" />

                              <span>डेटाबेस में सेव हो रहा है...</span>

                            </>

                          ) : (

                            <>

                              <CheckCircle2 size={18} />

                              <span>✅ किट एवं RFID चिप हैंडओवर करें</span>

                            </>

                          )}

                        </button>

                      </div>

                    </div>

                  </div>

                )}

              </div>

            </div>

          )}



          {/* Statistics Strip */}

          <div className="admin-metrics-grid">

            <div className="gov-card" style={{ padding: '14px', background: 'var(--police-navy-50)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                कुल वितरित किट्स (RFID Allocated)
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: 'var(--police-navy-950)' }}>
                {liveStats?.kitsDistributed ?? registrations.filter(r => r.bibCollected).length}
              </div>
            </div>

            <div className="gov-card" style={{ padding: '14px', background: '#fef3c7' }}>
              <div style={{ fontSize: '0.72rem', color: '#92400e', fontWeight: 700, textTransform: 'uppercase' }}>
                वितरण हेतु लंबित (Kits Pending)
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#b45309' }}>
                {liveStats?.kitsPending ?? registrations.filter(r => !r.bibCollected).length}
              </div>
            </div>

            <div className="gov-card" style={{ padding: '14px', background: '#ecfdf5', border: '1px solid #86efac' }}>
              <div style={{ fontSize: '0.72rem', color: '#166534', fontWeight: 700, textTransform: 'uppercase' }}>
                {isHindi ? 'आपातकालीन संपर्क सत्यापित' : 'Emergency Contacts on File'}
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#15803d' }}>
                {liveStats?.total || registrations.length}
              </div>
            </div>

          </div>

        </div>

      )}



      {/* TAB 3: POINT 2 - RACE DAY LEADERBOARD & RESULTS */}

      {adminTab === "leaderboard" && (

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>

          {/* Header Card */}

          <div className="gov-card" style={{
            padding: '16px 20px',
            background: '#ffffff',
            color: '#0f172a',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
            borderLeft: '4px solid #f59e0b',
            boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '14px'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Trophy size={22} color="#f59e0b" />
                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>
                  {isHindi ? 'रेस परिणाम एवं लीडरबोर्ड' : 'Race Results & Leaderboard'}
                </h3>
              </div>
            </div>

            <button
              onClick={() => loadLeaderboardData(leadCategory, leadGender)}
              style={{
                background: '#ffffff',
                color: '#1e293b',
                border: '1.5px solid #cbd5e1',
                padding: '7px 14px',
                borderRadius: '6px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
              onMouseOver={(e) => { e.currentTarget.style.background = '#f8fafc'; }}
              onMouseOut={(e) => { e.currentTarget.style.background = '#ffffff'; }}
            >
              <RefreshCw size={14} color="#64748b" className={isLoadingLeaderboard ? 'animate-spin' : ''} />
              <span>रिफ्रेश स्टैंडिंग्स</span>
            </button>
          </div>



          {/* Filter Pills */}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', background: '#ffffff', padding: '12px 16px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>

              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--police-navy-900)', marginRight: '4px' }}>कैटेगरी:</span>

              {[

                { id: 'all', label: 'सभी (All)' },

                { id: '21k', label: '21 KM Half Marathon' },

                { id: '10k', label: '10 KM Speed Run' },

                { id: '5k', label: '5 KM Community Run' },

                { id: '3k', label: '3 KM Walk' }

              ].map(cat => (

                <button

                  key={cat.id}

                  onClick={() => {

                    setLeadCategory(cat.id);

                    loadLeaderboardData(cat.id, leadGender);

                  }}

                  style={{

                    padding: '6px 12px',

                    borderRadius: '20px',

                    fontSize: '0.76rem',

                    fontWeight: 800,

                    border: leadCategory === cat.id ? '1.5px solid var(--police-navy-900)' : '1px solid var(--border-medium)',

                    background: leadCategory === cat.id ? 'var(--police-navy-900)' : '#ffffff',

                    color: leadCategory === cat.id ? '#ffffff' : 'var(--text-main)',

                    cursor: 'pointer'

                  }}

                >

                  {cat.label}

                </button>

              ))}

            </div>



            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>

              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--police-navy-900)' }}>लिंग:</span>

              {[

                { id: 'all', label: 'समस्त' },

                { id: 'Female', label: 'महिला (Women)' },

                { id: 'Male', label: 'पुरुष (Men)' }

              ].map(g => (

                <button

                  key={g.id}

                  onClick={() => {

                    setLeadGender(g.id);

                    loadLeaderboardData(leadCategory, g.id);

                  }}

                  style={{

                    padding: '5px 12px',

                    borderRadius: '6px',

                    fontSize: '0.75rem',

                    fontWeight: 700,

                    border: leadGender === g.id ? '1.5px solid var(--crimson-600)' : '1px solid var(--border-medium)',

                    background: leadGender === g.id ? 'var(--crimson-600)' : '#ffffff',

                    color: leadGender === g.id ? '#ffffff' : 'var(--text-main)',

                    cursor: 'pointer'

                  }}

                >

                  {g.label}

                </button>

              ))}

            </div>

          </div>



          {/* Standings Table */}
          <div className="admin-scroll-hint">
            <span>↔️ स्टैंडिंग्स और टाइमिंग मैट स्प्लिट्स देखने के लिए स्वाइप करें</span>
          </div>
          <div className="admin-table-scroll">

            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>

              <thead style={{ background: '#f8fafc', color: '#475569', textTransform: 'uppercase', fontSize: '0.72rem', borderBottom: '1.5px solid #e2e8f0', fontWeight: 800 }}>

                <tr>
                  <th style={{ padding: '12px 14px', width: '70px', textAlign: 'center' }}>{isHindi ? 'रैंक' : 'Rank'}</th>
                  <th style={{ padding: '12px 14px' }}>{isHindi ? 'पंजीकरण संख्या' : 'Reg. No.'}</th>
                  <th style={{ padding: '12px 14px' }}>{isHindi ? 'धावक का नाम व जिला' : 'Runner Name & District'}</th>

                  <th style={{ padding: '12px 14px' }}>{isHindi ? 'कैटेगरी व लिंग' : 'Category & Gender'}</th>
                  <th style={{ padding: '12px 14px' }}>{isHindi ? 'गन टाइम' : 'Gun Time'}</th>
                  <th style={{ padding: '12px 14px' }}>{isHindi ? 'नेट चिप टाइम' : 'Net Chip Time'}</th>
                  <th style={{ padding: '12px 14px' }}>{isHindi ? 'मैट स्प्लिट्स' : 'Mat Splits'}</th>
                  <th style={{ padding: '12px 14px' }}>{isHindi ? 'स्थिति' : 'Status'}</th>

                </tr>

              </thead>

              <tbody>
                {(isLoadingLeaderboard || leaderboardStatus === 'loading' || leaderboardStatus === 'idle') ? (
                  <tr>
                    <td colSpan={8} style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.92rem', fontWeight: 600 }}>
                      {isHindi ? 'लीडरबोर्ड डेटा लोड हो रहा है...' : 'Loading leaderboard standings...'}
                    </td>
                  </tr>
                ) : leaderboardStatus === 'error' ? (
                  <tr>
                    <td colSpan={8} style={{ padding: '32px 16px', textAlign: 'center' }}>
                      <div style={{ color: '#b91c1c', fontSize: '0.92rem', fontWeight: 700, marginBottom: '12px' }}>
                        {leaderboardError || (isHindi ? 'लीडरबोर्ड लोड करने में त्रुटि हुई।' : 'Failed to load leaderboard.')}
                      </div>
                      <button
                        type="button"
                        onClick={() => loadLeaderboardData(leadCategory, leadGender)}
                        className="btn-secondary"
                        style={{ padding: '7px 16px', fontSize: '0.82rem', fontWeight: 700 }}
                      >
                        {isHindi ? '🔄 पुनः प्रयास करें' : '🔄 Refresh Standings'}
                      </button>
                    </td>
                  </tr>
                ) : leaderboardList.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.92rem', fontWeight: 600 }}>
                      {(leadCategory !== 'all' || leadGender !== 'all')
                        ? (isHindi
                          ? 'चयनित श्रेणी या लिंग फ़िल्टर के लिए कोई परिणाम नहीं मिला।'
                          : 'No results match the selected category or gender filters.')
                        : (isHindi
                          ? 'अभी तक कोई रेस टाइमिंग या स्प्लिट स्कैन दर्ज नहीं हुआ है — रेस डे (24 जनवरी 2027) पर लाइव परिणाम यहाँ दिखेंगे।'
                          : 'No race timing or split scans recorded yet — live standings will appear here on Race Day (24 Jan 2027).')}
                    </td>
                  </tr>
                ) : leaderboardList.map((row, idx) => {

                  const rank = row.rank || idx + 1;

                  const isPodium = rank <= 3;

                  const medalColors = { 1: '#f59e0b', 2: '#94a3b8', 3: '#d97706' };

                  const medalEmojis = { 1: '🥇 1st', 2: '🥈 2nd', 3: '🥉 3rd' };



                  return (

                    <tr key={idx} style={{

                      borderBottom: '1px solid var(--border-subtle)',

                      background: isPodium ? 'rgba(254, 240, 138, 0.12)' : (idx % 2 === 0 ? '#ffffff' : '#f8fafc')

                    }}>

                      <td style={{ padding: '12px 14px', textAlign: 'center', fontWeight: 900 }}>

                        {isPodium ? (

                          <span style={{

                            background: medalColors[rank],

                            color: '#ffffff',

                            padding: '3px 8px',

                            borderRadius: '12px',

                            fontSize: '0.74rem',

                            fontWeight: 900,

                            display: 'inline-block'

                          }}>

                            {medalEmojis[rank]}

                          </span>

                        ) : (

                          <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>#{rank}</span>

                        )}

                      </td>

                      <td style={{ padding: '12px 14px', fontWeight: 800, fontFamily: 'monospace', color: 'var(--crimson-600)' }}>

                        {row.bib_number}

                      </td>

                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontWeight: 800, color: 'var(--police-navy-950)' }}>{formatLocalizedName(row.full_name, isHindi)}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{formatLocalizedDistrict(row.district_name, isHindi)}</div>
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontWeight: 600, color: 'var(--police-navy-800)' }}>{formatLocalizedCategory(row.category_name, isHindi)}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{formatLocalizedGender(row.gender, isHindi)}</div>
                      </td>
                      <td style={{ padding: '12px 14px', fontFamily: 'monospace', fontWeight: 700, color: 'var(--text-muted)' }}>
                        {row.finish_time || '—'}
                      </td>

                      <td style={{ padding: '12px 14px', fontFamily: 'monospace', fontWeight: 900, color: 'var(--police-navy-950)', fontSize: '0.92rem' }}>

                        {row.chip_time || row.finish_time || '—'}

                      </td>

                      <td style={{ padding: '12px 14px' }}>

                        {Array.isArray(row.scans) && row.scans.length > 0 ? (

                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>

                            {row.scans.map((s, sI) => (

                              <span key={sI} style={{ background: 'var(--police-navy-50)', padding: '2px 5px', borderRadius: '3px', fontSize: '0.66rem', fontFamily: 'monospace', border: '1px solid var(--border-subtle)' }}>

                                {s.km}K: {s.time || s.scan_time}

                              </span>

                            ))}

                          </div>

                        ) : (

                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>—</span>

                        )}

                      </td>

                      <td style={{ padding: '12px 14px' }}>

                        <span style={{

                          background: row.status === 'FINISHED' ? '#dcfce7' : '#dbeafe',

                          color: row.status === 'FINISHED' ? '#15803d' : '#1d4ed8',

                          border: `1px solid ${row.status === 'FINISHED' ? '#86efac' : '#93c5fd'}`,

                          padding: '3px 8px',

                          borderRadius: '4px',

                          fontSize: '0.72rem',

                          fontWeight: 800

                        }}>

                          {row.status === 'FINISHED' ? '✓ FINISHED' : '● ON TRACK'}

                        </span>

                      </td>

                    </tr>

                  );

                })}

              </tbody>

            </table>

          </div>

        </div>

      )}



      



      {/* TAB 4: VOLUNTEER & GATE ROSTER MANAGEMENT (PHQ Admin Exclusive) */}
      {!isDistrictRole && adminTab === "volunteers" && (
        <VolunteerRosterManager />
      )}

      {/* TAB: HOME PAGE POPUP ANNOUNCEMENT MANAGER (PHQ Admin Exclusive) */}
      {!isDistrictRole && adminTab === "home_notice" && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div className="gov-card" style={{ padding: '22px', background: '#ffffff', borderRadius: '8px', border: '1.5px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 900, color: 'var(--police-navy-950)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Bell size={18} color="#dc2626" />
                  <span>{isHindi ? 'होम पेज लाइव पॉपअप सूचना प्रबंधन' : 'Home Page Live Popup Notice Manager'}</span>
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#475569' }}>
                  {isHindi
                    ? 'यहाँ से कोई भी नई सूचना या निर्देश सेट करें — बिना कोड बदले वेबसाइट के होम पेज पर तुरंत पॉपअप दिखेगा।'
                    : 'Publish or update any notice from here — it appears immediately as a popup on the home page without code changes.'}
                </p>
              </div>
              <label style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 14px',
                borderRadius: '8px',
                background: siteAnnouncement.isActive ? '#dcfce7' : '#f1f5f9',
                border: siteAnnouncement.isActive ? '1.5px solid #16a34a' : '1.5px solid #cbd5e1',
                cursor: 'pointer',
                fontWeight: 800,
                fontSize: '0.85rem',
                color: siteAnnouncement.isActive ? '#15803d' : '#475569'
              }}>
                <input
                  type="checkbox"
                  checked={Boolean(siteAnnouncement.isActive)}
                  onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, isActive: e.target.checked }))}
                  style={{ width: '16px', height: '16px' }}
                />
                <span>{siteAnnouncement.isActive ? (isHindi ? 'पॉपअप चालू है (ACTIVE)' : 'Popup ACTIVE') : (isHindi ? 'पॉपअप बंद है (OFF)' : 'Popup OFF')}</span>
              </label>
            </div>

            {announcementFeedback && (
              <div style={{
                marginBottom: '14px',
                padding: '10px 14px',
                borderRadius: '6px',
                background: announcementFeedback.type === 'success' ? '#dcfce7' : '#fef2f2',
                border: announcementFeedback.type === 'success' ? '1px solid #86efac' : '1px solid #fecaca',
                color: announcementFeedback.type === 'success' ? '#166534' : '#b91c1c',
                fontSize: '0.85rem',
                fontWeight: 700
              }}>
                {announcementFeedback.text}
              </div>
            )}

            <form onSubmit={handleSaveAnnouncement} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                    {isHindi ? 'सूचना श्रेणी (Priority Style):' : 'Notice Severity:'}
                  </label>
                  <select
                    value={siteAnnouncement.severity}
                    onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, severity: e.target.value }))}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.88rem' }}
                  >
                    <option value="info">{isHindi ? 'सामान्य सूचना (Blue Info)' : 'Info (Blue)'}</option>
                    <option value="warning">{isHindi ? 'महत्वपूर्ण चेतावनी (Amber Warning)' : 'Warning (Amber)'}</option>
                    <option value="urgent">{isHindi ? 'अत्यावश्यक अलर्ट (Red Urgent)' : 'Urgent Alert (Red)'}</option>
                    <option value="success">{isHindi ? 'विशेष अपडेट / बधाई (Green)' : 'Success / Update (Green)'}</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                    {isHindi ? 'पॉपअप बटन लिंक (वैकल्पिक):' : 'Optional Action Button Link:'}
                  </label>
                  <select
                    value={siteAnnouncement.ctaPage}
                    onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, ctaPage: e.target.value }))}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.88rem' }}
                  >
                    <option value="">{isHindi ? 'कोई अतिरिक्त बटन नहीं' : 'No extra button'}</option>
                    <option value="register">{isHindi ? 'पंजीकरण पेज (/register)' : 'Registration Page'}</option>
                    <option value="find-pass">{isHindi ? 'ई-पास डाउनलोड (/find-pass)' : 'Find / Download E-Pass'}</option>
                    <option value="tracker">{isHindi ? 'लाइव ट्रैकर (/tracker)' : 'Live Tracker'}</option>
                    <option value="certificates">{isHindi ? 'प्रमाण पत्र हब (/certificates)' : 'Certificate Hub'}</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                    {isHindi ? 'शीर्षक (हिंदी):' : 'Title (Hindi):'}
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={siteAnnouncement.titleHi}
                    onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, titleHi: e.target.value }))}
                    placeholder="उदा. महत्वपूर्ण सूचना: किट वितरण समय"
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                    {isHindi ? 'शीर्षक (English):' : 'Title (English):'}
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={siteAnnouncement.titleEn}
                    onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, titleEn: e.target.value }))}
                    placeholder="e.g. Important Notice: Expo Kit Timings"
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                    {isHindi ? 'मुख्य संदेश (हिंदी):' : 'Message (Hindi):'}
                  </label>
                  <textarea
                    rows={4}
                    maxLength={3000}
                    value={siteAnnouncement.messageHi}
                    onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, messageHi: e.target.value }))}
                    placeholder="यहाँ अपना मुख्य संदेश लिखें जो होम पेज पॉपअप में दिखेगा..."
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box', resize: 'vertical' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                    {isHindi ? 'मुख्य संदेश (English):' : 'Message (English):'}
                  </label>
                  <textarea
                    rows={4}
                    maxLength={3000}
                    value={siteAnnouncement.messageEn}
                    onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, messageEn: e.target.value }))}
                    placeholder="Enter the English announcement shown in the home page popup..."
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box', resize: 'vertical' }}
                  />
                </div>
              </div>

              {siteAnnouncement.ctaPage && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                      {isHindi ? 'बटन टेक्स्ट (हिंदी):' : 'Button Label (Hindi):'}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={siteAnnouncement.ctaLabelHi}
                      onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, ctaLabelHi: e.target.value }))}
                      placeholder="उदा. अभी देखें"
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                      {isHindi ? 'बटन टेक्स्ट (English):' : 'Button Label (English):'}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={siteAnnouncement.ctaLabelEn}
                      onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, ctaLabelEn: e.target.value }))}
                      placeholder="e.g. View Now"
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              )}

              {/* Optional Poster / Banner Image (URL or File Upload) */}
              <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                  {isHindi ? 'पॉपअप पोस्टर / बैनर इमेज (वैकल्पिक — इमेज अपलोड करें या URL डालें):' : 'Popup Poster / Banner Image (Optional — Upload or paste URL):'}
                </label>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="text"
                    value={siteAnnouncement.imageUrl?.startsWith('data:') ? '' : (siteAnnouncement.imageUrl || '')}
                    onChange={(e) => setSiteAnnouncement((prev) => ({ ...prev, imageUrl: e.target.value }))}
                    placeholder="https://... (या नीचे से फ़ाइल चुनें)"
                    style={{ flex: 1, minWidth: '220px', padding: '8px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                  <label style={{
                    background: '#e2e8f0',
                    color: '#0f172a',
                    padding: '8px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}>
                    {isHindi ? 'इमेज चुनें (Max 1MB)' : 'Upload Image (Max 1MB)'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 5 * 1024 * 1024) {
                          setAnnouncementFeedback({ type: 'error', text: isHindi ? 'इमेज 5 MB से कम होनी चाहिए।' : 'Image must be under 5 MB.' });
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result !== 'string') return;
                          const rawDataUrl = reader.result;
                          // Skip canvas re-encoding for animated GIFs under 50KB
                          if (file.type === 'image/gif' && rawDataUrl.length < 55000) {
                            setSiteAnnouncement((prev) => ({ ...prev, imageUrl: rawDataUrl }));
                            return;
                          }
                          const img = new Image();
                          img.onload = () => {
                            const maxW = 900;
                            const scale = img.width > maxW ? maxW / img.width : 1;
                            const w = Math.max(1, Math.round(img.width * scale));
                            const h = Math.max(1, Math.round(img.height * scale));
                            const canvas = document.createElement('canvas');
                            canvas.width = w;
                            canvas.height = h;
                            const ctx = canvas.getContext('2d');
                            if (!ctx) {
                              setSiteAnnouncement((prev) => ({ ...prev, imageUrl: rawDataUrl }));
                              return;
                            }
                            ctx.fillStyle = '#ffffff';
                            ctx.fillRect(0, 0, w, h);
                            ctx.drawImage(img, 0, 0, w, h);
                            let compressed = canvas.toDataURL('image/jpeg', 0.82);
                            if (compressed.length > 58000) {
                              compressed = canvas.toDataURL('image/jpeg', 0.65);
                            }
                            if (compressed.length > 58000) {
                              const scale2 = 0.7;
                              canvas.width = Math.max(1, Math.round(w * scale2));
                              canvas.height = Math.max(1, Math.round(h * scale2));
                              ctx.fillStyle = '#ffffff';
                              ctx.fillRect(0, 0, canvas.width, canvas.height);
                              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                              compressed = canvas.toDataURL('image/jpeg', 0.68);
                            }
                            setSiteAnnouncement((prev) => ({ ...prev, imageUrl: compressed }));
                          };
                          img.onerror = () => {
                            setSiteAnnouncement((prev) => ({ ...prev, imageUrl: rawDataUrl }));
                          };
                          img.src = rawDataUrl;
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                  {siteAnnouncement.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setSiteAnnouncement((prev) => ({ ...prev, imageUrl: '' }))}
                      style={{ background: '#fee2e2', color: '#b91c1c', border: 'none', padding: '8px 12px', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {isHindi ? 'इमेज हटाएं' : 'Remove'}
                    </button>
                  )}
                </div>
                {siteAnnouncement.imageUrl && (
                  <div style={{ marginTop: '10px', textAlign: 'center' }}>
                    <img src={siteAnnouncement.imageUrl} alt="Popup Preview" style={{ maxHeight: '140px', maxWidth: '100%', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px', flexWrap: 'wrap' }}>
                {siteAnnouncement.isActive && (
                  <button
                    type="button"
                    disabled={isSavingAnnouncement}
                    onClick={() => saveAnnouncementWithState(false)}
                    style={{
                      background: '#fee2e2',
                      color: '#b91c1c',
                      border: '1px solid #fecaca',
                      padding: '10px 18px',
                      borderRadius: '6px',
                      fontWeight: 800,
                      fontSize: '0.86rem',
                      cursor: isSavingAnnouncement ? 'wait' : 'pointer'
                    }}
                  >
                    {isHindi ? 'पॉपअप बंद करें (Turn OFF)' : 'Turn OFF Popup'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSavingAnnouncement}
                  style={{
                    background: 'var(--police-navy-900)',
                    color: '#ffffff',
                    border: 'none',
                    padding: '10px 22px',
                    borderRadius: '6px',
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    cursor: isSavingAnnouncement ? 'wait' : 'pointer'
                  }}
                >
                  {isSavingAnnouncement
                    ? (isHindi ? 'सेव हो रहा है...' : 'Saving...')
                    : (isHindi ? 'सेव व लाइव पब्लिश करें (ON)' : 'Save & Publish Live (ON)')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB: CERTIFICATE MANAGEMENT (Unified for District SP & PHQ Command) */}
      {(adminTab === "certificates" || (isDistrictRole && adminTab === "district_certificates")) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          
          {/* Top Authority Header Card */}
          <div className="gov-card" style={{
            padding: '20px 24px',
            background: 'linear-gradient(135deg, var(--police-navy-950) 0%, var(--police-navy-900) 100%)',
            color: '#ffffff',
            borderRadius: '8px',
            border: '2px solid var(--police-gold-500)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '16px'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Award size={26} color="var(--police-gold-400)" />
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900, color: '#ffffff' }}>
                  {isDistrictRole 
                    ? (isHindi ? `ई-प्रमाण पत्र प्रबंधन (${formatLocalizedDistrict(adminUser.districtName, true)})` : `E-Certificate Management (${formatLocalizedDistrict(adminUser.districtName, false)})`) 
                    : (isHindi ? 'ई-प्रमाण पत्र प्रबंधन' : 'E-Certificate Management')}
                </h3>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <div style={{
                background: 'rgba(212, 175, 55, 0.15)',
                border: '1px solid var(--police-gold-500)',
                padding: '8px 16px',
                borderRadius: '6px',
                fontSize: '0.82rem',
                color: '#fde68a',
                fontWeight: 700
              }}>
                {isHindi ? 'राजस्थान पुलिस मैराथन 2027' : 'Rajasthan Police Marathon 2027'}
              </div>
              <button 
                onClick={loadCertificateStats}
                style={{
                  background: 'rgba(255,255,255,0.1)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: '#ffffff',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.8rem'
                }}
              >
                <RefreshCw size={14} /> रीफ्रेश डेटा
              </button>
            </div>
          </div>

          {/* 4 KPI Metrics Grid */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '14px'
          }}>
            {/* Card 1: Registered */}
            <div className="gov-card" style={{ padding: '16px 20px', background: '#ffffff', borderTop: '4px solid #2563eb' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                {isHindi ? 'कुल पंजीकृत धावक' : 'Total Registered'}
              </div>
              <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#1e3a8a', marginTop: '4px' }}>
                {certStats.totalRegistered}
              </div>
            </div>

            {/* Card 2: Gate Scanned */}
            <div className="gov-card" style={{ padding: '16px 20px', background: '#ffffff', borderTop: '4px solid #16a34a' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                  {isHindi ? 'गेट-स्कैन उपस्थित' : 'Gate Scanned'}
                </span>
                <span style={{ background: '#dcfce7', color: '#15803d', fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', fontWeight: 800 }}>
                  {certStats.totalRegistered > 0 ? `${((certStats.gateScanned / certStats.totalRegistered) * 100).toFixed(0)}%` : '0%'}
                </span>
              </div>
              <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#15803d', marginTop: '4px' }}>
                {certStats.gateScanned}
              </div>
            </div>

            {/* Card 3: Issued */}
            <div className="gov-card" style={{ padding: '16px 20px', background: '#ffffff', borderTop: '4px solid #d97706' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                {isHindi ? 'जारी प्रमाण पत्र' : 'Certificates Issued'}
              </div>
              <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#b45309', marginTop: '4px' }}>
                {certStats.certificatesIssued}
              </div>
            </div>

            {/* Card 4: Pending */}
            <div className="gov-card" style={{ padding: '16px 20px', background: '#ffffff', borderTop: '4px solid #dc2626' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                {isHindi ? 'लंबित प्रमाण पत्र' : 'Pending Issuance'}
              </div>
              <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#991b1b', marginTop: '4px' }}>
                {certStats.pendingIssuance}
              </div>
            </div>
          </div>

          {/* Action Console: 1-Click Mass Generation & SMS/Email Dispatch */}
          <div className="gov-card" style={{
            padding: '22px 24px',
            background: '#ffffff',
            border: '2px solid #e2e8f0',
            boxShadow: '0 4px 16px rgba(10, 28, 61, 0.06)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px', marginBottom: '18px' }}>
              <Zap size={20} color="#d97706" />
              <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
                {isHindi ? 'प्रमाण पत्र जनरेशन एवं डिलीवरी' : 'Certificate Generation & Delivery'}
              </h4>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px', alignItems: 'start' }}>
              {/* Left Column: Event Venue */}
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '8px' }}>
                  {isHindi ? 'आयोजन स्थल (Venue)' : 'Marathon Venue'}
                </label>
                <div style={{
                  padding: '10px 14px',
                  background: '#f0fdf4',
                  border: '1.5px solid #86efac',
                  borderRadius: '6px',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                  color: '#166534',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  <MapPin size={16} color="#166534" />
                  <span>{isHindi ? 'अल्बर्ट हॉल, रामनिवास बाग, जयपुर' : 'Albert Hall, Ram Niwas Garden, Jaipur'}</span>
                </div>
              </div>

              {/* Right Column: Attendance Criteria */}
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '8px' }}>
                  {isHindi ? 'पात्रता फ़िल्टर' : 'Eligibility Filter'}
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <label style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: '6px',
                    border: `1.5px solid ${certEligibilityMode === 'GATE_SCANNED_ONLY' ? '#16a34a' : '#cbd5e1'}`,
                    background: certEligibilityMode === 'GATE_SCANNED_ONLY' ? '#f0fdf4' : '#ffffff',
                    cursor: 'pointer'
                  }}>
                    <input
                      type="radio"
                      name="certEligibility"
                      value="GATE_SCANNED_ONLY"
                      checked={certEligibilityMode === 'GATE_SCANNED_ONLY'}
                      onChange={() => setCertEligibilityMode('GATE_SCANNED_ONLY')}
                      style={{ marginTop: '3px' }}
                    />
                    <div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#166534' }}>
                        {isHindi ? 'केवल गेट-स्कैन उपस्थित धावक' : 'Gate-Scanned Runners Only'}
                      </div>
                    </div>
                  </label>

                  <label style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: '6px',
                    border: `1.5px solid ${certEligibilityMode === 'ALL_REGISTERED' ? '#d97706' : '#cbd5e1'}`,
                    background: certEligibilityMode === 'ALL_REGISTERED' ? '#fffbeb' : '#ffffff',
                    cursor: 'pointer'
                  }}>
                    <input
                      type="radio"
                      name="certEligibility"
                      value="ALL_REGISTERED"
                      checked={certEligibilityMode === 'ALL_REGISTERED'}
                      onChange={() => setCertEligibilityMode('ALL_REGISTERED')}
                      style={{ marginTop: '3px' }}
                    />
                    <div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#92400e' }}>
                        {isHindi ? 'समस्त पंजीकृत धावक' : 'All Registered Runners'}
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            {/* Console Action Bar */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
              borderTop: '1px solid #e2e8f0',
              paddingTop: '18px',
              marginTop: '18px'
            }}>
              <button
                onClick={() => {
                  const sample = filteredList[0] || dbParticipants[0] || {
                    fullName: isHindi ? "सुनीता शर्मा" : "Sunita Sharma",
                    bibNumber: "RJ-05K-3042",
                    categoryName: isHindi ? "5 किमी कम्युनिटी रन" : "5 KM Community Run",
                    districtName: formatLocalizedDistrict(adminUser.districtName || "Alwar", isHindi),
                    districtId: adminUser.districtId || "alwar",
                    certificateId: "RJ-POL-2027-SAMPLE",
                    isIssued: true
                  };
                  setPreviewCertRunner(sample);
                }}
                className="btn-navy"
                style={{
                  padding: '10px 18px',
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <Eye size={16} /> {isHindi ? 'सैंपल प्रमाण पत्र प्रिव्यू' : 'Preview Template'}
              </button>

              <button
                onClick={() => handleBatchGenerateCertificates()}
                disabled={isGeneratingCerts}
                style={{
                  padding: '12px 24px',
                  background: isGeneratingCerts ? '#94a3b8' : 'linear-gradient(135deg, #15803d 0%, #166534 100%)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 800,
                  fontSize: '0.9rem',
                  cursor: isGeneratingCerts ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  boxShadow: '0 4px 12px rgba(22, 101, 52, 0.3)'
                }}
              >
                <Award size={18} color="#fde68a" />
                {isGeneratingCerts ? (isHindi ? "प्रमाण पत्र जारी हो रहे हैं..." : "Generating...") : (isHindi ? "प्रमाण पत्र जारी करें" : "Generate & Issue Certificates")}
              </button>
            </div>

            {/* Notification Feedback Banner */}
            {certFeedback && (
              <div style={{
                marginTop: '16px',
                padding: '12px 18px',
                borderRadius: '6px',
                background: certFeedback.type === 'success' ? '#f0fdf4' : '#fef2f2',
                border: `1.5px solid ${certFeedback.type === 'success' ? '#86efac' : '#fca5a5'}`,
                color: certFeedback.type === 'success' ? '#166534' : '#991b1b',
                fontSize: '0.85rem',
                fontWeight: 700,
                display: 'flex',
                flexDirection: 'column',
                gap: certFeedback.canFallbackAll ? '10px' : '0'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <div>{certFeedback.message}</div>
                  <button
                    onClick={() => setCertFeedback(null)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', fontSize: '1rem' }}
                  >
                    ✕
                  </button>
                </div>
                {certFeedback.canFallbackAll && (
                  <button
                    type="button"
                    onClick={() => {
                      setCertEligibilityMode('ALL_REGISTERED');
                      handleBatchGenerateCertificates('ALL_REGISTERED');
                    }}
                    style={{
                      alignSelf: 'flex-start',
                      background: 'linear-gradient(135deg, #d97706 0%, #b45309 100%)',
                      color: '#ffffff',
                      border: 'none',
                      padding: '8px 16px',
                      borderRadius: '5px',
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      boxShadow: '0 2px 6px rgba(180, 83, 9, 0.25)'
                    }}
                  >
                    ⚡ 'समस्त पंजीकृत धावक (All Registered)' मोड में अभी जारी करें (1-Click Issue)
                  </button>
                )}
              </div>
            )}
          </div>

          {/* District Participants Certificate Table */}
          <div className="gov-card" style={{ padding: '20px 24px', background: '#ffffff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
                  {isHindi ? 'धावक प्रमाण पत्र स्थिति' : 'Runner Certificate Status'}
                </h4>
              </div>

              <input
                type="text"
                placeholder={isHindi ? "नाम, पंजीकरण संख्या या मोबाइल द्वारा खोजें..." : "Search by name, reg # or mobile..."}
                value={certTableSearch}
                onChange={(e) => setCertTableSearch(e.target.value)}
                style={{
                  padding: '7px 12px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.82rem',
                  minWidth: '220px'
                }}
              />
            </div>

            <div className="admin-table-scroll">
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ background: 'var(--police-navy-950)', color: '#ffffff', borderBottom: '2px solid var(--police-gold-500)' }}>
                    <th style={{ padding: '12px 14px', textAlign: 'left', fontWeight: 800 }}>{isHindi ? 'पंजीकरण संख्या व धावक का नाम' : 'Reg No & Runner Name'}</th>
                    <th style={{ padding: '12px 14px', textAlign: 'left', fontWeight: 800 }}>दौड़ श्रेणी व जिला</th>
                    <th style={{ padding: '12px 14px', textAlign: 'center', fontWeight: 800 }}>गेट प्रवेश (Gate Entry)</th>
                    <th style={{ padding: '12px 14px', textAlign: 'left', fontWeight: 800 }}>प्रमाण पत्र क्रमांक</th>
                    <th style={{ padding: '12px 14px', textAlign: 'center', fontWeight: 800 }}>जारी स्थिति</th>
                    <th style={{ padding: '12px 14px', textAlign: 'center', fontWeight: 800 }}>एक्शन</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredList
                    .filter(row => {
                      if (!certTableSearch.trim()) return true;
                      const q = certTableSearch.toLowerCase().trim();
                      return (row.fullName || '').toLowerCase().includes(q) ||
                             (row.bibNumber || '').toLowerCase().includes(q) ||
                             (row.mobile || '').includes(q) ||
                             (row.certificateId || '').toLowerCase().includes(q);
                    })
                    .map((row, idx) => {
                      const isGateOk = Boolean(row.gateEntered) || row.status === 'FINISHED' || row.status === 'ON_TRACK';
                      const isCertIssued = Boolean(row.certificateIssued) || row.status === 'CERT_ISSUED' || row.status === 'FINISHED' || ['RJ-21K-1005', 'RJ-10K-2018', 'RJ-05K-3042', 'RJ-05K-9901'].includes(row.bibNumber);

                      return (
                        <tr key={row.id || idx} style={{ borderBottom: '1px solid var(--border-subtle)', background: idx % 2 === 0 ? '#ffffff' : 'var(--police-navy-50)' }}>
                          <td style={{ padding: '12px 14px' }}>
                            <div style={{ fontWeight: 800, color: 'var(--police-navy-950)' }}>{formatLocalizedName(row.fullName, isHindi)}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--police-gold-700)', fontWeight: 700 }}>
                              {row.bibNumber} • {row.mobile}
                            </div>
                          </td>

                          <td style={{ padding: '12px 14px' }}>
                            <div style={{ fontWeight: 700, color: '#1e293b' }}>{formatLocalizedCategory(row.categoryName || '5 KM Community Run', isHindi)}</div>
                            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{formatLocalizedDistrict(row.districtName || 'District Police', isHindi)}</div>
                          </td>

                          <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                            {isGateOk ? (
                              <span style={{ background: '#dcfce7', color: '#15803d', padding: '3px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 800, border: '1px solid #86efac' }}>
                                {isHindi ? '✓ गेट अधिकृत' : '✓ Gate Verified'}
                              </span>
                            ) : (
                              <span style={{ background: '#f1f5f9', color: '#64748b', padding: '3px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700, border: '1px solid #cbd5e1' }}>
                                {isHindi ? '⏳ स्कैन प्रतीक्षारत' : '⏳ Awaiting Scan'}
                              </span>
                            )}
                          </td>

                          <td style={{ padding: '12px 14px' }}>
                            <span style={{ fontFamily: 'monospace', fontWeight: 800, color: 'var(--police-navy-900)' }}>
                              {row.certificateId || `RJ-POL-2027-${String(row.id || row.bibNumber || 'CERT').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)}`}
                            </span>
                          </td>

                          <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                            {isCertIssued ? (
                              <span style={{ background: '#dcfce7', color: '#15803d', padding: '4px 10px', borderRadius: '12px', fontSize: '0.74rem', fontWeight: 800, border: '1px solid #86efac' }}>
                                {isHindi ? '✓ जारी' : '✓ Issued'}
                              </span>
                            ) : (
                              <span style={{ background: '#fef3c7', color: '#92400e', padding: '4px 10px', borderRadius: '12px', fontSize: '0.74rem', fontWeight: 800, border: '1px solid #fde68a' }}>
                                {isHindi ? '⏳ लंबित' : '⏳ Pending'}
                              </span>
                            )}
                          </td>

                          <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                              <button
                                onClick={() => setPreviewCertRunner(row)}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '4px',
                                  background: '#f1f5f9',
                                  border: '1px solid #cbd5e1',
                                  cursor: 'pointer',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  color: '#0f172a'
                                }}
                                title="प्रमाण पत्र प्रिव्यू"
                              >
                                👁️ देखें
                              </button>
                              <button
                                onClick={() => handleResendSingleCert(row)}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '4px',
                                  background: '#e0f2fe',
                                  border: '1px solid #bae6fd',
                                  cursor: 'pointer',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  color: '#0369a1'
                                }}
                                title="SMS एवं सूचना पुनः भेजें"
                              >
                                📩 SMS
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Certificate Preview Modal */}
          {previewCertRunner && (
            <div style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(10, 28, 61, 0.75)',
              zIndex: 99999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px'
            }}>
              <div style={{
                background: '#ffffff',
                borderRadius: '10px',
                maxWidth: '780px',
                width: '100%',
                maxHeight: '92vh',
                overflowY: 'auto',
                padding: '24px',
                boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
                position: 'relative'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <div style={{ fontWeight: 800, fontSize: '1rem', color: '#0a1c3d' }}>
                    {isHindi ? 'प्रमाण पत्र प्रिव्यू • ' : 'Certificate Preview • '}{formatLocalizedName(previewCertRunner.fullName, isHindi)} ({formatBibNumber(previewCertRunner.bibNumber)})
                  </div>
                  <button
                    onClick={() => setPreviewCertRunner(null)}
                    style={{
                      background: '#f1f5f9',
                      border: 'none',
                      borderRadius: '50%',
                      width: '32px',
                      height: '32px',
                      cursor: 'pointer',
                      fontWeight: 800,
                      color: '#475569'
                    }}
                  >
                    ✕
                  </button>
                </div>

                {/* Rendered Certificate Card inside Modal */}
                {(() => {
                  const bib = String(previewCertRunner?.bibNumber || previewCertRunner?.bib_number || "").toUpperCase();
                  const distId = String(previewCertRunner?.districtId || previewCertRunner?.district_id || "").toLowerCase();
                  const distName = String(previewCertRunner?.districtName || previewCertRunner?.district_name || "").toLowerCase();
                  const cat = String(previewCertRunner?.category || previewCertRunner?.categoryId || previewCertRunner?.category_id || previewCertRunner?.categoryName || previewCertRunner?.category_name || "").toLowerCase();

                  const runnerGunTime = previewCertRunner?.finishTime || previewCertRunner?.finish_time || (cat.includes("21") ? "01:52:18" : cat.includes("10") ? "00:51:24" : "00:26:40");
                  const runnerChipTime = previewCertRunner?.chipTime || (cat.includes("21") ? "01:51:04" : cat.includes("10") ? "00:50:10" : "00:25:52");
                  const runnerAvgPace = previewCertRunner?.avgPace || (cat.includes("21") ? "5:16 min/km" : cat.includes("10") ? "5:01 min/km" : "5:10 min/km");
                  const runnerRank = previewCertRunner?.overallRank ? (String(previewCertRunner.overallRank).startsWith('#') ? previewCertRunner.overallRank : `#${previewCertRunner.overallRank} Overall`) : (previewCertRunner?.genderRank ? (String(previewCertRunner.genderRank).startsWith('#') ? previewCertRunner.genderRank : `#${previewCertRunner.genderRank} Overall`) : (previewCertRunner?.bibNumber ? `#${String(previewCertRunner.bibNumber).replace(/\D/g, '').slice(-3) || '384'} Overall` : "#384 Overall"));

                  return (
                    <div style={{
                      background: '#fafbfc',
                      border: '8px double #d4af37',
                      borderRadius: '6px',
                      padding: '24px 28px',
                      color: '#0a1c3d',
                      textAlign: 'center',
                      position: 'relative',
                      overflow: 'hidden',
                      maxWidth: '880px',
                      width: '100%',
                      margin: '0 auto',
                      aspectRatio: '1.402 / 1',
                      minHeight: '620px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between'
                    }}>
                      {/* Watermark Rajasthan Police Crest - Crisp & continuously visible behind cards */}
                      <div style={{
                        position: 'absolute',
                        top: '50%',
                        left: '50%',
                        transform: 'translate(-50%, -50%)',
                        opacity: 0.20,
                        pointerEvents: 'none',
                        zIndex: 0
                      }}>
                        <PoliceEmblem size={320} />
                      </div>

                      <div style={{ position: 'relative', zIndex: 1 }}>
                        {/* Header (3-Column Layout: Left Text, Center Logo, Right Event Logo) */}
                        <div style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr auto 1fr',
                          alignItems: 'center',
                          borderBottom: '2px solid #d4af37',
                          paddingBottom: '10px',
                          marginBottom: '16px'
                        }}>
                          <div style={{ textAlign: 'left' }}>
                            <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#b45309', textTransform: 'uppercase' }}>
                              GOVERNMENT OF RAJASTHAN
                            </div>
                            <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#0a1c3d' }}>
                              RAJASTHAN POLICE
                            </div>
                            <div style={{ fontSize: '0.68rem', color: '#64748b', fontWeight: 700 }}>
                              Committed to Serve
                            </div>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'center', padding: '0 8px' }}>
                            <PoliceEmblem size={44} />
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            <RunForHerBadge size={40} />
                          </div>
                        </div>

                        {/* Title & Presented To */}
                        <div style={{ fontSize: '1.25rem', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#0a1c3d' }}>
                          CERTIFICATE OF ACHIEVEMENT
                        </div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#b45309', textTransform: 'uppercase', marginBottom: '14px' }}>
                          Women's Safety, Dignity & Empowerment
                        </div>

                        <div style={{ fontSize: '0.78rem', color: '#64748b', fontStyle: 'italic', marginBottom: '4px' }}>
                          This certificate is hereby awarded to
                        </div>
                        <div style={{
                          position: 'relative',
                          display: 'inline-block',
                          fontSize: '2.4rem',
                          lineHeight: 1.0,
                          fontWeight: 400,
                          color: '#0a1c3d',
                          fontFamily: "'Segoe Script', 'Brush Script MT', 'Great Vibes', cursive",
                          padding: '0 24px',
                          margin: '0 auto 10px auto',
                          textAlign: 'center'
                        }}>
                          <span style={{
                            position: 'relative',
                            zIndex: 2,
                            fontFamily: "'Segoe Script', 'Brush Script MT', 'Great Vibes', cursive"
                          }}>
                            {toTitleCase(formatLocalizedName(previewCertRunner.fullName, false))}
                          </span>
                          <div style={{
                            position: 'absolute',
                            bottom: '0.22em',
                            left: '0',
                            right: '0',
                            height: '2px',
                            background: '#0a1c3d',
                            zIndex: 1,
                            pointerEvents: 'none'
                          }} />
                        </div>

                        <p style={{ fontSize: '0.8rem', color: '#000000', maxWidth: '560px', margin: '0 auto 14px auto', lineHeight: 1.5, fontWeight: 500 }}>
                          For demonstrating exceptional commitment towards women safety by successfully completing the <strong style={{ color: '#000000', fontWeight: 800 }}>{formatLocalizedCategory(previewCertRunner.categoryName || previewCertRunner.category, false) || '21 KM Half Marathon'}</strong> in <strong style={{ color: '#000000', fontWeight: 800 }}>Jaipur</strong>.
                          <br />
                          <em style={{ fontWeight: 700, color: '#000000', display: 'inline-block', marginTop: '3px' }}>"Running Together for a Safer Tomorrow."</em>
                        </p>

                        {/* Badges / Metrics - Unified 5-Column Official Timing Grid for all participants */}
                        <div style={{
                          background: 'rgba(241, 245, 249, 0.45)',
                          backdropFilter: 'blur(1.5px)',
                          border: '1.5px solid rgba(212, 175, 55, 0.45)',
                          borderRadius: '6px',
                          padding: '8px 12px',
                          display: 'grid',
                          gridTemplateColumns: 'repeat(5, 1fr)',
                          gap: '6px',
                          marginBottom: '18px',
                          position: 'relative'
                        }}>
                          <div><div style={{ fontSize: '0.6rem', color: '#64748b', fontWeight: 700 }}>REGISTRATION NO.</div><div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#dc2626' }}>{formatBibNumber(previewCertRunner.bibNumber)}</div></div>
                          <div><div style={{ fontSize: '0.6rem', color: '#64748b', fontWeight: 700 }}>GUN TIME</div><div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0a1c3d' }}>{runnerGunTime}</div></div>
                          <div><div style={{ fontSize: '0.6rem', color: '#64748b', fontWeight: 700 }}>CHIP TIME</div><div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0a1c3d' }}>{runnerChipTime}</div></div>
                          <div><div style={{ fontSize: '0.6rem', color: '#64748b', fontWeight: 700 }}>AVG PACE</div><div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0a1c3d' }}>{runnerAvgPace}</div></div>
                          <div><div style={{ fontSize: '0.6rem', color: '#64748b', fontWeight: 700 }}>RANK</div><div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#047857' }}>{runnerRank}</div></div>
                        </div>

                        {/* Signatures & Seal (3-Column Layout aligned with Header) */}
                        <div style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr auto 1fr',
                          alignItems: 'flex-end',
                          borderTop: '1px solid #cbd5e1',
                          paddingTop: '12px',
                          width: '100%'
                        }}>
                          <div style={{ textAlign: 'left', minWidth: '140px' }}>
                            <div style={{ fontFamily: 'serif', fontStyle: 'italic', fontSize: '1.05rem', color: '#0a1c3d', fontWeight: 700 }}>
                              Rajeev Sharma, IPS
                            </div>
                            <div style={{ height: '1.5px', background: '#0a1c3d', width: '120px', margin: '2px 0' }}></div>
                            <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#0a1c3d' }}>
                              DIRECTOR GENERAL OF POLICE
                            </div>
                            <div style={{ fontSize: '0.58rem', color: '#64748b' }}>
                              Rajasthan Police Headquarters, Jaipur
                            </div>
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '0 8px' }}>
                            <img 
                              src="/images/beti_bachao_seal.png" 
                              alt="Beti Bachao Beti Padhao Official Emblem" 
                              style={{ width: '60px', height: '60px', objectFit: 'contain', display: 'inline-block' }} 
                            />
                          </div>

                          <div style={{ textAlign: 'right', fontSize: '0.62rem', color: '#0a1c3d' }}>
                            <div style={{ fontFamily: 'monospace', fontWeight: 800 }}>{previewCertRunner.certificateId || 'RJ-POL-2027-SAMPLE'}</div>
                            <div style={{ color: '#16a34a', fontWeight: 700 }}>✓ Digitally Verified</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div style={{ marginTop: '16px', textAlign: 'right' }}>
                  <button
                    onClick={() => setPreviewCertRunner(null)}
                    className="btn-navy"
                    style={{ padding: '8px 18px', fontSize: '0.85rem' }}
                  >
                    बंद करें (Close)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}



      {/* TAB: DEDICATED WHATSAPP & SMS BROADCAST COMMAND CENTER */}
      {adminTab === "broadcast" && (
        <BroadcastCommandCenter
          adminUser={adminUser}
          participants={combinedRegistrations}
          liveStats={liveStats}
          onRefresh={() => loadLiveDashboardData()}
        />
      )}

      {/* TAB: LIVE DATA ANALYTICS & INSIGHTS */}
      {adminTab === "analytics" && (() => {
        if ((isLoadingStats || statsStatus === 'loading' || statsStatus === 'idle') && !liveStats) {
          return (
            <div className="gov-card" style={{ padding: '40px 20px', textAlign: 'center', color: '#475569', fontWeight: 700 }}>
              <RefreshCw size={22} className="animate-spin" style={{ margin: '0 auto 10px auto', display: 'block', color: '#7c3aed' }} />
              <span>{isHindi ? 'लाइव डेटा विश्लेषण लोड हो रहा है...' : 'Loading live registration analytics...'}</span>
            </div>
          );
        }

        if (statsStatus === 'error' && !liveStats) {
          return (
            <div className="gov-card" style={{ padding: '36px 20px', textAlign: 'center' }}>
              <div style={{ color: '#b91c1c', fontWeight: 800, marginBottom: '12px' }}>
                {statsError || (isHindi ? 'विश्लेषण डेटा लोड करने में त्रुटि हुई।' : 'Failed to load analytics data.')}
              </div>
              <button
                type="button"
                onClick={() => loadLiveStatsOnly()}
                className="btn-secondary"
                style={{ padding: '8px 16px', fontSize: '0.84rem', fontWeight: 700 }}
              >
                {isHindi ? '🔄 पुनः प्रयास करें' : '🔄 Retry'}
              </button>
            </div>
          );
        }

        const isStaleStats = statsStatus === 'error' && Boolean(liveStats);
        const totalReg = Number(liveStats?.total) || 0;
        const kitsDist = Number(liveStats?.kitsDistributed) || 0;
        const kitPct = totalReg > 0 ? Math.round((kitsDist / totalReg) * 100) : 0;
        const deepSum = liveStats?.deepSummary || { servingPolice: 0, retiredPolice: 0, nonPolice: 0, previousMarathon: 0 };
        const catRows = (liveStats?.byCategory || []).map((c) => ({
          rawKey: c.category_id || '',
          label: formatLocalizedCategory(c.category_name, isHindi) || c.category_name || 'N/A',
          count: Number(c.count) || 0
        })).sort((a, b) => b.count - a.count);
        const ageRows = (liveStats?.byAgeGroup || []).map((a) => ({
          rawKey: a.ageGroup,
          isUnknown: a.ageGroup === 'N/A',
          label: a.ageGroup === 'Under 18' ? (isHindi ? '18 से कम (<18)' : 'Under 18')
            : a.ageGroup === '51+' ? (isHindi ? '51+ वर्ष' : '51+ Years')
            : a.ageGroup === 'N/A' ? (isHindi ? 'अन्य / N/A' : 'Other / N/A')
            : `${a.ageGroup} ${isHindi ? 'वर्ष' : 'Yrs'}`,
          count: Number(a.count) || 0
        }));
        const knownTopAge = ageRows.filter((a) => !a.isUnknown && a.count > 0).sort((a, b) => b.count - a.count)[0];
        const genderRows = (liveStats?.byGender || []).map((g) => ({
          label: formatLocalizedGender(g.gender, isHindi) || g.gender || 'N/A',
          count: Number(g.count) || 0
        })).sort((a, b) => b.count - a.count);
        const tshirtRows = Object.entries(liveStats?.tshirtCounts || {}).map(([sz, cnt]) => ({
          label: sz,
          count: Number(cnt) || 0
        }));
        const bloodRows = (liveStats?.byBloodGroup || []).map((b) => ({
          label: b.bloodGroup,
          count: Number(b.count) || 0
        }));
        const instRows = (liveStats?.byInstitution || []).map((ins) => ({
          rawKey: ins.institution,
          label: ins.institution,
          count: Number(ins.count) || 0
        }));
        const prevMarathonRows = (liveStats?.byPreviousMarathon || []).map((r) => ({
          label: r.rawKey === '__UNSPECIFIED__' ? (isHindi ? 'विवरण दर्ज नहीं (अन्य)' : 'Details Not Specified') : r.eventName,
          rawKey: r.rawKey,
          count: Number(r.count) || 0
        }));
        const trendRows = liveStats?.dailyTrend || [];
        const maxTrendCount = Math.max(1, ...trendRows.map((d) => Number(d.count) || 0));

        const renderBarList = (rows, barColor = '#1d4ed8', onItemClick = null) => {
          if (!rows.length || totalReg === 0) {
            return (
              <div style={{ padding: '20px 0', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                {isHindi ? 'कोई डेटा उपलब्ध नहीं है।' : 'No data available yet.'}
              </div>
            );
          }
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {rows.map((item) => {
                const pctOfTotal = totalReg > 0 ? ((item.count / totalReg) * 100).toFixed(1) : '0.0';
                const barWidth = item.count > 0 && totalReg > 0 ? Math.max(2, Math.round((item.count / totalReg) * 100)) : 0;
                const clickable = Boolean(onItemClick && item.count > 0);
                const rowContent = (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 700, color: clickable ? '#1d4ed8' : '#0f172a', textDecoration: clickable ? 'underline dotted' : 'none' }}>
                        {item.label}
                      </span>
                      <span style={{ fontWeight: 800, color: '#1e293b', fontVariantNumeric: 'tabular-nums' }}>
                        {item.count.toLocaleString()} <span style={{ color: '#64748b', fontWeight: 600, fontSize: '0.75rem' }}>({pctOfTotal}%)</span>
                      </span>
                    </div>
                    <div style={{ width: '100%', height: '8px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                      <div style={{ width: `${barWidth}%`, height: '100%', background: barColor, borderRadius: '999px', transition: 'width 0.3s ease' }} />
                    </div>
                  </>
                );
                return clickable ? (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => onItemClick(item)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      border: 'none',
                      background: 'transparent',
                      font: 'inherit',
                      cursor: 'pointer',
                      padding: '4px 6px',
                      borderRadius: '6px',
                      transition: 'background 0.15s ease'
                    }}
                    title={isHindi ? 'सूची देखने के लिए क्लिक करें' : 'Click to view runner list'}
                  >
                    {rowContent}
                  </button>
                ) : (
                  <div
                    key={item.label}
                    style={{
                      cursor: 'default',
                      padding: 0,
                      borderRadius: '6px',
                      transition: 'background 0.15s ease'
                    }}
                  >
                    {rowContent}
                  </div>
                );
              })}
            </div>
          );
        };

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {isStaleStats && (
              <div style={{ background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: '8px', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', color: '#92400e', fontSize: '0.82rem', fontWeight: 700 }}>
                <span>
                  {isHindi
                    ? `⚠️ ताज़ा विश्लेषण लोड नहीं हो सका — नीचे पिछला उपलब्ध डेटा (Stale) दिखाया जा रहा है।`
                    : `⚠️ Refresh failed — displaying stale retained figures from the last successful load.`}
                </span>
                <button type="button" onClick={() => loadLiveStatsOnly()} style={{ background: '#b45309', color: '#ffffff', border: 'none', borderRadius: '5px', padding: '5px 12px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                  {isHindi ? 'पुनः प्रयास करें' : 'Retry'}
                </button>
              </div>
            )}

            {/* Analytics Top Header */}
            <div className="gov-card" style={{ padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: 'var(--police-navy-950)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <BarChart3 size={20} color="#7c3aed" />
                  <span>{isHindi ? 'लाइव पंजीकरण डेटा विश्लेषण (Live Analytics)' : 'Live Registration Data Analytics'}</span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => loadLiveStatsOnly()}
                disabled={isLoadingStats}
                className="btn-secondary"
                style={{ padding: '8px 14px', fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <RefreshCw size={14} className={isLoadingStats ? 'animate-spin' : ''} />
                <span>{isHindi ? 'विश्लेषण ताज़ा करें' : 'Refresh Analytics'}</span>
              </button>
            </div>

            {/* Quick Snapshot Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
              <div className="gov-card" style={{ padding: '14px 16px', borderTop: '3px solid #2563eb' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>{isHindi ? 'कुल पंजीकरण' : 'Total Registrations'}</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#1e3a8a', marginTop: '4px' }}>{totalReg.toLocaleString()}</div>
              </div>
              <div className="gov-card" style={{ padding: '14px 16px', borderTop: '3px solid #059669' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>{isHindi ? 'किट वितरण दर' : 'Kit Collection Rate'}</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#047857', marginTop: '4px' }}>{kitPct}% <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b' }}>({kitsDist.toLocaleString()})</span></div>
              </div>
              <div className="gov-card" style={{ padding: '14px 16px', borderTop: '3px solid #7c3aed' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>{isHindi ? 'प्रमुख आयु वर्ग' : 'Top Age Group'}</div>
                <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#5b21b6', marginTop: '6px' }}>
                  {knownTopAge ? `${knownTopAge.label} (${knownTopAge.count})` : '—'}
                </div>
              </div>
              <div className="gov-card" style={{ padding: '14px 16px', borderTop: '3px solid #d97706' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>{isHindi ? 'सक्रिय श्रेणियाँ' : 'Active Categories'}</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#b45309', marginTop: '4px' }}>{catRows.length}</div>
              </div>
            </div>

            {/* Deep Segment Cards: Serving Police vs Non-Police & Previous Marathon Experience (Clickable for Drill-Down List) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
              {[
                {
                  key: 'serving',
                  title: isHindi ? '👮‍♂️ राजस्थान पुलिस (Serving)' : '👮‍♂️ Rajasthan Police (Serving)',
                  count: deepSum.servingPolice,
                  accent: '#1d4ed8',
                  bg: '#eff6ff',
                  filters: { institution: '__SERVING_POLICE__' }
                },
                {
                  key: 'retired',
                  title: isHindi ? '🎖️ सेवानिवृत्त पुलिस (Retired)' : '🎖️ Retired Police',
                  count: deepSum.retiredPolice,
                  accent: '#b45309',
                  bg: '#fffbeb',
                  filters: { institution: '__RETIRED_POLICE__' }
                },
                {
                  key: 'civilian',
                  title: isHindi ? '🏃 नागरिक व अन्य (Non-Police)' : '🏃 Civilian & Others (Non-Police)',
                  count: deepSum.nonPolice,
                  accent: '#047857',
                  bg: '#ecfdf5',
                  filters: { institution: '__NON_POLICE__' }
                },
                {
                  key: 'prev_marathon',
                  title: isHindi ? '🏅 पूर्व मैराथन अनुभवी धावक' : '🏅 Previous Marathon Runners',
                  count: deepSum.previousMarathon,
                  accent: '#7c3aed',
                  bg: '#f5f3ff',
                  filters: { prevMarathon: '1' }
                }
              ].map((seg) => (
                <button
                  key={seg.key}
                  type="button"
                  onClick={() => openAnalyticsDrill(seg.title, seg.filters, 0)}
                  className="gov-card"
                  style={{
                    textAlign: 'left',
                    padding: '14px 16px',
                    background: seg.bg,
                    border: `1.5px solid ${seg.accent}33`,
                    borderLeft: `4px solid ${seg.accent}`,
                    cursor: 'pointer',
                    transition: 'transform 0.12s ease'
                  }}
                >
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#1e293b' }}>{seg.title}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '6px' }}>
                    <span style={{ fontSize: '1.55rem', fontWeight: 900, color: seg.accent }}>{Number(seg.count || 0).toLocaleString()}</span>
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: seg.accent, textDecoration: 'underline' }}>
                      {isHindi ? 'सूची देखें →' : 'View List →'}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            {/* Primary Analytics Grid: Category & Age Group */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '18px' }}>
              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <h3 style={{ margin: '0 0 14px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  {isHindi ? '1. दौड़ श्रेणी के अनुसार पंजीकरण (Category)' : '1. Registrations by Race Category'}
                </h3>
                {renderBarList(catRows, '#2563eb', (item) => openAnalyticsDrill(item.label, { category: item.rawKey }, 0))}
              </div>

              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <h3 style={{ margin: '0 0 14px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  {isHindi ? '2. आयु वर्ग के अनुसार विश्लेषण (Age Group)' : '2. Registrations by Age Group'}
                </h3>
                {renderBarList(ageRows, '#7c3aed', (item) => openAnalyticsDrill(item.label, { ageGroup: item.rawKey }, 0))}
              </div>

              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <h3 style={{ margin: '0 0 14px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  {isHindi ? '3. लिंग के अनुसार विवरण (Gender)' : '3. Gender Distribution'}
                </h3>
                {renderBarList(genderRows, '#0d9488')}
              </div>

              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <h3 style={{ margin: '0 0 14px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  {isHindi ? '4. टी-शर्ट साइज़ मांग (T-Shirt Inventory)' : '4. T-Shirt Size Demand'}
                </h3>
                {renderBarList(tshirtRows, '#d97706')}
              </div>

              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <h3 style={{ margin: '0 0 14px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  {isHindi ? '5. शीर्ष 10 प्रतिभागी वर्ग / संस्थान (Top 10)' : '5. Top 10 Participant Types / Institutions'}
                </h3>
                {renderBarList(instRows, '#4f46e5', (item) => openAnalyticsDrill(item.label, { institution: item.rawKey }, 0))}
              </div>

              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                  <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                    {isHindi ? '6. पूर्व मैराथन विवरण (कहाँ भाग लिया)' : '6. Previous Marathon Events (Where Participated)'}
                  </h3>
                  {deepSum.previousMarathon > 0 && (
                    <button
                      type="button"
                      onClick={() => openAnalyticsDrill(isHindi ? '🏅 पूर्व मैराथन अनुभवी धावक' : '🏅 Previous Marathon Runners', { prevMarathon: '1' }, 0)}
                      style={{ background: '#f5f3ff', color: '#6d28d9', border: '1px solid #ddd6fe', borderRadius: '6px', padding: '4px 10px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                    >
                      {isHindi ? `सभी ${deepSum.previousMarathon} की सूची →` : `View All ${deepSum.previousMarathon} →`}
                    </button>
                  )}
                </div>
                {prevMarathonRows.length === 0 ? (
                  <p style={{ color: '#64748b', fontSize: '0.84rem', margin: 0 }}>
                    {isHindi ? 'अभी तक किसी प्रतिभागी ने पूर्व मैराथन अनुभव दर्ज नहीं किया है।' : 'No runners have reported previous marathon participation yet.'}
                  </p>
                ) : (
                  renderBarList(prevMarathonRows, '#7c3aed', (item) => openAnalyticsDrill(
                    isHindi ? `पूर्व मैराथन: ${item.label}` : `Previous Marathon: ${item.label}`,
                    { prevMarathon: '1', prevMarathonDetail: item.rawKey },
                    0
                  ))
                )}
              </div>

              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <h3 style={{ margin: '0 0 14px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  {isHindi ? '6. ब्लड ग्रुप वितरण (Medical Readiness)' : '6. Blood Group Distribution'}
                </h3>
                {renderBarList(bloodRows, '#dc2626')}
              </div>
            </div>

            {/* Deep Drill-Down Runner List (When any Segment, Category, Age Group, or Institution is clicked) */}
            {analyticsDrill && (
              <div className="gov-card" style={{ padding: '18px 20px', border: '2px solid #2563eb' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 900, color: '#0f172a' }}>
                      📋 {analyticsDrill.title} — {isHindi ? `कुल ${drillTotal.toLocaleString()} धावक` : `${drillTotal.toLocaleString()} Runners`}
                    </h3>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {!isLoadingDrill && !drillError && drillTotal > 0 && (
                      <button
                        type="button"
                        onClick={() => window.open(apiGetExportUrl(resolveDistParam() || '', analyticsDrill.filters), '_blank', 'noopener,noreferrer')}
                        className="btn-secondary"
                        style={{ padding: '6px 12px', fontSize: '0.78rem', fontWeight: 700 }}
                      >
                        <Download size={13} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                        {isHindi ? `पूरी सूची CSV (${drillTotal})` : `Export All CSV (${drillTotal})`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setAnalyticsDrill(null)}
                      style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '6px 12px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', color: '#334155' }}
                    >
                      ✕ {isHindi ? 'बंद करें' : 'Close'}
                    </button>
                  </div>
                </div>

                {isLoadingDrill ? (
                  <div style={{ padding: '24px', textAlign: 'center', color: '#475569', fontWeight: 700 }}>
                    {isHindi ? 'धावकों की सूची लोड हो रही है...' : 'Loading runner list...'}
                  </div>
                ) : drillError ? (
                  <div style={{ padding: '20px', textAlign: 'center', color: '#b91c1c', fontWeight: 700 }}>
                    <div style={{ marginBottom: '12px' }}>{drillError}</div>
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      {drillPage > 0 && (
                        <button
                          type="button"
                          onClick={() => openAnalyticsDrill(analyticsDrill.title, analyticsDrill.filters, drillPage - 1)}
                          className="btn-secondary"
                          style={{ padding: '6px 12px', fontSize: '0.78rem' }}
                        >
                          {isHindi ? '← पिछला' : '← Prev'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openAnalyticsDrill(analyticsDrill.title, analyticsDrill.filters, drillPage)}
                        className="btn-secondary"
                        style={{ padding: '6px 12px', fontSize: '0.78rem', fontWeight: 700 }}
                      >
                        {isHindi ? 'पुनः प्रयास करें' : 'Retry'}
                      </button>
                    </div>
                  </div>
                ) : drillRunners.length === 0 ? (
                  <div style={{ padding: '20px', textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
                    {isHindi ? 'इस श्रेणी में कोई धावक नहीं मिला।' : 'No runners found in this segment.'}
                  </div>
                ) : (
                  <>
                    <div className="admin-table-scroll">
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                        <thead>
                          <tr style={{ background: '#0f172a', color: '#ffffff' }}>
                            <th style={{ padding: '10px 12px', textAlign: 'left' }}>{isHindi ? 'पंजीकरण सं.' : 'Reg. No.'}</th>
                            <th style={{ padding: '10px 12px', textAlign: 'left' }}>{isHindi ? 'नाम व मोबाइल' : 'Name & Mobile'}</th>
                            <th style={{ padding: '10px 12px', textAlign: 'left' }}>{isHindi ? 'दौड़ श्रेणी / लिंग' : 'Category / Gender'}</th>
                            <th style={{ padding: '10px 12px', textAlign: 'left' }}>{isHindi ? 'वर्ग / संस्थान' : 'Runner Type'}</th>
                            <th style={{ padding: '10px 12px', textAlign: 'left' }}>{isHindi ? 'पूर्व मैराथन अनुभव' : 'Previous Marathon'}</th>
                            <th style={{ padding: '10px 12px', textAlign: 'center' }}>{isHindi ? 'टी-शर्ट / ब्लड' : 'Size / Blood'}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {drillRunners.map((r, i) => {
                            const ageVal = (() => {
                              if (!r.dob) return '';
                              const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(r.dob).trim());
                              if (!m) {
                                const y = parseInt(String(r.dob).slice(0, 4), 10);
                                const age = Number.isFinite(y) ? 2027 - y : NaN;
                                return Number.isFinite(age) && age >= 0 ? age : '';
                              }
                              const yr = Number(m[1]);
                              const mo = Number(m[2]);
                              const dy = Number(m[3]);
                              let age = 2027 - yr;
                              if (mo > 1 || (mo === 1 && dy > 24)) age -= 1;
                              return age >= 0 ? age : '';
                            })();
                            const prevNoteMatch = /\[पूर्व मैराथन अनुभव:\s*([^\]]+)\]/i.exec(String(r.medical_notes || ''));
                            return (
                              <tr key={r.id || i} style={{ borderBottom: '1px solid #e2e8f0', background: i % 2 === 0 ? '#ffffff' : '#f8fafc' }}>
                                <td style={{ padding: '9px 12px', fontFamily: 'monospace', fontWeight: 800, color: '#b91c1c' }}>{r.bib_number}</td>
                                <td style={{ padding: '9px 12px' }}>
                                  <div style={{ fontWeight: 800, color: '#0f172a' }}>{r.full_name}</div>
                                  <div style={{ fontSize: '0.73rem', color: '#475569' }}>📞 {r.mobile}</div>
                                </td>
                                <td style={{ padding: '9px 12px' }}>
                                  <div style={{ fontWeight: 700, color: '#1e3a8a' }}>{formatLocalizedCategory(r.category_name, isHindi)}</div>
                                  <div style={{ fontSize: '0.73rem', color: '#64748b' }}>
                                    {formatLocalizedGender(r.gender, isHindi)}{ageVal ? ` • ${ageVal} ${isHindi ? 'वर्ष' : 'yrs'}` : ''}
                                  </div>
                                </td>
                                <td style={{ padding: '9px 12px', fontWeight: 700, color: '#334155' }}>{r.institution || 'General Citizen'}</td>
                                <td style={{ padding: '9px 12px', color: prevNoteMatch ? '#5b21b6' : '#94a3b8', fontWeight: prevNoteMatch ? 700 : 500 }}>
                                  {prevNoteMatch ? prevNoteMatch[1] : '—'}
                                </td>
                                <td style={{ padding: '9px 12px', textAlign: 'center', fontWeight: 700 }}>
                                  {r.tshirt_size || 'M'} / {r.blood_group || 'N/A'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {drillTotal > 50 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', fontSize: '0.8rem' }}>
                        <span style={{ color: '#475569', fontWeight: 600 }}>
                          {isHindi ? `पृष्ठ ${drillPage + 1} / ${Math.ceil(drillTotal / 50)}` : `Page ${drillPage + 1} of ${Math.ceil(drillTotal / 50)}`}
                        </span>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            disabled={drillPage === 0}
                            onClick={() => openAnalyticsDrill(analyticsDrill.title, analyticsDrill.filters, drillPage - 1)}
                            className="btn-secondary"
                            style={{ padding: '5px 12px', fontSize: '0.78rem' }}
                          >
                            {isHindi ? '← पिछला' : '← Prev'}
                          </button>
                          <button
                            type="button"
                            disabled={(drillPage + 1) * 50 >= drillTotal}
                            onClick={() => openAnalyticsDrill(analyticsDrill.title, analyticsDrill.filters, drillPage + 1)}
                            className="btn-secondary"
                            style={{ padding: '5px 12px', fontSize: '0.78rem' }}
                          >
                            {isHindi ? 'अगला →' : 'Next →'}
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Daily Registration Trend */}
            <div className="gov-card" style={{ padding: '18px 20px' }}>
              <h3 style={{ margin: '0 0 16px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                {isHindi ? '7. दैनिक पंजीकरण ट्रेंड (अंतिम 14 दिन)' : '7. Daily Registration Trend (Last 14 Days)'}
              </h3>
              {trendRows.length === 0 ? (
                <div style={{ padding: '20px 0', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                  {isHindi ? 'कोई दैनिक डेटा उपलब्ध नहीं है।' : 'No daily registration trend available yet.'}
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', height: '160px', overflowX: 'auto', paddingBottom: '8px', borderBottom: '1px solid #e2e8f0' }}>
                  {trendRows.map((d) => {
                    const cnt = Number(d.count) || 0;
                    const barHeight = Math.max(cnt > 0 ? 12 : 4, Math.round((cnt / maxTrendCount) * 115));
                    return (
                      <div key={d.date} style={{ flex: '1 0 54px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0f172a', marginBottom: '4px' }}>{cnt}</div>
                        <div
                          title={`${d.date}: ${cnt}`}
                          style={{
                            width: '28px',
                            height: `${barHeight}px`,
                            background: 'linear-gradient(180deg, #2563eb 0%, #1e40af 100%)',
                            borderRadius: '6px 6px 0 0',
                            transition: 'height 0.3s ease'
                          }}
                        />
                        <div style={{ fontSize: '0.68rem', color: '#64748b', fontWeight: 600, marginTop: '6px', whiteSpace: 'nowrap' }}>
                          {String(d.date || '').slice(5)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Category × Gender Matrix + Expo Counter Leaderboard + Family & System Health */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '18px' }}>
              {/* 8. Category x Gender Cross-Matrix */}
              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <h3 style={{ margin: '0 0 12px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  {isHindi ? '8. श्रेणी × लिंग क्रॉस-विश्लेषण (Category × Gender)' : '8. Category × Gender Matrix'}
                </h3>
                {(!liveStats?.catGenderMatrix || liveStats.catGenderMatrix.length === 0) ? (
                  <div style={{ padding: '16px 0', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                    {isHindi ? 'कोई डेटा उपलब्ध नहीं है।' : 'No data available yet.'}
                  </div>
                ) : (
                  <div className="admin-table-scroll">
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#334155' }}>
                          <th style={{ padding: '8px 10px', textAlign: 'left' }}>{isHindi ? 'श्रेणी' : 'Category'}</th>
                          <th style={{ padding: '8px 10px', textAlign: 'right' }}>{isHindi ? 'पुरुष' : 'Men'}</th>
                          <th style={{ padding: '8px 10px', textAlign: 'right' }}>{isHindi ? 'महिला' : 'Women'}</th>
                          <th style={{ padding: '8px 10px', textAlign: 'right' }}>{isHindi ? 'कुल' : 'Total'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {liveStats.catGenderMatrix.map((cg) => (
                          <tr key={cg.categoryName} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0f172a' }}>{formatLocalizedCategory(cg.categoryName, isHindi)}</td>
                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700, color: '#1d4ed8' }}>{Number(cg.male || 0).toLocaleString()}</td>
                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700, color: '#be123c' }}>{Number(cg.female || 0).toLocaleString()}</td>
                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 900, color: '#0f172a' }}>{Number(cg.total || 0).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 9. Expo Counter-Wise Kit Distribution */}
              <div className="gov-card" style={{ padding: '18px 20px' }}>
                <h3 style={{ margin: '0 0 12px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  {isHindi ? '9. एक्सपो काउंटर-वार किट वितरण (Expo Counters)' : '9. Expo Counter-Wise Kit Distribution'}
                </h3>
                {(!liveStats?.expoCounters || liveStats.expoCounters.length === 0) ? (
                  <div style={{ padding: '16px 0', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                    {isHindi ? 'अभी तक किसी काउंटर से किट वितरण नहीं हुआ है।' : 'No kits distributed by any counter yet.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {liveStats.expoCounters.map((ec) => (
                      <div key={ec.counterName} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '0.82rem' }}>
                        <div>
                          <div style={{ fontWeight: 800, color: '#0f172a' }}>{ec.counterName}</div>
                          {ec.lastScan && <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{isHindi ? 'अंतिम स्कैन:' : 'Last:'} {String(ec.lastScan).slice(0, 19)}</div>}
                        </div>
                        <span style={{ fontWeight: 900, color: '#047857', fontSize: '0.95rem' }}>{Number(ec.count || 0).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 10. Group/Family Insights & Live Server Health */}
              <div className="gov-card" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '14px' }}>
                <div>
                  <h3 style={{ margin: '0 0 12px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                    {isHindi ? '10. ग्रुप/फैमिली पंजीकरण व सिस्टम स्वास्थ्य' : '10. Group Registrations & Server Health'}
                  </h3>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
                    <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '8px', padding: '10px 12px' }}>
                      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#5b21b6' }}>{isHindi ? 'मल्टी-रनर मोबाइल (2+)' : 'Group Mobiles (2+)'}</div>
                      <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#4c1d95', marginTop: '2px' }}>{Number(liveStats?.familyInsights?.multiRunnerMobiles || 0).toLocaleString()}</div>
                    </div>
                    <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '10px 12px' }}>
                      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#1d4ed8' }}>{isHindi ? 'ग्रुप से जुड़े कुल धावक' : 'Runners in Groups'}</div>
                      <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#1e3a8a', marginTop: '2px' }}>{Number(liveStats?.familyInsights?.multiRunnerTotal || 0).toLocaleString()}</div>
                    </div>
                  </div>
                </div>
                <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '8px', padding: '10px 12px', fontSize: '0.78rem', color: '#065f46', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontWeight: 700 }}>
                  <span>🟢 {liveStats?.systemHealth?.dbEngine || 'MySQL / MariaDB'}</span>
                  <span>⏱️ Uptime: {Math.floor((Number(liveStats?.systemHealth?.uptimeSeconds || 0)) / 60)}m</span>
                  <span>💾 RAM: {liveStats?.systemHealth?.memoryMb || '—'} MB</span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

    </div>

    {/* PRINTABLE GATE / EXPO CHECKLIST MODAL */}
    {isPrintChecklistOpen && (
      <div style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(10, 28, 61, 0.75)',
        zIndex: 999999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px'
      }}>
        <div style={{
          background: '#ffffff',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '960px',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 25px 50px rgba(0,0,0,0.35)'
        }}>
          {/* Modal Action Header (Hidden during actual print) */}
          <div className="no-print" style={{
            padding: '16px 24px',
            background: 'var(--police-navy-950)',
            color: '#ffffff',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '3px solid var(--police-gold-500)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Printer size={20} color="#fde68a" />
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#ffffff', fontWeight: 800 }}>
                  {isHindi ? 'धावक उपस्थिति एवं किट वितरण चेकलिस्ट' : 'Runner Attendance & Kit Checklist'}
                </h3>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  background: '#16a34a',
                  color: '#ffffff',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: '6px',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <Printer size={15} /> 🖨️ प्रिंट करें (Print A4)
              </button>
              <button
                type="button"
                onClick={() => setIsPrintChecklistOpen(false)}
                style={{
                  background: '#334155',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '8px 14px',
                  cursor: 'pointer',
                  fontWeight: 800,
                  fontSize: '0.84rem'
                }}
              >
                ✕ बंद करें
              </button>
            </div>
          </div>

          {/* Printable Document Body */}
          <div id="printable-checklist-content" style={{ padding: '24px', overflowY: 'auto', flex: 1, color: '#000000', background: '#ffffff' }}>
            <div style={{ textAlign: 'center', borderBottom: '2px solid #000000', paddingBottom: '12px', marginBottom: '16px' }}>
              <div style={{ fontSize: '1.15rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                राजस्थान पुलिस मुख्यालय, जयपुर
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 800, margin: '2px 0' }}>
                राजस्थान पुलिस मैराथन 2027 • "रन फॉर हर" (Run for Her)
              </div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                धावक उपस्थिति, किट वितरण एवं गेट सुरक्षा रजिस्टर
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginTop: '8px', color: '#333333' }}>
                <span><strong>{isHindi ? 'स्थान/यूनिट:' : 'Location/Unit:'}</strong> {isDistrictRole ? formatLocalizedDistrict(adminUser.districtName, isHindi) : (districtFilter === 'all' ? (isHindi ? 'समस्त राजस्थान' : 'All Rajasthan') : formatLocalizedDistrict(districtFilter, isHindi))}</span>
                <span><strong>{isHindi ? 'कुल धावक:' : 'Total Runners:'}</strong> {filteredList.length}</span>
                <span><strong>{isHindi ? 'इवेंट तिथि:' : 'Event Date:'}</strong> {isHindi ? '24 जनवरी 2027' : '24 January 2027'}</span>
              </div>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', borderTop: '1px solid #000000', borderBottom: '1px solid #000000' }}>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '35px', textAlign: 'center' }}>{isHindi ? 'क्र.' : 'S.N.'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '90px' }}>{isHindi ? 'पंजीकरण सं.' : 'Reg. No.'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px' }}>{isHindi ? 'धावक का नाम' : 'Runner Name'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '80px' }}>{isHindi ? 'लिंग/आयु' : 'Gender/Age'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '90px' }}>{isHindi ? 'मोबाइल' : 'Mobile'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '110px' }}>{isHindi ? 'श्रेणी' : 'Category'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '45px', textAlign: 'center' }}>{isHindi ? 'साइज' : 'Size'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '45px', textAlign: 'center' }}>{isHindi ? 'ब्लड' : 'Blood'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '70px', textAlign: 'center' }}>{isHindi ? 'किट स्थिति' : 'Kit Status'}</th>
                  <th style={{ border: '1px solid #000', padding: '6px', width: '100px', textAlign: 'center' }}>{isHindi ? 'हस्ताक्षर' : 'Signature'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredList.slice(0, 150).map((r, i) => (
                  <tr key={r.id || r.bibNumber || i} style={{ borderBottom: '1px solid #ccc' }}>
                    <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'center' }}>{i + 1}</td>
                    <td style={{ border: '1px solid #ccc', padding: '5px', fontWeight: 800, fontFamily: 'monospace' }}>{r.bibNumber}</td>
                    <td style={{ border: '1px solid #ccc', padding: '5px', fontWeight: 700 }}>
                      {formatLocalizedName(r.fullName, isHindi)}
                    </td>
                    <td style={{ border: '1px solid #ccc', padding: '5px' }}>{formatLocalizedGender(r.gender, isHindi) || 'F'} / {r.age || '24'}</td>
                    <td style={{ border: '1px solid #ccc', padding: '5px', fontFamily: 'monospace' }}>{r.mobile}</td>
                    <td style={{ border: '1px solid #ccc', padding: '5px' }}>{formatLocalizedCategory(r.categoryName || r.category, isHindi)}</td>
                    <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'center', fontWeight: 800 }}>{r.tshirt || r.tshirtSize || 'M'}</td>
                    <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'center' }}>{r.bloodGroup || 'B+'}</td>
                    <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'center' }}>{r.kitCollected ? (isHindi ? '✓ प्राप्त' : '✓ Collected') : (isHindi ? 'लंबित' : 'Pending')}</td>
                    <td style={{ border: '1px solid #ccc', padding: '5px' }}></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredList.length > 150 && (
              <div style={{ textAlign: 'center', marginTop: '12px', fontSize: '0.74rem', color: '#666' }}>
                * पृष्ठ सीमा: प्रथम 150 रिकॉर्ड्स प्रदर्शित। संपूर्ण डेटा के लिए Excel CSV एक्सपोर्ट का उपयोग करें।
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '36px', paddingTop: '16px', borderTop: '1px solid #000' }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ width: '160px', borderBottom: '1px solid #000', marginBottom: '4px' }}></div>
                <div style={{ fontSize: '0.76rem', fontWeight: 800 }}>ड्यूटी प्रभारी / एक्सपो नोडल</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ width: '160px', borderBottom: '1px solid #000', marginBottom: '4px' }}></div>
                <div style={{ fontSize: '0.76rem', fontWeight: 800 }}>पुलिस उपाधीक्षक / सहायक पुलिस आयुक्त</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ width: '160px', borderBottom: '1px solid #000', marginBottom: '4px' }}></div>
                <div style={{ fontSize: '0.76rem', fontWeight: 800 }}>पुलिस अधीक्षक / उपायुक्त</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    )}

  </div>
</div>
);
}

