import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../config/api';
import { AlertTriangle, Clock, Download, Search, RefreshCw, CheckCircle2, XCircle, Building2, Phone, ChevronLeft, ChevronRight } from 'lucide-react';

export default function LicenseExpiryAlertWidget({ token, user }) {
  const [windowDays, setWindowDays] = useState('90'); // '30' | '60' | '90' | 'expired'
  const [statusFilter, setStatusFilter] = useState('not_passed'); // 'not_passed' | 'incomplete_50h' | 'all'
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [data, setData] = useState({
    asOfDate: '',
    isBranchScoped: false,
    summary: {
      expiring30: 0,
      expiring30NotPassed: 0,
      expiring60: 0,
      expiring60NotPassed: 0,
      expiring90: 0,
      expiring90NotPassed: 0,
      expiredWithin365: 0,
      expiredWithin365NotPassed: 0
    },
    branches: [],
    total: 0,
    items: []
  });

  const fetchAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const authToken = token || localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const params = new URLSearchParams({
        window: windowDays,
        filter: statusFilter
      });
      if (selectedBranchId) params.set('branchId', selectedBranchId);

      const res = await fetch(`${API_BASE_URL}/admin/license-expiry-alerts?${params.toString()}`, {
        headers: authToken ? { 'Authorization': `Bearer ${authToken}` } : {}
      });
      if (res.ok) {
        const json = await res.json();
        setData(json);
        setPage(1);
      }
    } catch (err) {
      console.error('Failed to load license expiry alerts:', err);
    } finally {
      setLoading(false);
    }
  }, [token, windowDays, statusFilter, selectedBranchId]);

  useEffect(() => {
    void fetchAlerts();
  }, [fetchAlerts]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.items || [];
    return (data.items || []).filter(item =>
      (item.nationId || '').toLowerCase().includes(q) ||
      (item.fullName || '').toLowerCase().includes(q) ||
      (item.licenseNo || '').toLowerCase().includes(q) ||
      (item.phone || '').toLowerCase().includes(q) ||
      (item.branchName || '').toLowerCase().includes(q) ||
      (item.agentCode || '').toLowerCase().includes(q)
    );
  }, [data.items, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const pagedItems = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, page]);

  const handleExportCsv = () => {
    if (!filteredItems.length) return;
    const headers = [
      'เลขบัตรประชาชน', 'ชื่อ-สกุล', 'เบอร์โทรศัพท์', 'อีเมล', 'สาขา', 'รหัสตัวแทน',
      'เลขที่ใบอนุญาต', 'ประเภทใบอนุญาต', 'วันหมดอายุ', 'คงเหลือ (วัน)',
      'สถานะอบรม', 'ชั่วโมงสะสม 5 ปี', 'เป้าหมาย (ชม.)'
    ];
    const escapeCell = (v) => {
      const s = v == null ? '' : String(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [headers.map(escapeCell).join(',')];
    for (const r of filteredItems) {
      lines.push([
        r.nationId,
        r.fullName,
        r.phone,
        r.email,
        r.branchName,
        r.agentCode,
        r.licenseNo,
        r.licenseType,
        r.licenseExpiryThai,
        r.daysRemaining,
        r.hasPassedTraining ? `ผ่านแล้ว (${r.passedStampsCount} รอบ)` : 'ยังไม่ผ่านการอบรม',
        r.hours5y,
        r.targetHours
      ].map(escapeCell).join(','));
    }
    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `License_Expiry_Alert_${windowDays}d_${statusFilter}_${data.asOfDate || 'today'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const isBranchManager = String(user?.role || '').toLowerCase() === 'branch.manager' || data.isBranchScoped;

  return (
    <div className="bg-white rounded-2xl border border-rose-200/80 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 bg-gradient-to-r from-rose-50 via-amber-50/70 to-white border-b border-rose-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0 mt-0.5">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <span>แจ้งเตือนตัวแทนใบอนุญาตใกล้หมดอายุ (License Expiry Alert)</span>
              {isBranchManager && (
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-800 border border-teal-200 inline-flex items-center gap-1">
                  <Building2 className="w-3 h-3" /> เฉพาะสาขาของท่าน
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              ติดตามตัวแทน/นายหน้าที่ใบอนุญาตใกล้หมดอายุภายใน 30 / 60 / 90 วัน โดยเฉพาะกลุ่มที่ยังไม่ผ่านการอบรมหรือชั่วโมงสะสม 5 ปียังไม่ครบ 50 ชม.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredItems.length === 0}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export รายชื่อติดตาม (.csv)
          </button>
          <button
            type="button"
            onClick={() => void fetchAlerts()}
            disabled={loading}
            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
            title="รีเฟรชข้อมูล"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4 Timeframe KPI Cards */}
      <div className="p-5 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              key: '30',
              label: 'เร่งด่วน ≤ 30 วัน',
              notPassed: data.summary.expiring30NotPassed,
              total: data.summary.expiring30,
              activeCls: 'border-red-500 bg-red-50 ring-2 ring-red-200',
              textCls: 'text-red-700',
              badgeCls: 'bg-red-600 text-white'
            },
            {
              key: '60',
              label: 'ใกล้หมดอายุ ≤ 60 วัน',
              notPassed: data.summary.expiring60NotPassed,
              total: data.summary.expiring60,
              activeCls: 'border-orange-500 bg-orange-50 ring-2 ring-orange-200',
              textCls: 'text-orange-700',
              badgeCls: 'bg-orange-500 text-white'
            },
            {
              key: '90',
              label: 'เตรียมต่ออายุ ≤ 90 วัน',
              notPassed: data.summary.expiring90NotPassed,
              total: data.summary.expiring90,
              activeCls: 'border-amber-500 bg-amber-50 ring-2 ring-amber-200',
              textCls: 'text-amber-700',
              badgeCls: 'bg-amber-500 text-white'
            },
            {
              key: 'expired',
              label: 'หมดอายุแล้ว (≤ 1 ปี)',
              notPassed: data.summary.expiredWithin365NotPassed,
              total: data.summary.expiredWithin365,
              activeCls: 'border-slate-500 bg-slate-100 ring-2 ring-slate-200',
              textCls: 'text-slate-700',
              badgeCls: 'bg-slate-600 text-white'
            }
          ].map(card => {
            const active = windowDays === card.key;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setWindowDays(card.key)}
                className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                  active ? card.activeCls : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-xs font-bold ${card.textCls}`}>{card.label}</span>
                  <Clock className={`w-3.5 h-3.5 ${card.textCls}`} />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className={`text-2xl font-extrabold ${card.textCls}`}>{card.notPassed.toLocaleString()}</span>
                  <span className="text-[11px] text-slate-500">คนยังไม่ผ่านอบรม</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  รวมทั้งหมดในกลุ่ม: <strong className="text-slate-700">{card.total.toLocaleString()}</strong> คน
                </div>
              </button>
            );
          })}
        </div>

        {/* Filters Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: 'not_passed', label: 'ยังไม่ผ่านการอบรม' },
              { key: 'incomplete_50h', label: 'สะสม 5 ปี < 50 ชม.' },
              { key: 'all', label: 'ทั้งหมด' }
            ].map(f => (
              <button
                key={f.key}
                type="button"
                onClick={() => setStatusFilter(f.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  statusFilter === f.key
                    ? 'bg-[#0033A2] text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[240px]">
            {!isBranchManager && data.branches?.length > 0 && (
              <select
                value={selectedBranchId}
                onChange={e => setSelectedBranchId(e.target.value)}
                className="border border-slate-300 bg-white rounded-lg px-2.5 py-1.5 text-xs focus:ring-2 focus:ring-blue-500 max-w-[220px]"
              >
                <option value="">-- ทุกสาขา ({data.branches.length} สาขา) --</option>
                {data.branches.map(b => (
                  <option key={b.branchId} value={b.branchId}>
                    {b.branchName} ({b.count})
                  </option>
                ))}
              </select>
            )}

            <div className="relative min-w-[210px] flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => { setSearchQuery(e.target.value); setPage(1); }}
                placeholder="ค้นหาชื่อ, เลขบัตร, ใบอนุญาต, เบอร์..."
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-slate-500 text-sm">
              <RefreshCw className="w-5 h-5 animate-spin text-[#0033A2] mx-auto mb-2" />
              กำลังโหลดข้อมูลใบอนุญาตใกล้หมดอายุ...
            </div>
          ) : pagedItems.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-sm">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
              <div className="font-semibold text-slate-700">ไม่พบตัวแทนที่ใบอนุญาตใกล้หมดอายุตามเงื่อนไขที่เลือก</div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3.5 py-2.5">สถานะวันหมดอายุ</th>
                    <th className="px-3.5 py-2.5">ชื่อ-สกุล / ติดต่อ</th>
                    <th className="px-3.5 py-2.5">เลขใบอนุญาต / สาขา</th>
                    <th className="px-3.5 py-2.5">สถานะอบรม</th>
                    <th className="px-3.5 py-2.5 w-[150px]">ชั่วโมงสะสม 5 ปี</th>
                    <th className="px-3.5 py-2.5 text-right">ดูข้อมูล</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedItems.map(item => {
                    const pct = Math.min(100, Math.round(((item.hours5y || 0) / (item.targetHours || 50)) * 100));
                    const badgeCls = item.daysRemaining < 0
                      ? 'bg-slate-200 text-slate-800 border-slate-300'
                      : item.daysRemaining <= 30
                      ? 'bg-red-100 text-red-800 border-red-300'
                      : item.daysRemaining <= 60
                      ? 'bg-orange-100 text-orange-800 border-orange-300'
                      : 'bg-amber-100 text-amber-800 border-amber-300';

                    return (
                      <tr key={item.nationId} className="hover:bg-blue-50/30">
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <span className={`inline-block px-2 py-0.5 rounded-full font-bold border text-[11px] ${badgeCls}`}>
                            {item.daysRemaining < 0
                              ? `หมดอายุแล้ว ${Math.abs(item.daysRemaining)} วัน`
                              : item.daysRemaining === 0
                              ? 'หมดอายุวันนี้!'
                              : `เหลือ ${item.daysRemaining} วัน`}
                          </span>
                          <div className="text-[11px] text-slate-500 mt-1">{item.licenseExpiryThai}</div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-bold text-slate-900">{item.fullName || '-'}</div>
                          <div className="font-mono text-[11px] text-slate-500">{item.nationId}</div>
                          {item.phone && (
                            <a href={`tel:${item.phone}`} className="inline-flex items-center gap-1 text-[11px] text-blue-700 hover:underline mt-0.5">
                              <Phone className="w-3 h-3" /> {item.phone}
                            </a>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-mono font-semibold text-slate-800">{item.licenseNo || '-'}</div>
                          <div className="text-[11px] text-slate-500">{item.branchName}</div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          {item.hasPassedTraining ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold text-[11px]">
                              <CheckCircle2 className="w-3 h-3" /> ผ่านแล้ว ({item.passedStampsCount} รอบ)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-semibold text-[11px]">
                              <XCircle className="w-3 h-3" /> ยังไม่ผ่านการอบรม
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center justify-between text-[11px] font-semibold mb-1">
                            <span className={item.hours5y >= 50 ? 'text-emerald-700' : 'text-slate-700'}>
                              {item.hours5y} / {item.targetHours} ชม.
                            </span>
                            <span className="text-slate-400">{pct}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${item.hours5y >= 50 ? 'bg-emerald-500' : item.hours5y >= 24 ? 'bg-blue-500' : 'bg-amber-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <Link
                            to={`/admin/trainees?search=${encodeURIComponent(item.nationId)}`}
                            className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold text-[11px]"
                          >
                            ดูโปรไฟล์
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {filteredItems.length > pageSize && (
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>
                แสดง {((page - 1) * pageSize) + 1}–{Math.min(page * pageSize, filteredItems.length)} จากทั้งหมด <strong>{filteredItems.length.toLocaleString()}</strong> คน
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="p-1.5 rounded border bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-semibold">{page} / {totalPages}</span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded border bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
