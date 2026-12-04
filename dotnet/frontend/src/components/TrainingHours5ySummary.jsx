import { useState, useEffect } from 'react';
import { API_BASE_URL } from '../config/api';

const PILLAR_STYLES = {
  1: { badge: 'bg-blue-100 text-blue-800 border-blue-200', bar: 'bg-blue-600', ring: 'border-blue-200 bg-blue-50/40' },
  2: { badge: 'bg-purple-100 text-purple-800 border-purple-200', bar: 'bg-purple-600', ring: 'border-purple-200 bg-purple-50/40' },
  3: { badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', bar: 'bg-emerald-600', ring: 'border-emerald-200 bg-emerald-50/40' },
  4: { badge: 'bg-amber-100 text-amber-800 border-amber-200', bar: 'bg-amber-500', ring: 'border-amber-200 bg-amber-50/40' }
};

/**
 * แถบสรุปชั่วโมงสะสม 5 ปี (เช่น 21 / 50 ชม. แยกตาม 4 Pillars)
 * ใช้ร่วมกันได้ทั้งหน้า MyRegistrations, หน้า /enquiry และหน้า TraineeEditModal
 */
export default function TrainingHours5ySummary({ summary: summaryProp, nationId, compact = false, title = 'สรุปชั่วโมงสะสม 5 ปี (ต่ออายุครั้งที่ 4 ขึ้นไป)' }) {
  const [summary, setSummary] = useState(summaryProp || null);
  const [loading, setLoading] = useState(!summaryProp && Boolean(nationId));
  const [expandedPillarId, setExpandedPillarId] = useState(null);
  const [showMissingDrawer, setShowMissingDrawer] = useState(false);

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

    let cancelled = false;
    setLoading(true);
    fetch(`${API_BASE_URL}/person/${encodeURIComponent(nationId)}/training-hours`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!cancelled && data) setSummary(data);
      })
      .catch(err => console.error('Failed to load 5y training hours:', err))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [summaryProp, nationId]);

  if (loading) {
    return (
      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 flex items-center gap-2">
        <i className="fas fa-spinner fa-spin text-blue-600"></i>
        <span>กำลังคำนวณชั่วโมงสะสม 5 ปี (4 Pillars)...</span>
      </div>
    );
  }

  if (!summary) return null;

  const totalHours = Number(summary.totalHours || 0);
  const targetHours = Number(summary.targetHours || 50);
  const remainingHours = Number(summary.remainingHours ?? Math.max(0, targetHours - totalHours));
  const progressPercent = Math.min(100, Number(summary.progressPercent ?? Math.round((totalHours / targetHours) * 100)));
  const isCompleted = Boolean(summary.isCompleted || totalHours >= targetHours);
  const pillars = Array.isArray(summary.pillars) ? summary.pillars : [];
  const recommendedMissing = Array.isArray(summary.recommendedMissingSubjects) ? summary.recommendedMissingSubjects : [];

  return (
    <div className={`rounded-2xl border shadow-xs overflow-hidden ${
      isCompleted ? 'border-emerald-300 bg-gradient-to-br from-emerald-50/70 via-white to-white' : 'border-blue-200 bg-gradient-to-br from-blue-50/60 via-white to-white'
    }`}>
      {/* Top Progress Header */}
      <div className={compact ? 'p-3.5 space-y-2.5' : 'p-5 space-y-3.5'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              isCompleted ? 'bg-emerald-100 text-emerald-700' : 'bg-[#003B6F]/10 text-[#003B6F]'
            }`}>
              <i className={`fas ${isCompleted ? 'fa-award' : 'fa-graduation-cap'} text-sm`}></i>
            </div>
            <div>
              <div className={`font-bold text-slate-900 ${compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'}`}>
                {title}
              </div>
              <div className="text-[11px] text-slate-500">
                ผ่านแล้ว <strong className="text-slate-700">{summary.totalPassedSubjects || 0} วิชา</strong>
                {(summary.stampedSubjectsCount || 0) > 0 && (
                  <> • Stamp ยืนยันจากระบบ <strong className="text-emerald-700">{summary.stampedSubjectsCount} วิชา ({summary.stampedHours || 0} ชม.)</strong></>
                )}
              </div>
            </div>
          </div>

          <div className="text-right">
            <div className={`font-extrabold tracking-tight ${compact ? 'text-lg' : 'text-2xl'} ${
              isCompleted ? 'text-emerald-700' : 'text-[#003B6F]'
            }`}>
              {totalHours} <span className="text-xs font-semibold text-slate-400">/ {targetHours} ชม.</span>
            </div>
            <div className="text-[11px] font-semibold">
              {isCompleted ? (
                <span className="text-emerald-700"><i className="fas fa-check-circle mr-1"></i>ครบเกณฑ์ 50 ชม. แล้ว</span>
              ) : (
                <span className="text-amber-700">ขาดอีก {remainingHours} ชม. (≈ {summary.remainingSubjectsNeeded || Math.ceil(remainingHours / 3)} วิชา)</span>
              )}
            </div>
          </div>
        </div>

        {/* Main 50h Progress Bar */}
        <div>
          <div className="w-full h-3 bg-slate-200/90 rounded-full overflow-hidden shadow-inner">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isCompleted ? 'bg-gradient-to-r from-emerald-500 to-green-600' : progressPercent >= 50 ? 'bg-gradient-to-r from-blue-600 to-[#003B6F]' : 'bg-gradient-to-r from-amber-500 to-orange-500'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
            <span>ความคืบหน้าสะสม {progressPercent}%</span>
            <span>เกณฑ์ต่ออายุครั้งที่ 4 ขึ้นไป: 50 ชม. (3 ชม./วิชา)</span>
          </div>
        </div>

        {/* 4-Pillar Breakdown Grid */}
        <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'}`}>
          {pillars.map(p => {
            const st = PILLAR_STYLES[p.pillarId] || PILLAR_STYLES[4];
            const isOpen = expandedPillarId === p.pillarId;
            const sharePct = p.totalAvailableSubjects > 0
              ? Math.min(100, Math.round((p.passedSubjectsCount / p.totalAvailableSubjects) * 100))
              : 0;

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
                  <span className="text-xs font-extrabold text-slate-800">{p.passedHours} ชม.</span>
                </div>
                {p.subtitle && (
                  <div className="text-[10px] text-slate-500 mt-1 line-clamp-1" title={p.subtitle}>
                    {p.subtitle}
                  </div>
                )}
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                  <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${sharePct}%` }} />
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1">
                  <span>ผ่าน {p.passedSubjectsCount}/{p.totalAvailableSubjects} วิชา</span>
                  <i className={`fas fa-chevron-${isOpen ? 'up' : 'down'} text-[9px]`}></i>
                </div>
              </button>
            );
          })}
        </div>

        {/* Expanded Pillar Detail Panel */}
        {expandedPillarId != null && (() => {
          const activePillar = pillars.find(p => p.pillarId === expandedPillarId);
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
                  วิชาที่ผ่านแล้ว ({activePillar.passedSubjects?.length || 0} วิชา):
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

        {/* Missing Subjects Toggle (to reach 50h) */}
        {!isCompleted && recommendedMissing.length > 0 && (
          <div className="pt-1 border-t border-slate-200/70">
            <button
              type="button"
              onClick={() => setShowMissingDrawer(v => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-[#003B6F] hover:text-blue-800 py-1 cursor-pointer"
            >
              <span>
                <i className="fas fa-list-ul mr-1.5"></i>
                ดูรายวิชาที่ยังขาดให้ครบ 50 ชม. (ขาดอีก {remainingHours} ชม. ≈ {summary.remainingSubjectsNeeded} วิชา • มีวิชาให้เลือก {recommendedMissing.length} วิชา)
              </span>
              <i className={`fas fa-chevron-${showMissingDrawer ? 'up' : 'down'}`}></i>
            </button>

            {showMissingDrawer && (
              <div className="mt-2 p-2.5 rounded-xl bg-amber-50/60 border border-amber-200 max-h-48 overflow-y-auto space-y-1.5">
                {recommendedMissing.map(s => (
                  <div key={s.courseId} className="flex items-start justify-between gap-2 text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-amber-100">
                    <div className="flex items-start gap-1.5">
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${(PILLAR_STYLES[s.pillarId] || PILLAR_STYLES[4]).badge}`}>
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
