import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Filter,
  Loader2,
  Radar,
  RefreshCw,
  Search,
  Users,
  XCircle,
} from 'lucide-react';
import { API_BASE_URL } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import TraineeEditModal from './TraineeEditModal';

const URGENCY_BADGES = {
  expired: 'bg-rose-100 text-rose-800 border-rose-300',
  urgent_30: 'bg-red-100 text-red-800 border-red-300',
  warn_60: 'bg-amber-100 text-amber-800 border-amber-300',
  watch_90: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  later: 'bg-slate-100 text-slate-700 border-slate-300',
};

const SEAT_BADGES = {
  available: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  almost_full: 'bg-amber-50 text-amber-800 border-amber-300',
  full: 'bg-rose-50 text-rose-800 border-rose-200',
  unlimited: 'bg-sky-50 text-sky-800 border-sky-200',
};

function formatThaiDate(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric' });
}

const THAI_MONTHS = [
  '', 'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

function parseSessionDateParts(courseDateStr) {
  if (!courseDateStr) return null;
  const s = String(courseDateStr).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const rawYear = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10);
    const day = Number.parseInt(isoMatch[3], 10);
    const yearBE = rawYear > 2400 ? rawYear : rawYear + 543;
    const yearCE = rawYear > 2400 ? rawYear - 543 : rawYear;
    return {
      yearCE,
      yearBE,
      month,
      day,
      dayKey: `${String(yearCE).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const rawYear = d.getFullYear();
    const month = d.getMonth() + 1;
    const day = d.getDate();
    const yearBE = rawYear > 2400 ? rawYear : rawYear + 543;
    const yearCE = rawYear > 2400 ? rawYear - 543 : rawYear;
    return {
      yearCE,
      yearBE,
      month,
      day,
      dayKey: `${String(yearCE).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }
  return null;
}

export default function BranchRadarCalendar() {
  const { token, user } = useAuth();
  const [activeTab, setActiveTab] = useState('radar'); // 'radar' | 'calendar'

  // Branch scope check
  const isBranchScopedRole =
    (user?.role || '').toLowerCase() === 'branch.manager' ||
    (Array.isArray(user?.allowedBranchIds) &&
      user.allowedBranchIds.length > 0 &&
      !['superadmin', 'admin'].includes((user?.role || '').toLowerCase()));

  // === Tab 1: Expiry Radar State ===
  const [windowDays, setWindowDays] = useState(90);
  const [regionId, setRegionId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [riskFilter, setRiskFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [radarLoading, setRadarLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [radarData, setRadarData] = useState({ summary: {}, regions: [], branches: [], items: [] });

  // === Tab 2: Training Calendar State ===
  const [calYear, setCalYear] = useState('');
  const [calMonth, setCalMonth] = useState(null);
  const [courseCategory, setCourseCategory] = useState('all');
  const [agentType, setAgentType] = useState('all');
  const [seatStatusFilter, setSeatStatusFilter] = useState('all');
  const [calBranchId, setCalBranchId] = useState('');
  const [calViewMode, setCalViewMode] = useState('grid'); // 'grid' | 'table'
  const [calLoading, setCalLoading] = useState(false);
  const [calData, setCalData] = useState({ availableYears: [], selectedYear: new Date().getFullYear(), summary: {}, monthlySummary: [], sessions: [] });
  const [collapsedCalYears, setCollapsedCalYears] = useState({});
  const [collapsedCalMonths, setCollapsedCalMonths] = useState({});
  const [collapsedCalDays, setCollapsedCalDays] = useState({});

  // Modal state
  const [editingNationId, setEditingNationId] = useState(null);
  const [notice, setNotice] = useState(null);

  const groupedSessionHierarchy = useMemo(() => {
    const yearMap = new Map();
    const list = Array.isArray(calData.sessions) ? calData.sessions : [];

    list.forEach((s) => {
      const parts = parseSessionDateParts(s.courseDate);
      const yearBE = parts?.yearBE || 0;
      const month = parts?.month || 0;
      const day = parts?.day || 0;
      const yearKey = yearBE > 0 ? `CY_${yearBE}` : 'CY_UNKNOWN';
      const monthKey = `${yearKey}_CM_${month}`;
      const dayKey = parts?.dayKey || `${monthKey}_D_${s.dateDisplay || 'UNKNOWN'}`;
      const enrolled = Number(s.enrolledCount ?? 0) || 0;

      if (!yearMap.has(yearKey)) {
        yearMap.set(yearKey, {
          yearKey,
          yearBE,
          yearLabel: yearBE > 0 ? `ปี พ.ศ. ${yearBE}` : 'ไม่ระบุปี',
          totalSessions: 0,
          totalEnrolled: 0,
          monthMap: new Map(),
        });
      }
      const yObj = yearMap.get(yearKey);
      yObj.totalSessions += 1;
      yObj.totalEnrolled += enrolled;

      if (!yObj.monthMap.has(monthKey)) {
        yObj.monthMap.set(monthKey, {
          monthKey,
          month,
          monthName: month >= 1 && month <= 12 ? THAI_MONTHS[month] : 'ไม่ระบุเดือน',
          totalSessions: 0,
          totalEnrolled: 0,
          dayMap: new Map(),
        });
      }
      const mObj = yObj.monthMap.get(monthKey);
      mObj.totalSessions += 1;
      mObj.totalEnrolled += enrolled;

      if (!mObj.dayMap.has(dayKey)) {
        mObj.dayMap.set(dayKey, {
          dayKey,
          day,
          dateLabel: formatThaiDate(s.courseDate),
          dateDisplay: s.dateDisplay || '',
          totalEnrolled: 0,
          sessions: [],
        });
      }
      const dObj = mObj.dayMap.get(dayKey);
      dObj.totalEnrolled += enrolled;
      dObj.sessions.push(s);
    });

    return Array.from(yearMap.values())
      .sort((a, b) => b.yearBE - a.yearBE)
      .map((y) => {
        const months = Array.from(y.monthMap.values())
          .sort((a, b) => a.month - b.month)
          .map((m) => {
            const days = Array.from(m.dayMap.values()).sort((a, b) => a.day - b.day);
            return {
              monthKey: m.monthKey,
              month: m.month,
              monthName: m.monthName,
              totalSessions: m.totalSessions,
              totalEnrolled: m.totalEnrolled,
              days,
            };
          });
        const totalDays = months.reduce((acc, m) => acc + m.days.length, 0);
        return {
          yearKey: y.yearKey,
          yearBE: y.yearBE,
          yearLabel: y.yearLabel,
          totalDays,
          totalSessions: y.totalSessions,
          totalEnrolled: y.totalEnrolled,
          months,
        };
      });
  }, [calData.sessions]);

  const toggleCalYear = (yearKey) => {
    setCollapsedCalYears((prev) => ({ ...prev, [yearKey]: !prev[yearKey] }));
  };

  const toggleCalMonth = (monthKey) => {
    setCollapsedCalMonths((prev) => ({ ...prev, [monthKey]: !prev[monthKey] }));
  };

  const toggleCalDay = (dayKey) => {
    setCollapsedCalDays((prev) => ({ ...prev, [dayKey]: !prev[dayKey] }));
  };

  const expandAllCal = () => {
    setCollapsedCalYears({});
    setCollapsedCalMonths({});
    setCollapsedCalDays({});
  };

  const collapseAllCal = () => {
    const nextY = {};
    const nextM = {};
    const nextD = {};
    groupedSessionHierarchy.forEach((y) => {
      nextY[y.yearKey] = true;
      y.months.forEach((m) => {
        nextM[m.monthKey] = true;
        m.days.forEach((d) => {
          nextD[d.dayKey] = true;
        });
      });
    });
    setCollapsedCalYears(nextY);
    setCollapsedCalMonths(nextM);
    setCollapsedCalDays(nextD);
  };

  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const loadRadar = useCallback(async () => {
    setRadarLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('windowDays', String(windowDays));
      if (regionId) params.set('regionId', regionId);
      if (branchId) params.set('branchId', branchId);
      if (riskFilter) params.set('riskFilter', riskFilter);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`${API_BASE_URL}/branch-radar/expiry-radar?${params.toString()}`, {
        headers: authHeaders,
      });
      if (!res.ok) throw new Error('ไม่สามารถโหลดข้อมูลตรวจสอบใบอนุญาตได้');
      const json = await res.json();
      setRadarData({
        summary: json.summary || {},
        regions: json.regions || [],
        branches: json.branches || [],
        items: json.items || [],
      });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล' });
    } finally {
      setRadarLoading(false);
    }
  }, [windowDays, regionId, branchId, riskFilter, search, token]);

  const loadCalendar = useCallback(async () => {
    setCalLoading(true);
    try {
      const params = new URLSearchParams();
      if (calYear) params.set('year', String(calYear));
      if (calMonth) params.set('month', String(calMonth));
      if (courseCategory) params.set('courseCategory', courseCategory);
      if (agentType) params.set('agentType', agentType);
      if (seatStatusFilter) params.set('status', seatStatusFilter);
      if (calBranchId) params.set('branchId', calBranchId);

      const res = await fetch(`${API_BASE_URL}/branch-radar/calendar?${params.toString()}`, {
        headers: authHeaders,
      });
      if (!res.ok) throw new Error('ไม่สามารถโหลดข้อมูลปฏิทินอบรมได้');
      const json = await res.json();
      setCalData({
        availableYears: json.availableYears || [],
        selectedYear: json.selectedYear || new Date().getFullYear(),
        summary: json.summary || {},
        monthlySummary: json.monthlySummary || [],
        sessions: json.sessions || [],
      });
      if (!calYear && json.selectedYear) {
        setCalYear(String(json.selectedYear));
      }
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'เกิดข้อผิดพลาดในการโหลดปฏิทิน' });
    } finally {
      setCalLoading(false);
    }
  }, [calYear, calMonth, courseCategory, agentType, seatStatusFilter, calBranchId, token]);

  useEffect(() => {
    void loadRadar();
  }, [loadRadar]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  const handleExportRadar = async (format) => {
    if (exporting) return;
    setExporting(true);
    setNotice(null);
    try {
      const params = new URLSearchParams();
      params.set('windowDays', String(windowDays));
      if (regionId) params.set('regionId', regionId);
      if (branchId) params.set('branchId', branchId);
      if (riskFilter) params.set('riskFilter', riskFilter);
      if (search.trim()) params.set('search', search.trim());
      params.set('format', format);

      const res = await fetch(`${API_BASE_URL}/branch-radar/expiry-radar/export?${params.toString()}`, {
        headers: authHeaders,
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || 'ส่งออกไฟล์ไม่สำเร็จ');
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
      const fileName = match ? decodeURIComponent(match[1]) : `Branch_Expiry_Radar.${format}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({ type: 'success', text: `ดาวน์โหลด ${fileName} สำเร็จแล้ว` });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'ส่งออกไฟล์ไม่สำเร็จ' });
    } finally {
      setExporting(false);
    }
  };

  const sum = radarData.summary || {};
  const visibleBranches = regionId
    ? (radarData.branches || []).filter((b) => String(b.regionId) === String(regionId))
    : (radarData.branches || []);

  const kpiCards = [
    { key: 'all', label: `ทั้งหมด (${windowDays} วัน)`, value: sum.totalAtRisk ?? 0, tone: 'bg-slate-50 border-slate-200 text-slate-800' },
    { key: 'expired', label: 'หมดอายุแล้ว', value: sum.expiredCount ?? 0, tone: 'bg-rose-50 border-rose-200 text-rose-800' },
    { key: 'urgent_30', label: 'ด่วน ≤ 30 วัน', value: sum.urgent30Count ?? 0, tone: 'bg-red-50 border-red-200 text-red-800' },
    { key: 'warn_60', label: 'ใกล้หมด 31–60 วัน', value: sum.warn60Count ?? 0, tone: 'bg-amber-50 border-amber-200 text-amber-800' },
    { key: 'watch_90', label: 'เฝ้าระวัง 61–90 วัน', value: sum.watch90Count ?? 0, tone: 'bg-yellow-50 border-yellow-200 text-yellow-800' },
    { key: 'unregistered', label: 'ยังไม่ลงทะเบียนรอบถัดไป', value: sum.unregisteredCount ?? 0, tone: 'bg-indigo-50 border-indigo-200 text-indigo-800' },
    { key: 'incomplete_renew4', label: 'ชั่วโมง ตนว.4 ยังไม่ครบ', value: sum.incompleteRenew4Count ?? 0, tone: 'bg-purple-50 border-purple-200 text-purple-800' },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-primary flex items-center gap-2.5">
            <Radar className="w-7 h-7 text-rose-600" />
            ตรวจสอบใบอนุญาตใกล้หมดอายุ &amp; ปฏิทินอบรมทั้งปี
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isBranchScopedRole
              ? 'ติดตามรายชื่อตัวแทนในสาขาของคุณที่ใบอนุญาตใกล้หมดอายุ ชั่วโมง ตนว.4 ยังไม่ครบ และตรวจดูที่นั่งว่างตลอดปี'
              : 'ภาพรวมตัวแทนที่ใบอนุญาตใกล้หมดอายุ ชั่วโมงสะสม ตนว.4 และปฏิทินที่นั่งว่างของรอบอบรมทั้งปี'}
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('radar')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === 'radar' ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlertTriangle className="w-4 h-4 text-rose-500" />
            ตรวจสอบใบอนุญาตใกล้หมดอายุ
            {(sum.totalAtRisk ?? 0) > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs bg-rose-100 text-rose-700 font-bold">
                {sum.totalAtRisk}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === 'calendar' ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className="w-4 h-4 text-blue-600" />
            ปฏิทินรอบอบรมทั้งปี
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-sm flex items-center justify-between ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer px-2">
            ×
          </button>
        </div>
      )}

      {/* TAB 1: BRANCH EXPIRY RADAR */}
      {activeTab === 'radar' && (
        <div className="space-y-5">
          {/* KPI Filter Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {kpiCards.map((c) => {
              const active = riskFilter === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setRiskFilter(c.key)}
                  className={`text-left p-3 rounded-xl border transition cursor-pointer ${c.tone} ${
                    active ? 'ring-2 ring-primary shadow-sm' : 'hover:shadow-xs opacity-90'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">{c.label}</div>
                  <div className="text-2xl font-extrabold mt-1">{Number(c.value).toLocaleString()}</div>
                </button>
              );
            })}
          </div>

          {/* Filter & Export Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">ช่วงติดตามล่วงหน้า</label>
              <select
                value={windowDays}
                onChange={(e) => setWindowDays(Number(e.target.value))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value={30}>ภายใน 30 วัน (+หมดอายุแล้ว)</option>
                <option value={60}>ภายใน 60 วัน (+หมดอายุแล้ว)</option>
                <option value={90}>ภายใน 90 วัน (+หมดอายุแล้ว)</option>
                <option value={180}>ภายใน 180 วัน (+หมดอายุแล้ว)</option>
                <option value={365}>ภายใน 1 ปี (+หมดอายุแล้ว)</option>
              </select>
            </div>

            {!isBranchScopedRole && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">ภาค</label>
                <select
                  value={regionId}
                  onChange={(e) => {
                    setRegionId(e.target.value);
                    setBranchId('');
                  }}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- ทุกภาค --</option>
                  {(radarData.regions || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(visibleBranches.length > 1 || !isBranchScopedRole) && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">สาขา</label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- ทุกสาขาที่ดูแล --</option>
                  {visibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-semibold text-slate-600 mb-1">ค้นหา (ชื่อ / เลขบัตร / เลขใบอนุญาต / รหัสตัวแทน)</label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="พิมพ์คำค้น..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadRadar()}
                className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${radarLoading ? 'animate-spin' : ''}`} />
                รีเฟรช
              </button>
              <button
                type="button"
                disabled={exporting || radarData.items.length === 0}
                onClick={() => void handleExportRadar('xlsx')}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                Excel
              </button>
              <button
                type="button"
                disabled={exporting || radarData.items.length === 0}
                onClick={() => void handleExportRadar('csv')}
                className="px-3.5 py-2 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                CSV
              </button>
            </div>
          </div>

          {/* Radar Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            {radarLoading ? (
              <div className="py-16 text-center text-slate-500 flex flex-col items-center gap-2">
                <Loader2 className="w-7 h-7 animate-spin text-primary" />
                <span>กำลังคำนวณตรวจสอบใบอนุญาตและชั่วโมง ตนว.4...</span>
              </div>
            ) : radarData.items.length === 0 ? (
              <div className="py-16 text-center text-slate-500">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
                <p className="font-semibold text-slate-700">ไม่พบรายชื่อตัวแทนในเงื่อนไขที่เลือก</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs">
                    <tr>
                      <th className="py-3 px-4 text-left">ตัวแทน / รหัส / ช่องทางติดต่อ</th>
                      <th className="py-3 px-4 text-left">สาขา</th>
                      <th className="py-3 px-4 text-left">ใบอนุญาต &amp; วันหมดอายุ</th>
                      <th className="py-3 px-4 text-left">สถานะลงทะเบียนรอบถัดไป</th>
                      <th className="py-3 px-4 text-left">สะสม 5 ปี (ตนว.4)</th>
                      <th className="py-3 px-4 text-left">คำแนะนำติดตาม</th>
                      <th className="py-3 px-4 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {radarData.items.map((it) => {
                      const pct = it.isRenew4 && it.targetHours > 0
                        ? Math.min(100, Math.round((it.passedHours / it.targetHours) * 100))
                        : 0;
                      return (
                        <tr key={it.nationId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{it.fullName || '-'}</div>
                            <div className="text-xs font-mono text-slate-500">{it.nationId}</div>
                            <div className="text-xs text-slate-600 mt-0.5 flex flex-wrap gap-2">
                              {it.viriyahAgentCode && <span className="bg-slate-100 px-1.5 py-0.5 rounded">รหัส: {it.viriyahAgentCode}</span>}
                              {it.phone && <span>โทร: {it.phone}</span>}
                              {it.lineId && <span>LINE: {it.lineId}</span>}
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-800">{it.branchName}</div>
                            <div className="text-xs text-slate-400">{it.regionName}</div>
                          </td>

                          <td className="py-3 px-4">
                            <div className="font-mono text-xs text-slate-700">{it.licenseNo || '-'}</div>
                            <div className="text-xs text-slate-500">{formatThaiDate(it.licenseExpiryDate)}</div>
                            <span
                              className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                URGENCY_BADGES[it.urgencyTier] || URGENCY_BADGES.later
                              }`}
                            >
                              {it.urgencyLabel}
                            </span>
                          </td>

                          <td className="py-3 px-4">
                            {it.isRegisteredUpcoming ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                ลงทะเบียนแล้ว ({formatThaiDate(it.upcomingTrainingDate)})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <XCircle className="w-3.5 h-3.5" />
                                ยังไม่ลงทะเบียน
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 min-w-[165px]">
                            {it.isRenew4 ? (
                              <div>
                                <div className="flex justify-between text-xs font-semibold mb-1">
                                  <span>{it.passedHours} / {it.targetHours} ชม.</span>
                                  <span className={it.isRenew4Complete ? 'text-emerald-600' : 'text-amber-700'}>
                                    {it.isRenew4Complete ? 'ครบเกณฑ์' : `ขาด ${it.remainingHours} ชม.`}
                                  </span>
                                </div>
                                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${it.isRenew4Complete ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <div className="text-[11px] text-slate-500 mt-1">
                                  P1: {it.pillar1Hours}/9 ชม. • P3: {it.pillar3Hours}/6 ชม.
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">{it.licenseType || '-'}</span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-xs text-slate-700 max-w-[220px]">
                            {it.recommendedAction}
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setEditingNationId(it.nationId)}
                              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                            >
                              เปิดแฟ้ม
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ANNUAL TRAINING CALENDAR */}
      {activeTab === 'calendar' && (
        <div className="space-y-5">
          {/* Calendar Filter Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">ปีการจัดอบรม</label>
              <select
                value={calYear}
                onChange={(e) => {
                  setCalYear(e.target.value);
                  setCalMonth(null);
                }}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-semibold"
              >
                {(calData.availableYears || []).map((y) => (
                  <option key={y} value={y}>
                    พ.ศ. {y + 543} ({y})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">กลุ่มหลักสูตร</label>
              <select
                value={courseCategory}
                onChange={(e) => setCourseCategory(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">ทั้งหมด</option>
                <option value="basic">ขอรับ / ขอต่อครั้งที่ 1-3</option>
                <option value="renew4">ขอต่อครั้งที่ 4 ขึ้นไป (ตนว.4)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">ประเภทผู้สมัคร</label>
              <select
                value={agentType}
                onChange={(e) => setAgentType(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">ทั้งหมด (ตัวแทน &amp; นายหน้า)</option>
                <option value="agent">ตัวแทนประกันวินาศภัย</option>
                <option value="broker">นายหน้าประกันวินาศภัย</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">สถานะที่นั่ง</label>
              <select
                value={seatStatusFilter}
                onChange={(e) => setSeatStatusFilter(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">ทั้งหมด</option>
                <option value="available">ยังมีที่นั่งว่าง</option>
                <option value="full">เต็มแล้ว</option>
              </select>
            </div>

            {(radarData.branches || []).length > 1 && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">นับยอดผู้สมัครสาขา</label>
                <select
                  value={calBranchId}
                  onChange={(e) => setCalBranchId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- สาขาที่ดูแล --</option>
                  {(radarData.branches || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="ml-auto inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setCalViewMode('grid')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                  calViewMode === 'grid' ? 'bg-white text-primary shadow-xs' : 'text-slate-600'
                }`}
              >
                ปฏิทิน 12 เดือน
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalMonth(null);
                  setCalViewMode('table');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                  calViewMode === 'table' ? 'bg-white text-primary shadow-xs' : 'text-slate-600'
                }`}
              >
                ตารางทั้งปี
              </button>
            </div>
          </div>

          {/* Calendar Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-500">รอบเปิดทั้งหมด</div>
              <div className="text-2xl font-extrabold text-slate-800 mt-0.5">{calData.summary?.totalSessions ?? 0}</div>
            </div>
            <div className="bg-emerald-50 p-3.5 rounded-xl border border-emerald-200">
              <div className="text-xs text-emerald-700 font-semibold">ที่นั่งว่าง</div>
              <div className="text-2xl font-extrabold text-emerald-800 mt-0.5">{calData.summary?.availableSessions ?? 0}</div>
            </div>
            <div className="bg-amber-50 p-3.5 rounded-xl border border-amber-200">
              <div className="text-xs text-amber-700 font-semibold">ใกล้เต็ม</div>
              <div className="text-2xl font-extrabold text-amber-800 mt-0.5">{calData.summary?.almostFullSessions ?? 0}</div>
            </div>
            <div className="bg-rose-50 p-3.5 rounded-xl border border-rose-200">
              <div className="text-xs text-rose-700 font-semibold">เต็มแล้ว</div>
              <div className="text-2xl font-extrabold text-rose-800 mt-0.5">{calData.summary?.fullSessions ?? 0}</div>
            </div>
            <div className="bg-sky-50 p-3.5 rounded-xl border border-sky-200">
              <div className="text-xs text-sky-700 font-semibold">ไม่จำกัดที่นั่ง</div>
              <div className="text-2xl font-extrabold text-sky-800 mt-0.5">{calData.summary?.unlimitedSessions ?? 0}</div>
            </div>
            <div className="bg-indigo-50 p-3.5 rounded-xl border border-indigo-200">
              <div className="text-xs text-indigo-700 font-semibold">ผู้ลงทะเบียนรวม (คิวสำรอง)</div>
              <div className="text-2xl font-extrabold text-indigo-800 mt-0.5">
                {calData.summary?.totalConfirmed ?? 0}
                {(calData.summary?.totalWaitlist ?? 0) > 0 && (
                  <span className="text-xs font-semibold text-indigo-600 ml-1">(+{calData.summary.totalWaitlist})</span>
                )}
              </div>
            </div>
          </div>

          {calLoading ? (
            <div className="py-16 text-center text-slate-500 bg-white rounded-xl border border-slate-200">
              <Loader2 className="w-7 h-7 animate-spin text-primary mx-auto mb-2" />
              กำลังโหลดปฏิทินรอบอบรม...
            </div>
          ) : (
            <>
              {/* 12-Month Overview Grid */}
              {calViewMode === 'grid' && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {(calData.monthlySummary || []).map((m) => {
                    const isSelected = Number(calMonth) === Number(m.month);
                    return (
                      <button
                        key={m.month}
                        type="button"
                        onClick={() => setCalMonth(isSelected ? null : m.month)}
                        className={`text-left p-4 rounded-xl border transition cursor-pointer ${
                          m.totalSessions === 0
                            ? 'bg-slate-50/70 border-slate-200 opacity-75'
                            : isSelected
                            ? 'bg-blue-50 border-primary ring-2 ring-primary/30 shadow-sm'
                            : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-xs'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">{m.monthNameTh}</span>
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            {m.totalSessions} รอบ
                          </span>
                        </div>
                        {m.totalSessions > 0 ? (
                          <div className="mt-2.5 space-y-1 text-xs">
                            <div className="flex flex-wrap gap-1.5">
                              {m.availableSessions > 0 && <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">ว่าง {m.availableSessions}</span>}
                              {m.almostFullSessions > 0 && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">ใกล้เต็ม {m.almostFullSessions}</span>}
                              {m.fullSessions > 0 && <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">เต็ม {m.fullSessions}</span>}
                              {m.unlimitedSessions > 0 && <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-semibold">ไม่จำกัด {m.unlimitedSessions}</span>}
                            </div>
                            <div className="text-slate-500 flex items-center justify-between pt-1">
                              <span>ยืนยัน {m.totalConfirmed} ที่นั่ง</span>
                              {m.branchRegisteredCount > 0 && (
                                <span className="text-primary font-bold">สาขาเรา {m.branchRegisteredCount} คน</span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="mt-3 text-xs text-slate-400">ไม่มีรอบเปิดอบรม</div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Sessions Table (Year > Month > Day Hierarchy) */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                    <Filter className="w-4 h-4 text-primary" />
                    {calMonth
                      ? `รายการรอบอบรมเดือน${(calData.monthlySummary || []).find((m) => m.month === calMonth)?.monthNameTh || calMonth} (${calData.sessions.length} รอบ)`
                      : `รายการรอบอบรมทั้งปี (${calData.sessions.length} รอบ)`}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {calData.sessions.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={expandAllCal}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer transition"
                        >
                          ขยายทั้งหมด
                        </button>
                        <button
                          type="button"
                          onClick={collapseAllCal}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer transition"
                        >
                          หดทั้งหมด
                        </button>
                      </>
                    )}
                    {calMonth && (
                      <button
                        type="button"
                        onClick={() => setCalMonth(null)}
                        className="text-xs font-bold text-primary hover:underline cursor-pointer ml-1"
                      >
                        แสดงทุกเดือน
                      </button>
                    )}
                  </div>
                </div>

                {calData.sessions.length === 0 ? (
                  <div className="py-12 text-center text-slate-500 text-sm">ไม่พบรอบอบรมตามเงื่อนไขที่เลือก</div>
                ) : (
                  (() => {
                    const colSpanCount = calData.summary?.isBranchFiltered ? 7 : 6;
                    return (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                            <tr>
                              <th className="py-3 px-4 text-left">ปี / เดือน / วันที่อบรม</th>
                              <th className="py-3 px-4 text-left">หมวดหมู่ / Pillar</th>
                              <th className="py-3 px-4 text-left">ชื่อหลักสูตร / วิชา</th>
                              <th className="py-3 px-4 text-center">ลงทะเบียนแล้ว</th>
                              <th className="py-3 px-4 text-center">คิวสำรอง</th>
                              {calData.summary?.isBranchFiltered && (
                                <th className="py-3 px-4 text-center">ยอดสาขาเรา</th>
                              )}
                              <th className="py-3 px-4 text-left">สถานะที่นั่ง</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {groupedSessionHierarchy.map((y) => {
                              const isYearCollapsed = Boolean(collapsedCalYears[y.yearKey]);
                              return (
                                <Fragment key={y.yearKey}>
                                  {/* Level 1: ปี */}
                                  <tr
                                    onClick={() => toggleCalYear(y.yearKey)}
                                    className="bg-slate-100 hover:bg-slate-200/80 border-b border-slate-300 cursor-pointer select-none transition-colors"
                                  >
                                    <td colSpan={colSpanCount} className="py-2.5 px-4">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 font-bold text-slate-800 text-sm">
                                          <span className="w-6 h-6 rounded bg-white border border-slate-300 flex items-center justify-center text-slate-600">
                                            {isYearCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                          </span>
                                          <CalendarDays className="w-4 h-4 text-primary" />
                                          <span>{y.yearLabel}</span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-xs">
                                          <span className="px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700 font-semibold">
                                            {y.months.length} เดือน
                                          </span>
                                          <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">
                                            {y.totalDays} วัน
                                          </span>
                                          <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
                                            {y.totalSessions} รอบ
                                          </span>
                                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                                            ลงทะเบียน {y.totalEnrolled.toLocaleString()} คน
                                          </span>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>

                                  {!isYearCollapsed && y.months.map((m) => {
                                    const isMonthCollapsed = Boolean(collapsedCalMonths[m.monthKey]);
                                    return (
                                      <Fragment key={m.monthKey}>
                                        {/* Level 2: เดือน */}
                                        <tr
                                          onClick={() => toggleCalMonth(m.monthKey)}
                                          className="bg-blue-50/70 hover:bg-blue-100/70 border-b border-blue-200 cursor-pointer select-none transition-colors"
                                        >
                                          <td colSpan={colSpanCount} className="py-2 pl-9 pr-4">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <div className="flex items-center gap-2 font-bold text-blue-900 text-xs sm:text-sm">
                                                <span className="w-5 h-5 rounded bg-white border border-blue-200 flex items-center justify-center text-blue-700">
                                                  {isMonthCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                                </span>
                                                <span>
                                                  {m.month >= 1 && m.month <= 12
                                                    ? `เดือน${m.monthName}${y.yearBE > 0 ? ` ${y.yearBE}` : ''}`
                                                    : m.monthName}
                                                </span>
                                              </div>
                                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                                <span className="px-2 py-0.5 rounded-full bg-white border border-blue-200 text-blue-800 font-semibold">
                                                  {m.days.length} วัน
                                                </span>
                                                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">
                                                  {m.totalSessions} รอบ
                                                </span>
                                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                                                  ลงทะเบียน {m.totalEnrolled.toLocaleString()} คน
                                                </span>
                                              </div>
                                            </div>
                                          </td>
                                        </tr>

                                        {!isMonthCollapsed && m.days.map((d) => {
                                          const isDayCollapsed = Boolean(collapsedCalDays[d.dayKey]);
                                          return (
                                            <Fragment key={d.dayKey}>
                                              {/* Level 3: วัน */}
                                              <tr
                                                onClick={() => toggleCalDay(d.dayKey)}
                                                className="bg-indigo-50/40 hover:bg-indigo-50/80 border-b border-indigo-100 cursor-pointer select-none transition-colors"
                                              >
                                                <td colSpan={colSpanCount} className="py-2 pl-14 pr-4">
                                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2 font-semibold text-indigo-950 text-xs sm:text-sm">
                                                      <span className="w-5 h-5 rounded bg-white border border-indigo-200 flex items-center justify-center text-indigo-700">
                                                        {isDayCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                                      </span>
                                                      <span>{d.dateLabel}</span>
                                                      {d.dateDisplay && d.dateDisplay !== d.dateLabel && (
                                                        <span className="text-xs font-normal text-slate-500">({d.dateDisplay})</span>
                                                      )}
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                                      <span className="px-2 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-800 font-semibold">
                                                        {d.sessions.length} วิชา/รอบ
                                                      </span>
                                                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                                                        ลงทะเบียน {d.totalEnrolled.toLocaleString()} คน
                                                      </span>
                                                    </div>
                                                  </div>
                                                </td>
                                              </tr>

                                              {/* รายการวิชา/รอบในวันนั้น */}
                                              {!isDayCollapsed && d.sessions.map((s) => (
                                                <tr key={s.sessionId} className="hover:bg-slate-50/70">
                                                  <td className="py-2.5 pl-20 pr-4 whitespace-nowrap">
                                                    <div className="flex items-center gap-2">
                                                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0"></span>
                                                      <div>
                                                        <div className="font-semibold text-slate-800 text-xs">{formatThaiDate(s.courseDate)}</div>
                                                        {s.dateDisplay && <div className="text-[11px] text-slate-500">{s.dateDisplay}</div>}
                                                      </div>
                                                    </div>
                                                  </td>
                                                  <td className="py-2.5 px-4">
                                                    <span
                                                      className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                                        s.sessionType === 'basic'
                                                          ? 'bg-blue-100 text-blue-800'
                                                          : 'bg-purple-100 text-purple-800'
                                                      }`}
                                                    >
                                                      {s.pillarName || s.sessionType}
                                                    </span>
                                                  </td>
                                                  <td className="py-2.5 px-4 font-semibold text-slate-800">{s.courseName}</td>
                                                  <td className="py-2.5 px-4 text-center font-bold text-slate-800">
                                                    {s.enrolledCount}
                                                    {s.maxSeats > 0 && <span className="text-slate-400 font-normal"> / {s.maxSeats}</span>}
                                                  </td>
                                                  <td className="py-2.5 px-4 text-center text-xs text-slate-600">
                                                    {s.waitlistCount > 0 ? (
                                                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                                                        {s.waitlistCount}
                                                      </span>
                                                    ) : (
                                                      '-'
                                                    )}
                                                  </td>
                                                  {calData.summary?.isBranchFiltered && (
                                                    <td className="py-2.5 px-4 text-center">
                                                      {s.branchRegisteredCount > 0 ? (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-xs font-bold">
                                                          <Users className="w-3 h-3" /> {s.branchRegisteredCount}
                                                        </span>
                                                      ) : (
                                                        <span className="text-slate-300">0</span>
                                                      )}
                                                    </td>
                                                  )}
                                                  <td className="py-2.5 px-4">
                                                    <span
                                                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${
                                                        SEAT_BADGES[s.seatStatus] || SEAT_BADGES.unlimited
                                                      }`}
                                                    >
                                                      <Clock className="w-3 h-3" />
                                                      {s.seatStatusLabel}
                                                    </span>
                                                  </td>
                                                </tr>
                                              ))}
                                            </Fragment>
                                          );
                                        })}
                                      </Fragment>
                                    );
                                  })}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()
                )}
              </div>
            </>
          )}
        </div>
      )}

      {editingNationId && (
        <TraineeEditModal
          nationId={editingNationId}
          onClose={() => setEditingNationId(null)}
          onSuccess={() => void loadRadar()}
        />
      )}
    </div>
  );
}
