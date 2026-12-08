import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileUp,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { API_BASE_URL } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import TraineeEditModal from './TraineeEditModal';

export default function OicBatchExportReconcile() {
  const { token, user, canEditMenu } = useAuth();
  const roleLower = (user?.role || '').toLowerCase();
  const canReconcileUpload = canEditMenu ? canEditMenu('oic_batch') : (roleLower === 'superadmin' || roleLower.startsWith('admin'));

  const [activeTab, setActiveTab] = useState('export'); // 'export' | 'reconcile'
  const [filtersMeta, setFiltersMeta] = useState({ years: [], courses: [], branches: [], oicColumns: [] });
  const [notice, setNotice] = useState(null);

  // === Tab 1: Batch Export State ===
  const [year, setYear] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusFilter, setStatusFilter] = useState('passed');
  const [branchId, setBranchId] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [previewData, setPreviewData] = useState({ totalCount: 0, passedCount: 0, uniquePersonsCount: 0, rows: [] });

  // === Tab 2: Reconciliation State ===
  const [recFile, setRecFile] = useState(null);
  const [recYear, setRecYear] = useState('');
  const [recCourseCode, setRecCourseCode] = useState('');
  const [recLoading, setRecLoading] = useState(false);
  const [recExporting, setRecExporting] = useState(false);
  const [recResult, setRecResult] = useState(null);
  const [recBucket, setRecBucket] = useState('missingInOic'); // 'missingInOic' | 'missingInLocal' | 'mismatch' | 'matched'
  const [recSearch, setRecSearch] = useState('');

  // Modal state
  const [editingNationId, setEditingNationId] = useState(null);

  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  useEffect(() => {
    const loadFilters = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/oic-batch/filters`, { headers: authHeaders });
        if (!res.ok) return;
        const json = await res.json();
        setFiltersMeta({
          years: json.years || [],
          courses: json.courses || [],
          branches: json.branches || [],
          oicColumns: json.oicColumns || [],
        });
      } catch {
        // Ignore silent filter preload error
      }
    };
    void loadFilters();
  }, [token]);

  const loadExportPreview = useCallback(async () => {
    setPreviewLoading(true);
    try {
      const params = new URLSearchParams();
      if (year) params.set('year', year);
      if (courseCode) params.set('trainingCourseCode', courseCode);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (statusFilter) params.set('statusFilter', statusFilter);
      if (branchId) params.set('branchId', branchId);

      const res = await fetch(`${API_BASE_URL}/oic-batch/export-preview?${params.toString()}`, {
        headers: authHeaders,
      });
      if (!res.ok) throw new Error('โหลดตัวอย่างข้อมูล คปภ. ไม่สำเร็จ');
      const json = await res.json();
      setPreviewData({
        totalCount: json.totalCount || 0,
        passedCount: json.passedCount || 0,
        uniquePersonsCount: json.uniquePersonsCount || 0,
        rows: json.rows || [],
      });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'เกิดข้อผิดพลาดในการโหลดตัวอย่างข้อมูล' });
    } finally {
      setPreviewLoading(false);
    }
  }, [year, courseCode, dateFrom, dateTo, statusFilter, branchId, token]);

  useEffect(() => {
    void loadExportPreview();
  }, [loadExportPreview]);

  const handleExportBatch = async (format) => {
    if (exporting) return;
    setExporting(true);
    setNotice(null);
    try {
      const params = new URLSearchParams();
      if (year) params.set('year', year);
      if (courseCode) params.set('trainingCourseCode', courseCode);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (statusFilter) params.set('statusFilter', statusFilter);
      if (branchId) params.set('branchId', branchId);
      params.set('format', format);

      const res = await fetch(`${API_BASE_URL}/oic-batch/export?${params.toString()}`, {
        headers: authHeaders,
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || 'ส่งออกไฟล์ คปภ. ไม่สำเร็จ');
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
      const fileName = match ? decodeURIComponent(match[1]) : `OIC_eLicensing_Batch.${format}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({ type: 'success', text: `ส่งออกไฟล์ ${fileName} สำเร็จแล้ว (${previewData.totalCount.toLocaleString()} รายการ)` });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'ส่งออกไฟล์ไม่สำเร็จ' });
    } finally {
      setExporting(false);
    }
  };

  const handleRunReconcile = async (e) => {
    e.preventDefault();
    if (!recFile) {
      setNotice({ type: 'error', text: 'กรุณาเลือกไฟล์ยืนยันผลจาก คปภ. (.xlsx หรือ .csv)' });
      return;
    }
    setRecLoading(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', recFile);
      if (recCourseCode) fd.append('trainingCourseCode', recCourseCode);
      if (recYear) fd.append('year', recYear);

      const res = await fetch(`${API_BASE_URL}/oic-batch/reconcile`, {
        method: 'POST',
        headers: authHeaders,
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || 'ตรวจเทียบผลไม่สำเร็จ');
      }
      setRecResult(json);
      if ((json.summary?.missingInOicCount || 0) > 0) setRecBucket('missingInOic');
      else if ((json.summary?.missingInLocalCount || 0) > 0) setRecBucket('missingInLocal');
      else if ((json.summary?.mismatchCount || 0) > 0) setRecBucket('mismatch');
      else setRecBucket('matched');
      setNotice({ type: 'success', text: 'ตรวจเทียบผลกับไฟล์ คปภ. สำเร็จแล้ว' });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'เกิดข้อผิดพลาดในการตรวจเทียบผล' });
    } finally {
      setRecLoading(false);
    }
  };

  const handleExportGapReport = async () => {
    if (!recResult || recExporting) return;
    setRecExporting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/oic-batch/reconcile/export`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify(recResult),
      });
      if (!res.ok) throw new Error('ส่งออกรายงานส่วนต่างไม่สำเร็จ');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `OIC_Reconciliation_Report.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({ type: 'success', text: 'ดาวน์โหลดรายงานส่วนต่าง (.xlsx) เรียบร้อยแล้ว' });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'ส่งออกรายงานไม่สำเร็จ' });
    } finally {
      setRecExporting(false);
    }
  };

  const currentBucketRows = (recResult?.[recBucket] || []).filter((r) => {
    if (!recSearch.trim()) return true;
    const q = recSearch.trim().toLowerCase();
    return (
      (r.nationId || '').toLowerCase().includes(q) ||
      (r.localName || '').toLowerCase().includes(q) ||
      (r.oicName || '').toLowerCase().includes(q) ||
      (r.localLicenseNo || '').toLowerCase().includes(q) ||
      (r.oicLicenseNo || '').toLowerCase().includes(q) ||
      (r.note || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-primary flex items-center gap-2.5">
            <FileCheck2 className="w-7 h-7 text-emerald-600" />
            ส่งออกไฟล์รูปแบบ คปภ. e-Licensing &amp; ตรวจเทียบผล
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            ส่งออกรายชื่อผู้ผ่านอบรมพร้อมรหัสประกาศ/รหัสหลักสูตร คปภ. ได้ทันที และตรวจเทียบกับไฟล์ยืนยันผลจาก คปภ. เพื่อหาเคสตกหล่น
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === 'export' ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            ส่งออกไฟล์ คปภ.
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reconcile')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === 'reconcile' ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileUp className="w-4 h-4 text-indigo-600" />
            ตรวจเทียบผล คปภ.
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

      {/* TAB 1: BATCH EXPORT */}
      {activeTab === 'export' && (
        <div className="space-y-5">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">ปีที่อบรม</label>
              <select
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- ทุกปี --</option>
                {filtersMeta.years.map((y) => (
                  <option key={y} value={y}>
                    พ.ศ. {y + 543} ({y})
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">รหัสหลักสูตร / วิชา</label>
              <select
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- ทุกหลักสูตร --</option>
                {filtersMeta.courses.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} {c.curriculumCode ? `(${c.curriculumCode})` : ''} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">วันที่ Stamp ตั้งแต่</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">ถึงวันที่</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">สถานะผลอบรม</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="passed">เฉพาะผู้ผ่านอบรม (แนะนำ)</option>
                <option value="all">ทั้งหมด (ผ่าน + ไม่ผ่าน)</option>
              </select>
            </div>

            {filtersMeta.branches.length > 1 && (
              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">สาขา</label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- ทุกสาขา --</option>
                  {filtersMeta.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="lg:col-span-4 flex flex-wrap items-center gap-2 justify-end">
              <button
                type="button"
                onClick={() => void loadExportPreview()}
                className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${previewLoading ? 'animate-spin' : ''}`} />
                อัปเดตตัวอย่าง
              </button>
              <button
                type="button"
                disabled={exporting || previewData.totalCount === 0}
                onClick={() => void handleExportBatch('xlsx')}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                Export คปภ. (.xlsx)
              </button>
              <button
                type="button"
                disabled={exporting || previewData.totalCount === 0}
                onClick={() => void handleExportBatch('csv')}
                className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                Export CSV (UTF-8)
              </button>
            </div>
          </div>

          {/* Summary Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-500">รายการที่เข้าเงื่อนไข</div>
              <div className="text-2xl font-extrabold text-primary mt-0.5">{previewData.totalCount.toLocaleString()}</div>
            </div>
            <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-200">
              <div className="text-xs text-emerald-700 font-semibold">ผ่านเกณฑ์อบรม</div>
              <div className="text-2xl font-extrabold text-emerald-800 mt-0.5">{previewData.passedCount.toLocaleString()}</div>
            </div>
            <div className="bg-blue-50 p-4 rounded-xl border border-blue-200">
              <div className="text-xs text-blue-700 font-semibold">จำนวนผู้อบรมไม่ซ้ำคน</div>
              <div className="text-2xl font-extrabold text-blue-900 mt-0.5">{previewData.uniquePersonsCount.toLocaleString()}</div>
            </div>
          </div>

          {/* Preview Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600 flex justify-between">
              <span>ตัวอย่างโครงสร้างไฟล์ e-Licensing (แสดงสูงสุด 200 รายการแรก)</span>
              <span>คอลัมน์รหัส 13 หลักและใบอนุญาตจัดรูปแบบเป็น Text อัตโนมัติ</span>
            </div>
            {previewLoading ? (
              <div className="py-12 text-center text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto mb-2" />
                กำลังโหลดข้อมูล...
              </div>
            ) : previewData.rows.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-sm">ไม่พบข้อมูลตามเงื่อนไขที่เลือก</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3 text-left">#</th>
                      <th className="py-2.5 px-3 text-left">เลขบัตรประชาชน</th>
                      <th className="py-2.5 px-3 text-left">ชื่อ-นามสกุล</th>
                      <th className="py-2.5 px-3 text-left">เลขใบอนุญาต</th>
                      <th className="py-2.5 px-3 text-left">รหัสประกาศ</th>
                      <th className="py-2.5 px-3 text-left">รหัสหลักสูตร คปภ.</th>
                      <th className="py-2.5 px-3 text-left">รหัสวิชา คปภ.</th>
                      <th className="py-2.5 px-3 text-center">ชม.</th>
                      <th className="py-2.5 px-3 text-left">วันที่อบรม</th>
                      <th className="py-2.5 px-3 text-left">ผล</th>
                      <th className="py-2.5 px-3 text-left">สาขา</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewData.rows.map((r) => (
                      <tr key={r.trainingResultId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 text-slate-400">{r.seq}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">{r.nationId}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-800">{r.fullName || '-'}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-700">{r.licenseNo || '-'}</td>
                        <td className="py-2.5 px-3 font-mono text-indigo-700">{r.announcementCode || '-'}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-primary">{r.curriculumCode || r.trainingCourseCode || '-'}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{r.oicCourseCode || '-'}</td>
                        <td className="py-2.5 px-3 text-center">{r.hours > 0 ? r.hours : '-'}</td>
                        <td className="py-2.5 px-3">{r.trainingDateDisplay}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold ${
                              r.isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {r.trainingStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{r.branchName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: OIC RECONCILIATION */}
      {activeTab === 'reconcile' && (
        <div className="space-y-5">
          {!canReconcileUpload ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-amber-900 flex items-center gap-3">
              <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0" />
              <div>
                <div className="font-bold text-sm">เฉพาะผู้ดูแลระบบ (Admin / Superadmin) เท่านั้นที่สามารถนำเข้าไฟล์เทียบผล คปภ. ได้</div>
                <div className="text-xs mt-1">ผู้จัดการสาขา / Viewer สามารถใช้งานแท็บ "ส่งออกไฟล์ คปภ." เพื่อดูและดาวน์โหลดข้อมูลเฉพาะสาขาได้ครับ</div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleRunReconcile} className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ไฟล์ยืนยันผลจาก คปภ. / e-Licensing (.xlsx หรือ .csv)
                  </label>
                  <input
                    type="file"
                    accept=".xlsx,.csv"
                    onChange={(e) => setRecFile(e.target.files?.[0] || null)}
                    className="w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-bold border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">เทียบเฉพาะปี (ไม่บังคับ)</label>
                  <select
                    value={recYear}
                    onChange={(e) => setRecYear(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">-- ทุกปี --</option>
                    {filtersMeta.years.map((y) => (
                      <option key={y} value={y}>
                        พ.ศ. {y + 543} ({y})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">เทียบเฉพาะรหัสหลักสูตร</label>
                  <select
                    value={recCourseCode}
                    onChange={(e) => setRecCourseCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">-- ทุกหลักสูตร --</option>
                    {filtersMeta.courses.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} {c.curriculumCode ? `(${c.curriculumCode})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-500">
                  ระบบตรวจจับหัวคอลัมน์อัตโนมัติ (เลขประจำตัวประชาชน, ชื่อ-นามสกุล, เลขใบอนุญาต, รหัสหลักสูตร, สถานะ, วันที่อบรม)
                </span>
                <button
                  type="submit"
                  disabled={recLoading || !recFile}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {recLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  เริ่มตรวจเทียบผลกับฐานข้อมูล
                </button>
              </div>
            </form>
          )}

          {recResult && (
            <div className="space-y-4">
              {/* Reconciliation Summary KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setRecBucket('missingInOic')}
                  className={`text-left p-4 rounded-xl border bg-rose-50 border-rose-200 text-rose-900 cursor-pointer ${
                    recBucket === 'missingInOic' ? 'ring-2 ring-rose-500' : ''
                  }`}
                >
                  <div className="text-xs font-bold">ตกหล่นในไฟล์ คปภ.</div>
                  <div className="text-2xl font-extrabold mt-1">{recResult.summary?.missingInOicCount ?? 0}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">ผ่านในระบบแล้ว แต่ไม่พบใน คปภ.</div>
                </button>

                <button
                  type="button"
                  onClick={() => setRecBucket('missingInLocal')}
                  className={`text-left p-4 rounded-xl border bg-amber-50 border-amber-200 text-amber-900 cursor-pointer ${
                    recBucket === 'missingInLocal' ? 'ring-2 ring-amber-500' : ''
                  }`}
                >
                  <div className="text-xs font-bold">มีใน คปภ. แต่ยังไม่ Stamp</div>
                  <div className="text-2xl font-extrabold mt-1">{recResult.summary?.missingInLocalCount ?? 0}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">พบใน คปภ. แต่ยังไม่มีในระบบ</div>
                </button>

                <button
                  type="button"
                  onClick={() => setRecBucket('mismatch')}
                  className={`text-left p-4 rounded-xl border bg-purple-50 border-purple-200 text-purple-900 cursor-pointer ${
                    recBucket === 'mismatch' ? 'ring-2 ring-purple-500' : ''
                  }`}
                >
                  <div className="text-xs font-bold">ข้อมูลไม่ตรงกัน (Mismatch)</div>
                  <div className="text-2xl font-extrabold mt-1">{recResult.summary?.mismatchCount ?? 0}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">เลขใบอนุญาต / รหัส / สถานะต่างกัน</div>
                </button>

                <button
                  type="button"
                  onClick={() => setRecBucket('matched')}
                  className={`text-left p-4 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-900 cursor-pointer ${
                    recBucket === 'matched' ? 'ring-2 ring-emerald-500' : ''
                  }`}
                >
                  <div className="text-xs font-bold">ตรงกันสมบูรณ์</div>
                  <div className="text-2xl font-extrabold mt-1">{recResult.summary?.matchedCount ?? 0}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    ระบบ {recResult.summary?.localTotal ?? 0} vs คปภ. {recResult.summary?.oicFileTotal ?? 0} คน
                  </div>
                </button>
              </div>

              {/* Search + Download Gap Report */}
              <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={recSearch}
                    onChange={(e) => setRecSearch(e.target.value)}
                    placeholder="ค้นหาในรายการที่เลือก (เลขบัตร / ชื่อ / เลขใบอนุญาต / หมายเหตุ)..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  disabled={recExporting}
                  onClick={() => void handleExportGapReport()}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {recExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  ดาวน์โหลดรายงานส่วนต่าง (.xlsx)
                </button>
              </div>

              {/* Results Table */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                {currentBucketRows.length === 0 ? (
                  <div className="py-12 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                    <span>ไม่มีรายการในหมวดนี้</span>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-3 px-3 text-left">เลขบัตรประชาชน</th>
                          <th className="py-3 px-3 text-left">ชื่อ (ระบบ vs คปภ.)</th>
                          <th className="py-3 px-3 text-left">ใบอนุญาต (ระบบ vs คปภ.)</th>
                          <th className="py-3 px-3 text-left">รหัสหลักสูตร (ระบบ vs คปภ.)</th>
                          <th className="py-3 px-3 text-left">สถานะ (ระบบ vs คปภ.)</th>
                          <th className="py-3 px-3 text-left">หมายเหตุ</th>
                          <th className="py-3 px-3 text-right">จัดการ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {currentBucketRows.map((row, idx) => (
                          <tr key={`${row.nationId}_${idx}`} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-800">{row.nationId}</td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-800">{row.localName || '-'}</div>
                              {row.oicName && row.oicName !== row.localName && (
                                <div className="text-indigo-700">คปภ.: {row.oicName}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono">
                              <div>{row.localLicenseNo || '-'}</div>
                              {row.oicLicenseNo && <div className="text-slate-500">คปภ.: {row.oicLicenseNo}</div>}
                            </td>
                            <td className="py-2.5 px-3 font-mono">
                              <div>{row.localCourseCode || '-'}</div>
                              {row.oicCourseCode && <div className="text-slate-500">คปภ.: {row.oicCourseCode}</div>}
                            </td>
                            <td className="py-2.5 px-3">
                              <div>{row.localStatus || '-'}</div>
                              {row.oicStatus && <div className="text-slate-500">คปภ.: {row.oicStatus}</div>}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 max-w-xs">{row.note}</td>
                            <td className="py-2.5 px-3 text-right">
                              {recBucket !== 'missingInLocal' ? (
                                <button
                                  type="button"
                                  onClick={() => setEditingNationId(row.nationId)}
                                  className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                                >
                                  เปิดแฟ้ม
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                                  <AlertCircle className="w-3.5 h-3.5" /> รอตรวจ Stamp
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {editingNationId && (
        <TraineeEditModal
          nationId={editingNationId}
          onClose={() => setEditingNationId(null)}
        />
      )}
    </div>
  );
}
