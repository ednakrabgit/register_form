import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import jsQR from 'jsqr';
import { API_BASE_URL } from '../../config/api';
import { recordExportAudit } from '../../utils/exportTrackingApi';
import BranchContactCard, { formatBranchAddress } from '../../components/BranchContactCard';
import RegistrationConfirmationModal from '../../components/RegistrationConfirmationModal';
import { useAuth } from '../../context/AuthContext';

function getAuthHeaders(includeJson = false) {
  const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (includeJson) headers['Content-Type'] = 'application/json';
  return headers;
}

function getSessionBuddhistYear(session) {
  if (!session) return 'other';
  const rawDate = (session.courseDate || '').trim();
  const isoMatch = rawDate.match(/^(\d{4})/);
  if (isoMatch) {
    const yr = Number.parseInt(isoMatch[1], 10);
    if (yr > 0) {
      return String(yr < 2400 ? yr + 543 : yr);
    }
  }
  const dispMatch = (session.dateDisplay || '').match(/(25\d{2}|24\d{2})/);
  if (dispMatch) return dispMatch[1];
  return 'other';
}

export default function AttendanceSheet() {
  const { canEditMenu } = useAuth();
  const canEditAttendance = canEditMenu ? canEditMenu('attendance') : true;
  const [searchParams] = useSearchParams();
  const initialCheckinCode = searchParams.get('checkin') || '';

  const [activeTab, setActiveTab] = useState(initialCheckinCode ? 'scanner' : 'sheet'); // 'sheet' | 'scanner'
  const [metaLoading, setMetaLoading] = useState(true);
  const [sessions, setSessions] = useState([]);
  const [branches, setBranches] = useState([]);
  const [isBranchScoped, setIsBranchScoped] = useState(false);
  const [canCheckIn, setCanCheckIn] = useState(true);

  // Selected year, session & branch
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedSessionKey, setSelectedSessionKey] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [checkinFilter, setCheckinFilter] = useState('all'); // 'all' | 'checked' | 'pending'

  // Sheet data
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheet, setSheet] = useState({
    sessionKey: 'general',
    sessionLabel: 'ทุกหลักสูตร',
    courseName: 'ทุกหลักสูตร',
    subjectName: '',
    dateDisplay: '-',
    branchContact: null,
    summary: { totalRegistered: 0, checkedInCount: 0, pendingCount: 0, checkinRatePercent: 0 },
    items: []
  });

  // Check-in / Scanner state
  const [manualInput, setManualInput] = useState(initialCheckinCode);
  const [checkingIn, setCheckingIn] = useState(false);
  const [lastScanResult, setLastScanResult] = useState(null); // { status: 'success'|'duplicate'|'error', message, trainee, checkin }
  const [recentScans, setRecentScans] = useState([]);
  const [busyNationId, setBusyNationId] = useState(null);
  const [batchCheckingIn, setBatchCheckingIn] = useState(false);
  const [qrPreviewTrainee, setQrPreviewTrainee] = useState(null);

  // Camera QR Scanner refs
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const lastDecodedRef = useRef({ code: '', ts: 0 });

  const availableYears = useMemo(() => {
    const countByYear = new Map();
    sessions.forEach(s => {
      const y = getSessionBuddhistYear(s);
      countByYear.set(y, (countByYear.get(y) || 0) + 1);
    });
    return Array.from(countByYear.entries())
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => {
        if (a.year === 'other') return 1;
        if (b.year === 'other') return -1;
        return b.year.localeCompare(a.year);
      });
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    if (!selectedYear || selectedYear === 'all') return sessions;
    return sessions.filter(s => getSessionBuddhistYear(s) === selectedYear);
  }, [sessions, selectedYear]);

  const selectedSessionObj = useMemo(
    () => sessions.find(s => s.sessionKey === selectedSessionKey) || null,
    [sessions, selectedSessionKey]
  );

  // Load sessions & branches
  const fetchMeta = useCallback(async () => {
    setMetaLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/attendance/sessions`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error('ไม่สามารถโหลดรอบหลักสูตรได้');
      const json = await res.json();
      const loadedSessions = json.sessions || [];
      const loadedBranches = json.branches || [];

      setSessions(loadedSessions);
      setBranches(loadedBranches);
      setIsBranchScoped(Boolean(json.isBranchScoped));
      setCanCheckIn((json.canCheckIn !== false) && canEditAttendance);

      if (json.isBranchScoped && loadedBranches.length === 1) {
        setSelectedBranchId(String(loadedBranches[0].branchId));
      }

      // Auto-select default year (current B.E. year if available, otherwise latest year with sessions)
      let defaultYear = selectedYear;
      if (!defaultYear && loadedSessions.length > 0) {
        const currentBeYear = String(new Date().getFullYear() + 543);
        const firstWithRegs = loadedSessions.find(s => s.registeredCount > 0) || loadedSessions[0];
        const hasCurrentBe = loadedSessions.some(s => getSessionBuddhistYear(s) === currentBeYear);
        defaultYear = hasCurrentBe ? currentBeYear : getSessionBuddhistYear(firstWithRegs);
        setSelectedYear(defaultYear);
      }

      // Auto-select first session that has registrants within selected year
      if (!selectedSessionKey && loadedSessions.length > 0) {
        const yearPool = (defaultYear && defaultYear !== 'all')
          ? loadedSessions.filter(s => getSessionBuddhistYear(s) === defaultYear)
          : loadedSessions;
        const pool = yearPool.length > 0 ? yearPool : loadedSessions;
        const firstWithRegs = pool.find(s => s.registeredCount > 0) || pool[0];
        setSelectedSessionKey(firstWithRegs.sessionKey);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setMetaLoading(false);
    }
  }, [selectedYear, selectedSessionKey]);

  const handleYearChange = (nextYear) => {
    setSelectedYear(nextYear);
    if (!nextYear || nextYear === 'all') return;

    const matchingSessions = sessions.filter(s => getSessionBuddhistYear(s) === nextYear);
    if (selectedSessionKey && matchingSessions.some(s => s.sessionKey === selectedSessionKey)) {
      return;
    }
    const nextSession = matchingSessions.find(s => s.registeredCount > 0) || matchingSessions[0];
    setSelectedSessionKey(nextSession ? nextSession.sessionKey : '');
  };

  useEffect(() => {
    void fetchMeta();
  }, []);

  // Load attendance sheet whenever session or branch changes
  const fetchSheet = useCallback(async () => {
    if (!selectedSessionObj && !selectedBranchId && sessions.length > 0) return;
    setSheetLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedSessionObj?.courseId) params.set('courseId', String(selectedSessionObj.courseId));
      if (selectedSessionObj?.dateId) params.set('dateId', String(selectedSessionObj.dateId));
      if (selectedSessionObj?.renewOtherId) params.set('renewOtherId', String(selectedSessionObj.renewOtherId));
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));

      const res = await fetch(`${API_BASE_URL}/attendance/sheet?${params.toString()}`, {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        setSheet(await res.json());
      }
    } catch (err) {
      console.error('Failed to fetch attendance sheet:', err);
    } finally {
      setSheetLoading(false);
    }
  }, [selectedSessionObj, selectedBranchId, sessions.length]);

  useEffect(() => {
    if (!metaLoading) {
      void fetchSheet();
    }
  }, [metaLoading, fetchSheet]);

  // Execute check-in (QR or Manual)
  const submitCheckIn = useCallback(async (codeOrNationId, method = 'qr') => {
    const clean = (codeOrNationId || '').trim();
    if (!clean) return;
    setCheckingIn(true);
    try {
      const res = await fetch(`${API_BASE_URL}/attendance/checkin`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          codeOrNationId: clean,
          sessionKey: sheet.sessionKey || selectedSessionObj?.sessionKey || 'general',
          sessionLabel: sheet.sessionLabel || selectedSessionObj?.courseName || '',
          courseId: selectedSessionObj?.courseId || null,
          dateId: selectedSessionObj?.dateId || null,
          renewOtherId: selectedSessionObj?.renewOtherId || null,
          method
        })
      });
      const json = await res.json();
      if (!res.ok) {
        setLastScanResult({ status: 'error', message: json.message || 'เช็คอินไม่สำเร็จ' });
        return;
      }

      const resultObj = {
        status: json.alreadyCheckedIn ? 'duplicate' : 'success',
        message: json.message,
        trainee: json.trainee,
        checkin: json.checkin,
        ts: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      };
      setLastScanResult(resultObj);
      setRecentScans(prev => [resultObj, ...prev.slice(0, 14)]);
      setManualInput('');
      await fetchSheet();
    } catch (err) {
      setLastScanResult({ status: 'error', message: err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ' });
    } finally {
      setCheckingIn(false);
    }
  }, [sheet.sessionKey, sheet.sessionLabel, selectedSessionObj, fetchSheet]);

  const handleToggleRowCheckIn = async (row) => {
    if (!canCheckIn || busyNationId === row.nationId) return;
    setBusyNationId(row.nationId);
    try {
      if (row.checkedIn && row.checkinId) {
        if (!window.confirm(`ต้องการยกเลิกการ Check-in ของ "${row.fullName}" ใช่หรือไม่?`)) return;
        const res = await fetch(`${API_BASE_URL}/attendance/checkin/${row.checkinId}`, {
          method: 'DELETE',
          headers: getAuthHeaders()
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          alert(j.message || 'ยกเลิกไม่สำเร็จ');
          return;
        }
        await fetchSheet();
      } else {
        await submitCheckIn(row.nationId, 'admin_checkbox');
      }
    } finally {
      setBusyNationId(null);
    }
  };

  const handleBatchCheckInVisible = async () => {
    if (!canCheckIn || batchCheckingIn) return;
    const pendingRows = filteredItems.filter(r => !r.checkedIn);
    if (pendingRows.length === 0) return;

    if (!window.confirm(`ยืนยันเช็คอินแทนผู้เข้าอบรมที่ยังไม่เช็คอินทั้งหมดตามรายการที่แสดง จำนวน ${pendingRows.length} คน ใช่หรือไม่?`)) {
      return;
    }

    setBatchCheckingIn(true);
    try {
      const res = await fetch(`${API_BASE_URL}/attendance/batch-checkin`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          nationIds: pendingRows.map(r => r.nationId),
          sessionKey: sheet.sessionKey || selectedSessionObj?.sessionKey || 'general',
          sessionLabel: sheet.sessionLabel || selectedSessionObj?.courseName || '',
          courseId: selectedSessionObj?.courseId || null,
          dateId: selectedSessionObj?.dateId || null,
          renewOtherId: selectedSessionObj?.renewOtherId || null,
          method: 'admin_checkbox'
        })
      });
      const json = await res.json();
      if (!res.ok) {
        alert(json.message || 'เช็คอินแบบกลุ่มไม่สำเร็จ');
        return;
      }
      await fetchSheet();
    } catch (err) {
      alert(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setBatchCheckingIn(false);
    }
  };

  // Camera Scanner Lifecycle
  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          void videoRef.current.play();
        }
      }, 60);
    } catch (err) {
      setCameraError('ไม่สามารถเปิดกล้องได้ (กรุณาอนุญาตสิทธิ์กล้อง หรือใช้ช่องกรอก/เครื่องสแกนบาร์โค้ดด้านขวาแทน)');
      setCameraActive(false);
    }
  };

  useEffect(() => {
    if (!cameraActive) return;

    const scanFrame = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'dontInvert' });
          if (code && code.data) {
            const now = Date.now();
            if (code.data !== lastDecodedRef.current.code || now - lastDecodedRef.current.ts > 4000) {
              lastDecodedRef.current = { code: code.data, ts: now };
              void submitCheckIn(code.data, 'qr');
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(scanFrame);
    };

    rafRef.current = requestAnimationFrame(scanFrame);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [cameraActive, submitCheckIn]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  useEffect(() => {
    if (activeTab !== 'scanner' && cameraActive) {
      stopCamera();
    }
  }, [activeTab, cameraActive, stopCamera]);

  // Filter table rows
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (sheet.items || []).filter(item => {
      if (checkinFilter === 'checked' && !item.checkedIn) return false;
      if (checkinFilter === 'pending' && item.checkedIn) return false;
      if (!q) return true;
      return (item.nationId || '').includes(q) ||
        (item.fullName || '').toLowerCase().includes(q) ||
        (item.licenseNo || '').toLowerCase().includes(q) ||
        (item.phone || '').includes(q) ||
        (item.branchName || '').toLowerCase().includes(q) ||
        (item.agentCode || '').toLowerCase().includes(q);
    });
  }, [sheet.items, searchQuery, checkinFilter]);

  // Print Official A4 Attendance Sheet (PDF)
  const handlePrintAttendancePdf = () => {
    const logoUrl = `${window.location.origin}/logo-vonlinelearning.jpg`;
    const branchContact = sheet.branchContact;
    const branchAddr = formatBranchAddress(branchContact);
    const nowStr = new Date().toLocaleString('th-TH', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

    const esc = (v) => String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const rowsHtml = filteredItems.map((r, idx) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td><b>${esc(r.fullName)}</b><div style="font-size:10px;color:#64748b;font-family:monospace;">${esc(r.maskedNationId)}</div></td>
        <td style="font-family:monospace;text-align:center;">${esc(r.licenseNo || '-')}</td>
        <td style="font-family:monospace;text-align:center;">${esc(r.agentCode || '-')}</td>
        <td>${esc(r.branchName)}</td>
        <td style="text-align:center;">${esc(r.phone || '-')}</td>
        <td style="text-align:center;color:${r.checkedIn ? '#047857' : '#94a3b8'};font-weight:${r.checkedIn ? '700' : '400'};">
          ${r.checkedIn ? esc(r.checkedInTimeDisplay || 'เช็คอินแล้ว') : ''}
        </td>
        <td style="height:34px;"></td>
      </tr>
    `).join('');

    const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>ใบลงชื่อเข้าอบรม - ${esc(sheet.sessionLabel)}</title>
  <style>
    @page { size: A4 landscape; margin: 11mm; }
    body { font-family: "Sarabun", "Tahoma", "Segoe UI", sans-serif; color: #0f172a; margin: 0; font-size: 12px; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2.5px solid #0033A2; padding-bottom: 8px; margin-bottom: 10px; }
    .logo { height: 46px; object-fit: contain; }
    .title { font-size: 18px; font-weight: 800; color: #0033A2; }
    .meta-box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 12px; margin-bottom: 10px; display: flex; justify-content: space-between; gap: 16px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #94a3b8; padding: 5px 6px; vertical-align: middle; }
    th { background: #0033A2; color: #ffffff; font-weight: 700; font-size: 11.5px; }
    tr:nth-child(even) td { background: #f8fafc; }
    .sign-grid { display: flex; justify-content: space-around; margin-top: 24px; page-break-inside: avoid; }
    .sign-box { text-align: center; width: 260px; font-size: 12px; }
    .sign-line { border-bottom: 1px dotted #334155; height: 28px; margin-bottom: 6px; }
    .footer { margin-top: 14px; font-size: 10px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="title">ใบลงชื่อผู้เข้าอบรม (Training Attendance Sheet)</div>
      <div style="font-size:12px;color:#475569;">ศูนย์ฝึกอบรมและพัฒนานักประกันภัย บริษัท วิริยะประกันภัย จำกัด (มหาชน)</div>
    </div>
    <img class="logo" src="${logoUrl}" onerror="this.style.display='none'" />
  </div>

  <div class="meta-box">
    <div style="flex:1;">
      <div><b>หลักสูตร:</b> ${esc(sheet.courseName)}${sheet.subjectName ? ` — ${esc(sheet.subjectName)}` : ''}</div>
      <div><b>รอบวันที่อบรม:</b> ${esc(sheet.dateDisplay)} &nbsp;&nbsp;|&nbsp;&nbsp; <b>จำนวนรายชื่อ:</b> ${filteredItems.length} คน (เช็คอินแล้ว ${filteredItems.filter(x => x.checkedIn).length} คน)</div>
      ${branchContact ? `<div style="margin-top:3px;"><b>สาขาต้นสังกัด:</b> ${esc(branchContact.departmentName || branchContact.branchName)} ${branchContact.branchCode ? `(รหัส ${esc(branchContact.branchCode)})` : ''} — ${esc(branchAddr)} ${branchContact.phone ? `<b>โทร:</b> ${esc(branchContact.phone)}` : ''}</div>` : ''}
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:42px;">ลำดับ</th>
        <th style="width:190px;">ชื่อ - นามสกุล</th>
        <th style="width:95px;">เลขใบอนุญาต</th>
        <th style="width:72px;">รหัสตัวแทน</th>
        <th style="width:115px;">สาขา</th>
        <th style="width:95px;">เบอร์โทรศัพท์</th>
        <th style="width:80px;">เวลาเช็คอิน</th>
        <th style="width:170px;">ลายมือชื่อผู้เข้าอบรม</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="8" style="text-align:center;padding:20px;">ไม่พบรายชื่อผู้ลงทะเบียน</td></tr>'}
    </tbody>
  </table>

  <div class="sign-grid">
    <div class="sign-box">
      <div class="sign-line"></div>
      <div>(..........................................................)</div>
      <div style="font-weight:700;margin-top:2px;">ผู้ควบคุมการอบรม / เจ้าหน้าที่สาขา</div>
    </div>
    <div class="sign-box">
      <div class="sign-line"></div>
      <div>(..........................................................)</div>
      <div style="font-weight:700;margin-top:2px;">วิทยากร / ศูนย์ฝึกอบรมและพัฒนานักประกันภัย</div>
    </div>
  </div>

  <div class="footer">
    <div>ระบบลงทะเบียนอบรม Viriyah Online Learning Portal</div>
    <div>พิมพ์เมื่อ: ${esc(nowStr)}</div>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1100,height=780');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      alert('กรุณาอนุญาตป๊อปอัป (Pop-up) เพื่อพิมพ์ใบลงชื่อเข้าอบรม');
    }
  };

  // Export Attendance CSV
  const handleExportCsv = () => {
    if (!filteredItems.length) return;
    const headers = ['ลำดับ', 'เลขบัตรประชาชน', 'ชื่อ-สกุล', 'เลขใบอนุญาต', 'รหัสตัวแทน', 'สาขา', 'เบอร์โทร', 'สถานะเช็คอิน', 'เวลาเช็คอิน', 'วิธีเช็คอิน', 'ผู้บันทึก'];
    const esc = (v) => {
      const s = v == null ? '' : String(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [headers.map(esc).join(',')];
    filteredItems.forEach((r, idx) => {
      lines.push([
        idx + 1, r.nationId, r.fullName, r.licenseNo, r.agentCode, r.branchName, r.phone,
        r.checkedIn ? 'เช็คอินแล้ว' : 'ยังไม่เช็คอิน',
        r.checkedInAt || '', r.method || '', r.checkedInBy || ''
      ].map(esc).join(','));
    });
    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const downloadName = `Attendance_${(sheet.sessionKey || 'sheet').replace(/[:/]/g, '_')}.csv`;
    a.download = downloadName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    void recordExportAudit({
      reportSource: 'attendance_csv',
      reportTitle: `ใบลงชื่อเข้าอบรม: ${sheet.sessionLabel || sheet.sessionKey || 'ทั้งหมด'}`,
      fileFormat: 'csv',
      fileName: downloadName,
      rowCount: filteredItems.length,
      columnMode: 'attendance',
      filterCriteria: { sessionKey: sheet.sessionKey, branchId: sheet.branchId || null },
      filterSummary: `รอบ: ${sheet.sessionLabel || sheet.sessionKey || '-'}`,
      branchScope: sheet.branchName || 'ทุกสาขา',
    });
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0033A2] flex items-center gap-3">
            <i className="fas fa-qrcode text-[#FCAF17]"></i>
            ใบลงชื่อเข้าอบรม (Attendance Sheet) &amp; QR Code Check-in
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            พิมพ์ใบเซ็นชื่อเข้าห้องอบรมแยกตามรอบและสาขา พร้อมสแกน QR Code เช็คอินผู้เข้าอบรมแบบเรียลไทม์
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePrintAttendancePdf}
            disabled={filteredItems.length === 0}
            className="px-4 py-2 rounded-lg bg-[#0033A2] hover:bg-[#1434A2] text-white text-sm font-bold shadow flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <i className="fas fa-print text-[#FCAF17]"></i>
            พิมพ์ใบเซ็นชื่อเข้าอบรม (PDF)
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredItems.length === 0}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <i className="fas fa-file-csv"></i>
            Export CSV
          </button>
        </div>
      </div>

      {/* Session & Branch Selector Card */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              <i className="fas fa-calendar-alt mr-1 text-blue-600"></i> เลือกปี (พ.ศ.)
            </label>
            <select
              value={selectedYear || 'all'}
              onChange={e => handleYearChange(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 bg-white font-semibold"
            >
              <option value="all">-- ทุกปี ({sessions.length} รอบ) --</option>
              {availableYears.map(y => (
                <option key={y.year} value={y.year}>
                  {y.year === 'other' ? `ไม่ระบุปี (${y.count} รอบ)` : `ปี ${y.year} (${y.count} รอบ)`}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-6">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              <i className="fas fa-calendar-check mr-1 text-blue-600"></i> เลือกรอบหลักสูตร / วิชาที่จัดอบรม
              {selectedYear && selectedYear !== 'all' && (
                <span className="ml-1.5 text-[11px] font-normal text-blue-700">
                  (แสดงปี {selectedYear === 'other' ? 'ไม่ระบุ' : selectedYear}: {filteredSessions.length} รอบ)
                </span>
              )}
            </label>
            <select
              value={selectedSessionKey}
              onChange={e => setSelectedSessionKey(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
            >
              <option value="">-- ทุกหลักสูตร (เช็คอินทั่วไป) --</option>
              {filteredSessions.some(s => s.type === 'basic') && (
                <optgroup label={`ขอรับ / ขอต่อใบอนุญาต ครั้งที่ 1-3 (${filteredSessions.filter(s => s.type === 'basic').length} รอบ)`}>
                  {filteredSessions.filter(s => s.type === 'basic').map(s => (
                    <option key={s.sessionKey} value={s.sessionKey}>
                      {s.courseName} ({s.dateDisplay}) — ลงทะเบียน {s.registeredCount} | เช็คอิน {s.checkedInCount}
                    </option>
                  ))}
                </optgroup>
              )}
              {filteredSessions.some(s => s.type === 'renew4') && (
                <optgroup label={`ขอต่อใบอนุญาต ครั้งที่ 4 เป็นต้นไป (${filteredSessions.filter(s => s.type === 'renew4').length} รอบ)`}>
                  {filteredSessions.filter(s => s.type === 'renew4').map(s => (
                    <option key={s.sessionKey} value={s.sessionKey}>
                      [{s.dateDisplay}] {s.subjectName} — ลงทะเบียน {s.registeredCount} | เช็คอิน {s.checkedInCount}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              <i className="fas fa-building mr-1 text-blue-600"></i> สาขาต้นสังกัด
            </label>
            <select
              value={selectedBranchId}
              onChange={e => setSelectedBranchId(e.target.value)}
              disabled={isBranchScoped && branches.length <= 1}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
            >
              {!isBranchScoped && <option value="">-- ทุกสาขา ({branches.length} สาขา) --</option>}
              {branches.map(b => (
                <option key={b.branchId} value={b.branchId}>
                  {b.branchCode ? `[${b.branchCode}] ` : ''}{b.branchName}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-1">
            <button
              type="button"
              onClick={() => void fetchSheet()}
              disabled={sheetLoading}
              className="w-full py-2 px-3 rounded-lg border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm cursor-pointer"
              title="รีเฟรชข้อมูล"
            >
              <i className={`fas fa-sync-alt ${sheetLoading ? 'fa-spin' : ''}`}></i>
            </button>
          </div>
        </div>

        {/* Selected Branch Contact Card */}
        {sheet.branchContact && (
          <BranchContactCard branch={sheet.branchContact} compact />
        )}

        {/* Live Attendance Progress Summary */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
            <div className="text-[11px] font-semibold text-blue-700">ลงทะเบียนในรอบนี้</div>
            <div className="text-2xl font-extrabold text-[#0033A2]">{sheet.summary.totalRegistered.toLocaleString()} <span className="text-xs font-normal">คน</span></div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
            <div className="text-[11px] font-semibold text-emerald-700">เช็คอินเข้าห้องแล้ว</div>
            <div className="text-2xl font-extrabold text-emerald-700">{sheet.summary.checkedInCount.toLocaleString()} <span className="text-xs font-normal">คน</span></div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
            <div className="text-[11px] font-semibold text-amber-700">รอเช็คอิน</div>
            <div className="text-2xl font-extrabold text-amber-700">{sheet.summary.pendingCount.toLocaleString()} <span className="text-xs font-normal">คน</span></div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1">
              <span>อัตราเข้าอบรม</span>
              <span className="font-bold text-slate-800">{sheet.summary.checkinRatePercent}%</span>
            </div>
            <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-emerald-600 rounded-full transition-all"
                style={{ width: `${Math.min(100, sheet.summary.checkinRatePercent)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex gap-2 border-b border-gray-200">
        <button
          type="button"
          onClick={() => setActiveTab('sheet')}
          className={`px-5 py-2.5 text-sm font-bold rounded-t-lg border-b-2 transition cursor-pointer ${
            activeTab === 'sheet'
              ? 'bg-white border-[#0033A2] text-[#0033A2]'
              : 'bg-gray-100 border-transparent text-gray-600 hover:bg-gray-200'
          }`}
        >
          <i className="fas fa-clipboard-list mr-2"></i>
          รายชื่อลงชื่อเข้าอบรม ({filteredItems.length})
        </button>

        {canCheckIn && (
          <button
            type="button"
            onClick={() => setActiveTab('scanner')}
            className={`px-5 py-2.5 text-sm font-bold rounded-t-lg border-b-2 transition cursor-pointer ${
              activeTab === 'scanner'
                ? 'bg-white border-[#0033A2] text-[#0033A2]'
                : 'bg-gray-100 border-transparent text-gray-600 hover:bg-gray-200'
            }`}
          >
            <i className="fas fa-qrcode mr-2 text-amber-500"></i>
            สแกน QR Code Check-in
          </button>
        )}
      </div>

      {/* TAB 1: ATTENDANCE SHEET TABLE */}
      {activeTab === 'sheet' && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3 bg-gray-50/70">
            <div className="flex gap-1.5">
              {[
                { key: 'all', label: `ทั้งหมด (${sheet.summary.totalRegistered})` },
                { key: 'checked', label: `เช็คอินแล้ว (${sheet.summary.checkedInCount})` },
                { key: 'pending', label: `รอเช็คอิน (${sheet.summary.pendingCount})` }
              ].map(f => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setCheckinFilter(f.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    checkinFilter === f.key
                      ? 'bg-[#0033A2] text-white'
                      : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canCheckIn && filteredItems.some(r => !r.checkedIn) && (
                <button
                  type="button"
                  onClick={handleBatchCheckInVisible}
                  disabled={batchCheckingIn}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 disabled:opacity-60 cursor-pointer shrink-0"
                >
                  <i className={`fas ${batchCheckingIn ? 'fa-spinner fa-spin' : 'fa-check-double'}`}></i>
                  <span>เช็คอินทั้งหมดที่แสดง ({filteredItems.filter(r => !r.checkedIn).length} คน)</span>
                </button>
              )}

              <div className="min-w-[220px] flex-1 max-w-sm">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อ, เลขบัตร, ใบอนุญาต, เบอร์โทร..."
                  className="w-full border border-gray-300 bg-white rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          {sheetLoading ? (
            <div className="p-12 text-center text-gray-500">
              <i className="fas fa-spinner fa-spin text-2xl text-[#0033A2] mb-2"></i>
              <div>กำลังโหลดใบลงชื่อเข้าอบรม...</div>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="p-12 text-center text-gray-500">
              <i className="fas fa-users-slash text-3xl text-gray-300 mb-2"></i>
              <div>ไม่พบรายชื่อผู้ลงทะเบียนในรอบ/สาขาที่เลือก</div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-gray-50 text-gray-700 border-b border-gray-200">
                  <tr>
                    {canCheckIn && (
                      <th className="px-3 py-3 w-16 text-center">
                        <label className="inline-flex flex-col items-center gap-0.5 cursor-pointer" title="ติ๊กเพื่อเช็คอินแทนทั้งหมดที่แสดง">
                          <input
                            type="checkbox"
                            className="w-4 h-4 accent-emerald-600 cursor-pointer"
                            checked={filteredItems.length > 0 && filteredItems.every(r => r.checkedIn)}
                            disabled={batchCheckingIn || filteredItems.every(r => r.checkedIn)}
                            onChange={() => void handleBatchCheckInVisible()}
                          />
                          <span className="text-[10px] font-bold text-emerald-700">เช็คอิน</span>
                        </label>
                      </th>
                    )}
                    <th className="px-2.5 py-3 w-10 text-center">#</th>
                    <th className="px-3 py-3">ชื่อ-สกุล / เลขบัตร</th>
                    <th className="px-3 py-3">ใบอนุญาต / รหัสตัวแทน</th>
                    <th className="px-3 py-3">สาขา / เบอร์โทร</th>
                    <th className="px-3 py-3">สถานะ Check-in</th>
                    <th className="px-3 py-3 text-right">QR / จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredItems.map((row, idx) => (
                    <tr key={row.nationId} className={row.checkedIn ? 'bg-emerald-50/50' : 'hover:bg-blue-50/30'}>
                      {canCheckIn && (
                        <td className="px-3 py-2.5 text-center">
                          {busyNationId === row.nationId ? (
                            <i className="fas fa-spinner fa-spin text-emerald-600 text-sm"></i>
                          ) : (
                            <input
                              type="checkbox"
                              checked={Boolean(row.checkedIn)}
                              onChange={() => void handleToggleRowCheckIn(row)}
                              className="w-5 h-5 accent-emerald-600 rounded cursor-pointer"
                              title={row.checkedIn ? 'ติ๊กออกเพื่อยกเลิกการเช็คอิน' : 'ติ๊กเพื่อเช็คอินแทนผู้เข้าอบรม'}
                            />
                          )}
                        </td>
                      )}
                      <td className="px-2.5 py-2.5 text-center font-semibold text-gray-500">{idx + 1}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-gray-900">{row.fullName}</div>
                        <div className="font-mono text-[11px] text-gray-500">{row.nationId}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div className="font-semibold text-gray-800">{row.licenseNo || '-'}</div>
                        {row.agentCode && <div className="text-[11px] text-gray-500">รหัส: {row.agentCode}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-gray-800">{row.branchName}</div>
                        <div className="text-[11px] text-gray-500">{row.phone || '-'}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        {row.checkedIn ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                              <i className="fas fa-check-circle"></i> เช็คอินแล้ว ({row.checkedInTimeDisplay})
                            </span>
                            <div className="text-[10px] text-gray-500 mt-0.5">
                              โดย {row.checkedInBy} ({row.method === 'qr' ? 'สแกน QR' : 'Admin เช็คอินแทน'})
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-semibold text-[11px]">
                            <i className="far fa-clock"></i> รอเช็คอิน
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setQrPreviewTrainee({
                              secureCode: row.secureCode,
                              maskedCitizenId: row.maskedNationId,
                              fullName: row.fullName,
                              licenseNo: row.licenseNo,
                              courseType: sheet.courseName,
                              renewLevel: sheet.subjectName || sheet.dateDisplay,
                              branch: row.branchName,
                              branchContact: sheet.branchContact,
                              agentCode: row.agentCode,
                              email: row.email,
                              wantCourses: sheet.sessionLabel
                            })}
                            className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold cursor-pointer"
                            title="ดูใบยืนยัน & QR Code ของผู้เข้าอบรม"
                          >
                            <i className="fas fa-qrcode"></i>
                          </button>

                          {canCheckIn && (
                            <button
                              type="button"
                              disabled={busyNationId === row.nationId}
                              onClick={() => void handleToggleRowCheckIn(row)}
                              className={`px-2.5 py-1 rounded-lg font-bold text-xs cursor-pointer transition ${
                                row.checkedIn
                                  ? 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                              }`}
                            >
                              {busyNationId === row.nationId ? (
                                <i className="fas fa-spinner fa-spin"></i>
                              ) : row.checkedIn ? (
                                'ยกเลิก'
                              ) : (
                                <>
                                  <i className="fas fa-check mr-1"></i> เช็คอิน
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LIVE QR CODE SCANNER & CHECK-IN */}
      {activeTab === 'scanner' && canCheckIn && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Left: Camera Scanner */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#0033A2] flex items-center gap-2">
                <i className="fas fa-camera text-blue-600"></i> สแกน QR Code ผ่านกล้อง
              </h3>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                >
                  <i className="fas fa-stop mr-1"></i> ปิดกล้อง
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-4 py-1.5 rounded-lg bg-[#0033A2] hover:bg-[#1434A2] text-white text-xs font-bold cursor-pointer"
                >
                  <i className="fas fa-video mr-1"></i> เปิดกล้องสแกน QR
                </button>
              )}
            </div>

            {cameraError && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                <i className="fas fa-exclamation-triangle mr-1.5"></i>{cameraError}
              </div>
            )}

            <div className="relative bg-slate-900 rounded-xl overflow-hidden aspect-video flex items-center justify-center">
              {cameraActive ? (
                <>
                  <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                  <canvas ref={canvasRef} className="hidden" />
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="w-48 h-48 border-4 border-emerald-400/90 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]"></div>
                  </div>
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/70 text-emerald-300 text-xs font-semibold">
                    วาง QR Code ใบยืนยันการสมัครให้อยู่ในกรอบ
                  </div>
                </>
              ) : (
                <div className="text-center text-slate-400 p-6">
                  <i className="fas fa-qrcode text-5xl mb-3 opacity-60"></i>
                  <div className="text-sm font-semibold text-slate-200">กดปุ่ม &ldquo;เปิดกล้องสแกน QR&rdquo; เพื่อเริ่มเช็คอิน</div>
                  <div className="text-xs text-slate-400 mt-1">หรือใช้เครื่องยิงบาร์โค้ด / กรอกรหัสที่ช่องด้านขวา</div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Manual / Scanner Input + Instant Result */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
            <h3 className="font-bold text-[#0033A2] flex items-center gap-2">
              <i className="fas fa-keyboard text-amber-500"></i> ยิงเครื่องสแกน / กรอกรหัส Check-in
            </h3>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitCheckIn(manualInput, manualInput.length === 13 && /^\d+$/.test(manualInput) ? 'manual' : 'qr');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={manualInput}
                onChange={e => setManualInput(e.target.value)}
                placeholder="ยิง QR Code, วางลิงก์ Check-in หรือกรอกเลขบัตร 13 หลัก..."
                className="flex-1 border-2 border-blue-200 rounded-xl px-4 py-2.5 text-sm font-mono focus:outline-none focus:border-[#0033A2]"
              />
              <button
                type="submit"
                disabled={checkingIn || !manualInput.trim()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow disabled:opacity-50 cursor-pointer shrink-0"
              >
                {checkingIn ? <i className="fas fa-spinner fa-spin"></i> : 'เช็คอิน'}
              </button>
            </form>

            {/* Instant Feedback Card */}
            {lastScanResult && (
              <div className={`p-4 rounded-xl border-2 text-sm ${
                lastScanResult.status === 'success'
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                  : lastScanResult.status === 'duplicate'
                  ? 'bg-amber-50 border-amber-400 text-amber-900'
                  : 'bg-rose-50 border-rose-400 text-rose-900'
              }`}>
                <div className="font-bold text-base flex items-center gap-2">
                  <i className={`fas ${
                    lastScanResult.status === 'success' ? 'fa-check-circle text-emerald-600' :
                    lastScanResult.status === 'duplicate' ? 'fa-info-circle text-amber-600' :
                    'fa-times-circle text-rose-600'
                  } text-xl`}></i>
                  <span>{lastScanResult.message}</span>
                </div>
                {lastScanResult.trainee && (
                  <div className="mt-2 pt-2 border-t border-current/15 text-xs grid grid-cols-2 gap-1">
                    <div><b>ชื่อ-สกุล:</b> {lastScanResult.trainee.fullName}</div>
                    <div><b>สาขา:</b> {lastScanResult.trainee.branchName}</div>
                    <div><b>เลขใบอนุญาต:</b> <span className="font-mono">{lastScanResult.trainee.licenseNo || '-'}</span></div>
                    <div><b>รหัสตัวแทน:</b> <span className="font-mono">{lastScanResult.trainee.agentCode || '-'}</span></div>
                  </div>
                )}
              </div>
            )}

            {/* Recent Scan History */}
            {recentScans.length > 0 && (
              <div>
                <div className="text-xs font-bold text-gray-600 mb-2">ประวัติการสแกนล่าสุด ({recentScans.length})</div>
                <div className="max-h-56 overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-xl">
                  {recentScans.map((sc, i) => (
                    <div key={i} className="px-3 py-2 flex items-center justify-between text-xs bg-white">
                      <div>
                        <span className="font-bold text-gray-800">{sc.trainee?.fullName || sc.message}</span>
                        {sc.trainee?.branchName && <span className="text-gray-500 ml-2">({sc.trainee.branchName})</span>}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        sc.status === 'success' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {sc.status === 'success' ? `เช็คอิน ${sc.ts}` : 'เช็คอินแล้ว'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Trainee QR Confirmation Preview Modal */}
      <RegistrationConfirmationModal
        isOpen={Boolean(qrPreviewTrainee)}
        onClose={() => setQrPreviewTrainee(null)}
        data={qrPreviewTrainee}
      />
    </div>
  );
}
