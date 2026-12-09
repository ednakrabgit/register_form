import { useState, useEffect } from 'react';
import { API_BASE_URL } from '../config/api';

function formatThaiDateTime(dtStr) {
  if (!dtStr) return '-';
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
 * Modal แสดงประวัติผลการอบรมย้อนหลังก่อนการ Reset (สำหรับรอบสะสม 5 ปี ตนว.4) และประวัติผล Stamp ทั้งหมด
 */
export default function TrainingHistoryModal({ isOpen = true, nationId, traineeName = '', onClose }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyData, setHistoryData] = useState(null);
  const [activeTab, setActiveTab] = useState('cycles'); // 'cycles' | 'stamps'
  const [expandedCycles, setExpandedCycles] = useState({});

  useEffect(() => {
    if (!isOpen || !nationId) return;
    let cancelled = false;

    const loadHistory = async () => {
      setLoading(true);
      setError('');
      try {
        const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token') || '';
        const res = await fetch(`${API_BASE_URL}/person/${encodeURIComponent(nationId)}/training-history`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (!cancelled) setError(data.message || 'ไม่สามารถโหลดประวัติผลการอบรมย้อนหลังได้');
          return;
        }
        if (!cancelled) {
          setHistoryData(data);
          // Expand the most recent reset cycle by default
          const initialExpanded = {};
          if (Array.isArray(data.cycles) && data.cycles.length > 0) {
            initialExpanded[data.cycles[0].historyId] = true;
          }
          setExpandedCycles(initialExpanded);
        }
      } catch (err) {
        console.error('Failed to load training history:', err);
        if (!cancelled) setError('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadHistory();
    return () => { cancelled = true; };
  }, [isOpen, nationId]);

  if (!isOpen) return null;

  const cycles = Array.isArray(historyData?.cycles) ? historyData.cycles : [];
  const allStamps = Array.isArray(historyData?.allStampedResults) ? historyData.allStampedResults : [];
  const displayName = traineeName || historyData?.fullName || '-';

  const toggleCycle = (historyId) => {
    setExpandedCycles(prev => ({ ...prev, [historyId]: !prev[historyId] }));
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
              <i className="fas fa-history text-lg"></i>
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-800">ผลการอบรมย้อนหลัง</h3>
              <p className="text-xs text-slate-500">
                {displayName} • Nation ID: <span className="font-mono">{historyData?.nationId || nationId}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200/70 transition cursor-pointer"
            title="ปิดหน้าต่าง"
          >
            <i className="fas fa-times text-xl"></i>
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('cycles')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'cycles'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <i className="fas fa-layer-group"></i>
              <span>ประวัติรอบสะสม 5 ปีก่อน Reset ({cycles.length} รอบ)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stamps')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'stamps'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <i className="fas fa-stamp"></i>
              <span>ประวัติผล Stamp ทั้งหมด ({allStamps.length} รายการ)</span>
            </button>
          </div>
          {historyData?.currentResetAt && (
            <div className="text-[11px] text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-full mb-2">
              <i className="fas fa-clock mr-1"></i>
              Reset ล่าสุด: {formatThaiDateTime(historyData.currentResetAt)}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 bg-slate-50/50 space-y-4">
          {loading ? (
            <div className="py-12 text-center text-slate-500 text-sm flex items-center justify-center gap-2">
              <i className="fas fa-spinner fa-spin text-indigo-600"></i>
              <span>กำลังโหลดประวัติผลการอบรมย้อนหลัง...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-center gap-2">
              <i className="fas fa-exclamation-circle"></i>
              <span>{error}</span>
            </div>
          ) : activeTab === 'cycles' ? (
            cycles.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
                <div className="w-12 h-12 mx-auto rounded-full bg-slate-100 text-slate-400 flex items-center justify-center">
                  <i className="fas fa-folder-open text-xl"></i>
                </div>
                <div className="font-bold text-slate-700 text-sm">ยังไม่มีประวัติการ Reset รอบสะสม 5 ปี</div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  เมื่อผู้สมัครต่ออายุบัตรแล้วมีการกดปุ่ม &quot;reset ผลการอบรม&quot; ระบบจะบันทึกวิชาที่ผ่านและชั่วโมงสะสมของรอบก่อนหน้านั้นไว้ที่นี่ทั้งหมดเพื่อให้ตรวจสอบย้อนหลังได้
                </p>
              </div>
            ) : (
              cycles.map(cycle => {
                const isExpanded = Boolean(expandedCycles[cycle.historyId]);
                const pillars = Array.isArray(cycle.pillars) ? cycle.pillars : [];
                const cycleSubjects = pillars.flatMap(pl =>
                  (Array.isArray(pl.subjects) ? pl.subjects : []).map(s => ({
                    ...s,
                    pillarName: pl.pillarName
                  }))
                );
                const cycleStamps = Array.isArray(cycle.stampedResults) ? cycle.stampedResults : [];

                return (
                  <div key={cycle.historyId} className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleCycle(cycle.historyId)}
                      className="w-full px-4 py-3.5 bg-slate-50/70 hover:bg-slate-100/70 transition flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold">
                          รอบที่ {cycle.cycleNumber}
                        </span>
                        <div>
                          <div className="text-sm font-bold text-slate-800 flex flex-wrap items-center gap-2">
                            <span>Reset เมื่อ {formatThaiDateTime(cycle.resetAt)}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                              cycle.isCompleted
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}>
                              สะสม {cycle.totalHours ?? 0} / {cycle.targetHours ?? 50} ชม.
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span>ผ่าน {cycle.totalPassedSubjects ?? cycleSubjects.length} วิชา</span>
                            <span>• โดย: <strong>{cycle.resetBy || '-'}</strong></span>
                            {cycle.cycleStartedAt && (
                              <span>• รอบตั้งแต่: {formatThaiDateTime(cycle.cycleStartedAt)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <i className={`fas fa-chevron-${isExpanded ? 'up' : 'down'} text-slate-400 text-sm`}></i>
                    </button>

                    {isExpanded && (
                      <div className="p-4 border-t border-slate-200 space-y-4">
                        {/* Pillar summary pills */}
                        {pillars.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            {pillars.map(pl => (
                              <div key={pl.pillarId} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs">
                                <div className="font-bold text-slate-700">{pl.pillarName}</div>
                                <div className="mt-1 flex items-center justify-between text-slate-600">
                                  <span>ผ่าน {pl.passedSubjectsCount ?? (pl.subjects?.length || 0)} วิชา</span>
                                  <span className="font-bold text-indigo-700">{pl.passedHours ?? 0} ชม.</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Passed subjects table */}
                        {cycleSubjects.length > 0 ? (
                          <div>
                            <h4 className="text-xs font-bold text-slate-700 mb-2">
                              รายวิชา คปภ. ที่ผ่านในรอบที่ {cycle.cycleNumber} ({cycleSubjects.length} วิชา)
                            </h4>
                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                              <table className="min-w-full text-xs">
                                <thead className="bg-slate-100 text-slate-600">
                                  <tr>
                                    <th className="px-3 py-2 text-left font-semibold">#</th>
                                    <th className="px-3 py-2 text-left font-semibold">ชื่อวิชา</th>
                                    <th className="px-3 py-2 text-left font-semibold">กลุ่ม (Pillar)</th>
                                    <th className="px-3 py-2 text-center font-semibold">ชั่วโมง</th>
                                    <th className="px-3 py-2 text-center font-semibold">แหล่งยืนยัน</th>
                                    <th className="px-3 py-2 text-left font-semibold">วันที่ล่าสุด</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 bg-white">
                                  {cycleSubjects.map((s, idx) => (
                                    <tr key={`${cycle.historyId}-${s.courseId}-${idx}`} className="hover:bg-slate-50">
                                      <td className="px-3 py-2 text-slate-400">{idx + 1}</td>
                                      <td className="px-3 py-2 font-medium text-slate-800">{s.name}</td>
                                      <td className="px-3 py-2 text-slate-600">{s.pillarName || `Pillar ${s.pillarId}`}</td>
                                      <td className="px-3 py-2 text-center font-semibold text-slate-700">{s.hours}</td>
                                      <td className="px-3 py-2 text-center">
                                        {s.isStamped ? (
                                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold text-[10px]">
                                            Stamp ยืนยันแล้ว
                                          </span>
                                        ) : (
                                          <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold text-[10px]">
                                            บันทึกในระบบ
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2 text-slate-500">{s.latestDate || '-'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs text-slate-500 italic bg-slate-50 p-3 rounded-lg border border-slate-200">
                            ไม่มีรายวิชา คปภ. ที่ผ่านในรอบนี้ (รวม {cycle.totalHours ?? 0} ชม.)
                          </div>
                        )}

                        {/* Stamped files attached to that cycle */}
                        {cycleStamps.length > 0 && (
                          <div>
                            <h4 className="text-xs font-bold text-slate-700 mb-2">
                              ประวัติ Stamp ในรอบที่ {cycle.cycleNumber} ({cycleStamps.length} รายการ)
                            </h4>
                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                              <table className="min-w-full text-xs">
                                <thead className="bg-slate-100 text-slate-600">
                                  <tr>
                                    <th className="px-3 py-2 text-left font-semibold">หลักสูตร / รหัส</th>
                                    <th className="px-3 py-2 text-left font-semibold">วิชา</th>
                                    <th className="px-3 py-2 text-left font-semibold">วันอบรม</th>
                                    <th className="px-3 py-2 text-center font-semibold">สถานะ</th>
                                    <th className="px-3 py-2 text-left font-semibold">วันที่ Stamp</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 bg-white">
                                  {cycleStamps.map((sr, idx) => (
                                    <tr key={`${cycle.historyId}-sr-${sr.id || idx}`}>
                                      <td className="px-3 py-2 text-slate-700 font-medium">
                                        {sr.trainingCourseCode ? `[${sr.trainingCourseCode}] ` : ''}
                                        {sr.trainingCourseName || '-'}
                                      </td>
                                      <td className="px-3 py-2 text-slate-600">{sr.subjectNames || '-'}</td>
                                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{sr.trainingDateDisplay || '-'}</td>
                                      <td className="px-3 py-2 text-center whitespace-nowrap">
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                          sr.isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                        }`}>
                                          {sr.trainingStatus || '-'}
                                        </span>
                                      </td>
                                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{formatThaiDateTime(sr.stampDate)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : allStamps.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              ยังไม่มีประวัติผล Stamp การอบรมในระบบ
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-semibold">รอบ</th>
                    <th className="px-3 py-2.5 text-left font-semibold">หลักสูตร / รหัส</th>
                    <th className="px-3 py-2.5 text-left font-semibold">วิชา</th>
                    <th className="px-3 py-2.5 text-left font-semibold">วันอบรม</th>
                    <th className="px-3 py-2.5 text-center font-semibold">สถานะ</th>
                    <th className="px-3 py-2.5 text-left font-semibold">วันที่ Stamp</th>
                    <th className="px-3 py-2.5 text-left font-semibold">ไฟล์นำเข้า</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allStamps.map((sr, idx) => (
                    <tr key={sr.id || idx} className="hover:bg-slate-50">
                      <td className="px-3 py-2 whitespace-nowrap">
                        {sr.isBeforeCurrentReset ? (
                          <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-semibold">
                            รอบก่อน Reset
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-semibold">
                            รอบปัจจุบัน
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800">
                        {sr.trainingCourseCode ? `[${sr.trainingCourseCode}] ` : ''}
                        {sr.trainingCourseName || '-'}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{sr.subjectNames || '-'}</td>
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{sr.trainingDateDisplay || '-'}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          sr.isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {sr.trainingStatus || '-'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{formatThaiDateTime(sr.stampDate)}</td>
                      <td className="px-3 py-2 text-slate-400 max-w-[200px] truncate" title={sr.importFileName || ''}>
                        {sr.importFileName || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-white flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}
