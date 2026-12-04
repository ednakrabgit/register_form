import { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { API_BASE_URL } from '../config/api';

function formatThaiDate(dtStr) {
  if (!dtStr) return '-';
  try {
    const d = new Date(dtStr);
    if (Number.isNaN(d.getTime())) return dtStr;
    return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });
  } catch {
    return dtStr;
  }
}

/**
 * หน้าต่างพิมพ์/ดาวน์โหลด PDF ทางการ:
 * 1) ใบสรุปชั่วโมงอบรมสะสม 5 ปี (OIC Transcript สำหรับต่อ 4 / ตนว.4)
 * 2) ใบรับรองการผ่านการอบรมรายรอบ (Certificate of Completion)
 * พร้อม QR Code Verify Link ตรวจสอบความถูกต้องย้อนหลังได้จริง
 */
export default function TrainingCertificateModal({ isOpen, onClose, nationId }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [activeMode, setActiveMode] = useState('transcript'); // 'transcript' | 'round'
  const [selectedStampId, setSelectedStampId] = useState(null);
  const [qrUrl, setQrUrl] = useState('');

  useEffect(() => {
    if (!isOpen || !nationId) return;
    let cancelled = false;
    setLoading(true);
    const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token') || '';
    fetch(`${API_BASE_URL}/certificates/${encodeURIComponent(nationId)}/data`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(r => (r.ok ? r.json() : null))
      .then(json => {
        if (cancelled || !json) return;
        setData(json);
        const rounds = json.roundCertificates || [];
        if (rounds.length > 0) setSelectedStampId(rounds[0].stampId);
        if (!json.trainingHoursSummary?.isRenew4 && rounds.length > 0) {
          setActiveMode('round');
        } else {
          setActiveMode('transcript');
        }
      })
      .catch(err => console.error('Failed to load certificate data:', err))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [isOpen, nationId]);

  const activeRound = (data?.roundCertificates || []).find(r => r.stampId === selectedStampId)
    || (data?.roundCertificates || [])[0]
    || null;

  const verifyCode = activeMode === 'transcript'
    ? data?.transcriptVerifyCode
    : activeRound?.verifyCode;

  const verifyLink = verifyCode
    ? `${window.location.origin}/verify?code=${encodeURIComponent(verifyCode)}`
    : '';

  useEffect(() => {
    if (!verifyLink) {
      setQrUrl('');
      return;
    }
    QRCode.toDataURL(verifyLink, {
      width: 220,
      margin: 1,
      color: { dark: '#003B6F', light: '#FFFFFF' }
    })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [verifyLink]);

  if (!isOpen) return null;

  const esc = (v) => String(v ?? '-')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const handlePrintPdf = () => {
    if (!data) return;
    const logoUrl = `${window.location.origin}/logo-vonlinelearning.jpg`;
    const issuedDate = formatThaiDate(new Date().toISOString());
    const summary = data.trainingHoursSummary || {};
    const oicPillars = (summary.pillars || []).filter(p => !p.isNonOic && p.pillarId !== 4);

    let bodyHtml = '';
    if (activeMode === 'transcript') {
      const subjectRows = oicPillars.flatMap(p =>
        (p.passedSubjects || []).map((s, idx) => `
          <tr>
            <td style="text-align:center;">${esc(p.pillarName)}</td>
            <td>${esc(s.name)}</td>
            <td style="text-align:center;">${esc(s.hours)} ชม.</td>
            <td style="text-align:center;">${s.isStamped ? 'ยืนยันผลระบบ (Stamp)' : 'บันทึกสะสม 5 ปี'}</td>
          </tr>
        `)
      ).join('');

      const nonOicCourses = summary.nonOicSummary?.attendedCourses || [];
      const nonOicHtml = nonOicCourses.length > 0 ? `
        <div style="margin-top:14px;padding:10px 12px;border:1px solid #99f6e4;background:#f0fdfa;border-radius:8px;font-size:12px;">
          <b>ประวัติหลักสูตร Non-OIC (ไม่นับชั่วโมง คปภ.):</b>
          ${nonOicCourses.map(c => `${esc(c.name)} (${c.attendedCount} ครั้ง)`).join(', ')}
        </div>
      ` : '';

      bodyHtml = `
        <div class="doc-header">
          <img src="${logoUrl}" class="logo" onerror="this.style.display='none'" />
          <div style="text-align:center;flex:1;">
            <div class="doc-title">ใบสรุปผลการอบรมและชั่วโมงสะสม 5 ปี (OIC Transcript)</div>
            <div class="doc-sub">ศูนย์ฝึกอบรมและพัฒนานักประกันภัย บริษัท วิริยะประกันภัย จำกัด (มหาชน)</div>
          </div>
          <div style="text-align:right;font-size:11px;color:#475569;">
            <div><b>เลขที่อ้างอิง:</b> ${esc(data.transcriptNo)}</div>
            <div><b>วันที่ออกเอกสาร:</b> ${esc(issuedDate)}</div>
          </div>
        </div>

        <div class="info-grid">
          <div><b>ชื่อ-นามสกุล:</b> ${esc(data.fullName)}</div>
          <div><b>เลขประจำตัวประชาชน:</b> ${esc(data.maskedNationId)}</div>
          <div><b>ประเภท / เกณฑ์สะสม:</b> ${esc(summary.agentTypeLabel || data.licenseType)} (เกณฑ์ ${esc(summary.targetHours || 50)} ชม.${summary.hasHourDiscount ? ' — ลดหย่อน 50%' : ''})</div>
          <div><b>เลขที่ใบอนุญาต:</b> ${esc(data.licenseNo)}</div>
          <div><b>สังกัดสาขา:</b> ${esc(data.branchName)}</div>
          <div><b>สถานะชั่วโมงสะสม 5 ปี:</b> <span style="color:${summary.isCompleted ? '#047857' : '#b45309'};font-weight:700;">${esc(summary.totalHours)} / ${esc(summary.targetHours)} ชม. (${summary.isCompleted ? 'ครบเกณฑ์ คปภ. แล้ว' : 'อยู่ระหว่างสะสม'})</span></div>
        </div>

        <table class="tbl">
          <thead>
            <tr>
              <th>กลุ่ม Pillar</th>
              <th>ชั่วโมงขั้นต่ำตามเกณฑ์</th>
              <th>จำนวนวิชาที่ผ่าน</th>
              <th>ชั่วโมงที่สะสมได้</th>
              <th>สถานะเกณฑ์ขั้นต่ำ</th>
            </tr>
          </thead>
          <tbody>
            ${oicPillars.map(p => `
              <tr>
                <td><b>${esc(p.pillarName)}</b><br/><span style="font-size:10px;color:#64748b;">${esc(p.subtitle)}</span></td>
                <td style="text-align:center;">${p.minHours > 0 ? `${p.minHours} ชม.` : 'ไม่จำกัดขั้นต่ำ'}</td>
                <td style="text-align:center;">${p.passedSubjectsCount} วิชา</td>
                <td style="text-align:center;font-weight:700;">${p.passedHours} ชม.</td>
                <td style="text-align:center;color:${p.isMinMet ? '#047857' : '#b45309'};font-weight:700;">${p.isMinMet ? '✓ ผ่านเกณฑ์' : `ขาด ${p.minRemainingHours} ชม.`}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div style="margin-top:14px;font-weight:700;color:#003B6F;font-size:13px;">รายละเอียดรายวิชา คปภ. ที่ผ่านในรอบสะสมปัจจุบัน</div>
        <table class="tbl" style="margin-top:6px;">
          <thead>
            <tr>
              <th style="width:14%;">Pillar</th>
              <th>ชื่อรายวิชา</th>
              <th style="width:14%;">ชั่วโมง</th>
              <th style="width:24%;">ที่มาของการยืนยัน</th>
            </tr>
          </thead>
          <tbody>
            ${subjectRows || '<tr><td colspan="4" style="text-align:center;color:#64748b;">ยังไม่มีรายวิชาที่ผ่านในรอบสะสมปัจจุบัน</td></tr>'}
          </tbody>
        </table>
        ${nonOicHtml}
      `;
    } else if (activeRound) {
      bodyHtml = `
        <div class="cert-frame">
          <div style="text-align:center;">
            <img src="${logoUrl}" style="height:56px;object-fit:contain;margin-bottom:8px;" onerror="this.style.display='none'" />
            <div style="font-size:24px;font-weight:800;color:#003B6F;">หนังสือรับรองการผ่านการอบรม</div>
            <div style="font-size:13px;color:#475569;margin-top:2px;">CERTIFICATE OF COMPLETION • บมจ. วิริยะประกันภัย</div>
          </div>

          <div style="text-align:center;margin:28px 0 20px;">
            <div style="font-size:14px;color:#475569;">ขอมอบหนังสือรับรองฉบับนี้เพื่อแสดงว่า</div>
            <div style="font-size:26px;font-weight:800;color:#0f172a;margin:8px 0;">${esc(data.fullName)}</div>
            <div style="font-size:13px;color:#334155;">เลขประจำตัวประชาชน ${esc(data.maskedNationId)} • เลขที่ใบอนุญาต ${esc(data.licenseNo)} (${esc(data.licenseType)})</div>
          </div>

          <div style="margin:18px auto;max-width:600px;padding:16px 20px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;text-align:center;">
            <div style="font-size:13px;color:#475569;">ได้ผ่านการอบรมและประเมินผลในหลักสูตร / รายวิชา</div>
            <div style="font-size:17px;font-weight:800;color:#003B6F;margin-top:6px;">${esc(activeRound.subjectNames || activeRound.courseName)}</div>
            <div style="font-size:12px;color:#334155;margin-top:6px;">
              รหัสหลักสูตร: <b>${esc(activeRound.courseCode)}</b> &nbsp;|&nbsp; รอบวันที่อบรม: <b>${esc(activeRound.trainingDate)}</b>
            </div>
            <div style="font-size:12px;color:#047857;font-weight:700;margin-top:4px;">
              ผลการอบรม: ${esc(activeRound.trainingStatus)} ${activeRound.scorePercent && activeRound.scorePercent !== '-' ? `(คะแนน ${esc(activeRound.scorePercent)})` : ''}
            </div>
          </div>

          <div style="text-align:center;font-size:12px;color:#475569;margin-top:14px;">
            ออกให้ ณ วันที่ ${esc(issuedDate)} &nbsp;|&nbsp; เลขที่ใบรับรอง: <b>${esc(activeRound.certNo)}</b>
          </div>
        </div>
      `;
    }

    const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${activeMode === 'transcript' ? 'OIC Transcript' : 'Training Certificate'} - ${esc(data.fullName)}</title>
  <style>
    @page { size: A4 ${activeMode === 'round' ? 'landscape' : 'portrait'}; margin: 14mm; }
    body { font-family: "Sarabun", "Tahoma", "Segoe UI", sans-serif; color: #0f172a; margin: 0; font-size: 12.5px; }
    .wrap { max-width: ${activeMode === 'round' ? '960px' : '760px'}; margin: 0 auto; }
    .doc-header { display: flex; align-items: center; gap: 14px; border-bottom: 3px solid #003B6F; padding-bottom: 10px; margin-bottom: 14px; }
    .logo { height: 48px; object-fit: contain; }
    .doc-title { font-size: 17px; font-weight: 800; color: #003B6F; }
    .doc-sub { font-size: 11.5px; color: #475569; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; padding: 10px 14px; border: 1px solid #cbd5e1; border-radius: 8px; background: #f8fafc; margin-bottom: 12px; }
    .tbl { width: 100%; border-collapse: collapse; margin-top: 8px; }
    .tbl th, .tbl td { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 11.5px; }
    .tbl th { background: #003B6F; color: #fff; text-align: center; }
    .cert-frame { border: 6px double #003B6F; border-radius: 16px; padding: 28px 34px; background: #fff; }
    .verify-footer { margin-top: 18px; padding-top: 12px; border-top: 1px dashed #cbd5e1; display: flex; justify-content: space-between; align-items: center; gap: 14px; }
    .qr-box { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 10px; background: #f8fafc; }
    .qr-box img { width: 82px; height: 82px; }
  </style>
</head>
<body>
  <div class="wrap">
    ${bodyHtml}
    <div class="verify-footer">
      <div class="qr-box">
        ${qrUrl ? `<img src="${qrUrl}" alt="QR Verify" />` : ''}
        <div style="font-size:10.5px;color:#334155;">
          <div style="font-weight:700;color:#003B6F;">สแกน QR Code เพื่อตรวจสอบความถูกต้อง (Verify Link)</div>
          <div style="word-break:break-all;color:#64748b;max-width:340px;">${esc(verifyLink)}</div>
        </div>
      </div>
      <div style="text-align:center;min-width:220px;font-size:11.5px;">
        <div style="border-bottom:1px solid #475569;height:28px;margin-bottom:4px;"></div>
        <div style="font-weight:700;color:#0f172a;">ศูนย์ฝึกอบรมและพัฒนานักประกันภัย</div>
        <div style="color:#64748b;">บริษัท วิริยะประกันภัย จำกัด (มหาชน)</div>
      </div>
    </div>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1050,height=780');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      alert('กรุณาอนุญาต Pop-up เพื่อพิมพ์หรือบันทึกเป็น PDF');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden my-auto">
        <div className="bg-[#003B6F] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <i className="fas fa-certificate text-[#ffc107] text-xl"></i>
            <div>
              <h3 className="font-bold text-base">พิมพ์หนังสือรับรองการอบรม &amp; สรุปชั่วโมงสะสม 5 ปี (PDF + QR Verify)</h3>
              <p className="text-xs text-blue-100">ตรวจสอบความถูกต้องย้อนหลังได้ผ่าน QR Code</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-white/80 hover:text-white cursor-pointer">
            <i className="fas fa-times text-lg"></i>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">
              <i className="fas fa-spinner fa-spin mr-2 text-blue-600"></i> กำลังเตรียมข้อมูลใบรับรอง...
            </div>
          ) : !data ? (
            <div className="py-10 text-center text-sm text-rose-600">ไม่สามารถโหลดข้อมูลใบรับรองได้</div>
          ) : (
            <>
              {/* Mode Selector */}
              <div className="flex flex-wrap gap-2 border-b pb-3">
                <button
                  type="button"
                  onClick={() => setActiveMode('transcript')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    activeMode === 'transcript'
                      ? 'bg-[#003B6F] text-white border-[#003B6F]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <i className="fas fa-graduation-cap mr-1.5"></i>
                  ใบสรุปชั่วโมงอบรมสะสม 5 ปี ({data.trainingHoursSummary?.totalHours || 0} / {data.trainingHoursSummary?.targetHours || 50} ชม.)
                </button>
                <button
                  type="button"
                  disabled={!data.roundCertificates || data.roundCertificates.length === 0}
                  onClick={() => setActiveMode('round')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold border transition cursor-pointer disabled:opacity-45 ${
                    activeMode === 'round'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <i className="fas fa-award mr-1.5"></i>
                  ใบรับรองผ่านการอบรมรายรอบ ({data.roundCertificates?.length || 0} รอบ)
                </button>
              </div>

              {activeMode === 'round' && (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">เลือกรอบที่ต้องการพิมพ์ใบรับรอง:</label>
                  <select
                    value={activeRound?.stampId || ''}
                    onChange={e => setSelectedStampId(Number(e.target.value))}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  >
                    {(data.roundCertificates || []).map(r => (
                      <option key={r.stampId} value={r.stampId}>
                        [{r.trainingDate}] {r.subjectNames || r.courseName} — {r.trainingStatus} ({r.certNo})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Preview Box */}
              <div className="border rounded-xl p-4 bg-slate-50 space-y-3 text-xs">
                <div className="flex flex-wrap justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm text-[#003B6F]">{data.fullName}</div>
                    <div className="text-slate-600">
                      เลขบัตร: {data.maskedNationId} • ใบอนุญาต: {data.licenseNo} ({data.licenseType}) • สาขา: {data.branchName}
                    </div>
                  </div>
                  {qrUrl && (
                    <div className="flex items-center gap-2 bg-white px-2.5 py-1.5 rounded-lg border">
                      <img src={qrUrl} alt="QR Verify" className="w-14 h-14" />
                      <div className="text-[10px] text-slate-600 max-w-[160px]">
                        <div className="font-bold text-[#003B6F]">QR Verify Link</div>
                        <div className="truncate">{verifyLink}</div>
                      </div>
                    </div>
                  )}
                </div>

                {activeMode === 'transcript' ? (
                  <div className="bg-white border rounded-lg p-3 space-y-1.5">
                    <div className="font-bold text-slate-800">
                      สรุปชั่วโมง คปภ.: {data.trainingHoursSummary?.totalHours || 0} / {data.trainingHoursSummary?.targetHours || 50} ชม.
                      {data.trainingHoursSummary?.hasHourDiscount ? ' (ได้รับส่วนลด 50%)' : ''}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(data.trainingHoursSummary?.pillars || []).filter(p => !p.isNonOic).map(p => (
                        <span key={p.pillarId} className={`px-2 py-0.5 rounded border font-semibold ${
                          p.isMinMet ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}>
                          {p.pillarName}: {p.passedHours} ชม. {p.minHours > 0 ? `(ขั้นต่ำ ${p.minHours})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : activeRound ? (
                  <div className="bg-white border border-emerald-200 rounded-lg p-3">
                    <div className="font-bold text-emerald-900">{activeRound.subjectNames || activeRound.courseName}</div>
                    <div className="text-slate-600 mt-0.5">
                      รหัสหลักสูตร: {activeRound.courseCode} • รอบวันที่: {activeRound.trainingDate} • สถานะ: {activeRound.trainingStatus}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
                <button
                  type="button"
                  disabled={activeMode === 'round' && !activeRound}
                  onClick={handlePrintPdf}
                  className="px-5 py-2 rounded-lg bg-[#003B6F] hover:bg-[#00284d] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  <i className="fas fa-print text-[#ffc107]"></i>
                  <span>พิมพ์ / บันทึกเป็น PDF ทางการ</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
