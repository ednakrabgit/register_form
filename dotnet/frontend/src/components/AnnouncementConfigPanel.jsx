import { useState, useEffect, useCallback } from 'react';
import {
  Megaphone, Plus, Pencil, Trash2, CheckCircle2, AlertTriangle,
  Clock, Users, Globe, Building2, Eye, Link2, RefreshCw, X, Power
} from 'lucide-react';
import { API_BASE_URL } from '../config/api';
import BroadcastBanner from './BroadcastBanner';

const AUDIENCE_OPTIONS = [
  { key: 'public', label: 'หน้าสาธารณะ (Login / ตรวจสอบสถานะ / ปิดระบบ)', shortLabel: 'หน้าสาธารณะ', Icon: Globe },
  { key: 'applicant', label: 'หน้าตัวแทน / ผู้อบรม (ลงทะเบียน / ประวัติของฉัน)', shortLabel: 'หน้าตัวแทน', Icon: Users },
  { key: 'branch_manager', label: 'หน้าผู้จัดการสาขา (Admin Portal)', shortLabel: 'หน้าผู้จัดการสาขา', Icon: Building2 },
];

const SEVERITY_OPTIONS = [
  { key: 'Info', label: 'ข่าวสารทั่วไป (Info)', chip: 'bg-blue-100 text-blue-800 border-blue-200' },
  { key: 'Warning', label: 'แจ้งเตือนสำคัญ (Warning)', chip: 'bg-amber-100 text-amber-800 border-amber-300' },
  { key: 'Urgent', label: 'ประกาศด่วน (Urgent)', chip: 'bg-rose-100 text-rose-800 border-rose-300' },
];

