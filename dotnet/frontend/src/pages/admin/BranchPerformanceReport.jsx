import { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2, MapPin, Users, CheckCircle2, Clock, AlertTriangle, Award,
  Download, FileSpreadsheet, RefreshCw, Search, ArrowLeft, TrendingUp,
  Trophy, AlertCircle, Filter, ExternalLink, Loader2, X, BarChart3
} from 'lucide-react';
import { API_BASE_URL } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { exportBranchRoster, exportComparisonSummary } from '../../utils/branchExportHelper';

const passRateColor = (rate) => {
  if (rate >= 70) return { bar: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', text: 'text-emerald-700' };
  if (rate >= 40) return { bar: 'bg-amber-500', badge: 'bg-amber-100 text-amber-800 border-amber-200', text: 'text-amber-700' };
  return { bar: 'bg-rose-500', badge: 'bg-rose-100 text-rose-800 border-rose-200', text: 'text-rose-700' };
};

export default function BranchPerformanceReport() {
  const { token } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [courseType, setCourseType] = useState('all'); // all | agent | broker
  const [selectedRegionId, setSelectedRegionId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('registered_desc'); // registered_desc | passRate_desc | passRate_asc | notPassed_desc | name_asc
  const [exportStatusFilter, setExportStatusFilter] = useState('all'); // all | not_passed | passed | expiring90

  // Export working state
  const [exportingKey, setExportingKey] = useState(null);
  const [exportMessage, setExportMessage] = useState('');
  const [exportElapsed, setExportElapsed] = useState(0);
  const [notice, setNotice] = useState(null); // { type: 'success'|'info'|'warning'|'error', title, text }
  const exportAbortRef = useRef(null);

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `${API_BASE_URL}/reports/branch-performance?courseType=${encodeURIComponent(courseType)}`,
        { headers: { Authorization: token ? `Bearer ${token}` : '' } }
      );
      if (!res.ok) throw new Error(`โหลดข้อมูลไม่สำเร็จ (HTTP ${res.status})`);
      const json = await res.json();
      setData(json);
    } catch (err) {
      setError(err.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) void fetchData();
  }, [token, courseType]);

  // Timer for live export status banner
  useEffect(() => {
    if (!exportingKey) {
      setExportElapsed(0);
      return;
    }
    const start = Date.now();
    const id = setInterval(() => {
      setExportElapsed(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, [exportingKey]);

  const handleOneClickExport = async ({ key, branchId = null, regionId = null, label = '', format = 'xlsx' }) => {
    if (exportingKey) return;
    const ctrl = new AbortController();
    exportAbortRef.current = ctrl;
    setNotice(null);
    setExportingKey(key);
    setExportMessage(`กำลังส่งออกรายชื่อ ${label || 'สาขา'} (${format.toUpperCase()})...`);
    try {
      const result = await exportBranchRoster({
        token,
        branchId,
        regionId,
        status: exportStatusFilter,
        courseType,
        format,
        signal: ctrl.signal,
      });
      if (result.total === 0) {
        setNotice({
          type: 'info',
          title: 'ไม่พบรายชื่อตามเงื่อนไข',
          text: `ไม่มีผู้สมัครใน ${result.scopeLabel || label} ตามสถานะที่เลือก`,
        });
      } else {
        setNotice({
          type: 'success',
          title: 'ส่งออกรายชื่อสำเร็จ',
          text: `ดาวน์โหลดไฟล์ ${result.filename} จำนวนทั้งหมด ${result.total.toLocaleString()} รายการเรียบร้อยแล้ว`,
        });
      }
    } catch (err) {
      if (!err.isCancelled) {
        setNotice({
          type: err.isTimeout ? 'warning' : 'error',
          title: err.isTimeout ? 'หมดเวลาการส่งออก (Timeout)' : 'เกิดข้อผิดพลาดในการส่งออก',
          text: err.message || 'ไม่สามารถส่งออกข้อมูลได้',
        });
      }
    } finally {
      exportAbortRef.current = null;
      setExportingKey(null);
      setExportMessage('');
    }
  };

  const handleCancelExport = () => {
    if (exportAbortRef.current) exportAbortRef.current.abort();
  };

  const filteredBranches = useMemo(() => {
    const list = data?.branches || [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = list.filter((b) => {
      if (selectedRegionId !== 'all' && String(b.regionId) !== String(selectedRegionId)) return false;
      if (!q) return true;
      return (
        (b.branchName || '').toLowerCase().includes(q) ||
        (b.branchCode || '').toLowerCase().includes(q) ||
        (b.regionName || '').toLowerCase().includes(q) ||
        (b.phone || '').toLowerCase().includes(q)
      );
    });
    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'passRate_desc':
          return b.passRate - a.passRate || b.passedCount - a.passedCount;
        case 'passRate_asc':
          return a.passRate - b.passRate || b.notPassedCount - a.notPassedCount;
        case 'notPassed_desc':
          return b.notPassedCount - a.notPassedCount || b.registeredCount - a.registeredCount;
        case 'name_asc':
          return (a.branchName || '').localeCompare(b.branchName || '', 'th');
        default:
          return b.registeredCount - a.registeredCount || b.passRate - a.passRate;
      }
    });
  }, [data?.branches, selectedRegionId, searchQuery, sortBy]);

  const maxBranchRegistered = useMemo(
    () => Math.max(1, ...(data?.branches || []).map((b) => b.registeredCount || 0)),
    [data?.branches]
  );

  const maxRegionRegistered = useMemo(
    () => Math.max(1, ...(data?.regions || []).map((r) => r.registeredCount || 0)),
    [data?.regions]
  );

  const topBranches = useMemo(() => {
    return [...(data?.branches || [])]
      .filter((b) => b.registeredCount >= 5)
      .sort((a, b) => b.passRate - a.passRate || b.passedCount - a.passedCount)
      .slice(0, 5);
  }, [data?.branches]);

  const needAttentionBranches = useMemo(() => {
    return [...(data?.branches || [])]
      .filter((b) => b.notPassedCount > 0)
      .sort((a, b) => b.notPassedCount - a.notPassedCount || a.passRate - b.passRate)
      .slice(0, 5);
  }, [data?.branches]);

  const overall = data?.overall;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-wider mb-1">
            <BarChart3 className="w-4 h-4 text-amber-500" />
            <span>Branch & Region Performance Comparison</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-800">
            รายงานสรุปเปรียบเทียบรายภาค / รายสาขา
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            {data?.isBranchScoped
              ? 'สรุปผลการลงทะเบียนและอัตราผ่านการอบรมเฉพาะสาขาในสังกัด พร้อมปุ่ม 1-Click Export รายชื่อเฉพาะสาขา'
              : 'เปรียบเทียบยอดลงทะเบียนเทียบอัตราผ่านการอบรมแยกตาม 6 ภาค / 42 สาขา พร้อมปุ่ม 1-Click Export รายชื่อแยกรายสาขา'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/reports"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 text-sm font-medium transition"
          >
            <ArrowLeft className="w-4 h-4" />
            กลับหน้ารายงาน
          </Link>
          <button
            type="button"
            onClick={() =>
              exportComparisonSummary({
                regions: data?.regions || [],
                branches: filteredBranches,
                format: 'xlsx',
                token,
              })
            }
            disabled={!data || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 text-sm font-semibold shadow-xs transition disabled:opacity-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export ตารางสรุป (.xlsx)
          </button>
          <button
            type="button"
            onClick={fetchData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 text-sm font-semibold shadow-xs transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            รีเฟรช
          </button>
        </div>
      </div>

      {/* Live Export Working Banner */}
      {exportingKey && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 text-blue-900 text-sm">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-500 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-600"></span>
            </span>
            <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
            <span className="font-semibold">{exportMessage}</span>
            <span className="text-xs text-blue-700 bg-white px-2 py-0.5 rounded-full border border-blue-200">
              {exportElapsed} วินาที
            </span>
          </div>
          <button
            type="button"
            onClick={handleCancelExport}
            className="inline-flex items-center gap-1 px-3 py-1 bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 rounded-lg text-xs font-semibold cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> ยกเลิก
          </button>
        </div>
      )}

      {/* Inline Export Result Notice */}
      {notice && !exportingKey && (
        <div
          className={`rounded-xl px-4 py-3 border flex items-center justify-between gap-3 text-sm ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : notice.type === 'info'
              ? 'bg-blue-50 border-blue-200 text-blue-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>
              <strong>{notice.title}:</strong> {notice.text}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Prominent 1-Click Export Box for Branch Managers */}
      {data?.isBranchScoped && (
        <div className="bg-gradient-to-r from-teal-600 to-emerald-600 text-white rounded-xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-teal-100 text-xs font-bold uppercase">
              <Building2 className="w-4 h-4" />
              <span>1-Click Branch Export สำหรับผู้จัดการสาขา</span>
            </div>
            <div className="text-lg font-extrabold">
              สาขาในสังกัด:{' '}
              {data.allowedBranches?.length > 0
                ? data.allowedBranches.map((b) => b.branchName).join(', ')
                : 'ยังไม่ได้กำหนดสาขา'}
            </div>
            <div className="text-xs text-teal-100">
              ดาวน์โหลดรายชื่อผู้สมัครพร้อมสถานะผ่านอบรม, ชั่วโมงสะสม 5 ปี และวันหมดอายุใบอนุญาตในคลิกเดียว
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!!exportingKey || !overall?.totalRegistered}
              onClick={() =>
                handleOneClickExport({
                  key: 'my_branch_xlsx',
                  label: 'สาขาในสังกัดทั้งหมด',
                  format: 'xlsx',
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white text-teal-800 hover:bg-teal-50 rounded-lg font-bold text-sm shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              1-Click Export Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={!!exportingKey || !overall?.totalRegistered}
              onClick={() =>
                handleOneClickExport({
                  key: 'my_branch_csv',
                  label: 'สาขาในสังกัดทั้งหมด',
                  format: 'csv',
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-800/60 hover:bg-teal-800 text-white border border-teal-300/50 rounded-lg font-semibold text-sm transition cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              1-Click Export CSV
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span className="text-sm font-medium">{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white rounded-xl border border-slate-200 p-16 text-center text-slate-500">
          <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-3" />
          <p className="font-medium">กำลังประมวลผลข้อมูลเปรียบเทียบรายภาคและรายสาขา...</p>
        </div>
      ) : (
        <>
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold mb-1">
                <span>ผู้ลงทะเบียนรวม</span>
                <Users className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-800">
                {(overall?.totalRegistered || 0).toLocaleString()}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                ตัวแทน {(overall?.totalAgents || 0).toLocaleString()} · นายหน้า {(overall?.totalBrokers || 0).toLocaleString()}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-emerald-200 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-emerald-700 text-xs font-semibold mb-1">
                <span>ผ่านการอบรมแล้ว</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-emerald-700">
                  {(overall?.totalPassed || 0).toLocaleString()}
                </span>
                <span className="text-sm font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  {overall?.overallPassRate ?? 0}%
                </span>
              </div>
              <div className="text-xs text-slate-500 mt-1">
                จากผล Stamp ทางการที่ยืนยันแล้ว
              </div>
            </div>

            <div className="bg-white rounded-xl border border-amber-200 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-amber-700 text-xs font-semibold mb-1">
                <span>ยังไม่ผ่าน / รออบรม</span>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-extrabold text-amber-700">
                {(overall?.totalNotPassed || 0).toLocaleString()}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                รวมเคสรอยืนยัน 1/2 วิชา {(overall?.totalPartial || 0).toLocaleString()} ราย
              </div>
            </div>

            <div className="bg-white rounded-xl border border-indigo-200 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-indigo-700 text-xs font-semibold mb-1">
                <span>สะสมครบ 50 ชม. (5 ปี)</span>
                <Award className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="text-2xl font-extrabold text-indigo-700">
                {(overall?.totalCompleted50h || 0).toLocaleString()}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                เฉลี่ย {overall?.avgHours5y ?? 0} ชม. / คน
              </div>
            </div>

            <div className="bg-white rounded-xl border border-rose-200 p-4 shadow-2xs col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between text-rose-700 text-xs font-semibold mb-1">
                <span>ใบอนุญาตใกล้หมดอายุ ≤90 วัน</span>
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              </div>
              <div className="text-2xl font-extrabold text-rose-700">
                {(overall?.totalExpiring90d || 0).toLocaleString()}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                ครอบคลุม {overall?.totalRegions || 0} ภาค · {overall?.totalBranches || 0} สาขา
              </div>
            </div>
          </div>

          {/* 6-Region Performance Comparison */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-800 flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-primary" />
                  <span>สรุปเปรียบเทียบรายภาค ({data?.regions?.length || 0} ภาค)</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  คลิกการ์ดภาคเพื่อกรองดูรายละเอียดสาขาในภาคนั้นๆ ด้านล่าง
                </p>
              </div>
              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg self-start">
                {[
                  { id: 'all', label: 'ทั้งหมด' },
                  { id: 'agent', label: 'ตัวแทน' },
                  { id: 'broker', label: 'นายหน้า' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCourseType(opt.id)}
                    className={`px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                      courseType === opt.id
                        ? 'bg-primary text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {(data?.regions || []).map((reg) => {
                const isSelected = String(selectedRegionId) === String(reg.regionId);
                const prStyle = passRateColor(reg.passRate);
                const volPct = Math.round((reg.registeredCount * 100) / maxRegionRegistered);
                return (
                  <div
                    key={reg.regionId}
                    onClick={() =>
                      setSelectedRegionId((prev) =>
                        String(prev) === String(reg.regionId) ? 'all' : String(reg.regionId)
                      )
                    }
                    className={`rounded-xl border p-4 transition cursor-pointer ${
                      isSelected
                        ? 'border-primary bg-blue-50/60 ring-2 ring-primary/20 shadow-sm'
                        : 'border-slate-200 hover:border-primary/50 hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div>
                        <div className="font-extrabold text-slate-800 text-base flex items-center gap-1.5">
                          <span>{reg.regionName}</span>
                          <span className="text-xs font-medium text-slate-500">({reg.branchCount} สาขา)</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          สาขาเด่น: <span className="font-semibold text-slate-700">{reg.topBranchName}</span> ({reg.topBranchPassRate}%)
                        </div>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold border ${prStyle.badge}`}>
                        ผ่าน {reg.passRate}%
                      </span>
                    </div>

                    {/* Dual visual progress bars */}
                    <div className="space-y-2 mb-3">
                      <div>
                        <div className="flex justify-between text-xs mb-0.5">
                          <span className="text-slate-500">ยอดลงทะเบียน ({reg.shareOfTotalPercent}%)</span>
                          <span className="font-bold text-slate-800">{reg.registeredCount.toLocaleString()} คน</span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-blue-500 rounded-full" style={{ width: `${volPct}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-xs mb-0.5">
                          <span className="text-slate-500">ผ่านอบรมแล้ว / ยังไม่ผ่าน</span>
                          <span className="font-bold">
                            <span className="text-emerald-700">{reg.passedCount.toLocaleString()}</span>
                            <span className="text-slate-400"> / </span>
                            <span className="text-amber-700">{reg.notPassedCount.toLocaleString()}</span>
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${prStyle.bar}`} style={{ width: `${reg.passRate}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 text-xs">
                      <span className="text-slate-500">
                        ครบ 50 ชม.: <strong className="text-indigo-700">{reg.completed50hCount}</strong> · ใกล้หมดอายุ:{' '}
                        <strong className="text-rose-700">{reg.expiring90dCount}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleOneClickExport({
                            key: `reg_${reg.regionId}`,
                            regionId: reg.regionId,
                            label: reg.regionName,
                            format: 'xlsx',
                          });
                        }}
                        disabled={!!exportingKey || reg.registeredCount === 0}
                        className="inline-flex items-center gap-1 text-primary hover:underline font-bold cursor-pointer disabled:opacity-40"
                        title={`ส่งออกรายชื่อทั้งหมดใน${reg.regionName}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export ภาค
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Executive Highlights: Top 5 vs Need Attention (for unscoped admins) */}
          {!data?.isBranchScoped && topBranches.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-emerald-200 p-5 shadow-2xs">
                <h3 className="font-extrabold text-emerald-800 text-sm flex items-center gap-2 mb-3">
                  <Trophy className="w-4 h-4 text-emerald-600" />
                  Top 5 สาขาที่มีอัตราผ่านการอบรมสูงสุด (ผู้สมัคร ≥ 5 คน)
                </h3>
                <div className="space-y-2">
                  {topBranches.map((b, idx) => (
                    <div key={b.branchId} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-slate-800 truncate">{b.branchName}</span>
                        <span className="text-slate-400 shrink-0">({b.regionName})</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-slate-600">{b.passedCount}/{b.registeredCount}</span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold">
                          {b.passRate}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-xl border border-amber-200 p-5 shadow-2xs">
                <h3 className="font-extrabold text-amber-800 text-sm flex items-center gap-2 mb-3">
                  <TrendingUp className="w-4 h-4 text-amber-600" />
                  5 สาขาที่มีจำนวนผู้ยังไม่ผ่านการอบรมมากที่สุด (ควรเร่งติดตาม)
                </h3>
                <div className="space-y-2">
                  {needAttentionBranches.map((b, idx) => (
                    <div key={b.branchId} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-800 font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-slate-800 truncate">{b.branchName}</span>
                        <span className="text-slate-400 shrink-0">({b.regionName})</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-amber-700 font-bold">ยังไม่ผ่าน {b.notPassedCount} คน</span>
                        <span className="text-slate-400">({b.passRate}%)</span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleOneClickExport({
                              key: `attn_${b.branchId}`,
                              branchId: b.branchId,
                              label: b.branchName,
                              format: 'xlsx',
                            })
                          }
                          disabled={!!exportingKey}
                          className="px-2 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded font-semibold cursor-pointer"
                        >
                          Export
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 42-Branch Performance Table */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-200 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-800 flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-primary" />
                    <span>
                      ตารางเปรียบเทียบรายสาขา ({filteredBranches.length} / {data?.branches?.length || 0} สาขา)
                    </span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    กดปุ่ม <strong>Excel / CSV</strong> ท้ายแถวเพื่อ 1-Click Export รายชื่อเฉพาะสาขานั้นได้ทันที
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                    <Filter className="w-3.5 h-3.5" /> เงื่อนไข 1-Click Export:
                  </span>
                  <select
                    value={exportStatusFilter}
                    onChange={(e) => setExportStatusFilter(e.target.value)}
                    className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-primary/30"
                  >
                    <option value="all">ผู้สมัครทั้งหมดในสาขา</option>
                    <option value="not_passed">เฉพาะผู้ยังไม่ผ่านการอบรม</option>
                    <option value="passed">เฉพาะผู้ผ่านการอบรมแล้ว</option>
                    <option value="expiring90">เฉพาะใบอนุญาตใกล้หมดอายุ ≤ 90 วัน</option>
                  </select>
                </div>
              </div>

              {/* Filter Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหาชื่อสาขา, รหัสสาขา, ภาค, เบอร์โทร..."
                    className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>

                <select
                  value={selectedRegionId}
                  onChange={(e) => setSelectedRegionId(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  <option value="all">-- ทุกภาค ({data?.regions?.length || 0} ภาค) --</option>
                  {(data?.regions || []).map((r) => (
                    <option key={r.regionId} value={r.regionId}>
                      {r.regionName} ({r.branchCount} สาขา · {r.registeredCount.toLocaleString()} คน)
                    </option>
                  ))}
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  <option value="registered_desc">เรียงตามยอดลงทะเบียนมากสุด</option>
                  <option value="passRate_desc">เรียงตามอัตราผ่านสูงสุด (%)</option>
                  <option value="passRate_asc">เรียงตามอัตราผ่านต่ำสุด (%)</option>
                  <option value="notPassed_desc">เรียงตามผู้ยังไม่ผ่านมากสุด</option>
                  <option value="name_asc">เรียงตามชื่อสาขา (ก-ฮ)</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase">
                    <th className="py-3 px-4 w-10 text-center">#</th>
                    <th className="py-3 px-4">สาขา / ภาค</th>
                    <th className="py-3 px-4 text-right">ลงทะเบียน</th>
                    <th className="py-3 px-4 text-right">ผ่านแล้ว</th>
                    <th className="py-3 px-4 text-right">ยังไม่ผ่าน</th>
                    <th className="py-3 px-4 w-48">อัตราผ่านการอบรม (%)</th>
                    <th className="py-3 px-4 text-right">ครบ 50 ชม.</th>
                    <th className="py-3 px-4 text-right">ใกล้หมดอายุ 90d</th>
                    <th className="py-3 px-4 text-center">1-Click Export สาขา</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBranches.map((b, idx) => {
                    const prStyle = passRateColor(b.passRate);
                    const volWidth = Math.round((b.registeredCount * 100) / maxBranchRegistered);
                    return (
                      <tr key={b.branchId} className="hover:bg-blue-50/30 transition">
                        <td className="py-3 px-4 text-center text-xs text-slate-400 font-semibold">{idx + 1}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <Link
                              to={`/admin/trainees?search=${encodeURIComponent(b.branchName)}`}
                              className="font-bold text-slate-800 hover:text-primary inline-flex items-center gap-1"
                              title="เปิดดูรายชื่อผู้สมัครในหน้าจัดการผู้สมัคร"
                            >
                              {b.branchName}
                              <ExternalLink className="w-3 h-3 text-slate-400" />
                            </Link>
                            {b.branchCode && (
                              <span className="text-[11px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                                {b.branchCode}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {b.regionName}
                            {b.phone ? ` · โทร ${b.phone}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="font-extrabold text-slate-800">{b.registeredCount.toLocaleString()}</div>
                          <div className="w-20 ml-auto h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1">
                            <div className="h-full bg-blue-500 rounded-full" style={{ width: `${volWidth}%` }} />
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-emerald-700">
                          {b.passedCount.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span className="font-bold text-amber-700">{b.notPassedCount.toLocaleString()}</span>
                          {b.partialCount > 0 && (
                            <div className="text-[11px] text-orange-600">1/2 วิชา: {b.partialCount}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className={`font-extrabold ${prStyle.text}`}>{b.passRate}%</span>
                            <span className="text-slate-400">
                              {b.registeredCount > 0 ? `${b.passedCount}/${b.registeredCount}` : '-'}
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${prStyle.bar}`} style={{ width: `${b.passRate}%` }} />
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="font-bold text-indigo-700">{b.completed50hCount.toLocaleString()}</div>
                          <div className="text-[11px] text-slate-400">เฉลี่ย {b.avgHours5y} ชม.</div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold ${
                              b.expiring90dCount > 0
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-slate-100 text-slate-400'
                            }`}
                          >
                            {b.expiring90dCount}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!!exportingKey || b.registeredCount === 0}
                              onClick={() =>
                                void handleOneClickExport({
                                  key: `b_xlsx_${b.branchId}`,
                                  branchId: b.branchId,
                                  label: `สาขา${b.branchName}`,
                                  format: 'xlsx',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-semibold transition cursor-pointer disabled:opacity-40"
                              title={`1-Click Export รายชื่อสาขา${b.branchName} (.xlsx)`}
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              Excel
                            </button>
                            <button
                              type="button"
                              disabled={!!exportingKey || b.registeredCount === 0}
                              onClick={() =>
                                void handleOneClickExport({
                                  key: `b_csv_${b.branchId}`,
                                  branchId: b.branchId,
                                  label: `สาขา${b.branchName}`,
                                  format: 'csv',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-md text-xs font-semibold transition cursor-pointer disabled:opacity-40"
                              title={`1-Click Export รายชื่อสาขา${b.branchName} (.csv)`}
                            >
                              <Download className="w-3.5 h-3.5" />
                              CSV
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Unassigned bucket row for unscoped Admins if any */}
                  {!data?.isBranchScoped &&
                    selectedRegionId === 'all' &&
                    !searchQuery.trim() &&
                    (data?.unassigned?.registeredCount || 0) > 0 && (
                      <tr className="bg-slate-50/80 border-t-2 border-slate-200">
                        <td className="py-3 px-4 text-center text-xs text-slate-400">-</td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-600">ไม่ระบุสาขา / สาขาอื่นๆ</div>
                          <div className="text-xs text-slate-400">ผู้สมัครที่ยังไม่ได้จับคู่กับ 42 สาขาหลัก</div>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-700">
                          {data.unassigned.registeredCount.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-emerald-700">
                          {data.unassigned.passedCount.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-amber-700">
                          {data.unassigned.notPassedCount.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-slate-600">
                          {data.unassigned.passRate}%
                        </td>
                        <td className="py-3 px-4 text-right text-slate-400">-</td>
                        <td className="py-3 px-4 text-right text-slate-400">-</td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            disabled={!!exportingKey}
                            onClick={() =>
                              void handleOneClickExport({
                                key: 'unassigned_xlsx',
                                branchId: -1,
                                label: 'ไม่ระบุสาขา',
                                format: 'xlsx',
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-600 hover:bg-slate-700 text-white rounded-md text-xs font-semibold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" /> Excel
                          </button>
                        </td>
                      </tr>
                    )}

                  {filteredBranches.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-400">
                        ไม่พบข้อมูลสาขาตามเงื่อนไขที่ค้นหา
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
