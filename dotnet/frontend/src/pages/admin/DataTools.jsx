import { useState, useEffect, useCallback, useMemo } from 'react';
import { API_BASE_URL } from '../../config/api';
import { useAuth } from '../../context/AuthContext';

function getAuthHeaders(includeJson = false) {
  const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (includeJson) headers['Content-Type'] = 'application/json';
  return headers;
}

export default function DataTools() {
  const { canEditMenu } = useAuth();
  const canEditDataTools = canEditMenu ? canEditMenu('data_tools') : true;
  const [activeTab, setActiveTab] = useState('partial'); // 'partial' | 'duplicates'
  const [toast, setToast] = useState(null); // { type: 'success'|'error', text }

  // ============================================================
  // TAB 1: PARTIAL PASS (ผ่าน 1/2 วิชา) STATE
  // ============================================================
  const [ppLoading, setPpLoading] = useState(false);
  const [ppStatus, setPpStatus] = useState('pending');
  const [ppCourse, setPpCourse] = useState('');
  const [ppSearch, setPpSearch] = useState('');
  const [ppPage, setPpPage] = useState(1);
  const [ppData, setPpData] = useState({
    summary: { pendingCount: 0, resolvedCount: 0, skippedCount: 0, totalCount: 0 },
    courses: [],
    allRenewCourses: [],
    pagination: { total: 0, page: 1, pageSize: 50, totalPages: 1 },
    items: []
  });
  // Map of rowId -> Set<courseId> selected by admin
  const [selectedSubjectsMap, setSelectedSubjectsMap] = useState({});
  const [busyRowId, setBusyRowId] = useState(null);
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [extraPickerRowId, setExtraPickerRowId] = useState(null);

  // ============================================================
  // TAB 2: DATA DEDUPLICATION STATE
  // ============================================================
  const [dupLoading, setDupLoading] = useState(false);
  const [dupType, setDupType] = useState('all');
  const [dupSearch, setDupSearch] = useState('');
  const [dupData, setDupData] = useState({
    summary: {
      duplicateNameGroups: 0,
      duplicateEmailGroups: 0,
      duplicatePhoneGroups: 0,
      duplicateLicenseGroups: 0,
      invalidIdGroups: 0,
      placeholderLicenseRecordCount: 0,
      totalGroups: 0
    },
    groups: []
  });
  const [cleaningPlaceholders, setCleaningPlaceholders] = useState(false);

  // Quick-Fix Modal State
  const [editModal, setEditModal] = useState(null); // person card object
  const [editForm, setEditForm] = useState({ firstNameTh: '', lastNameTh: '', emailAlt: '', phoneOtp: '', licenseNo: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  // Merge Modal State
  const [mergeModal, setMergeModal] = useState(null); // group object
  const [mergePrimaryId, setMergePrimaryId] = useState('');
  const [mergeDupId, setMergeDupId] = useState('');
  const [merging, setMerging] = useState(false);

  const showToast = (type, text) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast(prev => (prev?.text === text ? null : prev));
    }, 6000);
  };

  // Fetch Tab 1: Partial Passes
  const fetchPartialPasses = useCallback(async (opts = {}) => {
    const st = opts.status ?? ppStatus;
    const crs = opts.courseName ?? ppCourse;
    const q = opts.search ?? ppSearch;
    const pg = opts.page ?? ppPage;

    setPpLoading(true);
    try {
      const params = new URLSearchParams({
        status: st,
        page: String(pg),
        pageSize: '50'
      });
      if (crs) params.set('courseName', crs);
      if (q.trim()) params.set('search', q.trim());

      const res = await fetch(`${API_BASE_URL}/datatools/partial-passes?${params.toString()}`, {
        headers: getAuthHeaders()
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'ไม่สามารถโหลดรายการผ่าน 1/2 วิชาได้');
      setPpData(json);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setPpLoading(false);
    }
  }, [ppStatus, ppCourse, ppSearch, ppPage]);

  // Fetch Tab 2: Duplicates
  const fetchDuplicates = useCallback(async (typeOverride) => {
    const t = typeOverride ?? dupType;
    setDupLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/datatools/duplicates?type=${encodeURIComponent(t)}`, {
        headers: getAuthHeaders()
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'ไม่สามารถสแกนข้อมูลซ้ำได้');
      setDupData(json);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setDupLoading(false);
    }
  }, [dupType]);

  // Initial load for both badges
  useEffect(() => {
    void fetchPartialPasses();
  }, [ppStatus, ppCourse, ppPage]);

  useEffect(() => {
    void fetchDuplicates();
  }, [dupType]);

  // Toggle subject selection for a partial pass row
  const toggleRowSubject = (rowId, courseId) => {
    setSelectedSubjectsMap(prev => {
      const next = { ...prev };
      const cur = new Set(next[rowId] || []);
      if (cur.has(courseId)) cur.delete(courseId);
      else cur.add(courseId);
      if (cur.size === 0) delete next[rowId];
      else next[rowId] = Array.from(cur);
      return next;
    });
  };

  const handleResolveSingle = async (row, action = 'confirm') => {
    const selectedIds = selectedSubjectsMap[row.id] || [];
    if (action === 'confirm' && selectedIds.length === 0) {
      showToast('error', 'กรุณาคลิกเลือกรายวิชาที่ผ่านอย่างน้อย 1 วิชา ก่อนกดยืนยัน');
      return;
    }
    if (action === 'mark_failed') {
      if (!window.confirm(`ยืนยันเปลี่ยนสถานะของ "${row.fullName}" (${row.nationId}) เป็น "ไม่ผ่าน (ยืนยันแล้ว)" ใช่หรือไม่?`)) return;
    }
    if (action === 'revert') {
      if (!window.confirm(`ต้องการย้อนสถานะของ "${row.fullName}" กลับเป็น "ผ่าน (1/2 วิชา)" ใช่หรือไม่?`)) return;
    }

    setBusyRowId(row.id);
    try {
      const res = await fetch(`${API_BASE_URL}/datatools/partial-passes/${row.id}/resolve`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          passedCourseIds: selectedIds,
          action
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'ดำเนินการไม่สำเร็จ');

      setSelectedSubjectsMap(prev => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      showToast('success', `${row.fullName}: ${json.message}${json.inserted5y > 0 ? ` (+${json.inserted5y} วิชาเข้าประวัติ 5 ปี)` : ''}`);
      await fetchPartialPasses();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusyRowId(null);
    }
  };

  const selectedBatchRows = useMemo(() => {
    return Object.entries(selectedSubjectsMap)
      .filter(([, ids]) => Array.isArray(ids) && ids.length > 0)
      .map(([idStr, ids]) => ({ id: Number(idStr), passedCourseIds: ids, action: 'confirm' }));
  }, [selectedSubjectsMap]);

  const handleBatchResolve = async () => {
    if (selectedBatchRows.length === 0) return;
    if (!window.confirm(`ยืนยันการ Stamp รายวิชาที่ผ่านแบบกลุ่ม จำนวน ${selectedBatchRows.length} รายการ ใช่หรือไม่?`)) return;

    setBatchSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/datatools/partial-passes/batch-resolve`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ items: selectedBatchRows })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'ดำเนินการแบบกลุ่มไม่สำเร็จ');

      setSelectedSubjectsMap({});
      showToast('success', json.message);
      await fetchPartialPasses();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBatchSubmitting(false);
    }
  };

  // Tab 2 helpers
  const filteredDupGroups = useMemo(() => {
    const q = dupSearch.trim().toLowerCase();
    if (!q) return dupData.groups || [];
    return (dupData.groups || []).filter(g => {
      if ((g.label || '').toLowerCase().includes(q) || (g.groupKey || '').toLowerCase().includes(q)) return true;
      return (g.members || []).some(m =>
        (m.nationId || '').toLowerCase().includes(q) ||
        (m.fullName || '').toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q) ||
        (m.licenseNo || '').toLowerCase().includes(q)
      );
    });
  }, [dupData.groups, dupSearch]);

  const openEditModal = (member) => {
    setEditModal(member);
    setEditForm({
      firstNameTh: member.firstNameTh || '',
      lastNameTh: member.lastNameTh || '',
      emailAlt: member.email || member.userEmail || '',
      phoneOtp: member.phone || '',
      licenseNo: member.licenseNo || ''
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editModal) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`${API_BASE_URL}/datatools/person/${encodeURIComponent(editModal.nationId)}/quick-fix`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          firstNameTh: editForm.firstNameTh,
          lastNameTh: editForm.lastNameTh,
          emailAlt: editForm.emailAlt,
          phoneOtp: editForm.phoneOtp,
          licenseNo: editForm.licenseNo,
          syncAdminUserEmail: true,
          syncRegister: true
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'บันทึกข้อมูลไม่สำเร็จ');

      setEditModal(null);
      showToast('success', `${editModal.nationId}: ${json.message}`);
      await fetchDuplicates();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const openMergeModal = (group) => {
    const distinctMembers = [];
    const seen = new Set();
    for (const m of group.members || []) {
      if (m.nationId && !seen.has(m.nationId)) {
        seen.add(m.nationId);
        distinctMembers.push(m);
      }
    }
    if (distinctMembers.length < 2) {
      showToast('error', 'ต้องมีเลขบัตรประชาชนอย่างน้อย 2 โปรไฟล์จึงจะรวมโปรไฟล์ได้');
      return;
    }
    // Auto-rank: prefer valid Thai ID + most total linked records
    const score = (m) =>
      (m.isValidThaiId ? 1000 : 0) +
      (m.trainingResultsCount || 0) * 10 +
      (m.trainings5yCount || 0) * 5 +
      (m.coursesCount || 0) * 3 +
      (m.registrationsCount || 0) * 2 +
      (m.documentsCount || 0);
    const sorted = [...distinctMembers].sort((a, b) => score(b) - score(a));
    setMergeModal({ ...group, distinctMembers: sorted });
    setMergePrimaryId(sorted[0].nationId);
    setMergeDupId(sorted[1].nationId);
  };

  const handleConfirmMerge = async () => {
    if (!mergePrimaryId || !mergeDupId || mergePrimaryId === mergeDupId) {
      showToast('error', 'กรุณาเลือกโปรไฟล์หลักและโปรไฟล์ซ้ำที่ต่างกัน');
      return;
    }
    if (!window.confirm(
      `ยืนยันรวมข้อมูลทั้งหมดจากเลขบัตร ${mergeDupId} เข้าสู่เลขบัตรหลัก ${mergePrimaryId} และลบโปรไฟล์ซ้ำ ${mergeDupId} ออกใช่หรือไม่?\n(การกระทำนี้จะย้ายข้อมูลการสมัคร หลักสูตร ผลอบรม ประวัติ 5 ปี และรูปภาพทั้งหมดไปที่เลขบัตรหลัก)`
    )) return;

    setMerging(true);
    try {
      const res = await fetch(`${API_BASE_URL}/datatools/merge-persons`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          primaryNationId: mergePrimaryId,
          duplicateNationId: mergeDupId,
          deleteDuplicateProfile: true
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'รวมโปรไฟล์ไม่สำเร็จ');

      setMergeModal(null);
      showToast('success', json.message);
      await fetchDuplicates();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setMerging(false);
    }
  };

  const handleCleanPlaceholderLicenses = async () => {
    const cnt = dupData.summary?.placeholderLicenseRecordCount || 0;
    if (cnt === 0) return;
    if (!window.confirm(`ยืนยันล้างเลขใบอนุญาตค่าเริ่มต้นที่ไม่ถูกต้อง (เช่น 0, 0000000000, 6804000000.0) ทั้งหมด ${cnt} รายการให้เป็นค่าว่างใช่หรือไม่?`)) return;

    setCleaningPlaceholders(true);
    try {
      const res = await fetch(`${API_BASE_URL}/datatools/fix-placeholder-licenses`, {
        method: 'POST',
        headers: getAuthHeaders(true)
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'ล้างข้อมูลไม่สำเร็จ');
      showToast('success', json.message);
      await fetchDuplicates();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setCleaningPlaceholders(false);
    }
  };

  const courseNameById = useMemo(() => {
    const map = {};
    for (const c of ppData.allRenewCourses || []) map[c.id] = c.name;
    return map;
  }, [ppData.allRenewCourses]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#003B6F] flex items-center gap-3">
            <i className="fas fa-tools text-[#ffc107]"></i>
            เครื่องมือเคลียร์ผลอบรม (1/2 วิชา) &amp; จัดการข้อมูลซ้ำซ้อน
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            ยืนยันรายวิชาที่ผ่านสำหรับเคสผ่าน 1/2 วิชาเพื่อ Stamp ลงประวัติ 5 ปี และตรวจสอบ/รวม/แก้ไขข้อมูลผู้สมัครที่ซ้ำซ้อนในระบบ
          </p>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className={`px-4 py-3 rounded-lg border flex items-center justify-between shadow-sm text-sm ${
          toast.type === 'success'
            ? 'bg-green-50 border-green-300 text-green-800'
            : 'bg-red-50 border-red-300 text-red-800'
        }`}>
          <div className="flex items-center gap-2 font-medium">
            <i className={`fas ${toast.type === 'success' ? 'fa-check-circle text-green-600' : 'fa-exclamation-circle text-red-600'}`}></i>
            <span>{toast.text}</span>
          </div>
          <button onClick={() => setToast(null)} className="text-gray-500 hover:text-gray-800 ml-4">
            <i className="fas fa-times"></i>
          </button>
        </div>
      )}

      {/* Main Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-0">
        <button
          onClick={() => setActiveTab('partial')}
          className={`px-5 py-3 font-semibold text-sm rounded-t-lg border-b-2 transition flex items-center gap-2 ${
            activeTab === 'partial'
              ? 'bg-white border-[#003B6F] text-[#003B6F] shadow-sm'
              : 'bg-gray-100 border-transparent text-gray-600 hover:bg-gray-200'
          }`}
        >
          <i className="fas fa-clipboard-check"></i>
          <span>1. เคลียร์รายการผ่าน (1/2 วิชา)</span>
          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
            ppData.summary.pendingCount > 0 ? 'bg-amber-500 text-white' : 'bg-green-600 text-white'
          }`}>
            รอเคลียร์ {ppData.summary.pendingCount}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('duplicates')}
          className={`px-5 py-3 font-semibold text-sm rounded-t-lg border-b-2 transition flex items-center gap-2 ${
            activeTab === 'duplicates'
              ? 'bg-white border-[#003B6F] text-[#003B6F] shadow-sm'
              : 'bg-gray-100 border-transparent text-gray-600 hover:bg-gray-200'
          }`}
        >
          <i className="fas fa-clone"></i>
          <span>2. ตรวจสอบ &amp; รวมข้อมูลซ้ำซ้อน (Deduplication)</span>
          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
            dupData.summary.totalGroups > 0 ? 'bg-rose-600 text-white' : 'bg-green-600 text-white'
          }`}>
            พบ {dupData.summary.totalGroups} กลุ่ม
          </span>
        </button>
      </div>

      {/* ================================================================== */}
      {/* TAB 1 CONTENT: PARTIAL PASSES (1/2 วิชา)                           */}
      {/* ================================================================== */}
      {activeTab === 'partial' && (
        <div className="space-y-4">
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-amber-200 p-4 shadow-sm">
              <div className="text-xs font-semibold text-amber-700">รอเคลียร์ (ผ่าน 1/2 วิชา)</div>
              <div className="text-2xl font-bold text-amber-600 mt-1">{ppData.summary.pendingCount}</div>
            </div>
            <div className="bg-white rounded-xl border border-green-200 p-4 shadow-sm">
              <div className="text-xs font-semibold text-green-700">ยืนยันวิชา &amp; Stamp แล้ว</div>
              <div className="text-2xl font-bold text-green-600 mt-1">{ppData.summary.resolvedCount}</div>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
              <div className="text-xs font-semibold text-gray-600">ระบุเป็นไม่ผ่าน</div>
              <div className="text-2xl font-bold text-gray-700 mt-1">{ppData.summary.skippedCount}</div>
            </div>
            <div className="bg-white rounded-xl border border-blue-200 p-4 shadow-sm">
              <div className="text-xs font-semibold text-blue-700">รายการเคส 1/2 ทั้งหมด</div>
              <div className="text-2xl font-bold text-[#003B6F] mt-1">{ppData.summary.totalCount}</div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">สถานะรายการ</label>
              <select
                value={ppStatus}
                onChange={e => { setPpStatus(e.target.value); setPpPage(1); }}
                className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
              >
                <option value="pending">รอเคลียร์ (ผ่าน 1/2 วิชา)</option>
                <option value="resolved">ยืนยันวิชาแล้ว</option>
                <option value="skipped">ไม่ผ่าน (ยืนยันแล้ว)</option>
                <option value="all">ทั้งหมด</option>
              </select>
            </div>

            <div className="min-w-[240px] flex-1 max-w-md">
              <label className="block text-xs font-semibold text-gray-600 mb-1">กรองตามรอบหลักสูตร</label>
              <select
                value={ppCourse}
                onChange={e => { setPpCourse(e.target.value); setPpPage(1); }}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
              >
                <option value="">-- ทุกรอบหลักสูตร ({ppData.courses.length} รอบ) --</option>
                {ppData.courses.map((c, idx) => (
                  <option key={idx} value={c.courseName}>
                    {c.courseName} ({c.trainingDate}) — รอเคลียร์ {c.pending}/{c.total}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-semibold text-gray-600 mb-1">ค้นหา (เลขบัตร / ชื่อ / ใบอนุญาต / ชื่อวิชา)</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={ppSearch}
                  onChange={e => setPpSearch(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { setPpPage(1); void fetchPartialPasses({ page: 1 }); } }}
                  placeholder="พิมพ์คำค้นหาแล้วกด Enter..."
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
                />
                <button
                  onClick={() => { setPpPage(1); void fetchPartialPasses({ page: 1 }); }}
                  className="px-4 py-2 bg-[#003B6F] text-white rounded-lg text-sm font-semibold hover:bg-[#00284d] shrink-0"
                >
                  <i className="fas fa-search mr-1"></i> ค้นหา
                </button>
              </div>
            </div>
          </div>

          {/* Batch Action Banner */}
          {canEditDataTools && selectedBatchRows.length > 0 && (
            <div className="bg-[#003B6F] text-white rounded-xl p-4 shadow-md flex flex-wrap items-center justify-between gap-3 sticky top-2 z-20">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <i className="fas fa-layer-group text-[#ffc107] text-lg"></i>
                <span>เลือกวิชาที่ผ่านไว้แล้ว <strong className="text-[#ffc107] text-base">{selectedBatchRows.length}</strong> รายการ</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSelectedSubjectsMap({})}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold"
                >
                  ล้างการเลือก
                </button>
                <button
                  onClick={handleBatchResolve}
                  disabled={batchSubmitting}
                  className="px-4 py-2 rounded-lg bg-[#ffc107] text-[#003B6F] hover:bg-amber-300 text-sm font-bold shadow flex items-center gap-2 disabled:opacity-60"
                >
                  <i className={`fas ${batchSubmitting ? 'fa-spinner fa-spin' : 'fa-check-double'}`}></i>
                  {batchSubmitting ? 'กำลังบันทึก...' : `ยืนยัน & Stamp ทั้งหมด (${selectedBatchRows.length} รายการ)`}
                </button>
              </div>
            </div>
          )}

          {/* Table */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            {ppLoading ? (
              <div className="p-12 text-center text-gray-500">
                <i className="fas fa-spinner fa-spin text-2xl text-[#003B6F] mb-2"></i>
                <div>กำลังโหลดรายการผลอบรม 1/2 วิชา...</div>
              </div>
            ) : ppData.items.length === 0 ? (
              <div className="p-12 text-center text-gray-500">
                <i className="fas fa-check-circle text-4xl text-green-500 mb-2"></i>
                <div className="font-semibold text-gray-700">ไม่พบรายการตามเงื่อนไขที่เลือก</div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-gray-50 text-gray-700 border-b border-gray-200 text-xs uppercase">
                    <tr>
                      <th className="px-4 py-3 w-[230px]">ผู้เข้าอบรม</th>
                      <th className="px-4 py-3 w-[220px]">รอบหลักสูตร / วันที่</th>
                      <th className="px-4 py-3">คลิกเลือกรายวิชาที่สอบผ่านจริง (เพื่อ Stamp ลงประวัติ 5 ปี)</th>
                      <th className="px-4 py-3 w-[190px] text-right">ดำเนินการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {ppData.items.map(row => {
                      const selectedIds = selectedSubjectsMap[row.id] || [];
                      const extraSelected = selectedIds.filter(id => !(row.candidateSubjects || []).some(c => c.courseId === id));
                      const isBusy = busyRowId === row.id;

                      return (
                        <tr key={row.id} className={`hover:bg-blue-50/30 ${selectedIds.length > 0 ? 'bg-amber-50/40' : ''}`}>
                          {/* Trainee Info */}
                          <td className="px-4 py-3 align-top">
                            <div className="font-bold text-gray-900">{row.fullName || '-'}</div>
                            <div className="text-xs font-mono text-gray-600 mt-0.5">{row.nationId}</div>
                            {row.licenseNo && (
                              <div className="text-xs text-gray-500">ใบอนุญาต: {row.licenseNo}</div>
                            )}
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {!row.personExists && (
                                <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[11px] font-semibold">
                                  ไม่พบโปรไฟล์ใน person
                                </span>
                              )}
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[11px]">
                                ประวัติ 5 ปี: {row.existing5yCount} วิชา
                              </span>
                            </div>
                          </td>

                          {/* Course Info */}
                          <td className="px-4 py-3 align-top">
                            <div className="font-semibold text-[#003B6F] text-xs leading-snug">{row.trainingCourseName}</div>
                            <div className="text-xs text-gray-600 mt-1">
                              <i className="far fa-calendar-alt mr-1"></i>{row.trainingDateDisplay || '-'}
                            </div>
                            <div className="mt-1.5">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                row.category === 'resolved'
                                  ? 'bg-green-100 text-green-800'
                                  : row.category === 'skipped'
                                  ? 'bg-gray-200 text-gray-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}>
                                {row.trainingStatus}
                              </span>
                            </div>
                          </td>

                          {/* Candidate Subject Selector */}
                          <td className="px-4 py-3 align-top">
                            {row.category === 'pending' ? (
                              <div className="space-y-2">
                                <div className="flex flex-col gap-1.5">
                                  {(row.candidateSubjects || []).map(sub => {
                                    const checked = selectedIds.includes(sub.courseId);
                                    return (
                                      <label
                                        key={sub.courseId}
                                        className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition text-xs ${
                                          checked
                                            ? 'bg-green-50 border-green-500 text-green-900 font-semibold shadow-sm'
                                            : 'bg-white border-gray-200 hover:border-blue-300 text-gray-700'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => toggleRowSubject(row.id, sub.courseId)}
                                          className="mt-0.5 accent-green-600"
                                        />
                                        <div className="flex-1">
                                          <span>[{sub.courseId}] {sub.courseName}</span>
                                          {sub.alreadyIn5y && (
                                            <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                                              มีในประวัติ 5 ปีแล้ว
                                            </span>
                                          )}
                                        </div>
                                      </label>
                                    );
                                  })}

                                  {/* Extra manually picked subjects */}
                                  {extraSelected.map(cid => (
                                    <label
                                      key={cid}
                                      className="flex items-start gap-2 p-2 rounded-lg border bg-indigo-50 border-indigo-400 text-indigo-900 font-semibold text-xs cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked
                                        onChange={() => toggleRowSubject(row.id, cid)}
                                        className="mt-0.5 accent-indigo-600"
                                      />
                                      <span>[{cid}] {courseNameById[cid] || `วิชา #${cid}`} (เลือกเพิ่มเติม)</span>
                                    </label>
                                  ))}
                                </div>

                                {/* Optional picker for any other Renew 4+ subject */}
                                {extraPickerRowId === row.id ? (
                                  <div className="flex items-center gap-2">
                                    <select
                                      defaultValue=""
                                      onChange={e => {
                                        const val = Number(e.target.value);
                                        if (val > 0) toggleRowSubject(row.id, val);
                                        setExtraPickerRowId(null);
                                      }}
                                      className="border border-gray-300 rounded px-2 py-1 text-xs flex-1"
                                    >
                                      <option value="">-- เลือกวิชาอื่นจากฐานข้อมูล (36 วิชา) --</option>
                                      {(ppData.allRenewCourses || []).map(c => (
                                        <option key={c.id} value={c.id}>[{c.id}] {c.name}</option>
                                      ))}
                                    </select>
                                    <button
                                      onClick={() => setExtraPickerRowId(null)}
                                      className="text-xs text-gray-500 hover:text-gray-800"
                                    >
                                      ยกเลิก
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    onClick={() => setExtraPickerRowId(row.id)}
                                    className="text-[11px] text-blue-600 hover:underline font-medium"
                                  >
                                    + เลือกวิชาอื่นเพิ่มเติม
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="text-xs text-gray-700 leading-relaxed">
                                <div className="font-semibold text-gray-800 mb-1">รายวิชาที่บันทึกไว้:</div>
                                <div className="bg-gray-50 border border-gray-200 rounded p-2">{row.subjectNames || '-'}</div>
                              </div>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="px-4 py-3 align-top text-right">
                            {!canEditDataTools ? (
                              <span className="text-[11px] text-gray-400 italic">ดูข้อมูลเท่านั้น</span>
                            ) : row.category === 'pending' ? (
                              <div className="flex flex-col gap-1.5 items-end">
                                <button
                                  onClick={() => handleResolveSingle(row, 'confirm')}
                                  disabled={isBusy || selectedIds.length === 0}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                                    selectedIds.length > 0
                                      ? 'bg-green-600 hover:bg-green-700 text-white shadow-sm'
                                      : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                                  }`}
                                >
                                  <i className={`fas ${isBusy ? 'fa-spinner fa-spin' : 'fa-stamp'}`}></i>
                                  ยืนยัน &amp; Stamp ({selectedIds.length})
                                </button>
                                <button
                                  onClick={() => handleResolveSingle(row, 'mark_failed')}
                                  disabled={isBusy}
                                  className="px-3 py-1 rounded-lg border border-gray-300 text-gray-600 hover:bg-red-50 hover:text-red-700 hover:border-red-300 text-[11px] font-medium"
                                >
                                  ระบุเป็นไม่ผ่าน
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => handleResolveSingle(row, 'revert')}
                                disabled={isBusy}
                                className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 text-xs font-semibold"
                              >
                                <i className="fas fa-undo mr-1"></i> ย้อนเป็นรอเคลียร์
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination */}
            {ppData.pagination.totalPages > 1 && (
              <div className="px-4 py-3 border-t border-gray-200 bg-gray-50 flex items-center justify-between text-xs text-gray-600">
                <div>
                  แสดงหน้า <strong>{ppData.pagination.page}</strong> / {ppData.pagination.totalPages} (ทั้งหมด {ppData.pagination.total} รายการ)
                </div>
                <div className="flex gap-2">
                  <button
                    disabled={ppPage <= 1}
                    onClick={() => setPpPage(p => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded border bg-white hover:bg-gray-100 disabled:opacity-50"
                  >
                    ก่อนหน้า
                  </button>
                  <button
                    disabled={ppPage >= ppData.pagination.totalPages}
                    onClick={() => setPpPage(p => Math.min(ppData.pagination.totalPages, p + 1))}
                    className="px-3 py-1 rounded border bg-white hover:bg-gray-100 disabled:opacity-50"
                  >
                    ถัดไป
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2 CONTENT: DATA DEDUPLICATION TOOL                             */}
      {/* ================================================================== */}
      {activeTab === 'duplicates' && (
        <div className="space-y-4">
          {/* Category Summary Pills */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            {[
              { key: 'all', label: 'ทั้งหมด', count: dupData.summary.totalGroups, color: 'blue' },
              { key: 'name', label: 'ชื่อ-สกุลซ้ำ', count: dupData.summary.duplicateNameGroups, color: 'rose' },
              { key: 'email', label: 'อีเมลซ้ำ', count: dupData.summary.duplicateEmailGroups, color: 'purple' },
              { key: 'license', label: 'ใบอนุญาตซ้ำ/ค่าเริ่มต้น', count: dupData.summary.duplicateLicenseGroups, color: 'amber' },
              { key: 'phone', label: 'เบอร์โทรซ้ำ', count: dupData.summary.duplicatePhoneGroups, color: 'teal' },
              { key: 'invalid_id', label: 'เลขบัตร/บัญชีผิดปกติ', count: dupData.summary.invalidIdGroups, color: 'red' }
            ].map(cat => (
              <button
                key={cat.key}
                onClick={() => setDupType(cat.key)}
                className={`p-3 rounded-xl border text-left transition ${
                  dupType === cat.key
                    ? 'bg-[#003B6F] text-white border-[#003B6F] shadow'
                    : 'bg-white text-gray-700 border-gray-200 hover:border-blue-300'
                }`}
              >
                <div className={`text-[11px] font-semibold ${dupType === cat.key ? 'text-blue-100' : 'text-gray-500'}`}>
                  {cat.label}
                </div>
                <div className="text-xl font-bold mt-0.5">{cat.count}</div>
              </button>
            ))}
          </div>

          {/* Placeholder License Quick Clean Banner */}
          {dupData.summary.placeholderLicenseRecordCount > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <i className="fas fa-exclamation-triangle text-amber-600 text-xl mt-0.5"></i>
                <div className="text-sm text-amber-900">
                  <div className="font-bold">พบเลขใบอนุญาตค่าเริ่มต้นที่ไม่ถูกต้อง ({dupData.summary.placeholderLicenseRecordCount} รายการ)</div>
                  <div className="text-xs text-amber-800 mt-0.5">
                    เช่น <code>0</code>, <code>0000000000</code>, <code>6804000000</code>, <code>6804000000.0</code> ซึ่งทำให้ตรวจพบเป็นใบอนุญาตซ้ำซ้อนจำนวนมาก สามารถล้างค่าเป็นค่าว่างได้ทันที
                  </div>
                </div>
              </div>
              {canEditDataTools && (
                <button
                  onClick={handleCleanPlaceholderLicenses}
                  disabled={cleaningPlaceholders}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 shadow-sm flex items-center gap-2 disabled:opacity-60"
                >
                  <i className={`fas ${cleaningPlaceholders ? 'fa-spinner fa-spin' : 'fa-broom'}`}></i>
                  {cleaningPlaceholders ? 'กำลังล้างค่า...' : `ล้างเลขใบอนุญาตค่าเริ่มต้นทั้งหมด (${dupData.summary.placeholderLicenseRecordCount})`}
                </button>
              )}
            </div>
          )}

          {/* Search & Refresh Bar */}
          <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[240px]">
              <input
                type="text"
                value={dupSearch}
                onChange={e => setDupSearch(e.target.value)}
                placeholder="กรองกลุ่มข้อมูลซ้ำด้วย เลขบัตร / ชื่อ-สกุล / อีเมล / เบอร์โทร / เลขใบอนุญาต..."
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              onClick={() => void fetchDuplicates()}
              disabled={dupLoading}
              className="px-4 py-2 bg-[#003B6F] text-white rounded-lg text-sm font-semibold hover:bg-[#00284d] flex items-center gap-2"
            >
              <i className={`fas fa-sync-alt ${dupLoading ? 'fa-spin' : ''}`}></i>
              สแกนใหม่
            </button>
          </div>

          {/* Groups List */}
          {dupLoading ? (
            <div className="bg-white rounded-xl border p-12 text-center text-gray-500">
              <i className="fas fa-spinner fa-spin text-2xl text-[#003B6F] mb-2"></i>
              <div>กำลังสแกนฐานข้อมูลเพื่อค้นหารายการซ้ำซ้อน...</div>
            </div>
          ) : filteredDupGroups.length === 0 ? (
            <div className="bg-white rounded-xl border p-12 text-center text-gray-500">
              <i className="fas fa-shield-alt text-4xl text-green-500 mb-2"></i>
              <div className="font-semibold text-gray-700">ไม่พบข้อมูลซ้ำซ้อนในหมวดหมู่นี้</div>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredDupGroups.map((group, gIdx) => {
                const distinctNationCount = new Set((group.members || []).map(m => m.nationId).filter(Boolean)).size;
                return (
                  <div key={`${group.category}-${group.groupKey}-${gIdx}`} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                          group.category === 'name' ? 'bg-rose-100 text-rose-800' :
                          group.category === 'email' ? 'bg-purple-100 text-purple-800' :
                          group.category === 'license' ? 'bg-amber-100 text-amber-800' :
                          group.category === 'phone' ? 'bg-teal-100 text-teal-800' :
                          'bg-red-100 text-red-800'
                        }`}>
                          {group.count} รายการ
                        </span>
                        <span className="font-bold text-gray-800 text-sm">{group.label}</span>
                      </div>

                      {canEditDataTools && distinctNationCount >= 2 && !group.isPlaceholder && (
                        <button
                          onClick={() => openMergeModal(group)}
                          className="px-3 py-1.5 rounded-lg bg-[#003B6F] hover:bg-[#00284d] text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <i className="fas fa-code-branch"></i>
                          รวมโปรไฟล์ซ้ำ (Merge)
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-white text-gray-500 border-b border-gray-100">
                          <tr>
                            <th className="px-4 py-2">เลขบัตรประชาชน</th>
                            <th className="px-4 py-2">ชื่อ-สกุล</th>
                            <th className="px-4 py-2">อีเมล / เบอร์โทร</th>
                            <th className="px-4 py-2">ใบอนุญาต / สาขา</th>
                            <th className="px-4 py-2">ข้อมูลที่ผูกอยู่</th>
                            <th className="px-4 py-2 text-right">จัดการ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {(group.members || []).map((m, mIdx) => (
                            <tr key={`${m.nationId}-${mIdx}`} className="hover:bg-blue-50/30">
                              <td className="px-4 py-2.5 font-mono font-semibold text-gray-900">
                                <div>{m.nationId}</div>
                                <div className="mt-0.5">
                                  {m.isValidThaiId ? (
                                    <span className="px-1.5 py-0.5 rounded bg-green-100 text-green-700 text-[10px] font-sans">ID ถูกต้อง</span>
                                  ) : (
                                    <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-sans">Checksum ไม่ถูกต้อง</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="font-semibold text-gray-900">{m.fullName || '-'}</div>
                                {m.username && <div className="text-[11px] text-gray-500">User: {m.username} ({m.userRole})</div>}
                              </td>
                              <td className="px-4 py-2.5">
                                <div><i className="far fa-envelope mr-1 text-gray-400"></i>{m.email || m.userEmail || '-'}</div>
                                <div className="mt-0.5"><i className="fas fa-phone mr-1 text-gray-400"></i>{m.phone || '-'}</div>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-1">
                                  <span className="font-mono">{m.licenseNo || '-'}</span>
                                  {m.isPlaceholderLicense && (
                                    <span className="px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">ค่าเริ่มต้น</span>
                                  )}
                                </div>
                                {m.branchName && <div className="text-[11px] text-gray-500 mt-0.5">{m.branchName}</div>}
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex flex-wrap gap-1">
                                  <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-700">สมัคร {m.registrationsCount}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">หลักสูตร {m.coursesCount}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">5 ปี {m.trainings5yCount}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">Stamp {m.trainingResultsCount}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700">รูป {m.documentsCount}</span>
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                {canEditDataTools ? (
                                  <button
                                    onClick={() => openEditModal(m)}
                                    className="px-2.5 py-1 rounded border border-blue-300 text-blue-700 hover:bg-blue-50 font-semibold"
                                  >
                                    <i className="fas fa-edit mr-1"></i> แก้ไข
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-gray-400">ดูเท่านั้น</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* MODAL 1: QUICK-FIX PERSON                                          */}
      {/* ================================================================== */}
      {editModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 bg-[#003B6F] text-white flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <i className="fas fa-user-edit text-[#ffc107]"></i>
                แก้ไขข้อมูลด่วน — {editModal.nationId}
              </h3>
              <button onClick={() => setEditModal(null)} className="text-white/80 hover:text-white">
                <i className="fas fa-times"></i>
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-6 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">ชื่อ (ไทย)</label>
                  <input
                    type="text"
                    value={editForm.firstNameTh}
                    onChange={e => setEditForm(f => ({ ...f, firstNameTh: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">นามสกุล (ไทย)</label>
                  <input
                    type="text"
                    value={editForm.lastNameTh}
                    onChange={e => setEditForm(f => ({ ...f, lastNameTh: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">อีเมล (ซิงค์กับ person + admin_users + register)</label>
                <input
                  type="email"
                  value={editForm.emailAlt}
                  onChange={e => setEditForm(f => ({ ...f, emailAlt: e.target.value }))}
                  placeholder="ระบุอีเมลที่ถูกต้อง หรือปล่อยว่าง"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">เบอร์โทรศัพท์</label>
                  <input
                    type="text"
                    value={editForm.phoneOtp}
                    onChange={e => setEditForm(f => ({ ...f, phoneOtp: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">เลขที่ใบอนุญาต (เว้นว่างเพื่อล้างค่า)</label>
                  <input
                    type="text"
                    value={editForm.licenseNo}
                    onChange={e => setEditForm(f => ({ ...f, licenseNo: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditModal(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 font-semibold"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-lg bg-[#003B6F] hover:bg-[#00284d] text-white font-semibold disabled:opacity-60"
                >
                  {savingEdit ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* MODAL 2: MERGE DUPLICATE PROFILES                                  */}
      {/* ================================================================== */}
      {mergeModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#003B6F] text-white flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <i className="fas fa-code-branch text-[#ffc107]"></i>
                รวมโปรไฟล์ซ้ำซ้อน (Merge Duplicate Profiles)
              </h3>
              <button onClick={() => setMergeModal(null)} className="text-white/80 hover:text-white">
                <i className="fas fa-times"></i>
              </button>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-900">
                <strong>การทำงานของการรวมโปรไฟล์:</strong> ระบบจะย้ายประวัติการสมัคร หลักสูตร ผลอบรม ประวัติ 5 ปี และรูปภาพทั้งหมดจาก <strong>โปรไฟล์ซ้ำ</strong> ไปรวมไว้ใน <strong>โปรไฟล์หลัก</strong> โดยไม่ซ้ำซ้อน แล้วลบโปรไฟล์ซ้ำออก พร้อมบันทึก Audit Log
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-green-700 mb-1.5">
                    1. เลือกโปรไฟล์หลักที่จะเก็บไว้ (Primary — Keep)
                  </label>
                  <select
                    value={mergePrimaryId}
                    onChange={e => setMergePrimaryId(e.target.value)}
                    className="w-full border-2 border-green-400 rounded-lg px-3 py-2 text-xs font-semibold bg-green-50/40"
                  >
                    {(mergeModal.distinctMembers || []).map(m => (
                      <option key={m.nationId} value={m.nationId}>
                        {m.nationId} — {m.fullName} (5ปี:{m.trainings5yCount}, Stamp:{m.trainingResultsCount}, รูป:{m.documentsCount})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-rose-700 mb-1.5">
                    2. เลือกโปรไฟล์ซ้ำที่จะนำมารวมและลบออก (Duplicate — Merge)
                  </label>
                  <select
                    value={mergeDupId}
                    onChange={e => setMergeDupId(e.target.value)}
                    className="w-full border-2 border-rose-400 rounded-lg px-3 py-2 text-xs font-semibold bg-rose-50/40"
                  >
                    {(mergeModal.distinctMembers || []).map(m => (
                      <option key={m.nationId} value={m.nationId}>
                        {m.nationId} — {m.fullName} (5ปี:{m.trainings5yCount}, Stamp:{m.trainingResultsCount}, รูป:{m.documentsCount})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {mergePrimaryId && mergeDupId && mergePrimaryId === mergeDupId && (
                <div className="text-xs text-red-600 font-semibold">
                  <i className="fas fa-exclamation-circle mr-1"></i> กรุณาเลือกเลขบัตรประชาชนที่แตกต่างกัน
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setMergeModal(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 font-semibold"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleConfirmMerge}
                  disabled={merging || !mergePrimaryId || !mergeDupId || mergePrimaryId === mergeDupId}
                  className="px-5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-50 flex items-center gap-2"
                >
                  <i className={`fas ${merging ? 'fa-spinner fa-spin' : 'fa-code-branch'}`}></i>
                  {merging ? 'กำลังรวมโปรไฟล์...' : 'ยืนยันรวมโปรไฟล์'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
