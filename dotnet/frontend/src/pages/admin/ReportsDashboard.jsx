import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, FileSpreadsheet, Download, Building2, Loader2, CheckCircle2, AlertCircle, X, ShieldCheck, Radar, FileCheck2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { exportBranchRoster } from '../../utils/branchExportHelper';

export default function ReportsDashboard() {
  const { token, user } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState(null);

  const isBranchManager =
    (user?.role || '').toLowerCase() === 'branch.manager' ||
    (Array.isArray(user?.allowedBranchIds) && user.allowedBranchIds.length > 0 &&
      !['superadmin', 'admin'].includes((user?.role || '').toLowerCase()));

  const handleQuickBranchExport = async (format) => {
    if (exporting) return;
    setExporting(true);
    setNotice(null);
    try {
      const res = await exportBranchRoster({ token, format });
      if (res.total === 0) {
        setNotice({ type: 'info', text: 'ยังไม่มีข้อมูลผู้สมัครในสาขาที่กำหนดสิทธิ์' });
      } else {
        setNotice({
          type: 'success',
          text: `ส่งออกรายชื่อสาขาสำเร็จ: ${res.filename} (${res.total.toLocaleString()} รายการ)`,
        });
      }
    } catch (err) {
      if (!err.isCancelled) {
        setNotice({
          type: err.isTimeout ? 'warning' : 'error',
          text: err.message || 'ส่งออกไม่สำเร็จ',
        });
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="border-b-2 border-primary pb-4 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-primary mb-2">ระบบรายงาน (Reports)</h2>
          <p className="text-gray-500 text-sm">เลือกระบบรายงานที่คุณต้องการ</p>
        </div>
        <Link to="/admin" className="px-4 py-2 border border-gray-400 text-gray-600 rounded hover:bg-gray-100 transition-colors">
          <i className="fas fa-arrow-left mr-2"></i> กลับหน้าหลัก
        </Link>
      </div>

      {/* Prominent 1-Click Branch Export Bar for Branch Managers */}
      {notice && (
        <div
          className={`rounded-xl px-4 py-3 border flex items-center justify-between gap-2 text-sm ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : notice.type === 'info'
              ? 'bg-blue-50 border-blue-200 text-blue-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4" />}
            <span>{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isBranchManager && (
        <div className="bg-gradient-to-r from-teal-600 to-emerald-600 text-white rounded-xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Building2 className="w-6 h-6 text-teal-100 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-extrabold text-base">1-Click Export รายชื่อเฉพาะสาขาของคุณ</h3>
              <p className="text-xs text-teal-100 mt-0.5">
                ดาวน์โหลดรายชื่อผู้สมัครทั้งหมดในสาขาที่คุณดูแล พร้อมสถานะผ่านอบรมและชั่วโมงสะสม 5 ปีในคลิกเดียว
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleQuickBranchExport('xlsx')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-white text-teal-800 hover:bg-teal-50 rounded-lg text-sm font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 text-emerald-600" />}
              Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleQuickBranchExport('csv')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-800/60 hover:bg-teal-800 text-white border border-teal-300/50 rounded-lg text-sm font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              CSV
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* Card 1: Branch & Region Performance Comparison */}
        <div className="bg-white rounded-lg shadow-sm border border-blue-200 p-8 flex flex-col items-center text-center transition-shadow hover:shadow-md h-full relative overflow-hidden">
          <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-blue-100 text-primary text-[11px] font-bold">
            6 ภาค / 42 สาขา
          </span>
          <div className="w-14 h-14 rounded-2xl bg-blue-50 text-primary flex items-center justify-center mb-4">
            <BarChart3 className="w-8 h-8" />
          </div>
          <h4 className="text-xl font-bold text-gray-800 mb-2">เปรียบเทียบรายภาค / รายสาขา</h4>
          <p className="text-gray-500 text-xs mb-6 flex-1">
            ดูอัตราการลงทะเบียนเทียบอัตราผ่านการอบรมแยกตาม 6 ภาค / 42 สาขา พร้อมปุ่ม 1-Click Export รายชื่อเฉพาะสาขา
          </p>
          <Link
            to="/admin/reports/branch-performance"
            className="px-6 py-2 bg-primary text-white rounded hover:bg-primary/90 transition-colors text-sm font-semibold w-full"
          >
            เปิดรายงานเปรียบเทียบสาขา
          </Link>
        </div>

        {/* Card 2: Export Data */}
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-8 flex flex-col items-center text-center transition-shadow hover:shadow-md h-full">
          <i className="fas fa-file-export text-5xl text-primary mb-4"></i>
          <h4 className="text-xl font-bold text-gray-800 mb-2">ข้อมูลการลงทะเบียน (Export Data)</h4>
          <p className="text-gray-500 text-xs mb-6 flex-1">ส่งออกข้อมูลผู้สมัครทั้งหมดแยกตามหลักสูตร หรือรูปแบบที่คุณต้องการ (CSV/Excel/LMS)</p>
          <Link to="/admin/reports/export" className="px-6 py-2 border border-primary text-primary rounded hover:bg-primary hover:text-white transition-colors text-sm w-full">
            ไปที่หน้า Export ข้อมูล
          </Link>
        </div>

        {/* Card 3: Report Remarks */}
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-8 flex flex-col items-center text-center transition-shadow hover:shadow-md h-full">
          <i className="fas fa-comments text-5xl text-primary mb-4"></i>
          <h4 className="text-xl font-bold text-gray-800 mb-2">รายงานหมายเหตุ (Remarks)</h4>
          <p className="text-gray-500 text-xs mb-6 flex-1">ดูรายการผู้สมัครอบรมทั้งหมดที่มีการระบุหมายเหตุเพิ่มเติม (Remark) พร้อมดูรายละเอียด</p>
          <Link to="/admin/reports/remarks" className="px-6 py-2 border border-primary text-primary rounded hover:bg-primary hover:text-white transition-colors text-sm w-full">
            เข้าสู่หน้ารายงาน
          </Link>
        </div>

        {/* Card 4: Export Audit Log & Presets */}
        <div className="bg-white rounded-lg shadow-sm border border-amber-200 p-8 flex flex-col items-center text-center transition-shadow hover:shadow-md h-full relative overflow-hidden">
          <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
            PDPA Audit
          </span>
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h4 className="text-xl font-bold text-gray-800 mb-2">ประวัติการส่งออกข้อมูล (Export Audit)</h4>
          <p className="text-gray-500 text-xs mb-6 flex-1">
            ตรวจสอบประวัติผู้ Export ข้อมูล วันเวลา เงื่อนไข รูปแบบไฟล์ และจำนวนรายการ เพื่อความโปร่งใสตาม PDPA
          </p>
          <Link
            to="/admin/reports/export-logs"
            className="px-6 py-2 border border-amber-500 text-amber-700 rounded hover:bg-amber-500 hover:text-white transition-colors text-sm font-semibold w-full"
          >
            ดูประวัติการส่งออก
          </Link>
        </div>

        {/* Card 5: Branch Expiry Radar & Annual Calendar */}
        <div className="bg-white rounded-lg shadow-sm border border-rose-200 p-8 flex flex-col items-center text-center transition-shadow hover:shadow-md h-full relative overflow-hidden">
          <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold">
            Branch Radar
          </span>
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mb-4">
            <Radar className="w-8 h-8" />
          </div>
          <h4 className="text-xl font-bold text-gray-800 mb-2">ตรวจสอบใบอนุญาต &amp; ปฏิทินอบรม</h4>
          <p className="text-gray-500 text-xs mb-6 flex-1">
            ติดตามตัวแทนใบอนุญาตใกล้หมดอายุที่ยังไม่ลงทะเบียนหรือชั่วโมง ตนว.4 ไม่ครบ พร้อมปฏิทินที่นั่งว่างทั้งปี
          </p>
          <Link
            to="/admin/branch-radar"
            className="px-6 py-2 border border-rose-500 text-rose-700 rounded hover:bg-rose-500 hover:text-white transition-colors text-sm font-semibold w-full"
          >
            เปิดตรวจสอบ &amp; ปฏิทินอบรม
          </Link>
        </div>

        {/* Card 6: OIC e-Licensing Batch Export & Reconciliation */}
        <div className="bg-white rounded-lg shadow-sm border border-emerald-200 p-8 flex flex-col items-center text-center transition-shadow hover:shadow-md h-full relative overflow-hidden">
          <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
            OIC e-Licensing
          </span>
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-4">
            <FileCheck2 className="w-8 h-8" />
          </div>
          <h4 className="text-xl font-bold text-gray-800 mb-2">ส่งออก &amp; เทียบผล คปภ.</h4>
          <p className="text-gray-500 text-xs mb-6 flex-1">
            Export ไฟล์ตามรูปแบบ คปภ. e-Licensing ทันที และอัปโหลดไฟล์ยืนยันผล คปภ. เพื่อตรวจหาเคสตกหล่น
          </p>
          <Link
            to="/admin/reports/oic-batch"
            className="px-6 py-2 border border-emerald-600 text-emerald-700 rounded hover:bg-emerald-600 hover:text-white transition-colors text-sm font-semibold w-full"
          >
            เปิดระบบส่งออก &amp; เทียบผล คปภ.
          </Link>
        </div>
      </div>
    </div>
  );
}
