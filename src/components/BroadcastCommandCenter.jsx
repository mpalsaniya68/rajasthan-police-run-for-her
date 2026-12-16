import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Send, MessageSquare, CheckCircle2, AlertCircle, RefreshCw, Check, Download, Calendar
} from 'lucide-react';
import { apiSendBroadcast, apiGetBroadcastHistory, apiGetAdminParticipants, apiPreviewDailySmsCsv, apiDownloadDailySmsCsv } from '../services/api';
import { formatLocalizedName, formatLocalizedDistrict, formatLocalizedCategory } from '../utils/localization';

export function getBroadcastCampaigns(isDistrictRole, districtName = "जयपुर") {
  if (isDistrictRole) {
    return [
      {
        id: "CONFIRMATION",
        badge: "Registration Confirmed",
        title: "Registration & E-Pass Confirmation",
        desc: "Send e-pass, registration number & welcome notice to runners",
        icon: "🎫",
        defaultChannel: "BOTH",
        defaultAudience: "all",
        text: `🏛️ *राजस्थान पुलिस मैराथन 2027 'RUN FOR HER'*

प्रिय *{name}*,
आपका पंजीकरण सफल रहा है! राजस्थान पुलिस परिवार इस ऐतिहासिक नारी सुरक्षा जन-आंदोलन में आपका हार्दिक स्वागत करता है।

🔢 *पंजीकरण संख्या:* {bib}
🏃 *दौड़ श्रेणी:* {category}
📍 *आयोजन स्थल:* {district}

📲 *अपना डिजिटल ई-पास व क्यूआर कोड तुरंत डाउनलोड करें:*
👉 https://police.rajasthan.gov.in/epass/{certId}

कृपया दौड़ दिवस पर अपना ई-पास व मूल फोटो पहचान पत्र साथ लाएं।
📞 24x7 हेल्पलाइन: 112 / 1090
- पुलिस अधीक्षक (SP) कार्यालय, ${districtName}`
      },
      {
        id: "PROMOTION",
        badge: "Awareness & Invite",
        title: "Women Safety & Marathon Invite",
        desc: "Statewide public awareness and invitation notice",
        icon: "📣",
        defaultChannel: "WHATSAPP",
        defaultAudience: "all",
        text: `🌸 *राजस्थान पुलिस मैराथन 2027 'RUN FOR HER'*

नमस्ते *{name}*,
*"हर कदम नारी सुरक्षा, सम्मान एवं सशक्तिकरण के लिए"*

24 जनवरी 2027 को ${districtName} में आयोजित होने वाली ऐतिहासिक मैराथन का हिस्सा बनें।

स्वयं दौड़ें और अपने परिजनों, मित्रों व सहकर्मियों को भी नारी सुरक्षा के इस राज्यव्यापी संकल्प से जोड़ें।

👉 *ऑनलाइन पोर्टल:* https://police.rajasthan.gov.in/marathon
📞 महिला हेल्पलाइन (गरिमा): 1090 | आपातकाल: 112

- जिला पुलिस ${districtName} सदैव आपकी सेवा व सुरक्षा में तत्पर`
      },
      {
        id: "DISTRICT_EVENT_REMINDER",
        badge: "Venue & Schedule",
        title: "Venue, Timing & E-Pass Advisory",
        desc: "Reporting time, district venue and gate check instructions",
        icon: "📍",
        defaultChannel: "BOTH",
        defaultAudience: "all",
        text: `📍 *राजस्थान पुलिस मैराथन 2027 — ${districtName} दौड़ सूचना*

प्रिय धावक *{name}*,
राजस्थान पुलिस मैराथन 'RUN FOR HER' में भाग लेने हेतु आपकी पंजीकरण संख्या *{bib}* है।

📅 *दिनांक:* 24 जनवरी 2027
⏰ *रिपोर्टिंग समय:* प्रातः 06:30 AM
📍 *स्थल:* जिला पुलिस लाइन / कलेक्ट्रेट, ${districtName}

⚠️ *महत्वपूर्ण:* दौड़ स्थल पर प्रवेश हेतु अपना डिजिटल ई-पास (QR कोड) मोबाइल में अथवा प्रिंट साथ लाएं। (प्रवेश पर डिजिटल स्कैनर द्वारा सत्यापन किया जाएगा)।
- पुलिस अधीक्षक (SP) कार्यालय, ${districtName}`
      },
      {
        id: "RACE_REMINDER",
        badge: "Race Day Advisory",
        title: "Race Day Schedule & Route Advisory",
        desc: "Race day reporting, flag-off and security notice",
        icon: "⚡",
        defaultChannel: "BOTH",
        defaultAudience: "all",
        text: `⚡ *राजस्थान पुलिस मैराथन 2027 — रेस दिवस एडवाइजरी*

प्रिय धावक *{name}*,
मैराथन दिवस में केवल कुछ घंटे शेष हैं! अपनी तैयारी पूर्ण रखें:

⏰ *रिपोर्टिंग समय:* प्रातः 06:30 AM (24 जनवरी 2027)
🏁 *फ्लैग-ऑफ:* प्रातः 07:00 AM (${districtName})
📍 *स्थान:* जिला पुलिस लाइन मैदान, ${districtName}

कृपया अपना डिजिटल ई-पास साथ रखें (पंजीकरण संख्या: *{bib}*)। मार्ग में सुरक्षा, प्राथमिक चिकित्सा व पेयजल व्यवस्था उपलब्ध रहेगी।
- जिला पुलिस नियंत्रण कक्ष, ${districtName}`
      },
      {
        id: "CUSTOM",
        badge: "Custom Message",
        title: "Custom Broadcast Message",
        desc: "Direct message with custom text and runner tags",
        icon: "✍️",
        defaultChannel: "BOTH",
        defaultAudience: "all",
        text: `राजस्थान पुलिस मैराथन 2027: प्रिय {name}, आपकी पंजीकरण संख्या {bib} ({category}) है। राजस्थान पुलिस नारी सुरक्षा संकल्प में आपके उत्साह की सराहना करती है। - जिला पुलिस ${districtName}`
      }
    ];
  }

  // PHQ (Statewide / Flagship)
  return [
    {
      id: "CONFIRMATION",
      badge: "Registration Confirmed",
      title: "Registration & E-Pass Confirmation",
      desc: "Send e-pass & registration confirmation via approved DLT SMS",
      icon: "🎫",
      defaultChannel: "SMS",
      defaultAudience: "all",
      text: `Reg ID {bib} confirmed. Download E-Pass from portal`
    },
    {
      id: "PROMOTION",
      badge: "Awareness & Invite",
      title: "Women Safety Movement & Invite",
      desc: "Statewide invitation notice via approved DLT SMS",
      icon: "📣",
      defaultChannel: "SMS",
      defaultAudience: "all",
      text: `Join Run for Her on 24 Jan 2027 at Albert Hall Jaipur`
    },
    {
      id: "EXPO_KIT_REMINDER",
      badge: "Expo Kit Pick-up",
      title: "Expo Kit (T-Shirt & RFID) Reminder",
      desc: "Reminder for runners whose kit pick-up is pending (Jaipur)",
      icon: "👕",
      defaultChannel: "SMS",
      defaultAudience: "kit_pending",
      text: `Collect Expo Kit 22-23 Jan 10AM-7PM at Albert Hall`
    },
    {
      id: "RACE_REMINDER",
      badge: "Race Day Advisory",
      title: "Race Day Flag-off & Route Advisory",
      desc: "Reporting & flag-off advisory via approved DLT SMS",
      icon: "⚡",
      defaultChannel: "SMS",
      defaultAudience: "all",
      text: `Race Day 24 Jan 2027 Report 5AM Flag-off 6AM Jaipur`
    },
    {
      id: "CUSTOM",
      badge: "Custom Message",
      title: "Custom DLT SMS Message",
      desc: "Write English message (max 60 chars) for approved DLT SMS",
      icon: "✍️",
      defaultChannel: "SMS",
      defaultAudience: "all",
      text: `Your Bib {bib} is ready. Check portal for race updates`
    }
  ];
}

