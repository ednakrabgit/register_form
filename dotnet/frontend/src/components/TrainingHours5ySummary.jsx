import { useState, useEffect } from 'react';
import { API_BASE_URL } from '../config/api';

const PILLAR_STYLES = {
  1: { badge: 'bg-blue-100 text-blue-800 border-blue-200', bar: 'bg-blue-600', ring: 'border-blue-200 bg-blue-50/40' },
  2: { badge: 'bg-purple-100 text-purple-800 border-purple-200', bar: 'bg-purple-600', ring: 'border-purple-200 bg-purple-50/40' },
  3: { badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', bar: 'bg-emerald-600', ring: 'border-emerald-200 bg-emerald-50/40' },
  4: { badge: 'bg-teal-100 text-teal-800 border-teal-200', bar: 'bg-teal-600', ring: 'border-teal-200 bg-teal-50/40' }
};

function formatThaiDateTime(dtStr) {
  if (!dtStr) return '';
  try {
    const d = new Date(dtStr);
    if (Number.isNaN(d.getTime())) return dtStr;
    return d.toLocaleString('th-TH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return dtStr;
  }
}

/**
 * กล่องสรุปชั่วโมงสะสม 5 ปี (เฉพาะการต่ออายุครั้งที่ 4 เป็นต้นไป / ตนว.4)
 * - ตัวแทน: 30 ชม. | นายหน้า: 50 ชม. (ลดหย่อน 50% เหลือ 15 ชม. / 25 ชม.)
 * - Pillar 1 >= 9 ชม., Pillar 2 ไม่จำกัดขั้นต่ำ, Pillar 3 >= 6 ชม.
 * - Non-OIC (Pillar 4 เดิม): ไม่นับชั่วโมง คปภ. แต่เก็บประวัติและจำนวนครั้งที่อบรมซ้ำได้ไม่จำกัด
 * - ปุ่ม Reset การสะสม 5 ปี สำหรับเจ้าตัวและ Admin
 */
export default function TrainingHours5ySummary({
  summary: summaryProp,
  nationId,
  compact = false,
  title = 'สรุปชั่วโมงสะสม 5 ปี (เฉพาะต่ออายุครั้งที่ 4 ขึ้นไป / ตนว.4)',
  forceShowRenew4 = null,
  allowReset = false,
  onResetSuccess,
  refreshKey = 0
}) {
  const [summary, setSummary] = useState(summaryProp || null);
  const [loading, setLoading] = useState(!summaryProp && Boolean(nationId));
  const [expandedPillarId, setExpandedPillarId] = useState(null);
  const [showMissingDrawer, setShowMissingDrawer] = useState(false);
  const [showNonOicDrawer, setShowNonOicDrawer] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);

  const loadSummaryFromApi = async (nid) => {
    if (!nid) return;
    setLoading(true);
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/person/${encodeURIComponent(nid)}/training-hours`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setSummary(data);
      }
    } catch (err) {
      console.error('Failed to load 5y training hours:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (summaryProp) {
      setSummary(summaryProp);
      setLoading(false);
      return;
    }
    if (!nationId) {
      setLoading(false);
      return;
    }
    if (forceShowRenew4 === false) {
      setLoading(false);
      return;
    }
    void loadSummaryFromApi(nationId);
  }, [summaryProp, nationId, forceShowRenew4, refreshKey]);

  // Rule: แสดงเฉพาะเมื่อผู้อบรมเป็นสถานะ ตนว.4 เท่านั้น
  if (forceShowRenew4 === false) return null;

  if (loading) {
    return (
      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 flex items-center gap-2">
        <i className="fas fa-spinner fa-spin text-blue-600"></i>
        <span>กำลังตรวจสอบสถานะและคำนวณชั่วโมงสะสม 5 ปี (ตนว.4)...</span>
      </div>
    );
  }

  if (!summary) return null;

  const shouldShow = forceShowRenew4 === true || Boolean(summary.isRenew4);
  if (!shouldShow) return null;

  const targetHours = Number(summary.targetHours || 50);
  const baseTargetHours = Number(summary.baseTargetHours || (summary.agentType === 'agent' ? 30 : 50));
  const hasDiscount = Boolean(summary.hasHourDiscount);
  const totalHours = Number(summary.totalHours || 0);
  const remainingHours = Number(summary.remainingHours ?? Math.max(0, targetHours - totalHours));
  const progressPercent = Math.min(100, Number(summary.progressPercent ?? (targetHours > 0 ? Math.round((totalHours / targetHours) * 100) : 0)));
  const isTotalHoursMet = Boolean(summary.isTotalHoursMet ?? (totalHours >= targetHours));
  const arePillarMinimumsMet = Boolean(summary.arePillarMinimumsMet ?? true);
  const isCompleted = Boolean(summary.isCompleted ?? (isTotalHoursMet && arePillarMinimumsMet));
  const oicPillars = (Array.isArray(summary.pillars) ? summary.pillars : []).filter(p => !p.isNonOic && p.pillarId !== 4);
  const recommendedMissing = Array.isArray(summary.recommendedMissingSubjects) ? summary.recommendedMissingSubjects : [];
  const nonOic = summary.nonOicSummary || { totalAttendedTimes: 0, distinctCoursesCount: 0, attendedCourses: [], availableCourses: [] };

  const targetNationId = nationId || summary.nationId;

  const handleReset5yCycle = async () => {
    if (!targetNationId || resetting) return;
    setResetting(true);
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token') || '';
      const res = await fetch(`${API_BASE_URL}/person/${encodeURIComponent(targetNationId)}/reset-5y-cycle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(data.message || 'ไม่สามารถรีเซ็ตการสะสม 5 ปีได้ กรุณาตรวจสอบสิทธิ์การเข้าสู่ระบบ');
        return;
      }
      if (data.trainingHoursSummary) {
        setSummary(data.trainingHoursSummary);
      } else {
        await loadSummaryFromApi(targetNationId);
      }
      setShowResetConfirm(false);
      setExpandedPillarId(null);
      if (typeof onResetSuccess === 'function') {
        onResetSuccess(data);
      }
    } catch (err) {
      console.error('Reset 5y cycle error:', err);
      alert('เกิดข้อผิดพลาดในการรีเซ็ตการสะสม 5 ปี');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className={`rounded-2xl border shadow-xs overflow-hidden ${
      isCompleted
        ? 'border-emerald-300 bg-gradient-to-br from-emerald-50/70 via-white to-white'
        : 'border-blue-200 bg-gradient-to-br from-blue-50/60 via-white to-white'
    }`}>
      {/* Top Progress Header */}
      <div className={compact ? 'p-3.5 space-y-2.5' : 'p-5 space-y-3.5'}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
              isCompleted ? 'bg-emerald-100 text-emerald-700' : 'bg-[#0033A2]/10 text-[#0033A2]'
            }`}>
              <i className={`fas ${isCompleted ? 'fa-award' : 'fa-graduation-cap'} text-sm`}></i>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`font-bold text-slate-900 ${compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'}`}>
                  {title}
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  summary.agentType === 'agent'
                    ? 'bg-sky-100 text-sky-800 border-sky-200'
                    : 'bg-indigo-100 text-indigo-800 border-indigo-200'
                }`}>
                  {summary.agentTypeLabel || (summary.agentType === 'agent' ? 'ตัวแทน' : 'นายหน้า')} • เกณฑ์ปกติ {baseTargetHours} ชม.
                </span>
                {hasDiscount && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300" title={summary.discountReason || ''}>
                    <i className="fas fa-percent mr-1 text-[9px]"></i>
                    มีส่วนลด ชม. 50% (เหลือ {targetHours} ชม.)
                  </span>
                )}
              </div>

              <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>
                  ผ่านวิชา คปภ. <strong className="text-slate-700">{summary.totalPassedSubjects || 0} วิชา</strong>
                </span>
                {(summary.stampedSubjectsCount || 0) > 0 && (
                  <span>• Stamp ยืนยันจากระบบ <strong className="text-emerald-700">{summary.stampedSubjectsCount} วิชา ({summary.stampedHours || 0} ชม.)</strong></span>
                )}
                {summary.trainingCycleResetAt && (
                  <span className="text-blue-700 font-medium">
                    • เริ่มรอบสะสมใหม่เมื่อ: {formatThaiDateTime(summary.trainingCycleResetAt)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5 ml-auto">
            <div className="text-right">
              <div className={`font-extrabold tracking-tight ${compact ? 'text-lg' : 'text-2xl'} ${
                isCompleted ? 'text-emerald-700' : 'text-[#0033A2]'
              }`}>
                {totalHours} <span className="text-xs font-semibold text-slate-400">/ {targetHours} ชม.</span>
              </div>
              <div className="text-[11px] font-semibold">
                {isCompleted ? (
                  <span className="text-emerald-700">
                    <i className="fas fa-check-circle mr-1"></i>
                    ครบเกณฑ์ {targetHours} ชม. และครบขั้นต่ำราย Pillar แล้ว
                  </span>
                ) : isTotalHoursMet && !arePillarMinimumsMet ? (
                  <span className="text-amber-700">
                    <i className="fas fa-exclamation-triangle mr-1"></i>
                    ยอดรวมครบ {targetHours} ชม. แต่ยังขาดชั่วโมงขั้นต่ำราย Pillar
                  </span>
                ) : (
                  <span className="text-amber-700">
                    ขาดอีก {remainingHours} ชม. (≈ {summary.remainingSubjectsNeeded || Math.ceil(remainingHours / 3)} วิชา)
                  </span>
                )}
              </div>
            </div>

            {allowReset && targetNationId && !targetNationId.includes('X') && (
              <button
                type="button"
                onClick={() => setShowResetConfirm(v => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold transition cursor-pointer"
                title="ใช้เมื่อนำชั่วโมงสะสมไปต่ออายุบัตรแล้ว และต้องการเริ่มนับรอบสะสม 5 ปีใหม่"
              >
                <i className="fas fa-rotate-left text-[10px]"></i>
                <span>รีเซ็ตการสะสม 5 ปี (เริ่มรอบใหม่)</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline Reset Confirmation Box */}
        {showResetConfirm && (
          <div className="p-3 rounded-xl border border-rose-300 bg-rose-50/90 text-xs space-y-2 animate-in fade-in">
            <div className="font-bold text-rose-900 flex items-center gap-1.5">
              <i className="fas fa-exclamation-triangle text-rose-600"></i>
              <span>ยืนยันการรีเซ็ตวิชาที่สะสมครบ 5 ปี (เริ่มรอบสะสมใหม่)</span>
            </div>
            <p className="text-rose-800 leading-relaxed">
              ระบบจะรีเซ็ตวิชา คปภ. ที่ผ่านในรอบ 5 ปีปัจจุบันให้กลับเป็น <strong>0 / {targetHours} ชม.</strong> เพื่อให้สามารถลงทะเบียนและสะสมชั่วโมงใหม่สำหรับรอบ 5 ปีถัดไปได้ (ประวัติการ Stamp เดิมและประวัติ Non-OIC ยังคงถูกบันทึกไว้เป็นหลักฐานในระบบ)
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setShowResetConfirm(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleReset5yCycle()}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {resetting ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-check"></i>}
                <span>ยืนยันรีเซ็ตเริ่มรอบ 5 ปีใหม่</span>
              </button>
            </div>
          </div>
        )}

        {/* Main Progress Bar */}
        <div>
          <div className="w-full h-3 bg-slate-200/90 rounded-full overflow-hidden shadow-inner">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isCompleted
                  ? 'bg-gradient-to-r from-emerald-500 to-green-600'
                  : progressPercent >= 50
                    ? 'bg-gradient-to-r from-blue-600 to-[#0033A2]'
                    : 'bg-gradient-to-r from-amber-500 to-orange-500'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 mt-1">
            <span>ความคืบหน้าสะสม OIC {progressPercent}%</span>
            <span>
              เกณฑ์ต่ออายุครั้งที่ 4+: {summary.agentType === 'agent' ? 'ตัวแทน 30 ชม.' : 'นายหน้า 50 ชม.'}
              {hasDiscount ? ` (มีส่วนลด 50% เหลือ ${targetHours} ชม.)` : ''} • P1 ≥ 9 ชม. • P3 ≥ 6 ชม.
            </span>
          </div>
        </div>

        {/* 3 OIC Pillars Breakdown Grid */}
        <div className="grid gap-2 grid-cols-1 sm:grid-cols-3">
          {oicPillars.map(p => {
            const st = PILLAR_STYLES[p.pillarId] || PILLAR_STYLES[1];
            const isOpen = expandedPillarId === p.pillarId;
            const minHrs = Number(p.minHours || 0);
            const passedHrs = Number(p.passedHours || 0);
            const isMinMet = minHrs <= 0 || passedHrs >= minHrs;
            const barPct = minHrs > 0
              ? Math.min(100, Math.round((passedHrs / minHrs) * 100))
              : (p.totalAvailableSubjects > 0 ? Math.min(100, Math.round((p.passedSubjectsCount / p.totalAvailableSubjects) * 100)) : 0);

            return (
              <button
                key={p.pillarId}
                type="button"
                onClick={() => setExpandedPillarId(isOpen ? null : p.pillarId)}
                className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
                  isOpen ? `${st.ring} shadow-xs` : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${st.badge}`}>
                    {p.pillarName}
                  </span>
                  <span className="text-xs font-extrabold text-slate-800">
                    {passedHrs}{minHrs > 0 ? ` / ขั้นต่ำ ${minHrs}` : ''} ชม.
                  </span>
                </div>
                {p.subtitle && (
                  <div className="text-[10px] text-slate-500 mt-1 line-clamp-1" title={p.subtitle}>
                    {p.subtitle}
                  </div>
                )}
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                  <div className={`h-full rounded-full ${isMinMet && minHrs > 0 ? 'bg-emerald-500' : st.bar}`} style={{ width: `${barPct}%` }} />
                </div>
                <div className="flex items-center justify-between text-[10px] mt-1 gap-1">
                  <span className="text-slate-500">ผ่าน {p.passedSubjectsCount}/{p.totalAvailableSubjects} วิชา</span>
                  {minHrs > 0 ? (
                    isMinMet ? (
                      <span className="text-emerald-700 font-bold"><i className="fas fa-check mr-0.5"></i>ครบขั้นต่ำ</span>
                    ) : (
                      <span className="text-amber-700 font-bold">ขาด {p.minRemainingHours} ชม.</span>
                    )
                  ) : (
                    <span className="text-slate-500 font-medium">ไม่จำกัดขั้นต่ำ</span>
                  )}
                  <i className={`fas fa-chevron-${isOpen ? 'up' : 'down'} text-[9px] text-slate-400`}></i>
                </div>
              </button>
            );
          })}
        </div>

        {/* Expanded OIC Pillar Detail Panel */}
        {expandedPillarId != null && (() => {
          const activePillar = oicPillars.find(p => p.pillarId === expandedPillarId);
          if (!activePillar) return null;
          return (
            <div className="p-3 rounded-xl bg-white border border-slate-200 text-xs space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                <div className="font-bold text-slate-800">
                  {activePillar.pillarName}{activePillar.subtitle ? ` — ${activePillar.subtitle}` : ''} ({activePillar.passedHours} ชม.)
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedPillarId(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <i className="fas fa-times"></i>
                </button>
              </div>

              <div>
                <div className="font-semibold text-emerald-700 mb-1">
                  <i className="fas fa-check-circle mr-1"></i>
                  วิชาที่ผ่านแล้วในรอบปัจจุบัน ({activePillar.passedSubjects?.length || 0} วิชา — ห้ามลงทะเบียนซ้ำ):
                </div>
                {activePillar.passedSubjects?.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {activePillar.passedSubjects.map(s => (
                      <span
                        key={s.courseId}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px]"
                      >
                        <span>{s.name} ({s.hours} ชม.)</span>
                        {s.isStamped && (
                          <span className="px-1 py-0.2 rounded bg-emerald-600 text-white text-[9px] font-bold">Stamp</span>
                        )}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-slate-400 italic">ยังไม่มีวิชาที่ผ่านในกลุ่มนี้</div>
                )}
              </div>

              {activePillar.missingSubjects?.length > 0 && (
                <div>
                  <div className="font-semibold text-slate-600 mb-1">
                    <i className="far fa-circle mr-1"></i>
                    วิชาที่ยังไม่ได้อบรมในกลุ่มนี้ ({activePillar.missingSubjects.length} วิชา):
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                    {activePillar.missingSubjects.map(s => (
                      <span
                        key={s.courseId}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 text-[11px]"
                      >
                        <span>{s.name} ({s.hours} ชม.)</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Non-OIC Training History Box (Replaces old Pillar 4) */}
        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold border bg-teal-100 text-teal-800 border-teal-300">
                หลักสูตร Non-OIC
              </span>
              <span className="text-xs font-semibold text-teal-950">
                ไม่นับชั่วโมง คปภ. • เก็บประวัติการอบรม (อบรมซ้ำกี่ครั้งก็ได้)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowNonOicDrawer(v => !v)}
              className="text-[11px] font-bold text-teal-800 hover:text-teal-950 flex items-center gap-1 cursor-pointer"
            >
              <span>อบรมแล้ว {nonOic.totalAttendedTimes || 0} ครั้ง ({nonOic.distinctCoursesCount || 0} หลักสูตร)</span>
              <i className={`fas fa-chevron-${showNonOicDrawer ? 'up' : 'down'} text-[10px]`}></i>
            </button>
          </div>

          {nonOic.attendedCourses?.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {nonOic.attendedCourses.map(c => (
                <span
                  key={c.courseId}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-white border border-teal-200 text-teal-900 text-[11px]"
                >
                  <i className="fas fa-history text-teal-600 text-[10px]"></i>
                  <span>{c.name}</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-teal-600 text-white text-[9px] font-bold">
                    {c.attendedCount} ครั้ง
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-teal-700/80">
              ยังไม่มีประวัติการอบรมหลักสูตร Non-OIC
            </div>
          )}

          {showNonOicDrawer && nonOic.availableCourses?.length > 0 && (
            <div className="pt-2 border-t border-teal-200/70">
              <div className="text-[11px] font-semibold text-teal-900 mb-1">
                รายชื่อหลักสูตร Non-OIC ทั้งหมด ({nonOic.availableCourses.length} หลักสูตร):
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {nonOic.availableCourses.map(c => (
                  <span key={c.courseId} className="px-2 py-0.5 rounded bg-white border border-teal-200 text-[11px] text-slate-700">
                    {c.name} {c.attendedCount > 0 ? `(อบรมแล้ว ${c.attendedCount} ครั้ง)` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Missing Subjects Toggle (to reach target hours & pillar minimums) */}
        {!isCompleted && recommendedMissing.length > 0 && (
          <div className="pt-1 border-t border-slate-200/70">
            <button
              type="button"
              onClick={() => setShowMissingDrawer(v => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-[#0033A2] hover:text-blue-800 py-1 cursor-pointer"
            >
              <span>
                <i className="fas fa-list-ul mr-1.5"></i>
                ดูรายวิชา คปภ. ที่ยังไม่ได้อบรม (เหลืออีก {remainingHours} ชม. ให้ครบ {targetHours} ชม. • มีให้เลือก {recommendedMissing.length} วิชา)
              </span>
              <i className={`fas fa-chevron-${showMissingDrawer ? 'up' : 'down'}`}></i>
            </button>

            {showMissingDrawer && (
              <div className="mt-2 p-2.5 rounded-xl bg-amber-50/60 border border-amber-200 max-h-48 overflow-y-auto space-y-1.5">
                {recommendedMissing.map(s => (
                  <div key={s.courseId} className="flex items-start justify-between gap-2 text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-amber-100">
                    <div className="flex items-start gap-1.5">
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${(PILLAR_STYLES[s.pillarId] || PILLAR_STYLES[1]).badge}`}>
                        P{s.pillarId}
                      </span>
                      <span className="text-slate-800">{s.name}</span>
                    </div>
                    <span className="text-amber-700 font-bold shrink-0">{s.hours} ชม.</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
