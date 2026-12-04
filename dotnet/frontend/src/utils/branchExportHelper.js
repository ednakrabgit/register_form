import * as XLSX from 'xlsx';
import { API_BASE_URL } from '../config/api';
import { finalizeExportAudit, recordExportAudit } from './exportTrackingApi';

const EXPORT_TIMEOUT_MS = 45000;

const sanitizeFileName = (name) =>
  String(name || 'branch_export')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 100);

const clampCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return s.length > 32700 ? `${s.slice(0, 32700)}...` : s;
};

const toCsvLine = (cells) =>
  cells
    .map((v) => {
      const s = clampCell(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(',');

const triggerBlobDownload = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const BRANCH_ROSTER_COLUMNS = [
  { key: 'no', label: 'ลำดับ' },
  { key: 'nationId', label: 'เลขบัตรประชาชน' },
  { key: 'fullName', label: 'ชื่อ-นามสกุล' },
  { key: 'agentCode', label: 'รหัสตัวแทน' },
  { key: 'licenseNo', label: 'เลขใบอนุญาต' },
  { key: 'licenseType', label: 'ประเภท' },
  { key: 'licenseExpiryDate', label: 'วันหมดอายุใบอนุญาต' },
  { key: 'phone', label: 'เบอร์โทร' },
  { key: 'email', label: 'อีเมล' },
  { key: 'regionName', label: 'ภาค' },
  { key: 'branchName', label: 'สาขา' },
  { key: 'trainingStatus', label: 'สถานะการอบรม' },
  { key: 'passedStampsCount', label: 'จำนวนครั้งที่ Stamp ผ่าน' },
  { key: 'hours5y', label: 'ชั่วโมงสะสม 5 ปี' },
  { key: 'completed50h', label: 'สถานะครบ 50 ชม.' },
  { key: 'checkedIn', label: 'เช็คอินเข้าห้องอบรม' },
  { key: 'registeredAt', label: 'วันที่ลงทะเบียนล่าสุด' },
  { key: 'remark', label: 'หมายเหตุ' },
];

/**
 * 1-Click Export รายชื่อผู้สมัครเฉพาะสาขา (หรือภาค) เป็น CSV (UTF-8 BOM) หรือ Excel (.xlsx)
 */
export async function exportBranchRoster({
  token,
  branchId = null,
  regionId = null,
  status = 'all',
  courseType = 'all',
  format = 'xlsx', // 'csv' | 'xlsx'
  signal = null,
}) {
  const params = new URLSearchParams();
  if (branchId !== null && branchId !== undefined && branchId !== '') params.set('branchId', String(branchId));
  if (regionId !== null && regionId !== undefined && regionId !== '') params.set('regionId', String(regionId));
  if (status) params.set('status', status);
  if (courseType) params.set('courseType', courseType);
  if (format) params.set('format', format);

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, EXPORT_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw Object.assign(new Error('ยกเลิกการส่งออกแล้ว'), { isCancelled: true });
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(`${API_BASE_URL}/reports/branch-trainees-export?${params.toString()}`, {
      headers: { Authorization: token ? `Bearer ${token}` : '' },
      signal: controller.signal,
    });

    if (res.status === 408 || res.status === 504) {
      throw Object.assign(new Error('การส่งออกใช้เวลานานเกินกำหนด (Server Timeout)'), { isTimeout: true });
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `ไม่สามารถส่งออกข้อมูลได้ (HTTP ${res.status})`);
    }

    const payload = await res.json();
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    const dateStamp = new Date().toISOString().slice(0, 10);
    const statusSuffix = status && status !== 'all' ? `_${status}` : '';
    const baseName = sanitizeFileName(`รายชื่อ_${payload.branchName || payload.scopeLabel || 'สาขา'}${statusSuffix}_${dateStamp}`);

    if (rows.length === 0) {
      return { total: 0, scopeLabel: payload.scopeLabel, filename: '' };
    }

    if (format === 'csv') {
      const headerLine = toCsvLine(BRANCH_ROSTER_COLUMNS.map((c) => c.label));
      const dataLines = rows.map((r) =>
        toCsvLine(
          BRANCH_ROSTER_COLUMNS.map((c) => {
            const val = r[c.key];
            // Prefix leading-zero IDs/phones with tab/quote-safe string so Excel keeps digits intact
            if (c.key === 'nationId' || c.key === 'licenseNo' || c.key === 'phone' || c.key === 'agentCode') {
              return val ? `="${String(val).replace(/"/g, '""')}"` : '';
            }
            return val ?? '';
          })
        )
      );
      const csvContent = '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const filename = `${baseName}.csv`;
      triggerBlobDownload(blob, filename);
      void finalizeExportAudit(payload.exportLogId, { fileName: filename, fileFormat: 'csv', rowCount: rows.length, status: 'Success' }, token);
      return { total: rows.length, scopeLabel: payload.scopeLabel, filename };
    }

    // Excel .xlsx
    const sheetRows = rows.map((r) => {
      const obj = {};
      BRANCH_ROSTER_COLUMNS.forEach((c) => {
        obj[c.label] = clampCell(r[c.key]);
      });
      return obj;
    });
    const ws = XLSX.utils.json_to_sheet(sheetRows);
    ws['!cols'] = BRANCH_ROSTER_COLUMNS.map((c) => ({
      wch: c.key === 'fullName' || c.key === 'email' || c.key === 'remark' ? 24 : c.key === 'trainingStatus' || c.key === 'branchName' ? 20 : 15,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'รายชื่อสาขา');
    const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbOut], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const filename = `${baseName}.xlsx`;
    triggerBlobDownload(blob, filename);
    void finalizeExportAudit(payload.exportLogId, { fileName: filename, fileFormat: 'xlsx', rowCount: rows.length, status: 'Success' }, token);
    return { total: rows.length, scopeLabel: payload.scopeLabel, filename };
  } catch (err) {
    if (err.name === 'AbortError') {
      if (timedOut) {
        throw Object.assign(new Error('หมดเวลาการเชื่อมต่อ (เกิน 45 วินาที) กรุณาลองใหม่อีกครั้ง'), { isTimeout: true });
      }
      throw Object.assign(new Error('ยกเลิกการส่งออกแล้ว'), { isCancelled: true });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }
}

export function exportComparisonSummary({ regions = [], branches = [], format = 'xlsx', token = null }) {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const cols = [
    { key: 'regionName', label: 'ภาค' },
    { key: 'branchCode', label: 'รหัสสาขา' },
    { key: 'branchName', label: 'สาขา' },
    { key: 'registeredCount', label: 'ลงทะเบียน (คน)' },
    { key: 'agentCount', label: 'ตัวแทน' },
    { key: 'brokerCount', label: 'นายหน้า' },
    { key: 'passedCount', label: 'ผ่านอบรมแล้ว (คน)' },
    { key: 'notPassedCount', label: 'ยังไม่ผ่าน (คน)' },
    { key: 'partialCount', label: 'ผ่าน 1/2 วิชา' },
    { key: 'passRate', label: 'อัตราผ่าน (%)' },
    { key: 'completed50hCount', label: 'ครบ 50 ชม.' },
    { key: 'avgHours5y', label: 'เฉลี่ยชั่วโมง 5 ปี' },
    { key: 'expiring90dCount', label: 'ใบอนุญาตใกล้หมดอายุ 90 วัน' },
    { key: 'checkedInCount', label: 'เช็คอินแล้ว' },
    { key: 'phone', label: 'เบอร์โทรสาขา' },
  ];

  if (format === 'csv') {
    const headerLine = toCsvLine(cols.map((c) => c.label));
    const lines = branches.map((b) => toCsvLine(cols.map((c) => b[c.key] ?? '')));
    const blob = new Blob(['\uFEFF' + [headerLine, ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const filename = `สรุปเปรียบเทียบรายสาขา_${dateStamp}.csv`;
    triggerBlobDownload(blob, filename);
    void recordExportAudit({
      token,
      reportSource: 'branch_summary',
      reportTitle: 'สรุปเปรียบเทียบรายภาคและสาขา',
      fileFormat: 'csv',
      fileName: filename,
      rowCount: branches.length,
      columnMode: 'summary',
      filterSummary: `${regions.length} ภาค / ${branches.length} สาขา`,
      branchScope: `${branches.length} สาขา`,
    });
    return filename;
  }

  const wb = XLSX.utils.book_new();
  const regSheet = XLSX.utils.json_to_sheet(
    regions.map((r) => ({
      'ภาค': r.regionName,
      'จำนวนสาขา': r.branchCount,
      'ลงทะเบียน (คน)': r.registeredCount,
      'ตัวแทน': r.agentCount,
      'นายหน้า': r.brokerCount,
      'ผ่านอบรมแล้ว (คน)': r.passedCount,
      'ยังไม่ผ่าน (คน)': r.notPassedCount,
      'ผ่าน 1/2 วิชา': r.partialCount,
      'อัตราผ่าน (%)': r.passRate,
      'สัดส่วนผู้สมัคร (%)': r.shareOfTotalPercent,
      'ครบ 50 ชม.': r.completed50hCount,
      'เฉลี่ยชั่วโมง 5 ปี': r.avgHours5y,
      'ใกล้หมดอายุ 90 วัน': r.expiring90dCount,
      'สาขาที่อัตราผ่านสูงสุด': r.topBranchName,
    }))
  );
  XLSX.utils.book_append_sheet(wb, regSheet, 'สรุปรายภาค (6 ภาค)');

  const brSheet = XLSX.utils.json_to_sheet(
    branches.map((b) => {
      const row = {};
      cols.forEach((c) => {
        row[c.label] = clampCell(b[c.key]);
      });
      return row;
    })
  );
  XLSX.utils.book_append_sheet(wb, brSheet, 'สรุปรายสาขา (42 สาขา)');

  const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbOut], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const filename = `สรุปเปรียบเทียบรายภาคและสาขา_${dateStamp}.xlsx`;
  triggerBlobDownload(blob, filename);
  void recordExportAudit({
    token,
    reportSource: 'branch_summary',
    reportTitle: 'สรุปเปรียบเทียบรายภาคและสาขา',
    fileFormat: 'xlsx',
    fileName: filename,
    rowCount: branches.length,
    columnMode: 'summary',
    filterSummary: `${regions.length} ภาค / ${branches.length} สาขา`,
    branchScope: `${branches.length} สาขา`,
  });
  return filename;
}