const CAMPAIGNS = getBroadcastCampaigns(false, "जयपुर");

function formatDltSmsPreview(name, bodyText) {
  const alpName = String(name || "Runner")
    .replace(/&/g, "and")
    .replace(/[^A-Za-z0-9 .-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30)
    .trim() || "Runner";
  const cleanBody = String(bodyText || "")
    .replace(/&/g, "and")
    .replace(/[^A-Za-z0-9 .,-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let part1 = "Important event update";
  let part2 = "please check portal";
  if (cleanBody) {
    if (cleanBody.length <= 30) {
      part1 = cleanBody;
      part2 = "check portal for details";
    } else {
      const capped = cleanBody.slice(0, 60).trim();
      const minSplit = Math.max(1, capped.length - 31);
      const maxSplit = Math.min(30, capped.length - 1);
      let splitIdx = -1;
      for (let i = maxSplit; i >= minSplit; i--) {
        if (capped[i] === " ") {
          splitIdx = i;
          break;
        }
      }
      if (splitIdx !== -1) {
        part1 = capped.slice(0, splitIdx).trim() || "Important event update";
        part2 = capped.slice(splitIdx + 1).trim() || "check portal";
      } else {
        part1 = capped.slice(0, 30).trim() || "Important event update";
        part2 = capped.slice(30).trim().slice(0, 30).trim() || "check portal";
      }
    }
  }
  return `Rajasthan Police Marathon 2027 Update: Dear ${alpName}, ${part1} ${part2}. For assistance call 112/1090. - RAJ POLICE`;
}

export function BroadcastCommandCenter({ adminUser, participants = [], liveStats = null, onRefresh }) {
  const isDistrictRole = adminUser?.role === 'DISTRICT';
  const districtName = adminUser?.districtName || adminUser?.districtId || "अलवर";
  const defaultDist = isDistrictRole ? (adminUser.districtId || adminUser.districtName) : "all";
  const campaigns = getBroadcastCampaigns(isDistrictRole, districtName);
  const initialCamp = campaigns.find(c => c.id === (isDistrictRole ? "CONFIRMATION" : "EXPO_KIT_REMINDER")) || campaigns[0];

  // Configuration States
  const [selectedCampaignId, setSelectedCampaignId] = useState(initialCamp.id);
  const [channel, setChannel] = useState(initialCamp.defaultChannel || "SMS"); // "WHATSAPP", "SMS", "BOTH"
  const [targetAudience, setTargetAudience] = useState(initialCamp.defaultAudience || (isDistrictRole ? "all" : "kit_pending")); // "all", "kit_pending", "kit_collected", "single"
  const [targetCategory, setTargetCategory] = useState("all"); // "all", "21k", "10k", "5k", "2k"
  const [targetDistrict, setTargetDistrict] = useState(defaultDist);
  const [singleSearchQuery, setSingleSearchQuery] = useState("");

  // Editor States
  const [title, setTitle] = useState(initialCamp.title);
  const [message, setMessage] = useState(initialCamp.text);
  const [previewDeviceMode, setPreviewDeviceMode] = useState(initialCamp.defaultChannel === "WHATSAPP" ? "whatsapp" : "sms"); // "whatsapp" or "sms"

  // Action States
  const [isSending, setIsSending] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState(null);
  const [broadcastLogs, setBroadcastLogs] = useState([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [liveTargetedCount, setLiveTargetedCount] = useState(null);
  const [liveSampleRunner, setLiveSampleRunner] = useState(null);
  const targetReqIdRef = useRef(0);

  // Daily Bulk SMS Mobile CSV Export States
  const getTodayIst = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const [csvDateMode, setCsvDateMode] = useState("single"); // "single" | "range"
  const [csvFromDate, setCsvFromDate] = useState(() => getTodayIst());
  const [csvToDate, setCsvToDate] = useState(() => getTodayIst());
  const [csvCategory, setCsvCategory] = useState("all");
  const [csvPreview, setCsvPreview] = useState({ loading: false, uniqueMobiles: null, totalRegistrations: null, recentExports: [] });
  const [isDownloadingCsv, setIsDownloadingCsv] = useState(false);
  const [csvStatusMsg, setCsvStatusMsg] = useState("");
  const csvPreviewReqIdRef = useRef(0);

  const loadCsvPreview = useCallback(async (fromD, toD, cat) => {
    const reqId = ++csvPreviewReqIdRef.current;
    setCsvPreview(prev => ({ ...prev, loading: true }));
    const effectiveTo = csvDateMode === "single" ? fromD : toD;
    const res = await apiPreviewDailySmsCsv({ fromDate: fromD, toDate: effectiveTo, category: cat });
    if (reqId !== csvPreviewReqIdRef.current) return;
    if (res && res.success) {
      setCsvPreview({
        loading: false,
        uniqueMobiles: res.uniqueMobiles,
        totalRegistrations: res.totalRegistrations,
        recentExports: Array.isArray(res.recentExports) ? res.recentExports : []
      });
    } else {
      setCsvPreview(prev => ({ ...prev, loading: false, uniqueMobiles: null, totalRegistrations: null }));
    }
  }, [csvDateMode]);

  useEffect(() => {
    void loadCsvPreview(csvFromDate, csvToDate, csvCategory);
  }, [csvFromDate, csvToDate, csvCategory, loadCsvPreview]);

  const handleDownloadDailySmsCsv = async () => {
    setIsDownloadingCsv(true);
    setCsvStatusMsg("");
    const effectiveTo = csvDateMode === "single" ? csvFromDate : csvToDate;
    try {
      const res = await apiDownloadDailySmsCsv({ fromDate: csvFromDate, toDate: effectiveTo, category: csvCategory });
      if (res && res.success) {
        setCsvStatusMsg(`✓ Downloaded: ${res.filename}`);
        void loadCsvPreview(csvFromDate, csvToDate, csvCategory);
      } else {
        setCsvStatusMsg(res?.error || "CSV डाउनलोड करने में त्रुटि हुई।");
      }
    } catch {
      setCsvStatusMsg("CSV डाउनलोड करने में त्रुटि हुई।");
    } finally {
      setIsDownloadingCsv(false);
    }
  };

  const effectiveCsvToDate = csvDateMode === "single" ? csvFromDate : csvToDate;
  const matchingCsvExport = csvPreview.recentExports.find(ex =>
    ex.fromDate === csvFromDate &&
    ex.toDate === effectiveCsvToDate &&
    (ex.category || "all") === csvCategory
  );

  // Auto-switch campaign template
  const handleSelectCampaign = (camp) => {
    setSelectedCampaignId(camp.id);
    setTitle(camp.title);
    setMessage(camp.text);
    if (camp.defaultChannel) setChannel(camp.defaultChannel);
    if (camp.defaultAudience) setTargetAudience(camp.defaultAudience);
    setBroadcastResult(null);
  };

  // Insert Tag into Message
  const handleInsertTag = (tag) => {
    setMessage(prev => prev + ` ${tag}`);
  };

  // Load Broadcast History
  const fetchLogs = async () => {
    setIsLoadingLogs(true);
    try {
      const res = await apiGetBroadcastHistory();
      if (res && res.success) {
        setBroadcastLogs(res.logs || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  // Fetch exact live targeted count & sample runner from DB whenever filters change
  const fetchLiveTargetCount = useCallback(async () => {
    if (targetAudience === "single" && !singleSearchQuery.trim()) {
      setLiveTargetedCount(0);
      setLiveSampleRunner(null);
      return;
    }
    const reqId = ++targetReqIdRef.current;
    try {
      const res = await apiGetAdminParticipants({
        district: targetDistrict,
        category: targetCategory,
        kit: targetAudience === "kit_pending" ? "pending" : (targetAudience === "kit_collected" ? "collected" : ""),
        q: targetAudience === "single" ? singleSearchQuery.trim() : "",
        limit: 1,
        offset: 0
      });
      if (reqId !== targetReqIdRef.current) return;
      if (res && res.success) {
        setLiveTargetedCount(Number(res.total) || 0);
        const first = Array.isArray(res.participants) && res.participants[0] ? res.participants[0] : null;
        setLiveSampleRunner(first ? {
          fullName: first.full_name || first.fullName || "Runner",
          bibNumber: first.bib_number || first.bibNumber || "RP-RFH-XXXXXX",
          categoryName: first.category_name || first.categoryName || "21 KM Half Marathon",
          districtName: first.district_name || first.districtName || "Jaipur",
          tshirtSize: first.tshirt_size || first.tshirtSize || "M",
          certificateId: first.certificate_id || first.certificateId || ""
        } : null);
      }
    } catch (e) {
      console.error("Broadcast live target count error:", e);
    }
  }, [targetAudience, targetCategory, targetDistrict, singleSearchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLiveTargetCount();
    }, targetAudience === "single" ? 250 : 0);
    return () => clearTimeout(timer);
  }, [fetchLiveTargetCount, targetAudience]);

  // Compute Targeted Audience Count from current participants state
  const targetedRunners = participants.filter(r => {
    // District check
    if (isDistrictRole) {
      const d = (r.districtId || r.districtName || '').toLowerCase();
      const myD = (adminUser.districtName || adminUser.districtId || '').toLowerCase();
      if (!d.includes(myD)) return false;
    } else if (targetDistrict && targetDistrict !== "all") {
      const d = (r.districtId || r.districtName || '').toLowerCase();
      if (!d.includes(targetDistrict.toLowerCase())) return false;
    }

    // Category check
    if (targetCategory !== "all") {
      const cat = (r.category || r.categoryId || '').toLowerCase();
      if (cat !== targetCategory.toLowerCase()) return false;
    }

    // Audience state check
    if (targetAudience === "kit_pending") {
      if (r.bibCollected || r.kit_collected) return false;
    } else if (targetAudience === "kit_collected") {
      if (!r.bibCollected && !r.kit_collected) return false;
    } else if (targetAudience === "single") {
      if (!singleSearchQuery.trim()) return false;
      const q = singleSearchQuery.toLowerCase().trim();
      const bib = (r.bibNumber || '').toLowerCase();
      const physBib = (r.physicalBibNumber || '').toLowerCase();
      const mob = (r.mobile || '').toLowerCase();
      const name = (r.fullName || '').toLowerCase();
      return bib.includes(q) || physBib.includes(q) || mob.includes(q) || name.includes(q);
    }

    return true;
  });

  const liveTotalCount = liveStats?.total !== undefined ? Number(liveStats.total) : participants.length;
  const liveKitPendingCount = liveStats?.kitsPending !== undefined
    ? Number(liveStats.kitsPending)
    : participants.filter(p => !p.bibCollected && !p.kit_collected).length;
  const recipientsCount = targetAudience === "single" && !singleSearchQuery.trim()
    ? 0
    : (liveTargetedCount !== null ? liveTargetedCount : targetedRunners.length);

  // Resolved sample for live phone preview
  const sampleRunner = isDistrictRole
    ? (liveSampleRunner || (targetedRunners[0] && targetedRunners[0].categoryName?.includes("5") ? targetedRunners[0] : {
        fullName: "कविता मीणा",
        bibNumber: "RJ-ALW-05K-3042",
        categoryName: "5 KM Community Run",
        districtName: `${districtName} पुलिस`,
        tshirtSize: "N/A",
        certificateId: "RJ-POL-2027-3042"
      }))
    : (liveSampleRunner || targetedRunners[0] || {
        fullName: "सुनीता चौधरी",
        bibNumber: "RJ-21K-1009",
        categoryName: "21 KM Half Marathon",
        districtName: "जयपुर",
        tshirtSize: "L (Large)",
        certificateId: "RPM-2027-CONF-8821"
      });

  const hasTshirt = sampleRunner.tshirtSize && 
    sampleRunner.tshirtSize !== "N/A" && 
    sampleRunner.tshirtSize !== "none" && 
    !sampleRunner.tshirtSize.toLowerCase().includes("n/a") &&
    !isDistrictRole;

  let previewText = message;
  // If runner does not get a T-shirt (e.g. District runner), remove the T-shirt line completely!
  if (!hasTshirt) {
    previewText = previewText
      .split('\n')
      .filter(line => !line.includes('{tshirtSize}') && !line.includes('टी-शर्ट') && !line.includes('T-Shirt'))
      .join('\n');
  }

  const resolvedPreview = previewText
    .replace(/\{name\}/g, formatLocalizedName(sampleRunner.fullName, true))
    .replace(/\{bib\}/g, sampleRunner.bibNumber)
    .replace(/\{category\}/g, formatLocalizedCategory(sampleRunner.categoryName || "5 KM Community Run", true))
    .replace(/\{district\}/g, formatLocalizedDistrict(sampleRunner.districtName || districtName, true))
    .replace(/\{certId\}/g, sampleRunner.certificateId)
    .replace(/\{tshirtSize\}/g, sampleRunner.tshirtSize || "")
    .replace(/बिब नंबर/g, "पंजीकरण संख्या")
    .replace(/बिब #/g, "पंजीकरण #");

  // Send Broadcast Handler
  const handleDispatch = async () => {
    if (!title.trim() || !message.trim()) {
      alert("Please provide both Campaign Title and Message content.");
      return;
    }

    if (recipientsCount === 0) {
      if (!window.confirm("Currently 0 runners match the selected filter. Do you still wish to record this test broadcast on the server?")) {
        return;
      }
    } else {
      const confirmText = `⚠️ Confirm Broadcast:\n\n• Campaign: ${title}\n• Channel: ${channel === 'BOTH' ? 'WhatsApp + SMS': channel}\n• Targeted Runners: ${recipientsCount}\n\nDo you wish to dispatch this broadcast immediately?`;
      if (!window.confirm(confirmText)) return;
    }

    setIsSending(true);
    setBroadcastResult(null);

    try {
      const res = await apiSendBroadcast({
        title,
        message,
        templateType: selectedCampaignId,
        channel,
        targetAudience,
        targetCategory,
        targetDistrict,
        searchQuery: singleSearchQuery
      });

      if (res && res.success) {
        setBroadcastResult({
          type: "success",
          message: res.message || `Broadcast dispatched successfully to ${res.recipientsCount || recipientsCount} runners.`,
          channel: res.channel,
          count: res.recipientsCount || recipientsCount,
          time: new Date().toLocaleTimeString()
        });
        fetchLogs();
        if (onRefresh) onRefresh();
      } else {
        setBroadcastResult({
          type: "error",
          message: res?.error || "Server error while sending broadcast."
        });
      }
    } catch (err) {
      setBroadcastResult({
        type: "error",
        message: "Network error connecting to broadcast service."
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* 1. Compact & Clean Header Strip */}
      <div style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderLeft: '4px solid #059669',
        borderRadius: '10px',
        padding: '14px 20px',
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.04)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 900, margin: 0, color: 'var(--police-navy-950)' }}>
            📢 WhatsApp & SMS Broadcast
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.8rem', fontWeight: 700 }}>
            <span style={{ background: '#f1f5f9', color: '#0f172a', padding: '4px 10px', borderRadius: '6px' }}>
              Total: {liveTotalCount.toLocaleString()}
            </span>
            {!isDistrictRole && (
              <span style={{ background: '#fef9c3', color: '#854d0e', padding: '4px 10px', borderRadius: '6px' }}>
                Kit Pending: {liveKitPendingCount.toLocaleString()}
              </span>
            )}
            <span style={{ background: '#ecfdf5', color: '#065f46', padding: '4px 10px', borderRadius: '6px', border: '1px solid #a7f3d0' }}>
              Targeted: {recipientsCount.toLocaleString()}
            </span>
          </div>
        </div>

        <button
          onClick={() => {
            fetchLogs();
            fetchLiveTargetCount();
            if (onRefresh) onRefresh();
          }}
          disabled={isLoadingLogs}
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            color: '#0f172a',
            padding: '7px 14px',
            borderRadius: '6px',
            fontSize: '0.8rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          <RefreshCw size={13} className={isLoadingLogs ? "spin" : ""} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Daily Bulk SMS Unique Mobile CSV Export Bar */}
      <div style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '10px',
        padding: '14px 18px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '0.92rem', color: '#0a1c3d' }}>
            <Calendar size={16} color="#1e40af" />
            Daily Bulk SMS Mobile CSV (Unique Mobiles Only)
          </span>
          <div style={{ display: 'inline-flex', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden' }}>
            <button
              type="button"
              onClick={() => {
                setCsvDateMode("single");
                setCsvToDate(csvFromDate);
              }}
              style={{
                padding: '5px 10px',
                fontSize: '0.76rem',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                background: csvDateMode === "single" ? '#0a1c3d' : '#f8fafc',
                color: csvDateMode === "single" ? '#ffffff' : '#334155'
              }}
            >
              Single Date
            </button>
            <button
              type="button"
              onClick={() => setCsvDateMode("range")}
              style={{
                padding: '5px 10px',
                fontSize: '0.76rem',
                fontWeight: 700,
                border: 'none',
                borderLeft: '1px solid #cbd5e1',
                cursor: 'pointer',
                background: csvDateMode === "range" ? '#0a1c3d' : '#f8fafc',
                color: csvDateMode === "range" ? '#ffffff' : '#334155'
              }}
            >
              From – To Range
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              const today = getTodayIst();
              setCsvFromDate(today);
              setCsvToDate(today);
            }}
            style={{
              padding: '5px 10px',
              fontSize: '0.76rem',
              fontWeight: 700,
              borderRadius: '6px',
              border: '1px solid #bfdbfe',
              background: '#eff6ff',
              color: '#1d4ed8',
              cursor: 'pointer'
            }}
          >
            Today
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="date"
            value={csvFromDate}
            onChange={(e) => {
              const val = e.target.value;
              setCsvFromDate(val);
              if (csvDateMode === "single" || val > csvToDate) setCsvToDate(val);
            }}
            style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 600 }}
          />
          {csvDateMode === "range" && (
            <>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#64748b' }}>to</span>
              <input
                type="date"
                value={csvToDate}
                min={csvFromDate}
                onChange={(e) => setCsvToDate(e.target.value)}
                style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 600 }}
              />
            </>
          )}
          <select
            value={csvCategory}
            onChange={(e) => setCsvCategory(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 600, background: '#ffffff' }}
          >
            <option value="all">All Categories</option>
            <option value="21k">21 KM</option>
            <option value="10k">10 KM</option>
            <option value="5k">5 KM</option>
            <option value="2k">2 KM</option>
          </select>
          <span style={{
            background: '#ecfdf5',
            color: '#065f46',
            border: '1px solid #a7f3d0',
            padding: '6px 10px',
            borderRadius: '6px',
            fontSize: '0.78rem',
            fontWeight: 800
          }}>
            {csvPreview.loading
              ? 'Counting...'
              : `Unique Mobiles: ${(csvPreview.uniqueMobiles ?? 0).toLocaleString()}${csvPreview.totalRegistrations != null ? ` (Reg: ${csvPreview.totalRegistrations.toLocaleString()})` : ''}`}
          </span>
          <button
            type="button"
            onClick={handleDownloadDailySmsCsv}
            disabled={isDownloadingCsv || csvPreview.loading || (csvPreview.uniqueMobiles === 0)}
            style={{
              background: (isDownloadingCsv || csvPreview.uniqueMobiles === 0) ? '#94a3b8' : '#15803d',
              color: '#ffffff',
              border: 'none',
              padding: '7px 14px',
              borderRadius: '6px',
              fontSize: '0.8rem',
              fontWeight: 700,
              cursor: (isDownloadingCsv || csvPreview.uniqueMobiles === 0) ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Download size={14} />
            <span>{isDownloadingCsv ? 'Downloading...' : 'Download Mobile CSV'}</span>
          </button>
          {matchingCsvExport && (
            <span style={{
              background: '#fef3c7',
              color: '#92400e',
              border: '1px solid #fde68a',
              padding: '5px 10px',
              borderRadius: '6px',
              fontSize: '0.75rem',
              fontWeight: 700
            }}>
              ✓ Already Exported ({matchingCsvExport.uniqueMobiles} mobiles by {matchingCsvExport.actor})
            </span>
          )}
          {csvStatusMsg && (
            <span style={{ fontSize: '0.76rem', fontWeight: 700, color: csvStatusMsg.startsWith('✓') ? '#047857' : '#b91c1c' }}>
              {csvStatusMsg}
            </span>
          )}
        </div>
        {csvPreview.recentExports.length > 0 && (
          <div style={{ width: '100%', borderTop: '1px dashed #e2e8f0', paddingTop: '8px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.74rem', color: '#475569' }}>
            <strong style={{ color: '#0f172a' }}>Recent CSV Exports:</strong>
            {csvPreview.recentExports.slice(0, 4).map((ex, idx) => (
              <span key={`${ex.fromDate}-${ex.toDate}-${idx}`} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: '2px 8px', borderRadius: '4px' }}>
                {ex.fromDate === ex.toDate ? ex.fromDate : `${ex.fromDate} → ${ex.toDate}`} ({ex.category}) • {ex.uniqueMobiles} mobiles
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Broadcast Result Toast */}
      {broadcastResult && (
        <div style={{
          padding: '16px 20px',
          borderRadius: '10px',
          background: broadcastResult.type === 'success' ? '#ecfdf5' : '#fef2f2',
          border: `1.5px solid ${broadcastResult.type === 'success' ? '#10b981' : '#ef4444'}`,
          color: broadcastResult.type === 'success' ? '#065f46' : '#991b1b',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {broadcastResult.type === 'success' ? <CheckCircle2 size={24} color="#059669" /> : <AlertCircle size={24} color="#dc2626" />}
            <div>
              <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                {broadcastResult.type === 'success' ? 'Broadcast Dispatched Successfully!' : 'Broadcast Failed'}
              </div>
              <div style={{ fontSize: '0.88rem' }}>{broadcastResult.message}</div>
            </div>
          </div>
          <button
            onClick={() => setBroadcastResult(null)}
            style={{ background: 'none', border: 'none', fontSize: '1.1rem', cursor: 'pointer', color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* 2. Main Two-Column Studio: Composer on Left, Phone Simulator on Right */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 0.75fr)',
        gap: '24px',
        alignItems: 'start'
      }} className="broadcast-studio-grid">

        {/* LEFT COLUMN: Controls, Campaign Select & Text Editor */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

          {/* Step 1: Campaign Selector Cards */}
          <div style={{
            background: '#ffffff',
            border: '1.5px solid var(--border-medium)',
            borderRadius: '12px',
            padding: '20px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
              <span style={{
                background: 'var(--police-navy-900)',
                color: '#ffffff',
                width: '24px',
                height: '24px',
                borderRadius: '50%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '0.78rem',
                fontWeight: 900
              }}>1</span>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                Select Campaign
              </h3>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
              {campaigns.map(camp => {
                const isSelected = selectedCampaignId === camp.id;
                return (
                  <div
                    key={camp.id}
                    onClick={() => handleSelectCampaign(camp)}
                    style={{
                      padding: '11px 14px',
                      borderRadius: '8px',
                      border: isSelected ? '2px solid #059669' : '1px solid var(--border-medium)',
                      background: isSelected ? '#ecfdf5' : '#f8fafc',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}
                  >
                    <span style={{ fontSize: '1.15rem' }}>{camp.icon}</span>
                    <span style={{
                      fontSize: '0.86rem',
                      fontWeight: 800,
                      color: isSelected ? '#065f46' : 'var(--police-navy-900)',
                      paddingRight: isSelected ? '18px' : 0
                    }}>
                      {camp.badge}
                    </span>
                    {isSelected && (
                      <div style={{
                        position: 'absolute',
                        top: '50%',
                        right: '10px',
                        transform: 'translateY(-50%)',
                        background: '#059669',
                        color: '#ffffff',
                        width: '18px',
                        height: '18px',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}>
                        <Check size={12} strokeWidth={3} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 2: Channel & Audience Filters */}
          <div style={{
            background: '#ffffff',
            border: '1.5px solid var(--border-medium)',
            borderRadius: '12px',
            padding: '20px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
              <span style={{
                background: 'var(--police-navy-900)',
                color: '#ffffff',
                width: '24px',
                height: '24px',
                borderRadius: '50%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '0.78rem',
                fontWeight: 900
              }}>2</span>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                Channel & Targeting
              </h3>
            </div>

            {/* Delivery Channel Selector */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: 'var(--police-navy-900)', marginBottom: '8px' }}>
                Delivery Channel:
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setChannel("BOTH")}
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    border: channel === 'BOTH' ? '2px solid #059669' : '1px solid var(--border-medium)',
                    background: channel === 'BOTH' ? '#ecfdf5' : '#ffffff',
                    color: channel === 'BOTH' ? '#065f46' : 'var(--text-body)',
                    fontWeight: channel === 'BOTH' ? 800 : 600,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <span>📲 Both (WhatsApp + SMS)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChannel("WHATSAPP")}
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    border: channel === 'WHATSAPP' ? '2px solid #22c55e' : '1px solid var(--border-medium)',
                    background: channel === 'WHATSAPP' ? '#f0fdf4' : '#ffffff',
                    color: channel === 'WHATSAPP' ? '#15803d' : 'var(--text-body)',
                    fontWeight: channel === 'WHATSAPP' ? 800 : 600,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <span>🟢 WhatsApp Only</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChannel("SMS")}
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    border: channel === 'SMS' ? '2px solid #2563eb' : '1px solid var(--border-medium)',
                    background: channel === 'SMS' ? '#eff6ff' : '#ffffff',
                    color: channel === 'SMS' ? '#1d4ed8' : 'var(--text-body)',
                    fontWeight: channel === 'SMS' ? 800 : 600,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <span>📱 SMS Only</span>
                </button>
              </div>
            </div>

            {/* Audience Filter Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: 'var(--police-navy-900)', marginBottom: '6px' }}>
                  Target Audience:
                </label>
                <select
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1px solid var(--border-medium)', fontSize: '0.88rem' }}
                >
                  <option value="all">{isDistrictRole ? 'All District Runners' : 'All Registered Runners'}</option>
                  {!isDistrictRole && <option value="kit_pending">Kit Pending Only</option>}
                  {!isDistrictRole && <option value="kit_collected">Kit Collected Only</option>}
                  <option value="single">Single Runner Search</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: 'var(--police-navy-900)', marginBottom: '6px' }}>
                  Race Category:
                </label>
                <select
                  value={targetCategory}
                  onChange={(e) => setTargetCategory(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1px solid var(--border-medium)', fontSize: '0.88rem' }}
                >
                  <option value="all">All Categories</option>
                  <option value="21k">21 KM Half Marathon</option>
                  <option value="10k">10 KM Speed Run</option>
                  <option value="5k">5 KM Community Run</option>
                  <option value="2k">2 KM Family Run</option>
                </select>
              </div>
            </div>

            {/* Single Runner Search Box (if single selected) */}
            {targetAudience === 'single' && (
              <div style={{ marginTop: '14px', background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px dashed var(--border-medium)' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--police-navy-900)', marginBottom: '6px' }}>
                  Search Runner (Reg No. or 10-digit Mobile):
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    placeholder={isDistrictRole ? "e.g. RJ-ALW-05K-1001 or 9829012345" : "e.g. RJ-21K-1009 or 9829012345"}
                    value={singleSearchQuery}
                    onChange={(e) => setSingleSearchQuery(e.target.value)}
                    style={{ flex: 1, padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border-medium)', fontSize: '0.88rem' }}
                  />
                  <span style={{ fontSize: '0.82rem', alignSelf: 'center', color: recipientsCount > 0 ? '#15803d' : '#991b1b', fontWeight: 700 }}>
                    {recipientsCount > 0 ? `✓ ${recipientsCount} Runner Found` : 'No runner found'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Message Editor & Tag Helper */}
          <div style={{
            background: '#ffffff',
            border: '1.5px solid var(--border-medium)',
            borderRadius: '12px',
            padding: '20px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{
                  background: 'var(--police-navy-900)',
                  color: '#ffffff',
                  width: '24px',
                  height: '24px',
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.78rem',
                  fontWeight: 900
                }}>3</span>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
                  Message Composition
                </h3>
              </div>

              <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 600 }}>
                {message.length} characters
              </span>
            </div>

            {/* Campaign Title Input */}
            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--police-navy-900)', marginBottom: '5px' }}>
                Campaign Title:
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1px solid var(--border-medium)', fontSize: '0.88rem', fontWeight: 700 }}
              />
            </div>

            {/* Dynamic Placeholder Tag Inserter Pills */}
            <div style={{ marginBottom: '12px' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                Dynamic Runner Tags:
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {[
                  { tag: "{name}", label: "Runner Name" },
                  { tag: "{bib}", label: "Reg No." },
                  { tag: "{category}", label: "Category" },
                  { tag: "{district}", label: "District / Venue" },
                  ...(!isDistrictRole ? [{ tag: "{tshirtSize}", label: "T-Shirt Size" }] : []),
                  { tag: "{certId}", label: "E-Pass Link" }
                ].map(item => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => handleInsertTag(item.tag)}
                    style={{
                      background: '#f1f5f9',
                      border: '1px solid #cbd5e1',
                      padding: '4px 9px',
                      borderRadius: '4px',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      color: 'var(--police-navy-900)',
                      cursor: 'pointer'
                    }}
                    title={`Insert ${item.tag}`}
                  >
                    + {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Message Textarea */}
            <div>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write English message (max 60 characters for approved DLT SMS)..."
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '8px',
                  border: '1.5px solid var(--border-medium)',
                  fontSize: '0.88rem',
                  lineHeight: 1.55,
                  fontFamily: 'monospace, system-ui',
                  resize: 'vertical'
                }}
              />
              {(() => {
                const cleanEn = String(message || "")
                  .replace(/&/g, "and")
                  .replace(/[^A-Za-z0-9 .,{}_-]/g, " ")
                  .replace(/\s+/g, " ")
                  .trim();
                const len = cleanEn.length;
                return (
                  <div style={{ marginTop: '8px', padding: '10px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', fontSize: '0.78rem', color: '#1e3a8a' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, marginBottom: '4px' }}>
                      <span>📋 Approved DLT SMS Format (Template: 1777179636743148310)</span>
                      <span style={{ color: len > 60 ? '#b91c1c' : '#15803d' }}>
                        {len}/60 chars {len > 60 ? '(60 से आगे कट जाएगा)' : '(OK)'}
                      </span>
                    </div>
                    <div style={{ fontFamily: 'monospace', fontSize: '0.75rem', color: '#334155', wordBreak: 'break-word' }}>
                      Rajasthan Police Marathon 2027 Update: Dear {'{Name}'}, <strong>{cleanEn.slice(0, 60) || 'Important event update'}</strong>. For assistance call 112/1090. - RAJ POLICE
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Send CTA Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ fontSize: '0.86rem', color: '#475569' }}>
                🎯 Target: <strong style={{ color: 'var(--police-navy-950)' }}>{recipientsCount.toLocaleString()} Runners</strong>
                <span style={{ margin: '0 8px', color: '#cbd5e1' }}>|</span>
                Channel: <strong style={{ color: '#047857' }}>{channel === 'BOTH' ? 'WhatsApp + SMS' : channel}</strong>
              </div>

              <button
                type="button"
                onClick={handleDispatch}
                disabled={isSending}
                style={{
                  background: 'linear-gradient(135deg, #065f46 0%, #047857 100%)',
                  color: '#ffffff',
                  border: '1px solid #059669',
                  padding: '12px 28px',
                  borderRadius: '50px',
                  fontSize: '0.96rem',
                  fontWeight: 900,
                  cursor: isSending ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 14px rgba(6, 95, 70, 0.35)',
                  transition: 'all 0.2s'
                }}
              >
                <Send size={16} />
                <span>{isSending ? 'Sending Broadcast...' : `Send Broadcast Now (${recipientsCount.toLocaleString()}) ➔`}</span>
              </button>
            </div>
          </div>

        </div>

        {/* RIGHT COLUMN: Realistic Live Mobile Simulator Screen */}
        <div style={{
          position: 'sticky',
          top: '20px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center'
        }}>
          {/* Simulator View Switcher */}
          <div style={{
            background: '#ffffff',
            border: '1px solid var(--border-medium)',
            borderRadius: '50px',
            padding: '4px',
            display: 'inline-flex',
            gap: '4px',
            marginBottom: '14px',
            boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
          }}>
            <button
              type="button"
              onClick={() => setPreviewDeviceMode("whatsapp")}
              style={{
                padding: '6px 16px',
                borderRadius: '50px',
                border: 'none',
                background: previewDeviceMode === 'whatsapp' ? '#25d366' : 'transparent',
                color: previewDeviceMode === 'whatsapp' ? '#ffffff' : '#64748b',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <span>🟢 WhatsApp View</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewDeviceMode("sms")}
              style={{
                padding: '6px 16px',
                borderRadius: '50px',
                border: 'none',
                background: previewDeviceMode === 'sms' ? '#2563eb' : 'transparent',
                color: previewDeviceMode === 'sms' ? '#ffffff' : '#64748b',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <span>📱 SMS View</span>
            </button>
          </div>

          {/* Smartphone Frame Mockup */}
          <div style={{
            width: '100%',
            maxWidth: '350px',
            background: '#1e293b',
            borderRadius: '36px',
            padding: '12px',
            boxShadow: '0 20px 40px rgba(15, 23, 42, 0.35)',
            border: '4px solid #334155'
          }}>
            {/* Phone Screen Outer */}
            <div style={{
              background: previewDeviceMode === 'whatsapp' ? '#efeae2' : '#f8fafc',
              borderRadius: '26px',
              overflow: 'hidden',
              minHeight: '520px',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative'
            }}>
              {/* Top Notch Status Bar */}
              <div style={{
                background: previewDeviceMode === 'whatsapp' ? '#075e54' : '#1e293b',
                color: '#ffffff',
                padding: '6px 16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.7rem',
                fontWeight: 600
              }}>
                <span>09:41</span>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <span>5G</span>
                  <span>📶</span>
                  <span>🔋 100%</span>
                </div>
              </div>

              {/* Chat / SMS App Header */}
              {previewDeviceMode === 'whatsapp' ? (
                <div style={{
                  background: '#075e54',
                  color: '#ffffff',
                  padding: '8px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px'
                }}>
                  <div style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    background: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.1rem'
                  }}>
                    🏛️
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ fontSize: '0.86rem', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Rajasthan Police Marathon
                      </span>
                      <span style={{ color: '#25d366', fontSize: '0.8rem' }}>✓</span>
                    </div>
                    <div style={{ fontSize: '0.68rem', color: '#a7f3d0' }}>
                      Official Verified Business Account
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{
                  background: '#ffffff',
                  borderBottom: '1px solid #e2e8f0',
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px'
                }}>
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    background: '#dbeafe',
                    color: '#1d4ed8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 900,
                    fontSize: '0.8rem'
                  }}>
                    RP
                  </div>
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a' }}>
                      RAJPOL (DoIT&C Govt SMS)
                    </div>
                    <div style={{ fontSize: '0.68rem', color: '#64748b' }}>
                      Official Gov Sender ID
                    </div>
                  </div>
                </div>
              )}

              {/* Chat Message Scroll Area */}
              <div style={{
                flex: 1,
                padding: '16px 12px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}>
                <div style={{ textAlign: 'center', margin: '4px 0' }}>
                  <span style={{
                    background: 'rgba(0,0,0,0.08)',
                    color: '#64748b',
                    fontSize: '0.65rem',
                    padding: '2px 8px',
                    borderRadius: '4px',
                    fontWeight: 700
                  }}>
                    TODAY
                  </span>
                </div>

                {/* Message Bubble Preview */}
                <div style={{
                  alignSelf: 'flex-start',
                  maxWidth: '92%',
                  background: previewDeviceMode === 'whatsapp' ? '#ffffff' : '#ffffff',
                  borderRadius: previewDeviceMode === 'whatsapp' ? '0 12px 12px 12px' : '14px',
                  padding: '10px 12px',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
                  border: previewDeviceMode === 'whatsapp' ? 'none' : '1px solid #e2e8f0',
                  position: 'relative'
                }}>
                  <div style={{
                    fontSize: '0.78rem',
                    color: '#0f172a',
                    lineHeight: 1.48,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word'
                  }}>
                    {previewDeviceMode === 'sms' ? formatDltSmsPreview(sampleRunner.fullName, resolvedPreview) : resolvedPreview}
                  </div>
                  <div style={{
                    fontSize: '0.62rem',
                    color: '#94a3b8',
                    textAlign: 'right',
                    marginTop: '4px',
                    display: 'flex',
                    justifyContent: 'flex-end',
                    alignItems: 'center',
                    gap: '3px'
                  }}>
                    <span>10:30 AM</span>
                    {previewDeviceMode === 'whatsapp' && <span style={{ color: '#38bdf8' }}>✓✓</span>}
                  </div>
                </div>
              </div>

              {/* Phone Footer Bar */}
              <div style={{
                padding: '8px 14px',
                background: '#ffffff',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'center'
              }}>
                <div style={{ width: '100px', height: '4px', background: '#cbd5e1', borderRadius: '4px' }} />
              </div>
            </div>
          </div>

          <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '10px', textAlign: 'center' }}>
            ★ Live real-time preview of message on runner's mobile
          </div>
        </div>
      </div>

      {/* 3. Broadcast Audit History Logs Table */}
      <div style={{
        background: '#ffffff',
        border: '1.5px solid var(--border-medium)',
        borderRadius: '12px',
        padding: '20px 24px',
        boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
        marginTop: '8px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--police-navy-950)' }}>
              Broadcast History & Audit Logs
            </h3>
          </div>
          <span style={{ fontSize: '0.8rem', color: '#059669', fontWeight: 700 }}>
            ✓ {broadcastLogs.length} Records Logged
          </span>
        </div>

        {broadcastLogs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px', color: '#64748b', background: '#f8fafc', borderRadius: '8px' }}>
            <MessageSquare size={32} color="#94a3b8" style={{ margin: '0 auto 8px auto', display: 'block' }} />
            <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>No broadcast logs available yet.</div>
            <div style={{ fontSize: '0.8rem', marginTop: '4px' }}>Sent broadcast records will automatically appear here.</div>
          </div>
        ) : (
          <div className="admin-table-scroll">
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', borderBottom: '2px solid #cbd5e1', textAlign: 'left' }}>
                  <th style={{ padding: '10px 12px', fontWeight: 800, color: 'var(--police-navy-950)' }}>Date & Time</th>
                  <th style={{ padding: '10px 12px', fontWeight: 800, color: 'var(--police-navy-950)' }}>Sender / Actor</th>
                  <th style={{ padding: '10px 12px', fontWeight: 800, color: 'var(--police-navy-950)' }}>Campaign & Details</th>
                  <th style={{ padding: '10px 12px', fontWeight: 800, color: 'var(--police-navy-950)' }}>IP & Status</th>
                </tr>
              </thead>
              <tbody>
                {broadcastLogs.map((log, idx) => (
                  <tr key={log.id || idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap', fontWeight: 600, color: '#475569' }}>
                      {log.created_at ? new Date(log.created_at).toLocaleString() : 'N/A'}
                    </td>
                    <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                      <span style={{ background: '#f1f5f9', padding: '2px 8px', borderRadius: '4px', border: '1px solid #cbd5e1' }}>
                        {log.actor || 'COMMAND_ADMIN'}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px', color: '#0f172a', lineHeight: 1.45 }}>
                      {log.details}
                    </td>
                    <td style={{ padding: '10px 12px', color: '#64748b', fontSize: '0.76rem', whiteSpace: 'nowrap' }}>
                      {log.ip || '127.0.0.1'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
