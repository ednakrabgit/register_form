import { API_BASE_URL, API_ORIGIN } from '../../config/api';
import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Link, useNavigate } from 'react-router-dom';
import { User, Calendar, BookOpen, Clock, CheckCircle2, FileText, Upload, PlusCircle, ArrowLeft, RefreshCw, QrCode, Award, AlertTriangle } from 'lucide-react';
import TrainingHours5ySummary from '../../components/TrainingHours5ySummary';
import BranchContactCard from '../../components/BranchContactCard';
import RegistrationConfirmationModal from '../../components/RegistrationConfirmationModal';
import TrainingCertificateModal from '../../components/TrainingCertificateModal';
import { ALLOWED_IMAGE_ACCEPT, formatUploadCorrectionNotice, prepareImageForUpload } from '../../utils/imageUploadHelper';

const APPLICANT_DOC_TYPES = [
  { key: 'Profile', label: 'รูปถ่ายหน้าตรง', required: true },
  { key: 'IDCardFace', label: 'รูปถ่ายถือบัตรประชาชน', required: true },
  { key: 'IDCard', label: 'สำเนาบัตรประชาชน', required: true },
  { key: 'MasterDegreeDoc', label: 'เอกสารขอยกเว้นวุฒิ ป.โท / ลดหย่อน', required: false },
  { key: 'LicenseDoc', label: 'สำเนาใบอนุญาตตัวแทน/นายหน้า', required: false }
];

