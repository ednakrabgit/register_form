import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { API_BASE_URL } from '../../config/api';

export default function CertificateVerifyPage() {
  const [searchParams] = useSearchParams();
  const code = searchParams.get('code') || '';
  const [loading, setLoading] = useState(Boolean(code));
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!code) {
      setLoading(false);
      setError('ไม่พบรหัสยืนยันความถูกต้องของเอกสารในลิงก์');
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`${API_BASE_URL}/certificates/verify?code=${encodeURIComponent(code)}`)
      .then(async res => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.valid) {
          throw new Error(json.message || 'ไม่พบข้อมูลหรือรหัสยืนยันไม่ถูกต้อง');
        }
        return json;
      })
      .then(data => {
        if (!cancelled) setResult(data);
      })
      .catch(err => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [code]);

  return (
    <div className="min-h-screen bg-slate-100 py-10 px-4 flex items-center justify-center">
      <div className="max-w-2xl w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
        <div className="bg-[#003B6F] text-white p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/logo.jpg" alt="Logo" className="h-10 rounded bg-white p-1" />
            <div>
              <h1 className="font-bold text-lg">ระบบตรวจสอบเอกสารรับรองการอบรม</h1>
              <p className="text-xs text-blue-100">Viriyah Online Learning Certificate Verification</p>
            </div>
          </div>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-600">
              <i className="fas fa-spinner fa-spin text-blue-600 mr-2"></i> กำลังตรวจสอบความถูกต้องกับฐานข้อมูล...
            </div>
          ) : error ? (
            <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-center space-y-2">
              <i className="fas fa-exclamation-triangle text-3xl text-rose-600"></i>
              <div className="font-bold text-base">ไม่สามารถยืนยันเอกสารได้</div>
              <p className="text-xs">{error}</p>
            </div>
          ) : result ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 flex items-center gap-3">
                <i className="fas fa-shield-alt text-3xl text-emerald-600"></i>
                <div>
                  <div className="font-bold text-emerald-900 text-base">
                    เอกสารได้รับการยืนยันความถูกต้องจากระบบ
                  </div>
                  <div className="text-xs text-emerald-700">
                    ตรวจสอบเมื่อ: {result.verifiedAt ? new Date(result.verifiedAt).toLocaleString('th-TH') : '-'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50 text-sm">
                <div><span className="text-slate-500 text-xs block">ชื่อ-สกุล ผู้เข้าอบรม</span><strong>{result.fullName}</strong></div>
                <div><span className="text-slate-500 text-xs block">เลขบัตรประชาชน</span><strong className="font-mono">{result.maskedNationId}</strong></div>
                <div><span className="text-slate-500 text-xs block">เลขที่ใบอนุญาต / ประเภท</span><strong>{result.licenseNo} ({result.licenseType})</strong></div>
                <div><span className="text-slate-500 text-xs block">สังกัดสาขา</span><strong>{result.branchName}</strong></div>
              </div>

              {result.roundCertificate && (
                <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 space-y-1">
                  <div className="text-xs font-bold text-[#003B6F]">ใบรับรองผ่านการอบรมรายรอบ ({result.roundCertificate.certNo})</div>
                  <div className="font-bold text-slate-900">{result.roundCertificate.subjectNames || result.roundCertificate.courseName}</div>
                  <div className="text-xs text-slate-600">
                    รหัสหลักสูตร: {result.roundCertificate.courseCode} • รอบวันที่: {result.roundCertificate.trainingDate} • สถานะ: <strong className="text-emerald-700">{result.roundCertificate.trainingStatus}</strong>
                  </div>
                </div>
              )}

              {result.trainingHoursSummary?.isRenew4 && (
                <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-900">ชั่วโมงอบรมสะสม 5 ปี (ตนว.4)</span>
                    <span className="text-sm font-extrabold text-[#003B6F]">
                      {result.trainingHoursSummary.totalHours} / {result.trainingHoursSummary.targetHours} ชม.
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {(result.trainingHoursSummary.pillars || []).filter(p => !p.isNonOic).map(p => (
                      <span key={p.pillarId} className="px-2 py-0.5 rounded bg-white border border-indigo-200 font-semibold">
                        {p.pillarName}: {p.passedHours} ชม.
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}

          <div className="mt-6 text-center">
            <Link to="/enquiry" className="text-xs font-bold text-[#003B6F] hover:underline">
              <i className="fas fa-search mr-1"></i>ตรวจสอบประวัติและสถานะการอบรมเพิ่มเติม
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
