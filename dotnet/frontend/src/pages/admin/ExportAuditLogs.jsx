import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../../config/api';
import { getExportAuthHeaders } from '../../utils/exportTrackingApi';

const SOURCE_LABELS = {
  export_data: 'ส่งออกข้อมูลผู้สมัคร (Export Data)',
  branch_roster: 'รายชื่อเฉพาะสาขา (Branch Roster)',
  branch_summary: 'สรุปเปรียบเทียบภาค/สาขา',
  attendance_csv: 'ใบลงชื่อเข้าอบรม (Attendance CSV)',
};

const COLUMN_MODE_LABELS = {
  all: 'ทุกคอลัมน์',
  main: 'เฉพาะข้อมูลหลัก',
  custom: 'กำหนดคอลัมน์เอง',
  bulk_lms: 'Template LMS',
  branch_roster: 'คอลัมน์รายชื่อสาขา',
  summary: 'ตารางสรุป',
  attendance: 'เช็คอินเข้าอบรม',
};

const STATUS_BADGE = {
  Success: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Empty: 'bg-slate-100 text-slate-700 border-slate-200',
  Cancelled: 'bg-amber-100 text-amber-800 border-amber-200',
  Failed: 'bg-rose-100 text-rose-800 border-rose-200',
};

function formatDateTime(dtStr) {
  if (!dtStr) return '-';
  try {
    return new Date(dtStr).toLocaleString('th-TH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return dtStr;
  }
}

export default function ExportAuditLogs({ embedded = false }) {
  const [logs, setLogs] = useState([]);
  const [summary, setSummary] = useState({ totalExports: 0, todayExports: 0, totalRowsExported: 0, uniqueExporters: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [source, setSource] = useState('all');
  const [format, setFormat] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedDetail, setSelectedDetail] = useState(null);

  const fetchLogs = useCallback(async (targetPage = page) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      qs.set('page', String(targetPage));
      qs.set('pageSize', '40');
      if (source !== 'all') qs.set('source', source);
      if (format !== 'all') qs.set('format', format);
      if (status !== 'all') qs.set('status', status);
      if (search.trim()) qs.set('search', search.trim());
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);

      const res = await fetch(`${API_BASE_URL}/export-tracking/logs?${qs.toString()}`, {
        headers: getExportAuthHeaders(),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || `ไม่สามารถโหลดข้อมูลได้ (HTTP ${res.status})`);
      }
      const data = await res.json();
      setLogs(Array.isArray(data.items) ? data.items : []);
      setSummary(data.summary || { totalExports: 0, todayExports: 0, totalRowsExported: 0, uniqueExporters: 0 });
      setTotalPages(Math.max(1, data.totalPages || 1));
    } catch (err) {
      setError(err.message || 'เกิดข้อผิดพลาดในการโหลดประวัติการส่งออก');
    } finally {
      setLoading(false);
    }
  }, [page, source, format, status, search, fromDate, toDate]);

  useEffect(() => {
    void fetchLogs(page);
  }, [page, source, format, status, fromDate, toDate, fetchLogs]);

  const formatCriteriaPretty = (jsonStr) => {
    if (!jsonStr) return '-';
    try {
      return JSON.stringify(JSON.parse(jsonStr), null, 2);
    } catch {
      return jsonStr;
    }
  };

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
          <div>
            <h2 className="text-2xl font-bold text-primary flex items-center gap-2.5">
              <i className="fas fa-shield-alt text-amber-500"></i>
              ประวัติการส่งออกข้อมูล (PDPA Export Audit Log)
            </h2>
            <p className="text-sm text-gray-500 mt-1">
              ตรวจสอบย้อนหลังว่าผู้ใดส่งออกข้อมูลส่วนบุคคลออกไปเมื่อไหร่ เงื่อนไขใด ประเภทไฟล์ใด และจำนวนกี่รายการ
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/admin/reports/export"
              className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90"
            >
              <i className="fas fa-file-export mr-1.5"></i> ไปหน้า Export ข้อมูล
            </Link>
            <Link
              to="/admin/reports"
              className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50"
            >
              <i className="fas fa-arrow-left mr-1.5"></i> กลับหน้ารายงาน
            </Link>
          </div>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-blue-200 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">จำนวนครั้งที่ส่งออก (ตามตัวกรอง)</div>
          <div className="text-2xl font-extrabold text-primary mt-1">{Number(summary.totalExports || 0).toLocaleString()}</div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">ส่งออกวันนี้ (เวลาไทย)</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{Number(summary.todayExports || 0).toLocaleString()}</div>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">จำนวนแถวข้อมูลรวมที่ส่งออก</div>
          <div className="text-2xl font-extrabold text-amber-700 mt-1">{Number(summary.totalRowsExported || 0).toLocaleString()}</div>
        </div>
        <div className="bg-white border border-purple-200 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">ผู้ใช้งานที่ทำการส่งออก</div>
          <div className="text-2xl font-extrabold text-purple-700 mt-1">{Number(summary.uniqueExporters || 0).toLocaleString()} คน</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-xs grid grid-cols-1 md:grid-cols-6 gap-3">
        <div className="md:col-span-2">
          <label className="block text-xs font-semibold text-gray-600 mb-1">ค้นหา (ชื่อผู้ใช้ / ไฟล์ / เงื่อนไข / Preset)</label>
          <input
            type="text"
            placeholder="พิมพ์คำค้นหา..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            onKeyDown={(e) => e.key === 'Enter' && void fetchLogs(1)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">แหล่งรายงาน</label>
          <select
            value={source}
            onChange={(e) => { setSource(e.target.value); setPage(1); }}
            className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm bg-white"
          >
            <option value="all">ทั้งหมด</option>
            <option value="export_data">Export Data</option>
            <option value="branch_roster">รายชื่อเฉพาะสาขา</option>
            <option value="branch_summary">สรุปเปรียบเทียบสาขา</option>
            <option value="attendance_csv">ใบลงชื่อ Attendance</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">ประเภทไฟล์</label>
          <select
            value={format}
            onChange={(e) => { setFormat(e.target.value); setPage(1); }}
            className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm bg-white"
          >
            <option value="all">ทุกไฟล์</option>
            <option value="xlsx">Excel (.xlsx)</option>
            <option value="xls">Excel (.xls)</option>
            <option value="csv">CSV (.csv)</option>
            <option value="zip">ZIP Archive</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">ตั้งแต่วันที่</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
            className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">ถึงวันที่</label>
          <div className="flex gap-1.5">
            <input
              type="date"
              value={toDate}
              onChange={(e) => { setToDate(e.target.value); setPage(1); }}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => void fetchLogs(1)}
              className="px-3 py-2 bg-primary text-white rounded-lg text-sm hover:bg-primary/90 cursor-pointer shrink-0"
              title="รีเฟรช"
            >
              <i className="fas fa-sync-alt"></i>
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="text-center py-12 text-gray-500">
          <i className="fas fa-circle-notch fa-spin text-2xl text-primary mb-2 block"></i>
          กำลังโหลดประวัติการส่งออก...
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-lg text-sm">{error}</div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-xs text-gray-600 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">วัน-เวลาที่ส่งออก</th>
                  <th className="px-4 py-3 text-left">ผู้ส่งออก (Role / IP)</th>
                  <th className="px-4 py-3 text-left">รายงาน / Preset</th>
                  <th className="px-4 py-3 text-center">ไฟล์ &amp; จำนวนแถว</th>
                  <th className="px-4 py-3 text-left">เงื่อนไข / ขอบเขต</th>
                  <th className="px-4 py-3 text-center">สถานะ</th>
                  <th className="px-4 py-3 text-center">รายละเอียด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-gray-500">
                      ยังไม่มีประวัติการส่งออกตามเงื่อนไขที่เลือก
                    </td>
                  </tr>
                ) : (
                  logs.map(log => (
                    <tr key={log.id} className="hover:bg-blue-50/30">
                      <td className="px-4 py-3 whitespace-nowrap text-xs text-gray-700 font-medium">
                        {formatDateTime(log.exportedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-gray-900">{log.exporterUsername}</div>
                        <div className="text-[11px] text-gray-500">
                          {log.exporterRole || '-'} {log.ipAddress ? `• IP: ${log.ipAddress}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-800">{SOURCE_LABELS[log.reportSource] || log.reportTitle || log.reportSource}</div>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          {log.columnMode && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {COLUMN_MODE_LABELS[log.columnMode] || log.columnMode}
                            </span>
                          )}
                          {log.presetName && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                              <i className="fas fa-bookmark mr-1"></i>{log.presetName}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-xs font-bold uppercase">
                          {log.fileFormat}
                        </span>
                        <div className="text-xs text-gray-700 font-semibold mt-1">
                          {Number(log.rowCount || 0).toLocaleString()} แถว
                        </div>
                      </td>
                      <td className="px-4 py-3 max-w-xs">
                        <div className="text-xs text-gray-700 line-clamp-2" title={log.filterSummary || ''}>
                          {log.filterSummary || '-'}
                        </div>
                        {log.fileName && (
                          <div className="text-[11px] text-gray-400 truncate mt-0.5" title={log.fileName}>
                            ไฟล์: {log.fileName}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full border text-xs font-semibold ${STATUS_BADGE[log.status] || STATUS_BADGE.Success}`}>
                          {log.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedDetail(log)}
                          className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                        >
                          ดู JSON
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-t text-xs text-gray-600">
              <span>หน้า {page} จาก {totalPages}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="px-3 py-1 border rounded bg-white disabled:opacity-50 cursor-pointer"
                >
                  ก่อนหน้า
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  className="px-3 py-1 border rounded bg-white disabled:opacity-50 cursor-pointer"
                >
                  ถัดไป
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Criteria JSON Detail Modal */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b bg-gray-50 flex items-center justify-between">
              <h3 className="font-bold text-gray-900">
                รายละเอียดการส่งออก #{selectedDetail.id} — {selectedDetail.exporterUsername}
              </h3>
              <button type="button" onClick={() => setSelectedDetail(null)} className="text-gray-400 hover:text-gray-700 cursor-pointer">
                <i className="fas fa-times text-lg"></i>
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-lg border">
                <div><strong>วันเวลา:</strong> {formatDateTime(selectedDetail.exportedAt)}</div>
                <div><strong>IP Address:</strong> {selectedDetail.ipAddress || '-'}</div>
                <div><strong>ขอบเขตสาขา:</strong> {selectedDetail.branchScope || '-'}</div>
                <div><strong>ชื่อไฟล์:</strong> {selectedDetail.fileName || '-'}</div>
              </div>
              <div>
                <div className="text-xs font-bold text-gray-700 mb-1">เงื่อนไข Filter Criteria (JSON):</div>
                <pre className="bg-slate-900 text-emerald-300 p-3 rounded-lg text-xs overflow-x-auto">
                  {formatCriteriaPretty(selectedDetail.filterCriteriaJson)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
