import { useState, useEffect, useCallback } from 'react';
import { API_BASE_URL, API_ORIGIN } from '../../config/api';
import ImagePreviewModal from '../../components/ImagePreviewModal';
import TraineeEditModal from './TraineeEditModal';

const STATUS_BADGES = {
  Pending: 'bg-amber-100 text-amber-800 border-amber-300',
  Approved: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  Rejected: 'bg-rose-100 text-rose-800 border-rose-300',
  Missing: 'bg-slate-100 text-slate-700 border-slate-300'
};

const STATUS_LABELS = {
  Pending: 'รอตรวจสอบ',
  Approved: 'อนุมัติแล้ว',
  Rejected: 'ไม่ผ่าน / รอแก้ไข',
  Missing: 'เอกสารยังไม่ครบ'
};

const PRESET_REJECT_REASONS = [
  'ภาพบัตรประชาชนไม่ชัด / แสงสะท้อน อ่านเลขบัตรไม่ได้',
  'รูปถ่ายถือบัตรเห็นใบหน้าหรือบัตรประชาชนไม่ชัดเจน',
  'รูปถ่ายหน้าตรงไม่สุภาพ / ไม่ชัดเจน',
  'เอกสารวุฒิ ป.โท / ลดหย่อนไม่ชัดเจนหรือไม่ครบถ้วน',
  'เอกสารหมดอายุ / ชื่อ-สกุลไม่ตรงกับผู้สมัคร'
];

function getAuthHeaders(includeJson = false) {
  const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (includeJson) headers['Content-Type'] = 'application/json';
  return headers;
}