const RUNTIME_BADGES = {
  Active: { label: '🟢 กำลังแสดงผล', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  Scheduled: { label: '🟡 รอถึงเวลาแสดง', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  Expired: { label: '⚪ หมดอายุแล้ว', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  Inactive: { label: '⏸️ ปิดชั่วคราว', cls: 'bg-gray-100 text-gray-600 border-gray-300' },
};

function getAuthHeaders(includeJson = false) {
  const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token') || '';
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (includeJson) headers['Content-Type'] = 'application/json';
  return headers;
}

function toDateTimeLocal(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

function toUtcIsoOrNull(localStr) {
  if (!localStr || !String(localStr).trim()) return null;
  const d = new Date(localStr);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatThaiDateTime(isoStr) {
  if (!isoStr) return '-';
  try {
    return new Date(isoStr).toLocaleString('th-TH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoStr;
  }
}

const EMPTY_FORM = {
  id: null,
  title: '',
  message: '',
  severity: 'Info',
  audiences: ['public', 'applicant', 'branch_manager'],
  linkUrl: '',
  linkLabel: '',
  startAtLocal: '',
  endAtLocal: '',
  isActive: true,
  isDismissible: true,
  displayOrder: 0,
};

export default function AnnouncementConfigPanel({ canEdit = true }) {
  const [items, setItems] = useState([]);
  const [serverCanEdit, setServerCanEdit] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const effectiveCanEdit = Boolean(canEdit && serverCanEdit);

  const fetchAnnouncements = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/announcements`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || `ไม่สามารถโหลดรายการประกาศได้ (HTTP ${res.status})`);
      }
      const data = await res.json();
      setItems(Array.isArray(data.items) ? data.items : []);
      setServerCanEdit(Boolean(data.canEdit));
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAnnouncements();
  }, [fetchAnnouncements]);

  const openNewForm = () => {
    setForm(EMPTY_FORM);
    setShowForm(true);
    setNotice(null);
  };

  const openEditForm = (item) => {
    setForm({
      id: item.id,
      title: item.title || '',
      message: item.message || '',
      severity: item.severity || 'Info',
      audiences: Array.isArray(item.audiences) && item.audiences.length > 0
        ? item.audiences
        : ['public', 'applicant', 'branch_manager'],
      linkUrl: item.linkUrl || '',
      linkLabel: item.linkLabel || '',
      startAtLocal: toDateTimeLocal(item.startAt),
      endAtLocal: toDateTimeLocal(item.endAt),
      isActive: Boolean(item.isActive),
      isDismissible: item.isDismissible !== false,
      displayOrder: item.displayOrder ?? 0,
    });
    setShowForm(true);
    setNotice(null);
  };

  const toggleAudience = (key) => {
    setForm((prev) => {
      const exists = prev.audiences.includes(key);
      const next = exists ? prev.audiences.filter((a) => a !== key) : [...prev.audiences, key];
      return { ...prev, audiences: next };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!effectiveCanEdit) return;
    if (form.audiences.length === 0) {
      setNotice({ type: 'error', text: 'กรุณาเลือกกลุ่มเป้าหมายอย่างน้อย 1 กลุ่ม' });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      const isEdit = Boolean(form.id);
      const payload = {
        title: form.title.trim(),
        message: form.message.trim(),
        severity: form.severity,
        audiences: form.audiences,
        linkUrl: form.linkUrl.trim() || null,
        linkLabel: form.linkLabel.trim() || null,
        startAt: toUtcIsoOrNull(form.startAtLocal),
        endAt: toUtcIsoOrNull(form.endAtLocal),
        isActive: form.isActive,
        isDismissible: form.isDismissible,
        displayOrder: Number.parseInt(String(form.displayOrder || 0), 10) || 0,
      };

      const res = await fetch(
        isEdit ? `${API_BASE_URL}/announcements/${form.id}` : `${API_BASE_URL}/announcements`,
        {
          method: isEdit ? 'PUT' : 'POST',
          headers: getAuthHeaders(true),
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'บันทึกประกาศไม่สำเร็จ');

      setShowForm(false);
      setNotice({
        type: 'success',
        text: isEdit ? 'อัปเดตประกาศข่าวสารเรียบร้อยแล้ว' : 'สร้างประกาศข่าวสารเรียบร้อยแล้ว',
      });
      await fetchAnnouncements();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item) => {
    if (!effectiveCanEdit) return;
    try {
      const res = await fetch(`${API_BASE_URL}/announcements/${item.id}/toggle`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || 'เปลี่ยนสถานะไม่สำเร็จ');
      }
      await fetchAnnouncements();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleDelete = async (item) => {
    if (!effectiveCanEdit) return;
    if (!window.confirm(`ต้องการลบประกาศ "${item.title}" ใช่หรือไม่?`)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/announcements/${item.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || 'ลบประกาศไม่สำเร็จ');
      }
      setNotice({ type: 'success', text: `ลบประกาศ "${item.title}" แล้ว` });
      await fetchAnnouncements();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const previewItem = {
    id: 'preview',
    title: form.title || 'ตัวอย่างหัวข้อประกาศ (เช่น แจ้งลิงก์ Zoom ห้องอบรมประจำวัน)',
    message: form.message || 'รายละเอียดข้อความประกาศจะแสดงที่นี่ตามระดับความสำคัญที่เลือก...',
    severity: form.severity,
    linkUrl: form.linkUrl || '',
    linkLabel: form.linkLabel || 'เปิดดูรายละเอียด',
    endAt: toUtcIsoOrNull(form.endAtLocal),
    isDismissible: form.isDismissible,
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-primary" />
            จัดการประกาศข่าวสาร &amp; แบนเนอร์แจ้งเตือน (Broadcast Banners)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            แสดงแบนเนอร์ประกาศบนหน้าเว็บไซต์ขณะเปิดระบบ แยกตามกลุ่มเป้าหมายและช่วงวัน-เวลาที่กำหนดได้อัตโนมัติ
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchAnnouncements()}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> รีเฟรช
          </button>
          {effectiveCanEdit && (
            <button
              type="button"
              onClick={openNewForm}
              className="px-4 py-2 text-xs font-bold rounded-xl bg-primary text-white hover:bg-[#2B375F] flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" /> สร้างประกาศใหม่
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600" />
            )}
            <span>{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Form Editor + Live Preview */}
      {showForm && (
        <form
          onSubmit={handleSave}
          className="border-2 border-primary/30 bg-slate-50/70 rounded-2xl p-5 space-y-5 shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              {form.id ? <Pencil className="w-4 h-4 text-primary" /> : <Plus className="w-4 h-4 text-primary" />}
              {form.id ? `แก้ไขประกาศ #${form.id}` : 'สร้างประกาศข่าวสารใหม่'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">หัวข้อประกาศ *</label>
              <input
                type="text"
                required
                maxLength={200}
                placeholder="เช่น แจ้งลิงก์เข้าห้องอบรม Zoom ประจำวันที่ 5 ธ.ค. / เลื่อนรอบอบรม..."
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-primary"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">เนื้อหาประกาศ *</label>
              <textarea
                rows={3}
                required
                maxLength={1500}
                placeholder="ระบุรายละเอียด เช่น วันเวลา, รหัสเข้าห้อง, หรือคำแนะนำสำหรับตัวแทน/สาขา..."
                value={form.message}
                onChange={(e) => setForm((p) => ({ ...p, message: e.target.value }))}
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-primary"
              />
            </div>

            {/* Severity */}
            <div>
              <span className="block text-xs font-bold text-slate-700 mb-2">ระดับความสำคัญ (Severity)</span>
              <div className="flex flex-wrap gap-2">
                {SEVERITY_OPTIONS.map((sev) => (
                  <button
                    key={sev.key}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, severity: sev.key }))}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                      form.severity === sev.key
                        ? `${sev.chip} ring-2 ring-primary/40`
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {sev.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Order & Flags */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-slate-700">การแสดงผล &amp; ลำดับ</span>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                    className="w-4 h-4 accent-primary"
                  />
                  <span className="font-semibold text-slate-700">เปิดแสดงผล</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isDismissible}
                    onChange={(e) => setForm((p) => ({ ...p, isDismissible: e.target.checked }))}
                    className="w-4 h-4 accent-primary"
                  />
                  <span className="font-semibold text-slate-700">ให้ผู้ใช้กดปิดซ่อนได้</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-600">ลำดับ:</span>
                  <input
                    type="number"
                    value={form.displayOrder}
                    onChange={(e) => setForm((p) => ({ ...p, displayOrder: e.target.value }))}
                    className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white text-center"
                  />
                </label>
              </div>
            </div>

            {/* Target Audiences */}
            <div className="md:col-span-2">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-700">กลุ่มเป้าหมายที่แสดงแบนเนอร์ *</span>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, audiences: ['public', 'applicant', 'branch_manager'] }))}
                  className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  เลือกทุกกลุ่มเป้าหมาย
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {AUDIENCE_OPTIONS.map((aud) => {
                  const AudIcon = aud.Icon;
                  const checked = form.audiences.includes(aud.key);
                  return (
                    <label
                      key={aud.key}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                        checked ? 'bg-blue-50 border-blue-300 text-blue-950 font-semibold' : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAudience(aud.key)}
                        className="w-4 h-4 accent-primary"
                      />
                      <AudIcon className="w-4 h-4 shrink-0 text-primary" />
                      <span>{aud.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Schedule Dates */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                <Clock className="w-3.5 h-3.5 inline mr-1" />
                วัน-เวลาเริ่มแสดงผล (เว้นว่าง = แสดงทันที)
              </label>
              <div className="flex gap-2">
                <input
                  type="datetime-local"
                  value={form.startAtLocal}
                  onChange={(e) => setForm((p) => ({ ...p, startAtLocal: e.target.value }))}
                  className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                />
                {form.startAtLocal && (
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, startAtLocal: '' }))}
                    className="px-2.5 py-1 text-xs border rounded-xl bg-white text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    ล้าง
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                <Clock className="w-3.5 h-3.5 inline mr-1" />
                วัน-เวลาสิ้นสุดการแสดง (เว้นว่าง = แสดงต่อเนื่อง)
              </label>
              <div className="flex gap-2">
                <input
                  type="datetime-local"
                  value={form.endAtLocal}
                  onChange={(e) => setForm((p) => ({ ...p, endAtLocal: e.target.value }))}
                  className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                />
                {form.endAtLocal && (
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, endAtLocal: '' }))}
                    className="px-2.5 py-1 text-xs border rounded-xl bg-white text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    ล้าง
                  </button>
                )}
              </div>
            </div>

            {/* Optional Link */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                <Link2 className="w-3.5 h-3.5 inline mr-1" />
                ลิงก์แนบเสริม (ไม่บังคับ — เช่น https://zoom.us/... หรือ /my-registrations)
              </label>
              <input
                type="text"
                maxLength={500}
                placeholder="https://... หรือ /my-registrations"
                value={form.linkUrl}
                onChange={(e) => setForm((p) => ({ ...p, linkUrl: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ข้อความปุ่มลิงก์</label>
              <input
                type="text"
                maxLength={100}
                placeholder="เช่น เข้าห้องอบรม Zoom"
                value={form.linkLabel}
                onChange={(e) => setForm((p) => ({ ...p, linkLabel: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              />
            </div>
          </div>

          {/* Live Preview */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <div className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-primary" />
              ตัวอย่างการแสดงผลจริง (Live Banner Preview)
            </div>
            <BroadcastBanner previewItems={[previewItem]} />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-bold rounded-xl bg-primary text-white hover:bg-[#2B375F] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'กำลังบันทึก...' : form.id ? 'บันทึกการแก้ไขประกาศ' : 'เผยแพร่ประกาศ'}
            </button>
          </div>
        </form>
      )}

      {/* List of Announcements */}
      {loading ? (
        <div className="text-center py-10 text-sm text-slate-500">กำลังโหลดประกาศ...</div>
      ) : items.length === 0 ? (
        <div className="border border-dashed border-slate-300 rounded-2xl p-10 text-center text-slate-500 text-sm space-y-2">
          <Megaphone className="w-8 h-8 mx-auto text-slate-400" />
          <div>ยังไม่มีประกาศข่าวสารในระบบ</div>
          {effectiveCanEdit && (
            <button
              type="button"
              onClick={openNewForm}
              className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-[#2B375F] cursor-pointer"
            >
              + สร้างประกาศแรก
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const rt = RUNTIME_BADGES[item.runtimeStatus] || RUNTIME_BADGES.Inactive;
            const sevMeta = SEVERITY_OPTIONS.find((s) => s.key === item.severity) || SEVERITY_OPTIONS[0];
            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col md:flex-row md:items-start justify-between gap-4"
              >
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${rt.cls}`}>
                      {rt.label}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${sevMeta.chip}`}>
                      {item.severity}
                    </span>
                    <h4 className="font-bold text-slate-900 text-sm">{item.title}</h4>
                  </div>

                  <p className="text-xs text-slate-600 whitespace-pre-line">{item.message}</p>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-700">กลุ่มเป้าหมาย:</span>
                    {(item.audiences || []).map((a) => {
                      const meta = AUDIENCE_OPTIONS.find((o) => o.key === a);
                      return (
                        <span key={a} className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                          {meta?.shortLabel || a}
                        </span>
                      );
                    })}
                    <span>• เริ่ม: {item.startAt ? formatThaiDateTime(item.startAt) : 'ทันที'}</span>
                    <span>• สิ้นสุด: {item.endAt ? formatThaiDateTime(item.endAt) : 'ไม่กำหนด'}</span>
                    {item.linkUrl && (
                      <span className="text-primary font-medium truncate max-w-[240px]" title={item.linkUrl}>
                        • ลิงก์: {item.linkLabel || item.linkUrl}
                      </span>
                    )}
                  </div>
                </div>

                {effectiveCanEdit && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(item)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1 cursor-pointer transition ${
                        item.isActive
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                      title={item.isActive ? 'ปิดการแสดงผลชั่วคราว' : 'เปิดการแสดงผล'}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {item.isActive ? 'เปิดอยู่' : 'ปิดอยู่'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(item)}
                      className="px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" /> แก้ไข
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item)}
                      className="px-2.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold cursor-pointer"
                      title="ลบประกาศ"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