export default function MyRegistrations() {
  const { user } = useAuth();
  const [personData, setPersonData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showCertModal, setShowCertModal] = useState(false);
  const [uploadingDocType, setUploadingDocType] = useState(null);
  const [uploadNotice, setUploadNotice] = useState('');
  const navigate = useNavigate();

  const handleQuickRepairUpload = async (e, docType) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile || !user?.nationId) return;
    setUploadingDocType(docType);
    setUploadNotice('');
    try {
      const prepared = await prepareImageForUpload(rawFile);
      const fd = new FormData();
      fd.append('nationalId', user.nationId);
      fd.append('phone', personData?.phone || '0000000000');
      fd.append(docType, prepared.file);
      const token = localStorage.getItem('authToken') || '';
      const res = await fetch(`${API_BASE_URL}/upload`, {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
        body: fd
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert(j.message || 'อัปโหลดไฟล์ไม่สำเร็จ');
        return;
      }
      const upData = await res.json().catch(() => ({}));
      const correctionNotice = formatUploadCorrectionNotice(upData?.files);
      const pRes = await fetch(`${API_BASE_URL}/person/${user.nationId}`);
      if (pRes.ok) setPersonData(await pRes.json());
      setUploadNotice(
        correctionNotice
          ? `อัปโหลดไฟล์ซ่อมสำเร็จ สถานะเปลี่ยนเป็น "รอตรวจสอบ" แล้วครับ (${correctionNotice})`
          : 'อัปโหลดไฟล์ซ่อมสำเร็จ สถานะเปลี่ยนเป็น "รอตรวจสอบ" แล้วครับ'
      );
    } catch (err) {
      alert(err?.message || 'เกิดข้อผิดพลาดในการอัปโหลดไฟล์');
    } finally {
      setUploadingDocType(null);
      e.target.value = '';
    }
  };

  useEffect(() => {
    const fetchTraineeHistory = async () => {
      if (!user?.nationId) {
        setLoading(false);
        return;
      }

      try {
        const res = await fetch(`${API_BASE_URL}/person/${user.nationId}`);
        if (res.ok) {
          const data = await res.json();
          setPersonData(data);
        }
      } catch (err) {
        console.error("Failed to load applicant history", err);
      } finally {
        setLoading(false);
      }
    };

    void fetchTraineeHistory();
  }, [user]);

  return (
    <div className="space-y-6">
      {/* Header Profile Card */}
      <div className="bg-gradient-to-r from-primary to-[#004B87] text-white p-6 rounded-2xl shadow-md flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-white/20 flex items-center justify-center text-white border-2 border-white/40 shadow-inner">
            <User className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold">{user?.fullName || user?.username}</h2>
              <span className="bg-amber-400 text-slate-900 text-xs px-2.5 py-0.5 rounded-full font-bold shadow-sm">
                ผู้เข้าอบรม (Applicant)
              </span>
            </div>
            <p className="text-white/80 text-sm mt-0.5">
              เลขประจำตัวประชาชน: <span className="font-mono">{user?.nationId || '-'}</span> | อีเมล: {user?.email}
            </p>
          </div>
        </div>

        <Link
          to="/"
          className="flex items-center gap-2 bg-secondary hover:bg-secondaryHover text-slate-900 font-bold px-4 py-2.5 rounded-xl shadow-md transition-all text-sm"
        >
          <PlusCircle className="w-4 h-4" />
          ลงทะเบียนอบรมหลักสูตรใหม่
        </Link>
      </div>

      {/* Main Content Area */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm">
        <div className="flex justify-between items-center mb-6 pb-3 border-b border-slate-100">
          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            ประวัติและสถานะการลงทะเบียนของท่าน
          </h3>
          <button
            onClick={() => window.location.reload()}
            className="text-xs text-slate-500 hover:text-primary flex items-center gap-1 bg-slate-100 px-3 py-1.5 rounded-lg transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            รีเฟรชข้อมูล
          </button>
        </div>

        {loading ? (
          <div className="py-12 flex justify-center items-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        ) : personData ? (
          <div className="space-y-4">
            {/* แถบสรุปชั่วโมงสะสม 5 ปี (แสดงเฉพาะสถานะ ตนว.4 เท่านั้น) */}
            <TrainingHours5ySummary
              summary={personData.trainingHoursSummary}
              nationId={user?.nationId}
              allowReset={true}
              onResetSuccess={(data) => {
                setPersonData(prev => prev ? {
                  ...prev,
                  trainingHoursSummary: data.trainingHoursSummary || prev.trainingHoursSummary,
                  previousCourses: [],
                  stampedPreviousCourses: []
                } : prev);
              }}
            />

            <div className="border border-slate-200 rounded-xl p-5 hover:border-primary/50 transition-colors shadow-sm bg-slate-50/50">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <span className="bg-primary/10 text-primary text-xs font-bold px-3 py-1 rounded-full">
                    {personData.courseType || 'หลักสูตรอบรม'}
                  </span>
                  <span className="text-xs text-slate-500 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> บันทึกล่าสุด: {personData.completionTime ? new Date(personData.completionTime).toLocaleDateString('th-TH') : 'บันทึกในระบบ'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs font-bold text-green-700 bg-green-100 px-3 py-1 rounded-full">
                  <CheckCircle2 className="w-4 h-4" />
                  {personData.confirmed ? 'ยืนยันการลงทะเบียนแล้ว' : 'บันทึกข้อมูลเรียบร้อย'}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-sm text-slate-700 mt-4 bg-white p-4 rounded-xl border border-slate-100">
                <div>
                  <div className="text-xs text-slate-400">ชื่อ-นามสกุล ผู้สมัคร</div>
                  <div className="font-semibold text-slate-800">
                    {personData.titleTh} {personData.firstNameTh} {personData.lastNameTh}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-400">ประเภทและเลขที่ใบอนุญาต</div>
                  <div className="font-semibold text-slate-800">
                    {personData.licenseType || '-'} {personData.licenseNo ? `(${personData.licenseNo})` : ''}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-400">สังกัดสาขา / รหัสตัวแทน</div>
                  <div className="font-semibold text-slate-800">
                    {personData.branchContact?.branchName || personData.agentBranch || '-'} {personData.viriyaContractCode || personData.viriyahAgentCode ? `[${personData.viriyaContractCode || personData.viriyahAgentCode}]` : ''}
                  </div>
                </div>
              </div>

              {personData.branchContact && (
                <div className="mt-3">
                  <BranchContactCard branch={personData.branchContact} compact />
                </div>
              )}

              {/* สถานะเอกสารแนบ & อัปโหลดซ่อมเฉพาะไฟล์ที่ไม่ผ่าน */}
              <div className="mt-4 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-primary" />
                    สถานะการตรวจสอบเอกสารแนบ
                  </h4>
                  {uploadNotice && (
                    <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                      {uploadNotice}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {APPLICANT_DOC_TYPES.filter(dt =>
                    dt.required ||
                    (dt.key === 'MasterDegreeDoc' && Boolean(personData.deductionPrivilege)) ||
                    (personData.documents || []).some(d => d.documentType?.toLowerCase() === dt.key.toLowerCase())
                  ).map(dt => {
                    const doc = (personData.documents || []).find(d => d.documentType?.toLowerCase() === dt.key.toLowerCase());
                    const status = doc ? (doc.verifyStatus || 'Pending') : 'Missing';
                    const isRejectedOrMissing = status === 'Rejected' || status === 'Missing';
                    const isBusy = uploadingDocType === dt.key;

                    return (
                      <div key={dt.key} className={`p-3 rounded-xl border text-xs flex flex-col justify-between gap-2 ${
                        status === 'Approved'
                          ? 'bg-emerald-50/50 border-emerald-200'
                          : status === 'Rejected'
                            ? 'bg-rose-50/70 border-rose-300'
                            : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-slate-800">{dt.label}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              status === 'Approved'
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                : status === 'Rejected'
                                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                                  : status === 'Pending'
                                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                                    : 'bg-slate-200 text-slate-700 border-slate-300'
                            }`}>
                              {status === 'Approved' ? 'อนุมัติแล้ว' : status === 'Rejected' ? 'ไม่ผ่าน (แก้ไข)' : status === 'Pending' ? 'รอตรวจสอบ' : 'ยังไม่อัปโหลด'}
                            </span>
                          </div>
                          {doc?.rejectReason && (
                            <div className="mt-1.5 text-[11px] text-rose-700 font-semibold flex items-start gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>เหตุผล: {doc.rejectReason}</span>
                            </div>
                          )}
                        </div>

                        <label className={`mt-1 w-full text-center py-1.5 px-2.5 rounded-lg font-bold text-[11px] cursor-pointer transition ${
                          isBusy
                            ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                            : isRejectedOrMissing
                              ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-xs'
                              : 'bg-white border border-slate-300 hover:border-primary text-slate-700'
                        }`}>
                          {isBusy ? 'กำลังอัปโหลด...' : status === 'Rejected' ? 'อัปโหลดซ่อมไฟล์นี้ทันที' : status === 'Missing' ? 'อัปโหลดเอกสารนี้' : 'เปลี่ยนไฟล์เอกสาร'}
                          <input
                            type="file"
                            accept={ALLOWED_IMAGE_ACCEPT}
                            disabled={isBusy}
                            className="hidden"
                            onChange={(e) => void handleQuickRepairUpload(e, dt.key)}
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2 pt-3 border-t border-slate-200/60 justify-end">
                <button
                  type="button"
                  onClick={() => setShowCertModal(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 rounded-lg transition-colors shadow-sm cursor-pointer"
                >
                  <Award className="w-3.5 h-3.5" />
                  พิมพ์ใบรับรอง / สรุปชั่วโมง 5 ปี (PDF + QR)
                </button>

                <button
                  type="button"
                  onClick={() => setShowConfirmModal(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#003B6F] bg-amber-100 border border-amber-300 hover:bg-amber-200 px-3.5 py-1.5 rounded-lg transition-colors shadow-sm cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  ใบยืนยันสมัคร &amp; QR Check-in (PDF)
                </button>

                <Link
                  to="/upload"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:border-primary px-3 py-1.5 rounded-lg transition-colors shadow-sm"
                >
                  <Upload className="w-3.5 h-3.5 text-primary" />
                  อัปโหลด / ตรวจสอบเอกสารรูปถ่าย
                </Link>

                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-white bg-primary hover:bg-[#002882] px-3.5 py-1.5 rounded-lg transition-colors shadow-sm"
                >
                  <FileText className="w-3.5 h-3.5" />
                  เข้าสู่แบบฟอร์มลงทะเบียน
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center py-12 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <div className="w-12 h-12 rounded-full bg-slate-200 flex items-center justify-center mx-auto mb-3 text-slate-400">
              <BookOpen className="w-6 h-6" />
            </div>
            <h4 className="font-bold text-slate-700 mb-1">ยังไม่มีประวัติการลงทะเบียนในระบบ</h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto mb-4">
              ท่านสามารถเริ่มกรอกแบบฟอร์มลงทะเบียนเพื่อสมัครเข้ารับการอบรมได้ทันที
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-2 bg-primary hover:bg-[#002882] text-white text-xs font-semibold px-4 py-2 rounded-lg shadow transition-colors"
            >
              <PlusCircle className="w-4 h-4" />
              เริ่มลงทะเบียนอบรมทันที
            </Link>
          </div>
        )}
      </div>

      {/* Modal ใบยืนยันการสมัคร & QR Code Check-in (PDF) */}
      {personData && (
        <>
          <RegistrationConfirmationModal
            isOpen={showConfirmModal}
            onClose={() => setShowConfirmModal(false)}
            data={{
              secureCode: personData.secureCode,
              maskedCitizenId: user?.nationId ? `XXXXXXX${String(user.nationId).slice(-6)}` : '-',
              fullName: `${personData.titleTh || ''}${personData.firstNameTh || ''} ${personData.lastNameTh || ''}`.trim() || user?.fullName,
              licenseNo: personData.licenseNo || '-',
              licenseExpiryDate: personData.licenseExpire || '-',
              courseType: personData.agentType || personData.courseType || '-',
              branch: personData.branchContact?.branchName || personData.agentBranch || '-',
              branchContact: personData.branchContact,
              agentCode: personData.viriyaContractCode || personData.viriyahAgentCode || '-',
              email: personData.email || user?.email || '-',
              registrationDate: personData.completionTime ? new Date(personData.completionTime).toLocaleDateString('th-TH') : '-',
              trainingHoursSummary: personData.trainingHoursSummary
            }}
          />
          <TrainingCertificateModal
            isOpen={showCertModal}
            onClose={() => setShowCertModal(false)}
            nationId={user?.nationId}
          />
        </>
      )}
    </div>
  );
}
