import { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { formatBranchAddress } from './BranchContactCard';

/**
 * หน้าต่างแสดงใบยืนยันการสมัครอบรมพร้อม QR Code Check-in และสั่งพิมพ์/บันทึกเป็น PDF (A4)
 */
export default function RegistrationConfirmationModal({ isOpen, onClose, data }) {
  const [qrDataUrl, setQrDataUrl] = useState('');

  const secureCode = data?.secureCode || data?.code || '';
  const checkinPayload = secureCode
    ? `${window.location.origin}/admin/attendance?checkin=${encodeURIComponent(secureCode)}`
    : '';

  useEffect(() => {
    if (!isOpen || !checkinPayload) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(checkinPayload, {
      width: 220,
      margin: 1,
      color: { dark: '#002C6A', light: '#FFFFFF' }
    })
      .then(url => setQrDataUrl(url))
      .catch(err => console.error('QR generation failed:', err));
  }, [isOpen, checkinPayload]);

  if (!isOpen || !data) return null;

  const branchContact = data.branchContact || null;
  const branchAddress = formatBranchAddress(branchContact);
  const hoursSummary = data.trainingHoursSummary || null;
  const wantList = Array.isArray(data.wantCoursesList) ? data.wantCoursesList : [];

  const handlePrintPdf = () => {
    const logoUrl = `${window.location.origin}/logo-vonlinelearning.jpg`;
    const nowStr = new Date().toLocaleString('th-TH', {
      year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });

    const esc = (v) => String(v ?? '-')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const coursesHtml = wantList.length > 0
      ? `<ol style="margin:6px 0 0 18px;padding:0;line-height:1.65;">${wantList.map(c =>
          `<li><b>${esc(c.header || '')}</b> ${esc(c.courseName || '')}${c.isPassed ? ' <span style="color:#047857;font-weight:700;">(ผ่านการอบรมแล้ว)</span>' : ''}</li>`
        ).join('')}</ol>`
      : `<div style="white-space:pre-line;line-height:1.6;">${esc(data.wantCourses || data.courseType || '-')}</div>`;

    const branchHtml = branchContact ? `
      <div style="margin-top:14px;padding:12px 14px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:10px;">
        <div style="font-weight:700;color:#0033A2;font-size:13px;margin-bottom:4px;">
          ข้อมูลติดต่อสาขาต้นสังกัด: ${esc(branchContact.departmentName || branchContact.branchName)} ${branchContact.branchCode ? `(รหัสสาขา ${esc(branchContact.branchCode)})` : ''}
        </div>
        ${branchAddress ? `<div style="font-size:12px;color:#1e293b;margin-bottom:3px;">ที่อยู่: ${esc(branchAddress)}</div>` : ''}
        <div style="font-size:12px;color:#1e293b;">
          ${branchContact.phone ? `<b>โทร:</b> ${esc(branchContact.phone)}` : ''}
          ${branchContact.fax ? `&nbsp;&nbsp;|&nbsp;&nbsp;<b>แฟกซ์:</b> ${esc(branchContact.fax)}` : ''}
        </div>
      </div>` : '';

    const oicPillarsOnly = (hoursSummary?.pillars || []).filter(p => !p.isNonOic && p.pillarId !== 4);
    const hoursHtml = (hoursSummary && hoursSummary.isRenew4) ? `
      <div style="margin-top:12px;padding:10px 14px;border:1px solid #d1fae5;background:#ecfdf5;border-radius:10px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-weight:700;color:#065f46;font-size:13px;">ชั่วโมงสะสม 5 ปี (เฉพาะต่ออายุครั้งที่ 4 ขึ้นไป)</div>
          <div style="font-size:11px;color:#047857;">
            ${oicPillarsOnly.map(p => `${esc(p.pillarName)}: ${p.passedHours} ชม.`).join(' &bull; ')}
          </div>
        </div>
        <div style="font-size:18px;font-weight:800;color:#065f46;">${hoursSummary.totalHours} / ${hoursSummary.targetHours} ชม.</div>
      </div>` : '';

    const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>ใบยืนยันการลงทะเบียนอบรม - ${esc(data.fullName)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: "Sarabun", "Tahoma", "Segoe UI", sans-serif; color: #0f172a; margin: 0; font-size: 13px; }
    .sheet { max-width: 760px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #0033A2; padding-bottom: 12px; margin-bottom: 16px; }
    .logo { height: 54px; object-fit: contain; }
    .title { font-size: 19px; font-weight: 800; color: #0033A2; }
    .subtitle { font-size: 12px; color: #475569; margin-top: 2px; }
    .top-grid { display: flex; gap: 18px; align-items: stretch; }
    .info-box { flex: 1; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px; }
    .qr-box { width: 195px; border: 2px dashed #0033A2; border-radius: 10px; padding: 12px; text-align: center; background: #f8fafc; display: flex; flex-direction: column; justify-content: center; align-items: center; }
    .qr-box img { width: 155px; height: 155px; }
    table.meta { width: 100%; border-collapse: collapse; }
    table.meta td { padding: 5px 4px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    table.meta td.k { width: 38%; color: #475569; font-weight: 700; }
    table.meta td.v { color: #0f172a; font-weight: 600; }
    .section { margin-top: 14px; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px; }
    .section-title { font-weight: 800; color: #0033A2; font-size: 14px; margin-bottom: 6px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    .footer { margin-top: 20px; padding-top: 10px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="title">ใบยืนยันการลงทะเบียนเข้าอบรม (Registration Confirmation)</div>
        <div class="subtitle">ศูนย์ฝึกอบรมและพัฒนานักประกันภัย บริษัท วิริยะประกันภัย จำกัด (มหาชน)</div>
      </div>
      <img class="logo" src="${logoUrl}" onerror="this.style.display='none'" />
    </div>

    <div class="top-grid">
      <div class="info-box">
        <table class="meta">
          <tr><td class="k">ชื่อ - นามสกุล</td><td class="v">${esc(data.fullName)}</td></tr>
          <tr><td class="k">เลขบัตรประชาชน</td><td class="v" style="font-family:monospace;">${esc(data.maskedCitizenId || '-')}</td></tr>
          <tr><td class="k">เลขที่ใบอนุญาต</td><td class="v" style="font-family:monospace;">${esc(data.licenseNo || '-')}</td></tr>
          <tr><td class="k">วันหมดอายุใบอนุญาต</td><td class="v">${esc(data.licenseExpiryDate || '-')}</td></tr>
          <tr><td class="k">ประเภท / หลักสูตร</td><td class="v">${esc(data.courseType || '-')} ${data.renewLevel && data.renewLevel !== 'ไม่มีข้อมูล' ? `(${esc(data.renewLevel)})` : ''}</td></tr>
          <tr><td class="k">สาขาที่สังกัด / รหัสตัวแทน</td><td class="v">${esc(data.branch || '-')} ${data.agentCode && data.agentCode !== 'ไม่มีข้อมูล' ? `[${esc(data.agentCode)}]` : ''}</td></tr>
          <tr><td class="k">อีเมลติดต่อ</td><td class="v">${esc(data.email || '-')}</td></tr>
          <tr><td class="k">วันที่ลงทะเบียนล่าสุด</td><td class="v">${esc(data.registrationDate || '-')}</td></tr>
        </table>
      </div>
      <div class="qr-box">
        ${qrDataUrl ? `<img src="${qrDataUrl}" alt="QR Check-in" />` : '<div style="height:155px;display:flex;align-items:center;">ไม่มี QR</div>'}
        <div style="font-weight:800;color:#0033A2;font-size:12px;margin-top:6px;">QR Code สำหรับ Check-in</div>
        <div style="font-size:10px;color:#475569;margin-top:2px;">แสดง QR นี้แก่เจ้าหน้าที่หน้าห้องอบรม<br/>(เข้ารหัสความปลอดภัยแล้ว)</div>
      </div>
    </div>

    ${hoursHtml}

    <div class="section">
      <div class="section-title">รายการหลักสูตร / วิชาที่ลงทะเบียนเข้าอบรม</div>
      ${coursesHtml}
    </div>

    ${branchHtml}

    <div class="footer">
      <div>เอกสารอิเล็กทรอนิกส์จากระบบ Viriyah Online Learning Portal</div>
      <div>พิมพ์เมื่อ: ${esc(nowStr)}</div>
    </div>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=900,height=760');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      alert('กรุณาอนุญาตป๊อปอัป (Pop-up) เพื่อพิมพ์หรือบันทึกใบยืนยันเป็น PDF');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-6">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-[#0033A2] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <i className="fas fa-qrcode text-[#FCAF17] text-lg"></i>
            <div>
              <h3 className="font-bold text-base">ใบยืนยันการลงทะเบียน &amp; QR Code Check-in</h3>
              <p className="text-[11px] text-blue-100">ใช้แสดงหน้าห้องอบรมเพื่อสแกนเช็คอิน หรือกดบันทึกเป็นไฟล์ PDF</p>
            </div>
          </div>
          <button onClick={onClose} className="text-white/80 hover:text-white cursor-pointer">
            <i className="fas fa-times text-lg"></i>
          </button>
        </div>

        {/* Preview Body */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
          <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-stretch">
            <div className="flex-1 w-full bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="text-base font-bold text-[#0033A2]">{data.fullName || '-'}</div>
              <div className="grid grid-cols-2 gap-y-1.5 gap-x-2">
                <span className="text-slate-500">เลขบัตร ปชช.:</span>
                <span className="font-mono font-semibold text-slate-900">{data.maskedCitizenId || '-'}</span>
                <span className="text-slate-500">เลขใบอนุญาต:</span>
                <span className="font-mono font-semibold text-blue-900">{data.licenseNo || '-'}</span>
                <span className="text-slate-500">วันหมดอายุ:</span>
                <span className="text-slate-800">{data.licenseExpiryDate || '-'}</span>
                <span className="text-slate-500">หลักสูตร:</span>
                <span className="font-semibold text-emerald-800">{data.renewLevel && data.renewLevel !== 'ไม่มีข้อมูล' ? data.renewLevel : (data.courseType || '-')}</span>
                <span className="text-slate-500">สาขา / รหัส:</span>
                <span className="text-slate-800">{data.branch || '-'} {data.agentCode && data.agentCode !== 'ไม่มีข้อมูล' ? `[${data.agentCode}]` : ''}</span>
              </div>
            </div>

            <div className="w-48 shrink-0 border-2 border-dashed border-[#0033A2] rounded-xl p-3 bg-white flex flex-col items-center justify-center text-center">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="QR Code Check-in" className="w-36 h-36" />
              ) : (
                <div className="w-36 h-36 flex items-center justify-center text-slate-400 text-xs">
                  <i className="fas fa-spinner fa-spin mr-1"></i> กำลังสร้าง QR...
                </div>
              )}
              <div className="text-xs font-bold text-[#0033A2] mt-1">QR Check-in</div>
              <div className="text-[10px] text-slate-500">ซ่อนเลขบัตร ปชช. แล้ว</div>
            </div>
          </div>

          {branchContact && (
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-1">
              <div className="font-bold text-[#0033A2]">
                <i className="fas fa-building mr-1.5"></i>
                ข้อมูลติดต่อสาขาต้นสังกัด: {branchContact.departmentName || branchContact.branchName}
                {branchContact.branchCode && ` (รหัสสาขา ${branchContact.branchCode})`}
              </div>
              {branchAddress && <div className="text-slate-700">{branchAddress}</div>}
              <div className="text-slate-700">
                {branchContact.phone && <span className="font-semibold text-blue-900 mr-3">โทร: {branchContact.phone}</span>}
                {branchContact.fax && <span>แฟกซ์: {branchContact.fax}</span>}
              </div>
            </div>
          )}

          {hoursSummary && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs">
              <div>
                <div className="font-bold text-emerald-800">ชั่วโมงสะสม 5 ปี</div>
                <div className="text-emerald-700 text-[11px]">
                  {(hoursSummary.pillars || []).map(p => `${p.pillarName}: ${p.passedHours} ชม.`).join(' • ')}
                </div>
              </div>
              <div className="text-base font-extrabold text-emerald-800">
                {hoursSummary.totalHours} / {hoursSummary.targetHours} ชม.
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-sm font-semibold cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="px-5 py-2 rounded-lg bg-[#0033A2] hover:bg-[#1434A2] text-white text-sm font-bold shadow flex items-center gap-2 cursor-pointer"
          >
            <i className="fas fa-file-pdf text-[#FCAF17]"></i>
            พิมพ์ / บันทึกเป็น PDF
          </button>
        </div>
      </div>
    </div>
  );
}
