import { API_BASE_URL, API_ORIGIN } from '../../config/api';
import { useState, useEffect, useMemo, Fragment } from 'react';
import { Link } from 'react-router-dom';

const THAI_MONTHS = [
  '', 'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

function parseCourseDateParts(courseDateStr) {
  if (!courseDateStr) return null;
  const s = String(courseDateStr).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    let year = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10);
    const day = Number.parseInt(isoMatch[3], 10);
    const yearBE = year > 2400 ? year : year + 543;
    const yearCE = year > 2400 ? year - 543 : year;
    return { yearCE, yearBE, month, day };
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const day = d.getDate();
    const yearBE = year > 2400 ? year : year + 543;
    const yearCE = year > 2400 ? year - 543 : year;
    return { yearCE, yearBE, month, day };
  }
  return null;
}

function toLocalYmd(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseYmdUtcMs(ymdStr) {
  if (!ymdStr) return null;
  const m = String(ymdStr).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  let y = Number.parseInt(m[1], 10);
  if (y > 2400) y -= 543;
  const mo = Number.parseInt(m[2], 10);
  const d = Number.parseInt(m[3], 10);
  return { y, mo, d, ms: Date.UTC(y, mo - 1, d) };
}

function utcMsToYmd(ms) {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Default Frontend Active Window:
 * - Start: 15 ม.ค. ของปีอบรม (00:00) หรือวันปัจจุบัน (00:00) หากเลย 15 ม.ค. ของปีนั้นแล้ว
 * - End: X วันก่อนวันอบรมจริง (23:59) ตาม Config แต่ไม่เกิน 31 ธ.ค. ของปีนั้น (23:59)
 */
function computeDefaultActiveWindow(courseDateStr, advanceDays) {
  const parsed = parseYmdUtcMs(courseDateStr);
  if (!parsed) return { startActiveDatetime: '', endActiveDatetime: '' };

  const clampedX = Math.max(0, Math.min(365, Number.parseInt(advanceDays ?? 30, 10) || 0));
  const todayParsed = parseYmdUtcMs(toLocalYmd());
  const todayMs = todayParsed ? todayParsed.ms : Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());

  const year = parsed.y;
  const jan15Ms = Date.UTC(year, 0, 15);
  const dec31Ms = Date.UTC(year, 11, 31);

  const rawEndMs = parsed.ms - clampedX * 86400000;
  const endMs = rawEndMs > dec31Ms ? dec31Ms : rawEndMs;

  let startMs = todayMs > jan15Ms ? todayMs : jan15Ms;
  if (startMs > endMs) {
    startMs = todayMs <= endMs ? todayMs : endMs;
  }

  return {
    startActiveDatetime: `${utcMsToYmd(startMs)}T00:00`,
    endActiveDatetime: `${utcMsToYmd(endMs)}T23:59`
  };
}



export default function RenewDateCrud() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [formData, setFormData] = useState({});
  const [advanceDays, setAdvanceDays] = useState(30);
  const [isActiveWindowCustomized, setIsActiveWindowCustomized] = useState(false);
  const [collapsedYears, setCollapsedYears] = useState({});
  const [collapsedMonths, setCollapsedMonths] = useState({});

  const groupedHierarchy = useMemo(() => {
    const yearMap = new Map();

    (Array.isArray(data) ? data : []).forEach(item => {
      const parts = parseCourseDateParts(item.courseDate);
      const yearBE = parts?.yearBE || 0;
      const month = parts?.month || 0;
      const day = parts?.day || 0;
      const yearKey = yearBE > 0 ? `Y_${yearBE}` : 'Y_UNKNOWN';
      const monthKey = `${yearKey}_M_${month}`;
      const enrolled = Number(item.enrolledCount ?? 0) || 0;

      if (!yearMap.has(yearKey)) {
        yearMap.set(yearKey, {
          yearKey,
          yearBE,
          yearLabel: yearBE > 0 ? `ปี พ.ศ. ${yearBE}` : 'ไม่ระบุปี',
          totalDates: 0,
          totalEnrolled: 0,
          monthMap: new Map()
        });
      }
      const yObj = yearMap.get(yearKey);
      yObj.totalDates += 1;
      yObj.totalEnrolled += enrolled;

      if (!yObj.monthMap.has(monthKey)) {
        yObj.monthMap.set(monthKey, {
          monthKey,
          month,
          monthName: (month >= 1 && month <= 12) ? THAI_MONTHS[month] : 'ไม่ระบุเดือน',
          totalEnrolled: 0,
          activeFrontendCount: 0,
          items: []
        });
      }
      const mObj = yObj.monthMap.get(monthKey);
      mObj.totalEnrolled += enrolled;
      if (item.isActiveFrontend !== false) mObj.activeFrontendCount += 1;
      mObj.items.push({ ...item, _day: day });
    });

    return Array.from(yearMap.values())
      .sort((a, b) => b.yearBE - a.yearBE)
      .map(y => {
        const months = Array.from(y.monthMap.values())
          .sort((a, b) => a.month - b.month)
          .map(m => {
            m.items.sort((a, b) => (a._day - b._day) || ((a.displayOrder ?? 0) - (b.displayOrder ?? 0)) || (a.id - b.id));
            return m;
          });
        return {
          yearKey: y.yearKey,
          yearBE: y.yearBE,
          yearLabel: y.yearLabel,
          totalDates: y.totalDates,
          totalEnrolled: y.totalEnrolled,
          months
        };
      });
  }, [data]);

  const toggleYear = (yearKey) => {
    setCollapsedYears(prev => ({ ...prev, [yearKey]: !prev[yearKey] }));
  };

  const toggleMonth = (monthKey) => {
    setCollapsedMonths(prev => ({ ...prev, [monthKey]: !prev[monthKey] }));
  };

  const expandAll = () => {
    setCollapsedYears({});
    setCollapsedMonths({});
  };

  const collapseAll = () => {
    const nextYears = {};
    const nextMonths = {};
    groupedHierarchy.forEach(y => {
      nextYears[y.yearKey] = true;
      y.months.forEach(m => {
        nextMonths[m.monthKey] = true;
      });
    });
    setCollapsedYears(nextYears);
    setCollapsedMonths(nextMonths);
  };

  useEffect(() => {
    void fetchData();
    fetch(`${API_BASE_URL}/config/system-info`)
      .then(r => r.ok ? r.json() : null)
      .then(info => {
        if (info && typeof info.registrationAdvanceDays === 'number') {
          setAdvanceDays(info.registrationAdvanceDays);
        }
      })
      .catch(() => {});
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE_URL}/RenewData/dates?all=true`);
      if (!res.ok) throw new Error('Failed to fetch data');
      const json = await res.json();
      setData(json);
      if (Array.isArray(json) && json.length > 0 && typeof json[0].advanceDays === 'number') {
        setAdvanceDays(json[0].advanceDays);
      }
      setError(null);
    } catch (err) {
      console.error(err);
      setError('ไม่สามารถโหลดข้อมูลได้');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const method = editItem ? 'PUT' : 'POST';
      const url = editItem 
        ? `${API_BASE_URL}/RenewData/dates/${editItem.id}` 
        : `${API_BASE_URL}/RenewData/dates`;

      const payload = {
        ...formData,
        maxSeats: Math.max(0, Number.parseInt(formData.maxSeats ?? 0, 10) || 0),
        waitlistEnabled: Boolean(formData.waitlistEnabled),
        startActiveDatetime: formData.startActiveDatetime || null,
        endActiveDatetime: formData.endActiveDatetime || null
      };

      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(url, {
        method: method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Save failed');
      
      setShowModal(false);
      void fetchData();
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการบันทึกข้อมูล');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('คุณต้องการลบข้อมูลนี้ใช่หรือไม่?')) return;
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/RenewData/dates/${id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) throw new Error('Delete failed');
      void fetchData();
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการลบข้อมูล');
    }
  };

  const openAddModal = () => {
    const todayStr = toLocalYmd();
    const defWindow = computeDefaultActiveWindow(todayStr, advanceDays);
    setEditItem(null);
    setIsActiveWindowCustomized(false);
    setFormData({ 
      status: 'active', 
      displayOrder: data.length + 1, 
      courseDateDisplay: '', 
      courseDate: todayStr,
      isActiveBackend: true,
      isActiveFrontend: true,
      maxSeats: 0,
      waitlistEnabled: false,
      startActiveDatetime: defWindow.startActiveDatetime,
      endActiveDatetime: defWindow.endActiveDatetime
    });
    setShowModal(true);
  };

  const openEditModal = (item) => {
    setEditItem(item);
    setIsActiveWindowCustomized(Boolean(item.startActiveDatetime || item.endActiveDatetime));
    setFormData({ 
      ...item, 
      courseDate: item.courseDate ? item.courseDate.split('T')[0] : '',
      isActiveBackend: item.isActiveBackend !== false,
      isActiveFrontend: item.isActiveFrontend !== false,
      maxSeats: item.maxSeats ?? 0,
      waitlistEnabled: Boolean(item.waitlistEnabled),
      startActiveDatetime: item.startActiveDatetime ? item.startActiveDatetime.slice(0, 16) : '',
      endActiveDatetime: item.endActiveDatetime ? item.endActiveDatetime.slice(0, 16) : ''
    });
    setShowModal(true);
  };

  return (
    <div className="max-w-6xl mx-auto">
      <div className="mb-6 border-b-2 border-warning pb-4 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-warning mb-2">จัดการวันที่เปิดอบรม (Renew Dates)</h2>
          <p className="text-gray-500 text-sm">เพิ่ม ลบ หรือแก้ไขข้อมูลวันที่เปิดอบรม</p>
        </div>
        <Link to="/admin/master-data" className="px-4 py-2 border border-gray-400 text-gray-600 rounded hover:bg-gray-100 transition-colors">
          <i className="fas fa-arrow-left mr-2"></i> กลับหน้ารวม Master Data
        </Link>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-gray-600">
            <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold">
              ทั้งหมด {data.length.toLocaleString()} วันเปิดอบรม • {groupedHierarchy.length} ปี
            </span>
            {data.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={expandAll}
                  className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-medium cursor-pointer transition"
                >
                  <i className="fas fa-angles-down mr-1 text-primary"></i> ขยายทั้งหมด
                </button>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-medium cursor-pointer transition"
                >
                  <i className="fas fa-angles-up mr-1 text-gray-500"></i> หดทั้งหมด
                </button>
              </div>
            )}
          </div>
          <button onClick={openAddModal} className="px-4 py-2 bg-success text-white rounded hover:bg-green-600 transition cursor-pointer">
            <i className="fas fa-plus mr-2"></i> เพิ่มข้อมูล
          </button>
        </div>

        {loading ? (
          <div className="text-center py-10"><i className="fas fa-spinner fa-spin text-3xl text-warning"></i></div>
        ) : error ? (
          <div className="text-danger text-center py-5">{error}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-100 text-gray-600">
                  <th className="p-3 border-b">ปี / เดือน / ID</th>
                  <th className="p-3 border-b">ข้อความแสดงวันที่ (Display)</th>
                  <th className="p-3 border-b">วันที่จริง (Date)</th>
                  <th className="p-3 border-b">ลำดับ</th>
                  <th className="p-3 border-b text-center">ที่นั่ง / สำรอง</th>
                  <th className="p-3 border-b text-center">Backend</th>
                  <th className="p-3 border-b text-center">Frontend</th>
                  <th className="p-3 border-b">ช่วงเวลาเปิดใช้งาน (Frontend)</th>
                  <th className="p-3 border-b text-center">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {groupedHierarchy.map(y => {
                  const isYearCollapsed = Boolean(collapsedYears[y.yearKey]);
                  return (
                    <Fragment key={y.yearKey}>
                      {/* Level 1: ปี */}
                      <tr
                        onClick={() => toggleYear(y.yearKey)}
                        className="bg-slate-100 hover:bg-slate-200/80 border-b border-slate-300 cursor-pointer select-none transition-colors"
                      >
                        <td colSpan={9} className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 font-bold text-slate-800 text-sm">
                              <span className="w-6 h-6 rounded bg-white border border-slate-300 flex items-center justify-center text-slate-600 text-xs">
                                <i className={`fas fa-chevron-${isYearCollapsed ? 'right' : 'down'}`}></i>
                              </span>
                              <i className="fas fa-calendar-alt text-warning"></i>
                              <span>{y.yearLabel}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700 font-semibold">
                                {y.months.length} เดือน
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
                                {y.totalDates} วันเปิดอบรม
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                                ลงทะเบียน {y.totalEnrolled.toLocaleString()} คน
                              </span>
                            </div>
                          </div>
                        </td>
                      </tr>

                      {!isYearCollapsed && y.months.map(m => {
                        const isMonthCollapsed = Boolean(collapsedMonths[m.monthKey]);
                        return (
                          <Fragment key={m.monthKey}>
                            {/* Level 2: เดือน */}
                            <tr
                              onClick={() => toggleMonth(m.monthKey)}
                              className="bg-blue-50/70 hover:bg-blue-100/70 border-b border-blue-200 cursor-pointer select-none transition-colors"
                            >
                              <td colSpan={9} className="pl-8 pr-3 py-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 font-semibold text-blue-900 text-xs sm:text-sm">
                                    <span className="w-5 h-5 rounded bg-white border border-blue-200 flex items-center justify-center text-blue-700 text-[10px]">
                                      <i className={`fas fa-chevron-${isMonthCollapsed ? 'right' : 'down'}`}></i>
                                    </span>
                                    <i className="far fa-calendar text-blue-600"></i>
                                    <span>
                                      {m.month >= 1 && m.month <= 12
                                        ? `เดือน${m.monthName}${y.yearBE > 0 ? ` ${y.yearBE}` : ''}`
                                        : m.monthName}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                    <span className="px-2 py-0.5 rounded-full bg-white border border-blue-200 text-blue-800 font-semibold">
                                      {m.items.length} วัน
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                                      Frontend Active {m.activeFrontendCount}/{m.items.length}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                                      ลงทะเบียน {m.totalEnrolled.toLocaleString()} คน
                                    </span>
                                  </div>
                                </div>
                              </td>
                            </tr>

                            {/* Level 3: วัน */}
                            {!isMonthCollapsed && m.items.map(item => (
                              <tr key={item.id} className="border-b hover:bg-gray-50">
                                <td className="pl-14 pr-3 py-3 text-gray-500 whitespace-nowrap">
                                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-400 mr-2 align-middle"></span>
                                  #{item.id}
                                </td>
                                <td className="p-3 text-primary font-medium">{item.courseDateDisplay}</td>
                                <td className="p-3">{new Date(item.courseDate).toLocaleDateString('th-TH')}</td>
                                <td className="p-3">{item.displayOrder}</td>
                                <td className="p-3 text-center text-xs">
                                  {item.maxSeats > 0 ? (
                                    <div className="flex flex-col items-center gap-0.5">
                                      <span className={`px-2 py-0.5 rounded font-bold ${item.isFull ? 'bg-rose-100 text-rose-800' : 'bg-blue-50 text-blue-800'}`}>
                                        {item.enrolledCount ?? 0} / {item.maxSeats} ที่นั่ง
                                      </span>
                                      {item.waitlistEnabled && (
                                        <span className="text-[10px] text-amber-700 font-semibold">
                                          รับสำรอง (คิว: {item.waitlistCount ?? 0})
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-gray-400">ไม่จำกัด ({item.enrolledCount ?? 0})</span>
                                  )}
                                </td>
                                <td className="p-3 text-center">
                                  <span className={`px-2 py-0.5 rounded text-xs font-semibold ${item.isActiveBackend !== false ? 'bg-blue-100 text-blue-800' : 'bg-gray-200 text-gray-600'}`}>
                                    {item.isActiveBackend !== false ? 'Active' : 'Inactive'}
                                  </span>
                                </td>
                                <td className="p-3 text-center">
                                  <span className={`px-2 py-0.5 rounded text-xs font-semibold ${item.isActiveFrontend !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                    {item.isActiveFrontend !== false ? 'Active' : 'Hidden'}
                                  </span>
                                </td>
                                <td className="p-3 text-xs text-gray-600">
                                  {item.startActiveDatetime || item.endActiveDatetime ? (
                                    <div className="flex flex-col gap-0.5">
                                      {item.startActiveDatetime && <span><span className="text-gray-400">เริ่ม:</span> {new Date(item.startActiveDatetime).toLocaleString('th-TH')}</span>}
                                      {item.endActiveDatetime && <span><span className="text-gray-400">สิ้นสุด:</span> {new Date(item.endActiveDatetime).toLocaleString('th-TH')}</span>}
                                    </div>
                                  ) : (
                                    <span className="text-gray-400 italic">ไม่จำกัดเวลา</span>
                                  )}
                                </td>
                                <td className="p-3 text-center whitespace-nowrap">
                                  <button onClick={() => openEditModal(item)} className="text-warning hover:text-yellow-700 mx-2 cursor-pointer" title="แก้ไข">
                                    <i className="fas fa-edit"></i>
                                  </button>
                                  <button onClick={() => handleDelete(item.id)} className="text-danger hover:text-red-700 mx-2 cursor-pointer" title="ลบ">
                                    <i className="fas fa-trash"></i>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </Fragment>
                        );
                      })}
                    </Fragment>
                  );
                })}
                {data.length === 0 && (
                  <tr>
                    <td colSpan={9} className="text-center p-8 text-gray-500">ไม่มีข้อมูล</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="text-xl font-bold mb-4 text-warning">{editItem ? 'แก้ไขข้อมูล' : 'เพิ่มข้อมูล'}</h3>
            <form onSubmit={handleSave}>
              <div className="mb-4">
                <span className="block text-sm font-medium text-gray-700 mb-1">ข้อความแสดงวันที่ (เช่น 12 ม.ค. 67)</span>
                <input type="text" required value={formData.courseDateDisplay || ''} onChange={e => setFormData({...formData, courseDateDisplay: e.target.value})} className="w-full border rounded p-2 focus:ring-2 focus:ring-warning outline-none" />
              </div>
              <div className="mb-4">
                <span className="block text-sm font-medium text-gray-700 mb-1">วันที่จริง (เลือกปฏิทิน)</span>
                <input
                  type="date"
                  required
                  value={formData.courseDate || ''}
                  onChange={e => {
                    const nextDate = e.target.value;
                    if (!editItem && !isActiveWindowCustomized && nextDate) {
                      const defW = computeDefaultActiveWindow(nextDate, advanceDays);
                      setFormData({
                        ...formData,
                        courseDate: nextDate,
                        startActiveDatetime: defW.startActiveDatetime,
                        endActiveDatetime: defW.endActiveDatetime
                      });
                    } else {
                      setFormData({ ...formData, courseDate: nextDate });
                    }
                  }}
                  className="w-full border rounded p-2 focus:ring-2 focus:ring-warning outline-none"
                />
              </div>
              <div className="mb-4 flex gap-4">
                <div className="flex-1">
                  <span className="block text-sm font-medium text-gray-700 mb-1">ลำดับการแสดงผล</span>
                  <input type="number" required value={formData.displayOrder || 0} onChange={e => setFormData({...formData, displayOrder: Number.parseInt(e.target.value)})} className="w-full border rounded p-2 focus:ring-2 focus:ring-warning outline-none" />
                </div>
                <div className="flex-1">
                  <span className="block text-sm font-medium text-gray-700 mb-1">สถานะดั้งเดิม</span>
                  <select value={formData.status || 'active'} onChange={e => setFormData({...formData, status: e.target.value})} className="w-full border rounded p-2 focus:ring-2 focus:ring-warning outline-none">
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {/* Seat Quota & Waitlist */}
              <div className="mb-4 p-3 bg-blue-50/50 rounded-lg border border-blue-200 space-y-2">
                <div className="font-semibold text-sm text-blue-900">โควตาที่นั่งและรายชื่อสำรอง (Seat Quota)</div>
                <div className="grid grid-cols-2 gap-3 items-center">
                  <div>
                    <span className="block text-xs text-gray-600 mb-1">จำนวนที่นั่งสูงสุด (0 = ไม่จำกัด)</span>
                    <input
                      type="number"
                      min="0"
                      value={formData.maxSeats ?? 0}
                      onChange={e => setFormData({...formData, maxSeats: Number.parseInt(e.target.value, 10) || 0})}
                      className="w-full border rounded p-1.5 text-sm bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <label className="inline-flex items-center cursor-pointer pt-4">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.waitlistEnabled)}
                      onChange={e => setFormData({...formData, waitlistEnabled: e.target.checked})}
                      className="rounded border-gray-300 text-amber-600 h-4 w-4"
                    />
                    <span className="ml-2 text-xs font-medium text-gray-700">เปิดรับสำรองเมื่อเต็ม</span>
                  </label>
                </div>
              </div>

              {/* Dual Active Flags */}
              <div className="mb-4 p-3 bg-gray-50 rounded-lg border border-gray-200">
                <div className="font-semibold text-sm text-gray-700 mb-2">การควบคุมการมองเห็น (Visibility Control)</div>
                <div className="flex flex-col gap-2">
                  <label className="inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={formData.isActiveBackend !== false} 
                      onChange={e => setFormData({...formData, isActiveBackend: e.target.checked})}
                      className="rounded border-gray-300 text-blue-600 shadow-sm focus:ring-blue-500 h-4 w-4"
                    />
                    <span className="ml-2 text-sm text-gray-700">เปิดใช้งานในระบบ Admin/Backend</span>
                  </label>
                  <label className="inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={formData.isActiveFrontend !== false} 
                      onChange={e => setFormData({...formData, isActiveFrontend: e.target.checked})}
                      className="rounded border-gray-300 text-emerald-600 shadow-sm focus:ring-emerald-500 h-4 w-4"
                    />
                    <span className="ml-2 text-sm text-gray-700">เปิดให้ผู้สมัครมองเห็นที่หน้าสมัคร (Frontend Active)</span>
                  </label>
                </div>
              </div>

              {/* Active Datetime Range for Frontend */}
              <div className="mb-6 p-3 bg-emerald-50/50 rounded-lg border border-emerald-200">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="font-semibold text-sm text-emerald-900">
                    <i className="fas fa-calendar-alt mr-1"></i> ช่วงเวลากำหนดเปิดให้เห็นในหน้าสมัคร (Frontend)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const defW = computeDefaultActiveWindow(formData.courseDate, advanceDays);
                      setIsActiveWindowCustomized(false);
                      setFormData(prev => ({
                        ...prev,
                        startActiveDatetime: defW.startActiveDatetime,
                        endActiveDatetime: defW.endActiveDatetime
                      }));
                    }}
                    className="px-2 py-0.5 rounded bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold cursor-pointer transition"
                    title="คำนวณช่วงวันเปิด-ปิดตามค่ามาตรฐานอัตโนมัติ"
                  >
                    <i className="fas fa-magic mr-1"></i>คำนวณค่าเริ่มต้นอัตโนมัติ
                  </button>
                </div>
                <div className="flex flex-col gap-3">
                  <div>
                    <span className="block text-xs text-gray-600 mb-1">เริ่มเปิดใช้งาน (Start Datetime)</span>
                    <input 
                      type="datetime-local" 
                      value={formData.startActiveDatetime || ''} 
                      onChange={e => {
                        setIsActiveWindowCustomized(true);
                        setFormData({...formData, startActiveDatetime: e.target.value});
                      }}
                      className="w-full border rounded p-1.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div>
                    <span className="block text-xs text-gray-600 mb-1">สิ้นสุดการเปิดใช้งาน (End Datetime)</span>
                    <input 
                      type="datetime-local" 
                      value={formData.endActiveDatetime || ''} 
                      onChange={e => {
                        setIsActiveWindowCustomized(true);
                        setFormData({...formData, endActiveDatetime: e.target.value});
                      }}
                      className="w-full border rounded p-1.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-gray-600 mt-2 leading-relaxed">
                  * ค่าเริ่มต้น: เริ่ม 15 ม.ค. ของปีอบรม (หรือวันปัจจุบันหากเลย 15 ม.ค. แล้ว) ถึง {advanceDays} วันก่อนวันอบรมจริง (ไม่เกิน 31 ธ.ค. ของปีนั้น) • ระบบปิดรับอัตโนมัติล่วงหน้า {advanceDays} วันก่อนวันอบรมจริง
                </p>
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 border rounded hover:bg-gray-100">ยกเลิก</button>
                <button type="submit" className="px-4 py-2 bg-yellow-600 text-white rounded hover:bg-yellow-700">บันทึก</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
