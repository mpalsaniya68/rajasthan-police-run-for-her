import React from 'react';
import { BarChart3, RefreshCw, Download, Printer } from 'lucide-react';
import { apiGetExportUrl } from '../../services/api';
import { formatLocalizedCategory, formatLocalizedGender } from '../../utils/localization';

export function AnalyticsTab({
  isHindi,
  liveStats,
  statsStatus,
  statsError,
  isLoadingStats,
  loadLiveStatsOnly,
  analyticsDrill,
  setAnalyticsDrill,
  drillRunners,
  drillTotal,
  drillPage,
  isLoadingDrill,
  drillError,
  openAnalyticsDrill,
  resolveDistParam
}) {
  if ((isLoadingStats || statsStatus === 'loading' || statsStatus === 'idle') && !liveStats) {
    const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const handlePrintExecutiveSummary = () => {
    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      window.alert(isHindi ? 'कृपया प्रिंट सारांश देखने के लिए पॉप-अप अनुमति दें।' : 'Please allow pop-ups to open the printable executive summary.');
      return;
    }

    const funnelTotals = liveStats?.eventFunnel?.totals || {
      registered: totalReg,
      kitCollected: kitsDist,
      gateEntered: 0,
      started: 0,
      finished: 0
    };
    const deep = liveStats?.deepSummary || { servingPolice: 0, retiredPolice: 0, nonPolice: 0, previousMarathon: 0 };
    const genderRows = Array.isArray(liveStats?.byGender) ? liveStats.byGender : [];
    const catRows = Array.isArray(liveStats?.eventFunnel?.categories) && liveStats.eventFunnel.categories.length > 0
      ? liveStats.eventFunnel.categories
      : (Array.isArray(liveStats?.byCategory) ? liveStats.byCategory.map((c) => ({
          categoryId: c.category_id,
          categoryName: c.category_name,
          registered: Number(c.count) || 0,
          kitCollected: 0,
          gateEntered: 0,
          started: 0,
          finished: 0
        })) : []);
    const distRows = (Array.isArray(liveStats?.byDistrict) ? liveStats.byDistrict : [])
      .slice()
      .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
      .slice(0, 10);

    const catTableRows = catRows.map((c) => `
      <tr>
        <td>${escapeHtml(c.categoryName || c.categoryId)}</td>
        <td style="text-align:right;font-weight:700">${Number(c.registered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.kitCollected || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.gateEntered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.started || 0).toLocaleString()}</td>
        <td style="text-align:right;font-weight:700">${Number(c.finished || 0).toLocaleString()}</td>
      </tr>
    `).join('');

    const genderSummary = genderRows.map((g) => `${escapeHtml(g.gender || 'N/A')}: ${Number(g.count || 0).toLocaleString()}`).join(' | ') || '—';
    const distSummary = distRows.map((d) => `<li><strong>${escapeHtml(d.district_name || 'N/A')}</strong>: ${Number(d.count || 0).toLocaleString()}</li>`).join('') || '<li>—</li>';
    const gatePct = totalReg > 0 ? Math.round((Number(funnelTotals.gateEntered || 0) / totalReg) * 100) : 0;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Rajasthan Police Run 2027 - Executive Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; color: #0f172a; }
    .sub { color: #475569; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi .lbl { font-size: 11px; color: #475569; font-weight: 700; text-transform: uppercase; }
    .kpi .val { font-size: 20px; font-weight: 900; color: #1e3a8a; margin-top: 4px; }
    h2 { font-size: 14px; margin: 18px 0 8px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 800; }
    ul { margin: 6px 0; padding-left: 18px; columns: 2; font-size: 12px; }
    .meta { font-size: 12px; color: #334155; line-height: 1.6; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <h1>Rajasthan Police Run 2027 — Executive Briefing</h1>
  <div class="sub">Generated: ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</div>

  <div class="grid">
    <div class="kpi"><div class="lbl">Total Registered</div><div class="val">${Number(totalReg).toLocaleString()}</div></div>
    <div class="kpi"><div class="lbl">Kit Distributed</div><div class="val">${Number(kitsDist).toLocaleString()} (${kitPct}%)</div></div>
    <div class="kpi"><div class="lbl">Gate Turnout</div><div class="val">${Number(funnelTotals.gateEntered || 0).toLocaleString()} (${gatePct}%)</div></div>
    <div class="kpi"><div class="lbl">Finished</div><div class="val">${Number(funnelTotals.finished || 0).toLocaleString()}</div></div>
  </div>

  <h2>1. Force vs Citizen &amp; Gender Split</h2>
  <div class="meta">
    <strong>Serving Police:</strong> ${Number(deep.servingPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>Retired Police:</strong> ${Number(deep.retiredPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>General Citizen:</strong> ${Number(deep.nonPolice || 0).toLocaleString()}<br/>
    <strong>Gender Split:</strong> ${genderSummary}
  </div>

  <h2>2. Category-Wise Funnel</h2>
  <table>
    <thead>
      <tr>
        <th>Category</th>
        <th style="text-align:right">Registered</th>
        <th style="text-align:right">Kit Collected</th>
        <th style="text-align:right">Gate Entered</th>
        <th style="text-align:right">Started</th>
        <th style="text-align:right">Finished</th>
      </tr>
    </thead>
    <tbody>${catTableRows}</tbody>
  </table>

  <h2>3. Top 10 Districts</h2>
  <ul>${distSummary}</ul>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      try { printWin.print(); } catch { /* ignore */ }
    }, 250);
  };

  return (
      <div className="gov-card" style={{ padding: '40px 20px', textAlign: 'center', color: '#475569', fontWeight: 700 }}>
        <RefreshCw size={22} className="animate-spin" style={{ margin: '0 auto 10px auto', display: 'block', color: '#7c3aed' }} />
        <span>{isHindi ? 'लाइव डेटा विश्लेषण लोड हो रहा है...' : 'Loading live registration analytics...'}</span>
      </div>
    );
  }

  if (statsStatus === 'error' && !liveStats) {
    const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const handlePrintExecutiveSummary = () => {
    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      window.alert(isHindi ? 'कृपया प्रिंट सारांश देखने के लिए पॉप-अप अनुमति दें।' : 'Please allow pop-ups to open the printable executive summary.');
      return;
    }

    const funnelTotals = liveStats?.eventFunnel?.totals || {
      registered: totalReg,
      kitCollected: kitsDist,
      gateEntered: 0,
      started: 0,
      finished: 0
    };
    const deep = liveStats?.deepSummary || { servingPolice: 0, retiredPolice: 0, nonPolice: 0, previousMarathon: 0 };
    const genderRows = Array.isArray(liveStats?.byGender) ? liveStats.byGender : [];
    const catRows = Array.isArray(liveStats?.eventFunnel?.categories) && liveStats.eventFunnel.categories.length > 0
      ? liveStats.eventFunnel.categories
      : (Array.isArray(liveStats?.byCategory) ? liveStats.byCategory.map((c) => ({
          categoryId: c.category_id,
          categoryName: c.category_name,
          registered: Number(c.count) || 0,
          kitCollected: 0,
          gateEntered: 0,
          started: 0,
          finished: 0
        })) : []);
    const distRows = (Array.isArray(liveStats?.byDistrict) ? liveStats.byDistrict : [])
      .slice()
      .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
      .slice(0, 10);

    const catTableRows = catRows.map((c) => `
      <tr>
        <td>${escapeHtml(c.categoryName || c.categoryId)}</td>
        <td style="text-align:right;font-weight:700">${Number(c.registered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.kitCollected || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.gateEntered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.started || 0).toLocaleString()}</td>
        <td style="text-align:right;font-weight:700">${Number(c.finished || 0).toLocaleString()}</td>
      </tr>
    `).join('');

    const genderSummary = genderRows.map((g) => `${escapeHtml(g.gender || 'N/A')}: ${Number(g.count || 0).toLocaleString()}`).join(' | ') || '—';
    const distSummary = distRows.map((d) => `<li><strong>${escapeHtml(d.district_name || 'N/A')}</strong>: ${Number(d.count || 0).toLocaleString()}</li>`).join('') || '<li>—</li>';
    const gatePct = totalReg > 0 ? Math.round((Number(funnelTotals.gateEntered || 0) / totalReg) * 100) : 0;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Rajasthan Police Run 2027 - Executive Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; color: #0f172a; }
    .sub { color: #475569; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi .lbl { font-size: 11px; color: #475569; font-weight: 700; text-transform: uppercase; }
    .kpi .val { font-size: 20px; font-weight: 900; color: #1e3a8a; margin-top: 4px; }
    h2 { font-size: 14px; margin: 18px 0 8px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 800; }
    ul { margin: 6px 0; padding-left: 18px; columns: 2; font-size: 12px; }
    .meta { font-size: 12px; color: #334155; line-height: 1.6; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <h1>Rajasthan Police Run 2027 — Executive Briefing</h1>
  <div class="sub">Generated: ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</div>

  <div class="grid">
    <div class="kpi"><div class="lbl">Total Registered</div><div class="val">${Number(totalReg).toLocaleString()}</div></div>
    <div class="kpi"><div class="lbl">Kit Distributed</div><div class="val">${Number(kitsDist).toLocaleString()} (${kitPct}%)</div></div>
    <div class="kpi"><div class="lbl">Gate Turnout</div><div class="val">${Number(funnelTotals.gateEntered || 0).toLocaleString()} (${gatePct}%)</div></div>
    <div class="kpi"><div class="lbl">Finished</div><div class="val">${Number(funnelTotals.finished || 0).toLocaleString()}</div></div>
  </div>

  <h2>1. Force vs Citizen &amp; Gender Split</h2>
  <div class="meta">
    <strong>Serving Police:</strong> ${Number(deep.servingPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>Retired Police:</strong> ${Number(deep.retiredPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>General Citizen:</strong> ${Number(deep.nonPolice || 0).toLocaleString()}<br/>
    <strong>Gender Split:</strong> ${genderSummary}
  </div>

  <h2>2. Category-Wise Funnel</h2>
  <table>
    <thead>
      <tr>
        <th>Category</th>
        <th style="text-align:right">Registered</th>
        <th style="text-align:right">Kit Collected</th>
        <th style="text-align:right">Gate Entered</th>
        <th style="text-align:right">Started</th>
        <th style="text-align:right">Finished</th>
      </tr>
    </thead>
    <tbody>${catTableRows}</tbody>
  </table>

  <h2>3. Top 10 Districts</h2>
  <ul>${distSummary}</ul>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      try { printWin.print(); } catch { /* ignore */ }
    }, 250);
  };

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
      const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const handlePrintExecutiveSummary = () => {
    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      window.alert(isHindi ? 'कृपया प्रिंट सारांश देखने के लिए पॉप-अप अनुमति दें।' : 'Please allow pop-ups to open the printable executive summary.');
      return;
    }

    const funnelTotals = liveStats?.eventFunnel?.totals || {
      registered: totalReg,
      kitCollected: kitsDist,
      gateEntered: 0,
      started: 0,
      finished: 0
    };
    const deep = liveStats?.deepSummary || { servingPolice: 0, retiredPolice: 0, nonPolice: 0, previousMarathon: 0 };
    const genderRows = Array.isArray(liveStats?.byGender) ? liveStats.byGender : [];
    const catRows = Array.isArray(liveStats?.eventFunnel?.categories) && liveStats.eventFunnel.categories.length > 0
      ? liveStats.eventFunnel.categories
      : (Array.isArray(liveStats?.byCategory) ? liveStats.byCategory.map((c) => ({
          categoryId: c.category_id,
          categoryName: c.category_name,
          registered: Number(c.count) || 0,
          kitCollected: 0,
          gateEntered: 0,
          started: 0,
          finished: 0
        })) : []);
    const distRows = (Array.isArray(liveStats?.byDistrict) ? liveStats.byDistrict : [])
      .slice()
      .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
      .slice(0, 10);

    const catTableRows = catRows.map((c) => `
      <tr>
        <td>${escapeHtml(c.categoryName || c.categoryId)}</td>
        <td style="text-align:right;font-weight:700">${Number(c.registered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.kitCollected || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.gateEntered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.started || 0).toLocaleString()}</td>
        <td style="text-align:right;font-weight:700">${Number(c.finished || 0).toLocaleString()}</td>
      </tr>
    `).join('');

    const genderSummary = genderRows.map((g) => `${escapeHtml(g.gender || 'N/A')}: ${Number(g.count || 0).toLocaleString()}`).join(' | ') || '—';
    const distSummary = distRows.map((d) => `<li><strong>${escapeHtml(d.district_name || 'N/A')}</strong>: ${Number(d.count || 0).toLocaleString()}</li>`).join('') || '<li>—</li>';
    const gatePct = totalReg > 0 ? Math.round((Number(funnelTotals.gateEntered || 0) / totalReg) * 100) : 0;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Rajasthan Police Run 2027 - Executive Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; color: #0f172a; }
    .sub { color: #475569; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi .lbl { font-size: 11px; color: #475569; font-weight: 700; text-transform: uppercase; }
    .kpi .val { font-size: 20px; font-weight: 900; color: #1e3a8a; margin-top: 4px; }
    h2 { font-size: 14px; margin: 18px 0 8px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 800; }
    ul { margin: 6px 0; padding-left: 18px; columns: 2; font-size: 12px; }
    .meta { font-size: 12px; color: #334155; line-height: 1.6; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <h1>Rajasthan Police Run 2027 — Executive Briefing</h1>
  <div class="sub">Generated: ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</div>

  <div class="grid">
    <div class="kpi"><div class="lbl">Total Registered</div><div class="val">${Number(totalReg).toLocaleString()}</div></div>
    <div class="kpi"><div class="lbl">Kit Distributed</div><div class="val">${Number(kitsDist).toLocaleString()} (${kitPct}%)</div></div>
    <div class="kpi"><div class="lbl">Gate Turnout</div><div class="val">${Number(funnelTotals.gateEntered || 0).toLocaleString()} (${gatePct}%)</div></div>
    <div class="kpi"><div class="lbl">Finished</div><div class="val">${Number(funnelTotals.finished || 0).toLocaleString()}</div></div>
  </div>

  <h2>1. Force vs Citizen &amp; Gender Split</h2>
  <div class="meta">
    <strong>Serving Police:</strong> ${Number(deep.servingPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>Retired Police:</strong> ${Number(deep.retiredPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>General Citizen:</strong> ${Number(deep.nonPolice || 0).toLocaleString()}<br/>
    <strong>Gender Split:</strong> ${genderSummary}
  </div>

  <h2>2. Category-Wise Funnel</h2>
  <table>
    <thead>
      <tr>
        <th>Category</th>
        <th style="text-align:right">Registered</th>
        <th style="text-align:right">Kit Collected</th>
        <th style="text-align:right">Gate Entered</th>
        <th style="text-align:right">Started</th>
        <th style="text-align:right">Finished</th>
      </tr>
    </thead>
    <tbody>${catTableRows}</tbody>
  </table>

  <h2>3. Top 10 Districts</h2>
  <ul>${distSummary}</ul>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      try { printWin.print(); } catch { /* ignore */ }
    }, 250);
  };

  return (
        <div style={{ padding: '20px 0', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
          {isHindi ? 'कोई डेटा उपलब्ध नहीं है।' : 'No data available yet.'}
        </div>
      );
    }
    const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const handlePrintExecutiveSummary = () => {
    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      window.alert(isHindi ? 'कृपया प्रिंट सारांश देखने के लिए पॉप-अप अनुमति दें।' : 'Please allow pop-ups to open the printable executive summary.');
      return;
    }

    const funnelTotals = liveStats?.eventFunnel?.totals || {
      registered: totalReg,
      kitCollected: kitsDist,
      gateEntered: 0,
      started: 0,
      finished: 0
    };
    const deep = liveStats?.deepSummary || { servingPolice: 0, retiredPolice: 0, nonPolice: 0, previousMarathon: 0 };
    const genderRows = Array.isArray(liveStats?.byGender) ? liveStats.byGender : [];
    const catRows = Array.isArray(liveStats?.eventFunnel?.categories) && liveStats.eventFunnel.categories.length > 0
      ? liveStats.eventFunnel.categories
      : (Array.isArray(liveStats?.byCategory) ? liveStats.byCategory.map((c) => ({
          categoryId: c.category_id,
          categoryName: c.category_name,
          registered: Number(c.count) || 0,
          kitCollected: 0,
          gateEntered: 0,
          started: 0,
          finished: 0
        })) : []);
    const distRows = (Array.isArray(liveStats?.byDistrict) ? liveStats.byDistrict : [])
      .slice()
      .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
      .slice(0, 10);

    const catTableRows = catRows.map((c) => `
      <tr>
        <td>${escapeHtml(c.categoryName || c.categoryId)}</td>
        <td style="text-align:right;font-weight:700">${Number(c.registered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.kitCollected || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.gateEntered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.started || 0).toLocaleString()}</td>
        <td style="text-align:right;font-weight:700">${Number(c.finished || 0).toLocaleString()}</td>
      </tr>
    `).join('');

    const genderSummary = genderRows.map((g) => `${escapeHtml(g.gender || 'N/A')}: ${Number(g.count || 0).toLocaleString()}`).join(' | ') || '—';
    const distSummary = distRows.map((d) => `<li><strong>${escapeHtml(d.district_name || 'N/A')}</strong>: ${Number(d.count || 0).toLocaleString()}</li>`).join('') || '<li>—</li>';
    const gatePct = totalReg > 0 ? Math.round((Number(funnelTotals.gateEntered || 0) / totalReg) * 100) : 0;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Rajasthan Police Run 2027 - Executive Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; color: #0f172a; }
    .sub { color: #475569; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi .lbl { font-size: 11px; color: #475569; font-weight: 700; text-transform: uppercase; }
    .kpi .val { font-size: 20px; font-weight: 900; color: #1e3a8a; margin-top: 4px; }
    h2 { font-size: 14px; margin: 18px 0 8px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 800; }
    ul { margin: 6px 0; padding-left: 18px; columns: 2; font-size: 12px; }
    .meta { font-size: 12px; color: #334155; line-height: 1.6; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <h1>Rajasthan Police Run 2027 — Executive Briefing</h1>
  <div class="sub">Generated: ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</div>

  <div class="grid">
    <div class="kpi"><div class="lbl">Total Registered</div><div class="val">${Number(totalReg).toLocaleString()}</div></div>
    <div class="kpi"><div class="lbl">Kit Distributed</div><div class="val">${Number(kitsDist).toLocaleString()} (${kitPct}%)</div></div>
    <div class="kpi"><div class="lbl">Gate Turnout</div><div class="val">${Number(funnelTotals.gateEntered || 0).toLocaleString()} (${gatePct}%)</div></div>
    <div class="kpi"><div class="lbl">Finished</div><div class="val">${Number(funnelTotals.finished || 0).toLocaleString()}</div></div>
  </div>

  <h2>1. Force vs Citizen &amp; Gender Split</h2>
  <div class="meta">
    <strong>Serving Police:</strong> ${Number(deep.servingPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>Retired Police:</strong> ${Number(deep.retiredPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>General Citizen:</strong> ${Number(deep.nonPolice || 0).toLocaleString()}<br/>
    <strong>Gender Split:</strong> ${genderSummary}
  </div>

  <h2>2. Category-Wise Funnel</h2>
  <table>
    <thead>
      <tr>
        <th>Category</th>
        <th style="text-align:right">Registered</th>
        <th style="text-align:right">Kit Collected</th>
        <th style="text-align:right">Gate Entered</th>
        <th style="text-align:right">Started</th>
        <th style="text-align:right">Finished</th>
      </tr>
    </thead>
    <tbody>${catTableRows}</tbody>
  </table>

  <h2>3. Top 10 Districts</h2>
  <ul>${distSummary}</ul>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      try { printWin.print(); } catch { /* ignore */ }
    }, 250);
  };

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

  const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const handlePrintExecutiveSummary = () => {
    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      window.alert(isHindi ? 'कृपया प्रिंट सारांश देखने के लिए पॉप-अप अनुमति दें।' : 'Please allow pop-ups to open the printable executive summary.');
      return;
    }

    const funnelTotals = liveStats?.eventFunnel?.totals || {
      registered: totalReg,
      kitCollected: kitsDist,
      gateEntered: 0,
      started: 0,
      finished: 0
    };
    const deep = liveStats?.deepSummary || { servingPolice: 0, retiredPolice: 0, nonPolice: 0, previousMarathon: 0 };
    const genderRows = Array.isArray(liveStats?.byGender) ? liveStats.byGender : [];
    const catRows = Array.isArray(liveStats?.eventFunnel?.categories) && liveStats.eventFunnel.categories.length > 0
      ? liveStats.eventFunnel.categories
      : (Array.isArray(liveStats?.byCategory) ? liveStats.byCategory.map((c) => ({
          categoryId: c.category_id,
          categoryName: c.category_name,
          registered: Number(c.count) || 0,
          kitCollected: 0,
          gateEntered: 0,
          started: 0,
          finished: 0
        })) : []);
    const distRows = (Array.isArray(liveStats?.byDistrict) ? liveStats.byDistrict : [])
      .slice()
      .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
      .slice(0, 10);

    const catTableRows = catRows.map((c) => `
      <tr>
        <td>${escapeHtml(c.categoryName || c.categoryId)}</td>
        <td style="text-align:right;font-weight:700">${Number(c.registered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.kitCollected || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.gateEntered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.started || 0).toLocaleString()}</td>
        <td style="text-align:right;font-weight:700">${Number(c.finished || 0).toLocaleString()}</td>
      </tr>
    `).join('');

    const genderSummary = genderRows.map((g) => `${escapeHtml(g.gender || 'N/A')}: ${Number(g.count || 0).toLocaleString()}`).join(' | ') || '—';
    const distSummary = distRows.map((d) => `<li><strong>${escapeHtml(d.district_name || 'N/A')}</strong>: ${Number(d.count || 0).toLocaleString()}</li>`).join('') || '<li>—</li>';
    const gatePct = totalReg > 0 ? Math.round((Number(funnelTotals.gateEntered || 0) / totalReg) * 100) : 0;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Rajasthan Police Run 2027 - Executive Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; color: #0f172a; }
    .sub { color: #475569; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi .lbl { font-size: 11px; color: #475569; font-weight: 700; text-transform: uppercase; }
    .kpi .val { font-size: 20px; font-weight: 900; color: #1e3a8a; margin-top: 4px; }
    h2 { font-size: 14px; margin: 18px 0 8px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 800; }
    ul { margin: 6px 0; padding-left: 18px; columns: 2; font-size: 12px; }
    .meta { font-size: 12px; color: #334155; line-height: 1.6; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <h1>Rajasthan Police Run 2027 — Executive Briefing</h1>
  <div class="sub">Generated: ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</div>

  <div class="grid">
    <div class="kpi"><div class="lbl">Total Registered</div><div class="val">${Number(totalReg).toLocaleString()}</div></div>
    <div class="kpi"><div class="lbl">Kit Distributed</div><div class="val">${Number(kitsDist).toLocaleString()} (${kitPct}%)</div></div>
    <div class="kpi"><div class="lbl">Gate Turnout</div><div class="val">${Number(funnelTotals.gateEntered || 0).toLocaleString()} (${gatePct}%)</div></div>
    <div class="kpi"><div class="lbl">Finished</div><div class="val">${Number(funnelTotals.finished || 0).toLocaleString()}</div></div>
  </div>

  <h2>1. Force vs Citizen &amp; Gender Split</h2>
  <div class="meta">
    <strong>Serving Police:</strong> ${Number(deep.servingPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>Retired Police:</strong> ${Number(deep.retiredPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>General Citizen:</strong> ${Number(deep.nonPolice || 0).toLocaleString()}<br/>
    <strong>Gender Split:</strong> ${genderSummary}
  </div>

  <h2>2. Category-Wise Funnel</h2>
  <table>
    <thead>
      <tr>
        <th>Category</th>
        <th style="text-align:right">Registered</th>
        <th style="text-align:right">Kit Collected</th>
        <th style="text-align:right">Gate Entered</th>
        <th style="text-align:right">Started</th>
        <th style="text-align:right">Finished</th>
      </tr>
    </thead>
    <tbody>${catTableRows}</tbody>
  </table>

  <h2>3. Top 10 Districts</h2>
  <ul>${distSummary}</ul>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      try { printWin.print(); } catch { /* ignore */ }
    }, 250);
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
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handlePrintExecutiveSummary}
            className="btn-secondary"
            style={{ padding: '8px 14px', fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Printer size={14} />
            <span>{isHindi ? 'प्रिंट सारांश (Print Summary)' : 'Print Executive Summary'}</span>
          </button>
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

      {/* Deep Segment Cards: Serving Police vs Non-Police & Previous Marathon Experience */}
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

      {/* Deep Drill-Down Runner List */}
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
                      const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const handlePrintExecutiveSummary = () => {
    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      window.alert(isHindi ? 'कृपया प्रिंट सारांश देखने के लिए पॉप-अप अनुमति दें।' : 'Please allow pop-ups to open the printable executive summary.');
      return;
    }

    const funnelTotals = liveStats?.eventFunnel?.totals || {
      registered: totalReg,
      kitCollected: kitsDist,
      gateEntered: 0,
      started: 0,
      finished: 0
    };
    const deep = liveStats?.deepSummary || { servingPolice: 0, retiredPolice: 0, nonPolice: 0, previousMarathon: 0 };
    const genderRows = Array.isArray(liveStats?.byGender) ? liveStats.byGender : [];
    const catRows = Array.isArray(liveStats?.eventFunnel?.categories) && liveStats.eventFunnel.categories.length > 0
      ? liveStats.eventFunnel.categories
      : (Array.isArray(liveStats?.byCategory) ? liveStats.byCategory.map((c) => ({
          categoryId: c.category_id,
          categoryName: c.category_name,
          registered: Number(c.count) || 0,
          kitCollected: 0,
          gateEntered: 0,
          started: 0,
          finished: 0
        })) : []);
    const distRows = (Array.isArray(liveStats?.byDistrict) ? liveStats.byDistrict : [])
      .slice()
      .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
      .slice(0, 10);

    const catTableRows = catRows.map((c) => `
      <tr>
        <td>${escapeHtml(c.categoryName || c.categoryId)}</td>
        <td style="text-align:right;font-weight:700">${Number(c.registered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.kitCollected || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.gateEntered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.started || 0).toLocaleString()}</td>
        <td style="text-align:right;font-weight:700">${Number(c.finished || 0).toLocaleString()}</td>
      </tr>
    `).join('');

    const genderSummary = genderRows.map((g) => `${escapeHtml(g.gender || 'N/A')}: ${Number(g.count || 0).toLocaleString()}`).join(' | ') || '—';
    const distSummary = distRows.map((d) => `<li><strong>${escapeHtml(d.district_name || 'N/A')}</strong>: ${Number(d.count || 0).toLocaleString()}</li>`).join('') || '<li>—</li>';
    const gatePct = totalReg > 0 ? Math.round((Number(funnelTotals.gateEntered || 0) / totalReg) * 100) : 0;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Rajasthan Police Run 2027 - Executive Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; color: #0f172a; }
    .sub { color: #475569; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi .lbl { font-size: 11px; color: #475569; font-weight: 700; text-transform: uppercase; }
    .kpi .val { font-size: 20px; font-weight: 900; color: #1e3a8a; margin-top: 4px; }
    h2 { font-size: 14px; margin: 18px 0 8px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 800; }
    ul { margin: 6px 0; padding-left: 18px; columns: 2; font-size: 12px; }
    .meta { font-size: 12px; color: #334155; line-height: 1.6; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <h1>Rajasthan Police Run 2027 — Executive Briefing</h1>
  <div class="sub">Generated: ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</div>

  <div class="grid">
    <div class="kpi"><div class="lbl">Total Registered</div><div class="val">${Number(totalReg).toLocaleString()}</div></div>
    <div class="kpi"><div class="lbl">Kit Distributed</div><div class="val">${Number(kitsDist).toLocaleString()} (${kitPct}%)</div></div>
    <div class="kpi"><div class="lbl">Gate Turnout</div><div class="val">${Number(funnelTotals.gateEntered || 0).toLocaleString()} (${gatePct}%)</div></div>
    <div class="kpi"><div class="lbl">Finished</div><div class="val">${Number(funnelTotals.finished || 0).toLocaleString()}</div></div>
  </div>

  <h2>1. Force vs Citizen &amp; Gender Split</h2>
  <div class="meta">
    <strong>Serving Police:</strong> ${Number(deep.servingPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>Retired Police:</strong> ${Number(deep.retiredPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>General Citizen:</strong> ${Number(deep.nonPolice || 0).toLocaleString()}<br/>
    <strong>Gender Split:</strong> ${genderSummary}
  </div>

  <h2>2. Category-Wise Funnel</h2>
  <table>
    <thead>
      <tr>
        <th>Category</th>
        <th style="text-align:right">Registered</th>
        <th style="text-align:right">Kit Collected</th>
        <th style="text-align:right">Gate Entered</th>
        <th style="text-align:right">Started</th>
        <th style="text-align:right">Finished</th>
      </tr>
    </thead>
    <tbody>${catTableRows}</tbody>
  </table>

  <h2>3. Top 10 Districts</h2>
  <ul>${distSummary}</ul>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      try { printWin.print(); } catch { /* ignore */ }
    }, 250);
  };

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
              const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const handlePrintExecutiveSummary = () => {
    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      window.alert(isHindi ? 'कृपया प्रिंट सारांश देखने के लिए पॉप-अप अनुमति दें।' : 'Please allow pop-ups to open the printable executive summary.');
      return;
    }

    const funnelTotals = liveStats?.eventFunnel?.totals || {
      registered: totalReg,
      kitCollected: kitsDist,
      gateEntered: 0,
      started: 0,
      finished: 0
    };
    const deep = liveStats?.deepSummary || { servingPolice: 0, retiredPolice: 0, nonPolice: 0, previousMarathon: 0 };
    const genderRows = Array.isArray(liveStats?.byGender) ? liveStats.byGender : [];
    const catRows = Array.isArray(liveStats?.eventFunnel?.categories) && liveStats.eventFunnel.categories.length > 0
      ? liveStats.eventFunnel.categories
      : (Array.isArray(liveStats?.byCategory) ? liveStats.byCategory.map((c) => ({
          categoryId: c.category_id,
          categoryName: c.category_name,
          registered: Number(c.count) || 0,
          kitCollected: 0,
          gateEntered: 0,
          started: 0,
          finished: 0
        })) : []);
    const distRows = (Array.isArray(liveStats?.byDistrict) ? liveStats.byDistrict : [])
      .slice()
      .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
      .slice(0, 10);

    const catTableRows = catRows.map((c) => `
      <tr>
        <td>${escapeHtml(c.categoryName || c.categoryId)}</td>
        <td style="text-align:right;font-weight:700">${Number(c.registered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.kitCollected || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.gateEntered || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(c.started || 0).toLocaleString()}</td>
        <td style="text-align:right;font-weight:700">${Number(c.finished || 0).toLocaleString()}</td>
      </tr>
    `).join('');

    const genderSummary = genderRows.map((g) => `${escapeHtml(g.gender || 'N/A')}: ${Number(g.count || 0).toLocaleString()}`).join(' | ') || '—';
    const distSummary = distRows.map((d) => `<li><strong>${escapeHtml(d.district_name || 'N/A')}</strong>: ${Number(d.count || 0).toLocaleString()}</li>`).join('') || '<li>—</li>';
    const gatePct = totalReg > 0 ? Math.round((Number(funnelTotals.gateEntered || 0) / totalReg) * 100) : 0;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Rajasthan Police Run 2027 - Executive Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; color: #0f172a; }
    .sub { color: #475569; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi .lbl { font-size: 11px; color: #475569; font-weight: 700; text-transform: uppercase; }
    .kpi .val { font-size: 20px; font-weight: 900; color: #1e3a8a; margin-top: 4px; }
    h2 { font-size: 14px; margin: 18px 0 8px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 800; }
    ul { margin: 6px 0; padding-left: 18px; columns: 2; font-size: 12px; }
    .meta { font-size: 12px; color: #334155; line-height: 1.6; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <h1>Rajasthan Police Run 2027 — Executive Briefing</h1>
  <div class="sub">Generated: ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</div>

  <div class="grid">
    <div class="kpi"><div class="lbl">Total Registered</div><div class="val">${Number(totalReg).toLocaleString()}</div></div>
    <div class="kpi"><div class="lbl">Kit Distributed</div><div class="val">${Number(kitsDist).toLocaleString()} (${kitPct}%)</div></div>
    <div class="kpi"><div class="lbl">Gate Turnout</div><div class="val">${Number(funnelTotals.gateEntered || 0).toLocaleString()} (${gatePct}%)</div></div>
    <div class="kpi"><div class="lbl">Finished</div><div class="val">${Number(funnelTotals.finished || 0).toLocaleString()}</div></div>
  </div>

  <h2>1. Force vs Citizen &amp; Gender Split</h2>
  <div class="meta">
    <strong>Serving Police:</strong> ${Number(deep.servingPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>Retired Police:</strong> ${Number(deep.retiredPolice || 0).toLocaleString()} &nbsp;|&nbsp;
    <strong>General Citizen:</strong> ${Number(deep.nonPolice || 0).toLocaleString()}<br/>
    <strong>Gender Split:</strong> ${genderSummary}
  </div>

  <h2>2. Category-Wise Funnel</h2>
  <table>
    <thead>
      <tr>
        <th>Category</th>
        <th style="text-align:right">Registered</th>
        <th style="text-align:right">Kit Collected</th>
        <th style="text-align:right">Gate Entered</th>
        <th style="text-align:right">Started</th>
        <th style="text-align:right">Finished</th>
      </tr>
    </thead>
    <tbody>${catTableRows}</tbody>
  </table>

  <h2>3. Top 10 Districts</h2>
  <ul>${distSummary}</ul>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      try { printWin.print(); } catch { /* ignore */ }
    }, 250);
  };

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

      {/* 11. Event Conversion Funnel */}
      {(() => {
        const funnel = liveStats?.eventFunnel || { categories: [], totals: { registered: totalReg, kitCollected: kitsDist, gateEntered: 0, started: 0, finished: 0 } };
        const t = funnel.totals || {};
        const regBase = Math.max(1, Number(t.registered) || 0);
        const stages = [
          { label: isHindi ? 'पंजीकृत' : 'Registered', count: Number(t.registered) || 0, color: '#1d4ed8', bg: '#eff6ff' },
          { label: isHindi ? 'किट वितरित' : 'Kit Collected', count: Number(t.kitCollected) || 0, color: '#0f766e', bg: '#f0fdfa' },
          { label: isHindi ? 'गेट प्रवेश' : 'Gate Entered', count: Number(t.gateEntered) || 0, color: '#7c3aed', bg: '#f5f3ff' },
          { label: isHindi ? 'रेस शुरू' : 'Started', count: Number(t.started) || 0, color: '#d97706', bg: '#fffbeb' },
          { label: isHindi ? 'फिनिश' : 'Finished', count: Number(t.finished) || 0, color: '#059669', bg: '#ecfdf5' }
        ];
        return (
          <div className="gov-card" style={{ padding: '18px 20px' }}>
            <h3 style={{ margin: '0 0 14px 0', fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
              {isHindi ? 'इवेंट कन्वर्ज़न फ़नल (Event Conversion Funnel)' : 'Event Conversion Funnel'}
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '16px' }}>
              {stages.map((st) => {
                const pct = Math.round((st.count / regBase) * 100);
                return (
                  <div key={st.label} style={{ background: st.bg, border: `1px solid ${st.color}30`, borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569' }}>{st.label}</div>
                    <div style={{ fontSize: '1.25rem', fontWeight: 900, color: st.color, marginTop: '2px' }}>
                      {st.count.toLocaleString()} <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>({pct}%)</span>
                    </div>
                    <div style={{ height: '5px', background: '#e2e8f0', borderRadius: '999px', marginTop: '6px', overflow: 'hidden' }}>
                      <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: st.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
            {(funnel.categories || []).length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                      <th style={{ padding: '7px 10px', textAlign: 'left' }}>{isHindi ? 'श्रेणी' : 'Category'}</th>
                      <th style={{ padding: '7px 10px', textAlign: 'right' }}>{isHindi ? 'पंजीकृत' : 'Registered'}</th>
                      <th style={{ padding: '7px 10px', textAlign: 'right' }}>{isHindi ? 'किट' : 'Kit'}</th>
                      <th style={{ padding: '7px 10px', textAlign: 'right' }}>{isHindi ? 'गेट' : 'Gate'}</th>
                      <th style={{ padding: '7px 10px', textAlign: 'right' }}>{isHindi ? 'शुरू' : 'Started'}</th>
                      <th style={{ padding: '7px 10px', textAlign: 'right' }}>{isHindi ? 'फिनिश' : 'Finished'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {funnel.categories.map((cat) => (
                      <tr key={cat.categoryId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0f172a' }}>{formatLocalizedCategory(cat.categoryName || cat.categoryId, isHindi)}</td>
                        <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700 }}>{Number(cat.registered || 0).toLocaleString()}</td>
                        <td style={{ padding: '7px 10px', textAlign: 'right' }}>{Number(cat.kitCollected || 0).toLocaleString()}</td>
                        <td style={{ padding: '7px 10px', textAlign: 'right' }}>{Number(cat.gateEntered || 0).toLocaleString()}</td>
                        <td style={{ padding: '7px 10px', textAlign: 'right' }}>{Number(cat.started || 0).toLocaleString()}</td>
                        <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#059669' }}>{Number(cat.finished || 0).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* 12. Race-Day Checkpoint Flow & SMS Outbox Health */}
      {(() => {
        const cp = liveStats?.checkpointFlow || { start: 0, cp5k: 0, cp10k: 0, finish: 0, onTrack: 0 };
        const sms = liveStats?.smsOutboxHealth || { pending: 0, exhausted: 0, sentToday: 0, memoryQueued: 0 };
        return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
            <div className="gov-card" style={{ padding: '18px 20px' }}>
              <h3 style={{ margin: '0 0 12px 0', fontSize: '0.96rem', fontWeight: 800, color: '#0f172a' }}>
                {isHindi ? 'रेस-डे चेकपॉइंट फ्लो (Checkpoint Flow)' : 'Race-Day Checkpoint Flow'}
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px' }}>
                {[
                  { label: isHindi ? 'स्टार्ट' : 'Start', value: cp.start, color: '#1d4ed8' },
                  { label: '5 KM', value: cp.cp5k, color: '#7c3aed' },
                  { label: '10 KM', value: cp.cp10k, color: '#0f766e' },
                  { label: isHindi ? 'फिनिश' : 'Finish', value: cp.finish, color: '#059669' },
                  { label: isHindi ? 'ट्रैक पर' : 'On Track', value: cp.onTrack, color: '#d97706' }
                ].map((item) => (
                  <div key={item.label} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 8px', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#475569' }}>{item.label}</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 900, color: item.color, marginTop: '4px' }}>{Number(item.value || 0).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="gov-card" style={{ padding: '18px 20px' }}>
              <h3 style={{ margin: '0 0 12px 0', fontSize: '0.96rem', fontWeight: 800, color: '#0f172a' }}>
                {isHindi ? 'SMS आउटबॉक्स स्थिति (SMS Outbox Health)' : 'SMS Outbox Health'}
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                {[
                  { label: isHindi ? 'लंबित' : 'Pending', value: sms.pending, color: '#d97706' },
                  { label: isHindi ? 'आज भेजे' : 'Sent Today', value: sms.sentToday, color: '#059669' },
                  { label: isHindi ? 'विफल' : 'Exhausted', value: sms.exhausted, color: Number(sms.exhausted) > 0 ? '#dc2626' : '#64748b' },
                  { label: isHindi ? 'मेमोरी कतार' : 'Mem Queue', value: sms.memoryQueued, color: '#1d4ed8' }
                ].map((item) => (
                  <div key={item.label} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 8px', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#475569' }}>{item.label}</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 900, color: item.color, marginTop: '4px' }}>{Number(item.value || 0).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