export default function DocumentVerificationQueue() {
  const [loading, setLoading] = useState(true);
  const [canVerify, setCanVerify] = useState(true);
  const [summary, setSummary] = useState({
    pendingDocsCount: 0,
    approvedDocsCount: 0,
    rejectedDocsCount: 0,
    missingDocsPersonsCount: 0,
    masterDegreePendingCount: 0
  });
  const [branches, setBranches] = useState([]);
  const [items, setItems] = useState([]);

  // Filters
  const [statusFilter, setStatusFilter] = useState('Pending'); // 'Pending' | 'Rejected' | 'Approved' | 'missing' | 'all'
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [branchId, setBranchId] = useState('');
  const [masterDegreeOnly, setMasterDegreeOnly] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Modals
  const [previewDoc, setPreviewDoc] = useState(null);
  const [editingNationId, setEditingNationId] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [submittingId, setSubmittingId] = useState(null);
  const [transformingDoc, setTransformingDoc] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('status', statusFilter);
      if (docTypeFilter) params.set('docType', docTypeFilter);
      if (branchId) params.set('branchId', branchId);
      if (masterDegreeOnly) params.set('masterDegreeOnly', 'true');
      if (statusFilter === 'missing') params.set('missingOnly', 'true');
      if (searchTerm.trim()) params.set('search', searchTerm.trim());

      const res = await fetch(`${API_BASE_URL}/documents/queue?${params.toString()}`, {
        headers: getAuthHeaders()
      });
      if (!res.ok) throw new Error('โหลดคิวตรวจเอกสารไม่สำเร็จ');
      const json = await res.json();
      setCanVerify(Boolean(json.canVerify));
      setSummary(json.summary || {});
      setBranches(json.branches || []);
      setItems(json.items || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, docTypeFilter, branchId, masterDegreeOnly, searchTerm]);

  const handleTransformPreviewDoc = async ({ rotateDegrees = 0, flipHorizontal = false }) => {
    if (!previewDoc?.documentId || !canVerify || transformingDoc) return;
    setTransformingDoc(true);
    try {
      const res = await fetch(`${API_BASE_URL}/upload/transform/${previewDoc.documentId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ rotateDegrees, flipHorizontal })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(data.message || 'ปรับทิศทางรูปภาพไม่สำเร็จ');
        return;
      }
      const nextUrl = data.publicUrl || `${API_ORIGIN}${data.filePath}?t=${Date.now()}`;
      setPreviewDoc(prev => prev ? {
        ...prev,
        imageUrl: nextUrl,
        publicUrl: data.publicUrl || nextUrl
      } : null);
      void loadQueue();
    } catch (err) {
      alert(err?.message || 'เกิดข้อผิดพลาดในการปรับทิศทางรูปภาพ');
    } finally {
      setTransformingDoc(false);
    }
  };

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleVerify = async (docId, status, reason = '') => {
    if (!canVerify || !docId) return;
    setSubmittingId(docId);
    try {
      const res = await fetch(`${API_BASE_URL}/documents/${docId}/verify`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ status, rejectReason: reason })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(json.message || 'บันทึกผลตรวจเอกสารไม่สำเร็จ');
        return;
      }
      setRejectTarget(null);
      setRejectReason('');
      await loadQueue();
    } catch (err) {
      alert(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#003B6F] flex items-center gap-3">
            <i className="fas fa-file-signature text-[#ffc107]"></i>
            คิวตรวจสอบและอนุมัติเอกสารแนบ (Document Verification Queue)
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            ตรวจสอบรูปถ่าย บัตรประชาชน และเอกสารขอยกเว้นวุฒิ ป.โท พร้อมแจ้งผลให้ตัวแทนอัปโหลดซ่อมเฉพาะไฟล์ที่ไม่ผ่านได้ทันที
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadQueue()}
          disabled={loading}
          className="self-start px-4 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-sm font-semibold text-gray-700 flex items-center gap-2 cursor-pointer"
        >
          <i className={`fas fa-sync-alt ${loading ? 'fa-spin' : ''}`}></i>
          รีเฟรชคิวงาน
        </button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('Pending')}
          className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${
            statusFilter === 'Pending' ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-200' : 'border-gray-200 bg-white hover:bg-amber-50/40'
          }`}
        >
          <div className="text-xs font-bold text-amber-700">รอตรวจเอกสาร</div>
          <div className="text-2xl font-extrabold text-amber-800 mt-1">{(summary.pendingDocsCount || 0).toLocaleString()}</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Rejected')}
          className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${
            statusFilter === 'Rejected' ? 'border-rose-400 bg-rose-50 ring-2 ring-rose-200' : 'border-gray-200 bg-white hover:bg-rose-50/40'
          }`}
        >
          <div className="text-xs font-bold text-rose-700">ไม่ผ่าน (รอตัวแทนซ่อม)</div>
          <div className="text-2xl font-extrabold text-rose-800 mt-1">{(summary.rejectedDocsCount || 0).toLocaleString()}</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Approved')}
          className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${
            statusFilter === 'Approved' ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200' : 'border-gray-200 bg-white hover:bg-emerald-50/40'
          }`}
        >
          <div className="text-xs font-bold text-emerald-700">อนุมัติแล้ว</div>
          <div className="text-2xl font-extrabold text-emerald-800 mt-1">{(summary.approvedDocsCount || 0).toLocaleString()}</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('missing')}
          className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${
            statusFilter === 'missing' ? 'border-slate-500 bg-slate-100 ring-2 ring-slate-200' : 'border-gray-200 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="text-xs font-bold text-slate-700">เคสเอกสารยังไม่ครบ</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">{(summary.missingDocsPersonsCount || 0).toLocaleString()} คน</div>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter('Pending'); setMasterDegreeOnly(v => !v); }}
          className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${
            masterDegreeOnly ? 'border-indigo-400 bg-indigo-50 ring-2 ring-indigo-200' : 'border-gray-200 bg-white hover:bg-indigo-50/40'
          }`}
        >
          <div className="text-xs font-bold text-indigo-700">เคสขอลดหย่อน ป.โท (รอตรวจ)</div>
          <div className="text-2xl font-extrabold text-indigo-800 mt-1">{(summary.masterDegreePendingCount || 0).toLocaleString()}</div>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-3">
          <label className="block text-xs font-bold text-gray-700 mb-1">ค้นหา (ชื่อ / เลขบัตร / ใบอนุญาต)</label>
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="พิมพ์คำค้นหา..."
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-gray-700 mb-1">สถานะ</label>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
          >
            <option value="Pending">รอตรวจสอบ</option>
            <option value="Rejected">ไม่ผ่าน (รอแก้ไข)</option>
            <option value="Approved">อนุมัติแล้ว</option>
            <option value="missing">เคสเอกสารไม่ครบ</option>
            <option value="all">เอกสารทั้งหมด</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-gray-700 mb-1">ประเภทเอกสาร</label>
          <select
            value={docTypeFilter}
            disabled={statusFilter === 'missing'}
            onChange={e => setDocTypeFilter(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm disabled:bg-gray-100"
          >
            <option value="">-- ทุกประเภท --</option>
            <option value="Profile">รูปถ่ายหน้าตรง</option>
            <option value="IDCardFace">รูปถ่ายถือบัตรประชาชน</option>
            <option value="IDCard">สำเนาบัตรประชาชน</option>
            <option value="MasterDegreeDoc">เอกสารวุฒิ ป.โท / ลดหย่อน</option>
            <option value="LicenseDoc">สำเนาใบอนุญาต</option>
          </select>
        </div>

        <div className="md:col-span-3">
          <label className="block text-xs font-bold text-gray-700 mb-1">สาขาต้นสังกัด</label>
          <select
            value={branchId}
            onChange={e => setBranchId(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
          >
            <option value="">-- ทุกสาขา --</option>
            {branches.map(b => (
              <option key={b.branchId} value={b.branchId}>{b.branchName}</option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2 flex items-center pb-2">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-indigo-800 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-indigo-600"
              checked={masterDegreeOnly}
              onChange={e => setMasterDegreeOnly(e.target.checked)}
            />
            <span>เฉพาะขอลดหย่อน ป.โท</span>
          </label>
        </div>
      </div>

      {/* Queue List */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-14 text-center text-gray-500 text-sm">
            <i className="fas fa-spinner fa-spin mr-2 text-blue-600"></i> กำลังโหลดคิวตรวจสอบเอกสาร...
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 text-center text-gray-400 text-sm">
            <i className="fas fa-check-circle text-3xl text-emerald-400 mb-2 block"></i>
            ไม่มีรายการเอกสารในสถานะที่เลือก
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 text-left">ตัวอย่างไฟล์</th>
                  <th className="py-3 px-4 text-left">ผู้สมัคร / สาขา</th>
                  <th className="py-3 px-4 text-left">ประเภทเอกสาร</th>
                  <th className="py-3 px-4 text-left">สถานะ &amp; เหตุผล</th>
                  <th className="py-3 px-4 text-right">การจัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map(item => {
                  const fullFileUrl = item.fileUrl
                    ? (item.fileUrl.startsWith('http') ? item.fileUrl : `${API_ORIGIN}${item.fileUrl}`)
                    : '';
                  const isBusy = submittingId === item.documentId;

                  return (
                    <tr key={item.rowKey} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4">
                        {item.isMissing || !fullFileUrl ? (
                          <div className="w-16 h-16 rounded-lg bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center text-slate-400 text-xs">
                            <i className="fas fa-file-excel text-lg"></i>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc({
                              documentId: item.documentId,
                              imageUrl: fullFileUrl,
                              publicUrl: fullFileUrl,
                              title: `${item.documentTypeLabel} — ${item.fullName}`,
                              subtitle: `Nation ID: ${item.nationId}`
                            })}
                            className="w-16 h-16 rounded-lg overflow-hidden border border-slate-300 hover:ring-2 hover:ring-blue-500 cursor-zoom-in block bg-slate-100"
                          >
                            <img src={fullFileUrl} alt={item.documentTypeLabel} className="w-full h-full object-cover" />
                          </button>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{item.fullName}</div>
                        <div className="text-xs text-slate-500 font-mono">{item.nationId} • {item.phone || '-'}</div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          <span>สาขา: {item.branchName}</span>
                          {item.licenseNo && <span className="ml-2">• ใบอนุญาต: {item.licenseNo}</span>}
                        </div>
                        {item.hasDeductionPrivilege && (
                          <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                            <i className="fas fa-graduation-cap"></i>
                            ขอยกเว้นวุฒิ ป.โท ({item.masterDegreeStatus || 'ระบุสิทธิลดหย่อน'})
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {item.isMissing ? (
                          <div className="space-y-1">
                            <span className="text-xs font-bold text-rose-700 block">รายการที่ยังขาด:</span>
                            <div className="flex flex-wrap gap-1">
                              {(item.missingDocTypes || []).map((m, idx) => (
                                <span key={idx} className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold">
                                  {m}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="font-semibold text-slate-800">{item.documentTypeLabel}</div>
                            {item.uploadedAt && (
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                อัปโหลด: {new Date(item.uploadedAt).toLocaleString('th-TH')}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${STATUS_BADGES[item.verifyStatus] || STATUS_BADGES.Pending}`}>
                          {STATUS_LABELS[item.verifyStatus] || item.verifyStatus}
                        </span>
                        {item.rejectReason && (
                          <div className="text-xs text-rose-700 mt-1 max-w-xs">
                            เหตุผล: <strong>{item.rejectReason}</strong>
                          </div>
                        )}
                        {item.verifiedBy && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            ตรวจโดย {item.verifiedBy}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        {!item.isMissing && canVerify && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleVerify(item.documentId, 'Approved')}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <i className="fas fa-check mr-1"></i>อนุมัติ
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectTarget(item);
                                setRejectReason(item.rejectReason || PRESET_REJECT_REASONS[0]);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <i className="fas fa-times mr-1"></i>ไม่อนุมัติ
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingNationId(item.nationId)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          <i className="fas fa-user-edit mr-1"></i>เปิดแฟ้ม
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

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-rose-700 flex items-center gap-2">
                <i className="fas fa-times-circle"></i>
                ระบุเหตุผลที่ไม่อนุมัติเอกสาร ({rejectTarget.documentTypeLabel})
              </h3>
              <button type="button" onClick={() => setRejectTarget(null)} className="text-gray-400 hover:text-gray-700 cursor-pointer">
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="text-xs text-slate-600">
              ผู้สมัคร: <strong className="text-slate-900">{rejectTarget.fullName}</strong> ({rejectTarget.nationId})
            </div>

            <div>
              <div className="text-xs font-bold text-slate-700 mb-1.5">เลือกเหตุผลที่ใช้บ่อย:</div>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_REJECT_REASONS.map((preset, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setRejectReason(preset)}
                    className={`text-[11px] px-2.5 py-1 rounded-full border cursor-pointer ${
                      rejectReason === preset ? 'bg-rose-100 border-rose-400 text-rose-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">เหตุผลที่แจ้งผู้สมัคร (บังคับระบุ) *</label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                className="w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                placeholder="ระบุรายละเอียดเพื่อให้ผู้สมัครอัปโหลดซ่อมได้ถูกต้อง..."
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim() || submittingId === rejectTarget.documentId}
                onClick={() => void handleVerify(rejectTarget.documentId, 'Rejected', rejectReason)}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                ยืนยันไม่อนุมัติ
              </button>
            </div>
          </div>
        </div>
      )}

      {previewDoc && (
        <ImagePreviewModal
          isOpen={Boolean(previewDoc)}
          onClose={() => setPreviewDoc(null)}
          imageUrl={previewDoc.imageUrl}
          publicUrl={previewDoc.publicUrl}
          title={previewDoc.title}
          subtitle={previewDoc.subtitle}
          canTransform={canVerify && Boolean(previewDoc.documentId)}
          transforming={transformingDoc}
          onTransform={handleTransformPreviewDoc}
        />
      )}

      {editingNationId && (
        <TraineeEditModal
          nationId={editingNationId}
          onClose={() => {
            setEditingNationId(null);
            void loadQueue();
          }}
          onSuccess={() => void loadQueue()}
        />
      )}
    </div>
  );
}
