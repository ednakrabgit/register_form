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
    const rawYear = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10);
    const day = Number.parseInt(isoMatch[3], 10);
    const yearBE = rawYear > 2400 ? rawYear : rawYear + 543;
    const yearCE = rawYear > 2400 ? rawYear - 543 : rawYear;
    return { yearCE, yearBE, month, day };
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const rawYear = d.getFullYear();
    const month = d.getMonth() + 1;
    const day = d.getDate();
    const yearBE = rawYear > 2400 ? rawYear : rawYear + 543;
    const yearCE = rawYear > 2400 ? rawYear - 543 : rawYear;
    return { yearCE, yearBE, month, day };
  }
  return null;
}

export default function RenewMappingCrud() {
  const [pillars, setPillars] = useState([]);
  const [dates, setDates] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [loading, setLoading] = useState(true);

  // Collapse/expand states for Dates sidebar & Mappings table (1: ปี, 2: เดือน, 3: วัน)
  const [collapsedDateYears, setCollapsedDateYears] = useState({});
  const [collapsedDateMonths, setCollapsedDateMonths] = useState({});
  const [collapsedMapYears, setCollapsedMapYears] = useState({});
  const [collapsedMapMonths, setCollapsedMapMonths] = useState({});
  const [collapsedMapDays, setCollapsedMapDays] = useState({});

  // Slots for the drag & drop builder
  const [selectedPillar, setSelectedPillar] = useState(null);
  const [selectedDate, setSelectedDate] = useState(null);
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [displayOrder, setDisplayOrder] = useState(1);
  const [maxSeats, setMaxSeats] = useState(0);
  const [waitlistEnabled, setWaitlistEnabled] = useState(false);
  const [isActiveBackend, setIsActiveBackend] = useState(true);
  const [isActiveFrontend, setIsActiveFrontend] = useState(true);
  const [startActiveDatetime, setStartActiveDatetime] = useState('');
  const [endActiveDatetime, setEndActiveDatetime] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Edit modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editItem, setEditItem] = useState(null);

  const datesHierarchy = useMemo(() => {
    const yearMap = new Map();
    (Array.isArray(dates) ? dates : []).forEach(d => {
      const parts = parseCourseDateParts(d.courseDate);
      const yearBE = parts?.yearBE || 0;
      const month = parts?.month || 0;
      const day = parts?.day || 0;
      const yearKey = yearBE > 0 ? `DY_${yearBE}` : 'DY_UNKNOWN';
      const monthKey = `${yearKey}_M_${month}`;

      if (!yearMap.has(yearKey)) {
        yearMap.set(yearKey, {
          yearKey,
          yearBE,
          yearLabel: yearBE > 0 ? `ปี พ.ศ. ${yearBE}` : 'ไม่ระบุปี',
          totalDates: 0,
          monthMap: new Map()
        });
      }
      const yObj = yearMap.get(yearKey);
      yObj.totalDates += 1;

      if (!yObj.monthMap.has(monthKey)) {
        yObj.monthMap.set(monthKey, {
          monthKey,
          month,
          monthName: month >= 1 && month <= 12 ? THAI_MONTHS[month] : 'ไม่ระบุเดือน',
          items: []
        });
      }
      yObj.monthMap.get(monthKey).items.push({ ...d, _day: day });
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
          months
        };
      });
  }, [dates]);

  const mappingsHierarchy = useMemo(() => {
    const yearMap = new Map();
    (Array.isArray(mappings) ? mappings : []).forEach(item => {
      const parts = parseCourseDateParts(item.courseDate);
      const yearBE = parts?.yearBE || 0;
      const month = parts?.month || 0;
      const day = parts?.day || 0;
      const yearKey = yearBE > 0 ? `MY_${yearBE}` : 'MY_UNKNOWN';
      const monthKey = `${yearKey}_M_${month}`;
      const dayKey = `${monthKey}_D_${day > 0 ? day : (item.dateId ?? item.dateDisplay ?? '0')}`;
      const enrolled = Number(item.enrolledCount ?? 0) || 0;

      if (!yearMap.has(yearKey)) {
        yearMap.set(yearKey, {
          yearKey,
          yearBE,
          yearLabel: yearBE > 0 ? `ปี พ.ศ. ${yearBE}` : 'ไม่ระบุปี',
          totalDays: 0,
          totalItems: 0,
          totalEnrolled: 0,
          monthMap: new Map()
        });
      }
      const yObj = yearMap.get(yearKey);
      yObj.totalItems += 1;
      yObj.totalEnrolled += enrolled;

      if (!yObj.monthMap.has(monthKey)) {
        yObj.monthMap.set(monthKey, {
          monthKey,
          month,
          monthName: month >= 1 && month <= 12 ? THAI_MONTHS[month] : 'ไม่ระบุเดือน',
          totalItems: 0,
          totalEnrolled: 0,
          dayMap: new Map()
        });
      }
      const mObj = yObj.monthMap.get(monthKey);
      mObj.totalItems += 1;
      mObj.totalEnrolled += enrolled;

      if (!mObj.dayMap.has(dayKey)) {
        const fallbackLabel = day > 0 && month >= 1 && month <= 12 && yearBE > 0
          ? `${day} ${THAI_MONTHS[month]} ${yearBE}`
          : (item.dateDisplay || 'ไม่ระบุวัน');
        mObj.dayMap.set(dayKey, {
          dayKey,
          day,
          dayLabel: item.dateDisplay || fallbackLabel,
          totalEnrolled: 0,
          items: []
        });
      }
      const dObj = mObj.dayMap.get(dayKey);
      dObj.totalEnrolled += enrolled;
      dObj.items.push(item);
    });

    return Array.from(yearMap.values())
      .sort((a, b) => b.yearBE - a.yearBE)
      .map(y => {
        let yearDays = 0;
        const months = Array.from(y.monthMap.values())
          .sort((a, b) => a.month - b.month)
          .map(m => {
            const days = Array.from(m.dayMap.values())
              .sort((a, b) => a.day - b.day)
              .map(d => {
                d.items.sort((a, b) => ((a.displayOrder ?? 0) - (b.displayOrder ?? 0)) || (a.id - b.id));
                return d;
              });
            yearDays += days.length;
            return {
              monthKey: m.monthKey,
              month: m.month,
              monthName: m.monthName,
              totalItems: m.totalItems,
              totalEnrolled: m.totalEnrolled,
              days
            };
          });
        return {
          yearKey: y.yearKey,
          yearBE: y.yearBE,
          yearLabel: y.yearLabel,
          totalDays: yearDays,
          totalItems: y.totalItems,
          totalEnrolled: y.totalEnrolled,
          months
        };
      });
  }, [mappings]);

  const toggleDateYear = (yearKey) => {
    setCollapsedDateYears(prev => ({ ...prev, [yearKey]: !prev[yearKey] }));
  };
  const toggleDateMonth = (monthKey) => {
    setCollapsedDateMonths(prev => ({ ...prev, [monthKey]: !prev[monthKey] }));
  };
  const expandAllDates = () => {
    setCollapsedDateYears({});
    setCollapsedDateMonths({});
  };
  const collapseAllDates = () => {
    const nextYears = {};
    const nextMonths = {};
    datesHierarchy.forEach(y => {
      nextYears[y.yearKey] = true;
      y.months.forEach(m => { nextMonths[m.monthKey] = true; });
    });
    setCollapsedDateYears(nextYears);
    setCollapsedDateMonths(nextMonths);
  };

  const toggleMapYear = (yearKey) => {
    setCollapsedMapYears(prev => ({ ...prev, [yearKey]: !prev[yearKey] }));
  };
  const toggleMapMonth = (monthKey) => {
    setCollapsedMapMonths(prev => ({ ...prev, [monthKey]: !prev[monthKey] }));
  };
  const toggleMapDay = (dayKey) => {
    setCollapsedMapDays(prev => ({ ...prev, [dayKey]: !prev[dayKey] }));
  };
  const expandAllMappings = () => {
    setCollapsedMapYears({});
    setCollapsedMapMonths({});
    setCollapsedMapDays({});
  };
  const collapseAllMappings = () => {
    const nextYears = {};
    const nextMonths = {};
    const nextDays = {};
    mappingsHierarchy.forEach(y => {
      nextYears[y.yearKey] = true;
      y.months.forEach(m => {
        nextMonths[m.monthKey] = true;
        m.days.forEach(d => { nextDays[d.dayKey] = true; });
      });
    });
    setCollapsedMapYears(nextYears);
    setCollapsedMapMonths(nextMonths);
    setCollapsedMapDays(nextDays);
  };

  useEffect(() => {
    void fetchData();
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [pRes, dRes, sRes, mRes] = await Promise.all([
        fetch(`${API_BASE_URL}/MasterData/pillars?all=true`),
        fetch(`${API_BASE_URL}/RenewData/dates?all=true`),
        fetch(`${API_BASE_URL}/MasterData/renewcourse?all=true`),
        fetch(`${API_BASE_URL}/RenewData/mappings?all=true`)
      ]);
      
      const pJson = await pRes.json();
      const dJson = await dRes.json();
      const sJson = await sRes.json();
      const mJson = await mRes.json();

      setPillars(pJson.filter(x => x.status === 'active'));
      setDates(dJson.filter(x => x.status === 'active'));
      setSubjects(sJson.filter(x => x.status === 'active'));
      setMappings(mJson);
      setDisplayOrder(mJson.length > 0 ? Math.max(...mJson.map(m => m.displayOrder)) + 1 : 1);
    } catch (err) {
      console.error(err);
      alert('ไม่สามารถโหลดข้อมูลได้');
    } finally {
      setLoading(false);
    }
  };

  const handleDragStart = (e, item, type) => {
    e.dataTransfer.setData('application/json', JSON.stringify({ item, type }));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDragOver = (e) => {
    e.preventDefault(); // allow drop
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e, targetType) => {
    e.preventDefault();
    try {
      const data = JSON.parse(e.dataTransfer.getData('application/json'));
      if (data.type === targetType) {
        if (targetType === 'pillar') setSelectedPillar(data.item);
        if (targetType === 'date') setSelectedDate(data.item);
        if (targetType === 'subject') {
          setSelectedSubject(data.item);
          // If subject has default pillar defined, auto-fill the pillar slot
          if (data.item.defaultPillarId) {
            const foundPillar = pillars.find(p => p.id === data.item.defaultPillarId);
            if (foundPillar) {
              setSelectedPillar(foundPillar);
            }
          }
        }
      } else {
        alert('กรุณาวางในช่องที่ตรงกับประเภทคำศัพท์');
      }
    } catch (err) {
      console.error('Drop error', err);
    }
  };

  const handleSave = async () => {
    if (!selectedPillar || !selectedDate || !selectedSubject) {
      alert('กรุณาลากคำศัพท์มาวางให้ครบทั้ง 3 ช่อง');
      return;
    }

    try {
      setIsSaving(true);
      const payload = {
        pillarId: selectedPillar.id,
        dateId: selectedDate.id,
        subjectId: selectedSubject.id,
        status: 'active',
        displayOrder: Number.parseInt(displayOrder) || 1,
        maxSeats: Math.max(0, Number.parseInt(maxSeats ?? 0, 10) || 0),
        waitlistEnabled: Boolean(waitlistEnabled),
        isActiveBackend: isActiveBackend,
        isActiveFrontend: isActiveFrontend,
        startActiveDatetime: startActiveDatetime || null,
        endActiveDatetime: endActiveDatetime || null
      };

      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/RenewData/mappings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error('Failed to save mapping');
      
      // Reset slots
      setSelectedPillar(null);
      setSelectedDate(null);
      setSelectedSubject(null);
      setMaxSeats(0);
      setWaitlistEnabled(false);
      setStartActiveDatetime('');
      setEndActiveDatetime('');
      setIsActiveBackend(true);
      setIsActiveFrontend(true);
      
      await fetchData();
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการบันทึกข้อมูล');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editItem) return;
    try {
      const payload = {
        ...editItem,
        maxSeats: Math.max(0, Number.parseInt(editItem.maxSeats ?? 0, 10) || 0),
        waitlistEnabled: Boolean(editItem.waitlistEnabled),
        startActiveDatetime: editItem.startActiveDatetime || null,
        endActiveDatetime: editItem.endActiveDatetime || null
      };

      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/RenewData/mappings/${editItem.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Update failed');
      setShowEditModal(false);
      void fetchData();
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการแก้ไขข้อมูล: ' + err.message);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('คุณต้องการลบข้อมูลนี้ใช่หรือไม่?')) return;
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/RenewData/mappings/${id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) throw new Error('Delete failed');
      void fetchData();
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการลบข้อมูล');
    }
  };

  const openEdit = (item) => {
    setEditItem({
      ...item,
      isActiveBackend: item.isActiveBackend !== false,
      isActiveFrontend: item.isActiveFrontend !== false,
      startActiveDatetime: item.startActiveDatetime ? item.startActiveDatetime.slice(0, 16) : '',
      endActiveDatetime: item.endActiveDatetime ? item.endActiveDatetime.slice(0, 16) : ''
    });
    setShowEditModal(true);
  };

  // Draggable pill component
  const DraggablePill = ({ item, type, colorClass }) => {
    const details = item.curriculums && item.curriculums.length > 0
      ? item.curriculums.map(c => ({
          id: c.id,
          agentType: c.agentType,
          courseCode: c.trainingCourseCode,
          curriculumCode: c.curriculumCode,
          oicCourseCode: c.subDetails?.[0]?.oicCourseCode,
          subCourseName: c.subDetails?.[0]?.subCourseName
        }))
      : (item.details || []);
    return (
      <div 
        draggable
        onDragStart={(e) => handleDragStart(e, item, type)}
        className={`px-3 py-2 mb-2 rounded cursor-grab shadow-sm border text-sm hover:opacity-80 active:cursor-grabbing bg-white ${colorClass}`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center">
            <i className="fas fa-grip-vertical text-gray-400 mr-2"></i>
            <span className="font-medium">{item.name || item.courseDateDisplay}</span>
          </div>
        </div>
        {(details.length > 0 || (type === 'subject' && (item.defaultPillarName || item.defaultPillarId))) && (
          <div className="flex flex-wrap gap-1 mt-1 pl-5">
            {type === 'subject' && (item.defaultPillarName || item.defaultPillarId) && (
              <span className="text-[11px] bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-medium" title="เสาหลักเริ่มต้น">
                <i className="fas fa-landmark mr-1 text-[10px]"></i>{item.defaultPillarName || `Pillar #${item.defaultPillarId}`}
              </span>
            )}
            {details.map(d => (
              <span key={d.id} className="text-[10px] bg-purple-50 text-purple-800 border border-purple-200 px-1.5 py-0.5 rounded font-mono" title={`ประเภท: ${d.agentType === 'broker' ? 'นายหน้า' : d.agentType === 'both' ? 'ทั้งสองประเภท' : 'ตัวแทน'} | ชื่อวิชาย่อย: ${d.subCourseName || '-'} | รหัส OIC: ${d.oicCourseCode || '-'} | วิชา: ${d.courseCode || '-'}`}>
                {d.agentType === 'broker' ? <span className="text-amber-700 font-bold mr-0.5">[B]</span> : d.agentType === 'both' ? <span className="text-indigo-700 font-bold mr-0.5">[A+B]</span> : <span className="text-blue-700 font-bold mr-0.5">[A]</span>}
                {d.subCourseName && <span className="font-sans font-semibold text-gray-800 mr-1">{d.subCourseName}</span>}
                {d.oicCourseCode ? <><i className="fas fa-certificate text-[9px] mr-0.5 text-rose-600"></i>{d.oicCourseCode}</> : (d.courseCode || d.curriculumCode)}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  // Drop zone slot
  const DropSlot = ({ type, selectedItem, placeholder, colorBorder }) => (
    <div 
      onDragOver={handleDragOver}
      onDrop={(e) => handleDrop(e, type)}
      className={`relative border-2 border-dashed ${selectedItem ? 'border-gray-300 bg-gray-50' : colorBorder + ' bg-white'} rounded-lg h-24 flex flex-col items-center justify-center transition-colors`}
    >
      {selectedItem ? (
        <div className="text-center px-2">
          <div className="text-xs text-gray-500 mb-1">{placeholder}</div>
          <div className="font-bold text-gray-800">{selectedItem.name || selectedItem.courseDateDisplay}</div>
          <button 
            onClick={() => {
              if (type === 'pillar') setSelectedPillar(null);
              if (type === 'date') setSelectedDate(null);
              if (type === 'subject') setSelectedSubject(null);
            }} 
            className="absolute top-1 right-2 text-gray-400 hover:text-danger"
          >
            <i className="fas fa-times"></i>
          </button>
        </div>
      ) : (
        <div className="text-gray-400 text-sm text-center">
          <i className="fas fa-plus mb-2 text-xl block"></i>
          วาง {placeholder} ที่นี่
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-6 border-b-2 border-warning pb-4 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-warning mb-2">จับคู่วิชาต่ออายุ (Renew Mappings)</h2>
          <p className="text-gray-500 text-sm">ลากคำศัพท์จากคลังด้านซ้าย มาวางเพื่อสร้างวิชาต่ออายุ</p>
        </div>
        <Link to="/admin/master-data" className="px-4 py-2 border border-gray-400 text-gray-600 rounded hover:bg-gray-100 transition-colors">
          <i className="fas fa-arrow-left mr-2"></i> กลับหน้ารวม Master Data
        </Link>
      </div>

      {loading ? (
        <div className="text-center py-20"><i className="fas fa-spinner fa-spin text-3xl text-warning"></i></div>
      ) : (
        <div className="flex flex-col lg:flex-row gap-6">
          
          {/* Left Column: Draggable Vocabulary */}
          <div className="lg:w-1/3 bg-gray-50 p-4 rounded-lg border border-gray-200">
            <h3 className="text-lg font-bold mb-4 text-gray-700 border-b pb-2"><i className="fas fa-book mr-2"></i>คลังคำศัพท์</h3>
            
            <div className="space-y-6 max-h-[800px] overflow-y-auto pr-2">
              <div>
                <h4 className="text-sm font-semibold text-blue-700 mb-2">1. Pillars</h4>
                {pillars.map(p => <DraggablePill key={p.id} item={p} type="pillar" colorClass="border-blue-300 text-blue-800" />)}
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h4 className="text-sm font-semibold text-green-700 flex items-center gap-1.5">
                    <span>2. วันที่เปิดอบรม (Dates)</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-green-100 text-green-800 text-[11px] font-bold">
                      {dates.length}
                    </span>
                  </h4>
                  {dates.length > 0 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={expandAllDates}
                        className="px-2 py-0.5 rounded border border-gray-300 bg-white hover:bg-gray-100 text-gray-700 text-[11px] font-medium cursor-pointer transition"
                        title="ขยายทั้งหมด"
                      >
                        ขยาย
                      </button>
                      <button
                        type="button"
                        onClick={collapseAllDates}
                        className="px-2 py-0.5 rounded border border-gray-300 bg-white hover:bg-gray-100 text-gray-700 text-[11px] font-medium cursor-pointer transition"
                        title="หดทั้งหมด"
                      >
                        หด
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {datesHierarchy.map(y => {
                    const isYearCollapsed = Boolean(collapsedDateYears[y.yearKey]);
                    return (
                      <div key={y.yearKey} className="border border-green-200 rounded-lg bg-white overflow-hidden">
                        {/* Level 1: ปี */}
                        <button
                          type="button"
                          onClick={() => toggleDateYear(y.yearKey)}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100/80 text-left cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-2 font-bold text-emerald-900 text-xs">
                            <span className="w-5 h-5 rounded bg-white border border-emerald-200 flex items-center justify-center text-emerald-700 text-[10px]">
                              <i className={`fas fa-chevron-${isYearCollapsed ? 'right' : 'down'}`}></i>
                            </span>
                            <i className="fas fa-calendar-alt text-emerald-600"></i>
                            <span>{y.yearLabel}</span>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
                            {y.totalDates} วัน
                          </span>
                        </button>

                        {!isYearCollapsed && (
                          <div className="p-2 space-y-1.5 bg-white">
                            {y.months.map(m => {
                              const isMonthCollapsed = Boolean(collapsedDateMonths[m.monthKey]);
                              return (
                                <div key={m.monthKey} className="border border-green-100 rounded-md overflow-hidden">
                                  {/* Level 2: เดือน */}
                                  <button
                                    type="button"
                                    onClick={() => toggleDateMonth(m.monthKey)}
                                    className="w-full flex items-center justify-between gap-2 pl-4 pr-2.5 py-1.5 bg-green-50/70 hover:bg-green-100/70 text-left cursor-pointer transition-colors"
                                  >
                                    <div className="flex items-center gap-2 font-semibold text-green-900 text-xs">
                                      <span className="w-4 h-4 rounded bg-white border border-green-200 flex items-center justify-center text-green-700 text-[9px]">
                                        <i className={`fas fa-chevron-${isMonthCollapsed ? 'right' : 'down'}`}></i>
                                      </span>
                                      <i className="far fa-calendar text-green-600"></i>
                                      <span>{m.month >= 1 && m.month <= 12 ? `เดือน${m.monthName}` : m.monthName}</span>
                                    </div>
                                    <span className="px-1.5 py-0.5 rounded-full bg-white border border-green-200 text-green-800 text-[10px] font-semibold">
                                      {m.items.length} วัน
                                    </span>
                                  </button>

                                  {/* Level 3: วัน (Draggable Pills) */}
                                  {!isMonthCollapsed && (
                                    <div className="pl-6 pr-2 pt-2 pb-0.5 bg-white">
                                      {m.items.map(d => (
                                        <DraggablePill key={d.id} item={d} type="date" colorClass="border-green-300 text-green-800" />
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {dates.length === 0 && (
                    <div className="text-xs text-gray-400 italic py-2">ไม่มีข้อมูลวันที่เปิดอบรม</div>
                  )}
                </div>
              </div>
              <div>
                <h4 className="text-sm font-semibold text-purple-700 mb-2">3. ชื่อวิชา (Subjects)</h4>
                {subjects.map(s => <DraggablePill key={s.id} item={s} type="subject" colorClass="border-purple-300 text-purple-800" />)}
              </div>
            </div>
          </div>

          {/* Right Column: Drop Zone & Table */}
          <div className="lg:w-2/3 flex flex-col gap-6">
            
            {/* Drop Zone */}
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
              <h3 className="text-lg font-bold mb-4 text-warning"><i className="fas fa-object-group mr-2"></i>ลากมาวางเพื่อสร้างวิชาใหม่</h3>
              
              <div className="grid grid-cols-3 gap-4 mb-6">
                <DropSlot type="pillar" selectedItem={selectedPillar} placeholder="Pillar" colorBorder="border-blue-300" />
                <DropSlot type="date" selectedItem={selectedDate} placeholder="วันที่" colorBorder="border-green-300" />
                <DropSlot type="subject" selectedItem={selectedSubject} placeholder="ชื่อวิชา" colorBorder="border-purple-300" />
              </div>

              {/* Preview & Flags */}
              <div className="bg-gray-50 p-4 rounded-lg border flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex-1">
                    <span className="text-sm text-gray-500 block mb-1">ตัวอย่างข้อความที่จะแสดงผล:</span>
                    <div className="text-lg font-medium text-gray-800 min-h-[1.75rem]">
                      {selectedPillar || selectedDate || selectedSubject ? (
                        `[${selectedPillar?.name || '...'}] [${selectedDate?.courseDateDisplay || '...'}] : ${selectedSubject?.name || '...'}`
                      ) : (
                        <span className="text-gray-400 italic">กรุณาลากคำมาวาง</span>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-3 flex-wrap">
                    <div>
                      <span className="text-xs text-gray-500 block">ลำดับแสดงผล</span>
                      <input type="number" value={displayOrder} onChange={e => setDisplayOrder(e.target.value)} className="w-20 border rounded p-2 text-center" min="1" />
                    </div>
                    <div>
                      <span className="text-xs text-gray-500 block">ที่นั่งสูงสุด (0=ไม่จำกัด)</span>
                      <input type="number" value={maxSeats} onChange={e => setMaxSeats(Number.parseInt(e.target.value, 10) || 0)} className="w-28 border rounded p-2 text-center" min="0" />
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs pt-4 cursor-pointer">
                      <input type="checkbox" checked={waitlistEnabled} onChange={e => setWaitlistEnabled(e.target.checked)} className="rounded text-amber-600 h-4 w-4" />
                      <span>รับสำรองเมื่อเต็ม</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t pt-3">
                  <div className="flex flex-col gap-2">
                    <label className="inline-flex items-center cursor-pointer text-sm">
                      <input 
                        type="checkbox" 
                        checked={isActiveBackend} 
                        onChange={e => setIsActiveBackend(e.target.checked)}
                        className="rounded border-gray-300 text-blue-600 mr-2 h-4 w-4"
                      />
                      <span>Active Backend</span>
                    </label>
                    <label className="inline-flex items-center cursor-pointer text-sm">
                      <input 
                        type="checkbox" 
                        checked={isActiveFrontend} 
                        onChange={e => setIsActiveFrontend(e.target.checked)}
                        className="rounded border-gray-300 text-emerald-600 mr-2 h-4 w-4"
                      />
                      <span>Active Frontend</span>
                    </label>
                  </div>
                  <div className="flex flex-col gap-2">
                    <div>
                      <span className="block text-xs text-gray-500">เริ่มแสดงที่หน้าสมัคร</span>
                      <input 
                        type="datetime-local" 
                        value={startActiveDatetime} 
                        onChange={e => setStartActiveDatetime(e.target.value)} 
                        className="border rounded p-1 text-xs w-full bg-white"
                      />
                    </div>
                    <div>
                      <span className="block text-xs text-gray-500">สิ้นสุดแสดงที่หน้าสมัคร</span>
                      <input 
                        type="datetime-local" 
                        value={endActiveDatetime} 
                        onChange={e => setEndActiveDatetime(e.target.value)} 
                        className="border rounded p-1 text-xs w-full bg-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button 
                    onClick={handleSave} 
                    disabled={!selectedPillar || !selectedDate || !selectedSubject || isSaving}
                    className="px-6 py-2 bg-yellow-600 text-white font-bold rounded hover:bg-yellow-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSaving ? 'กำลังบันทึก...' : 'บันทึกวิชานี้'}
                  </button>
                </div>
              </div>
            </div>

            {/* Mappings Table */}
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-gray-700">รายการวิชาที่สร้างแล้ว</h3>
                  <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
                    ทั้งหมด {mappings.length.toLocaleString()} วิชา • {mappingsHierarchy.length} ปี
                  </span>
                </div>
                {mappings.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={expandAllMappings}
                      className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-medium cursor-pointer transition"
                    >
                      <i className="fas fa-angles-down mr-1 text-primary"></i> ขยายทั้งหมด
                    </button>
                    <button
                      type="button"
                      onClick={collapseAllMappings}
                      className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-medium cursor-pointer transition"
                    >
                      <i className="fas fa-angles-up mr-1 text-gray-500"></i> หดทั้งหมด
                    </button>
                  </div>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-gray-100 text-gray-600">
                      <th className="p-3 border-b text-sm">ปี / เดือน / วัน / ข้อความที่แสดงผล</th>
                      <th className="p-3 border-b text-sm w-16 text-center">ลำดับ</th>
                      <th className="p-3 border-b text-sm text-center">ที่นั่ง / สำรอง</th>
                      <th className="p-3 border-b text-sm text-center">Backend</th>
                      <th className="p-3 border-b text-sm text-center">Frontend</th>
                      <th className="p-3 border-b text-sm">ช่วงเวลา (Frontend)</th>
                      <th className="p-3 border-b text-sm w-20 text-center">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mappingsHierarchy.map(y => {
                      const isYearCollapsed = Boolean(collapsedMapYears[y.yearKey]);
                      return (
                        <Fragment key={y.yearKey}>
                          {/* Level 1: ปี */}
                          <tr
                            onClick={() => toggleMapYear(y.yearKey)}
                            className="bg-slate-100 hover:bg-slate-200/80 border-b border-slate-300 cursor-pointer select-none transition-colors"
                          >
                            <td colSpan={7} className="px-3 py-2.5">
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
                                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                                    {y.totalDays} วัน
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
                                    {y.totalItems} วิชา
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                                    ลงทะเบียน {y.totalEnrolled.toLocaleString()} คน
                                  </span>
                                </div>
                              </div>
                            </td>
                          </tr>

                          {!isYearCollapsed && y.months.map(m => {
                            const isMonthCollapsed = Boolean(collapsedMapMonths[m.monthKey]);
                            return (
                              <Fragment key={m.monthKey}>
                                {/* Level 2: เดือน */}
                                <tr
                                  onClick={() => toggleMapMonth(m.monthKey)}
                                  className="bg-blue-50/70 hover:bg-blue-100/70 border-b border-blue-200 cursor-pointer select-none transition-colors"
                                >
                                  <td colSpan={7} className="pl-8 pr-3 py-2">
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
                                          {m.days.length} วัน
                                        </span>
                                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-900 font-semibold">
                                          {m.totalItems} วิชา
                                        </span>
                                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                                          ลงทะเบียน {m.totalEnrolled.toLocaleString()} คน
                                        </span>
                                      </div>
                                    </div>
                                  </td>
                                </tr>

                                {!isMonthCollapsed && m.days.map(d => {
                                  const isDayCollapsed = Boolean(collapsedMapDays[d.dayKey]);
                                  return (
                                    <Fragment key={d.dayKey}>
                                      {/* Level 3: วัน */}
                                      <tr
                                        onClick={() => toggleMapDay(d.dayKey)}
                                        className="bg-amber-50/60 hover:bg-amber-100/60 border-b border-amber-200 cursor-pointer select-none transition-colors"
                                      >
                                        <td colSpan={7} className="pl-12 pr-3 py-1.5">
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 font-semibold text-amber-900 text-xs">
                                              <span className="w-5 h-5 rounded bg-white border border-amber-200 flex items-center justify-center text-amber-700 text-[10px]">
                                                <i className={`fas fa-chevron-${isDayCollapsed ? 'right' : 'down'}`}></i>
                                              </span>
                                              <i className="fas fa-calendar-day text-amber-600"></i>
                                              <span>{d.dayLabel}</span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                              <span className="px-2 py-0.5 rounded-full bg-white border border-amber-200 text-amber-800 font-semibold">
                                                {d.items.length} วิชา
                                              </span>
                                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                                                ลงทะเบียน {d.totalEnrolled.toLocaleString()} คน
                                              </span>
                                            </div>
                                          </div>
                                        </td>
                                      </tr>

                                      {/* Leaf rows: รายวิชาภายใต้แต่ละวัน */}
                                      {!isDayCollapsed && d.items.map(mItem => (
                                        <tr key={mItem.id} className="border-b hover:bg-gray-50">
                                          <td className="pl-16 pr-3 py-3">
                                            <div className="font-medium text-gray-800 text-sm">
                                              [{mItem.pillarName}] [{mItem.dateDisplay}] : {mItem.subjectName}
                                            </div>
                                          </td>
                                          <td className="p-3 text-center">{mItem.displayOrder}</td>
                                          <td className="p-3 text-center text-xs">
                                            {mItem.effectiveMaxSeats > 0 ? (
                                              <div className="flex flex-col items-center gap-0.5">
                                                <span className={`px-2 py-0.5 rounded font-bold ${mItem.isFull ? 'bg-rose-100 text-rose-800' : 'bg-blue-50 text-blue-800'}`}>
                                                  {mItem.enrolledCount ?? 0} / {mItem.effectiveMaxSeats}
                                                </span>
                                                {mItem.effectiveWaitlistEnabled && (
                                                  <span className="text-[10px] text-amber-700 font-semibold">สำรอง: {mItem.waitlistCount ?? 0}</span>
                                                )}
                                              </div>
                                            ) : (
                                              <span className="text-gray-400">ไม่จำกัด ({mItem.enrolledCount ?? 0})</span>
                                            )}
                                          </td>
                                          <td className="p-3 text-center">
                                            <span className={`px-2 py-0.5 rounded text-xs font-semibold ${mItem.isActiveBackend !== false ? 'bg-blue-100 text-blue-800' : 'bg-gray-200 text-gray-600'}`}>
                                              {mItem.isActiveBackend !== false ? 'Active' : 'Inactive'}
                                            </span>
                                          </td>
                                          <td className="p-3 text-center">
                                            <span className={`px-2 py-0.5 rounded text-xs font-semibold ${mItem.isActiveFrontend !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                              {mItem.isActiveFrontend !== false ? 'Active' : 'Hidden'}
                                            </span>
                                          </td>
                                          <td className="p-3 text-xs text-gray-600">
                                            {mItem.startActiveDatetime || mItem.endActiveDatetime ? (
                                              <div className="flex flex-col gap-0.5">
                                                {mItem.startActiveDatetime && <span><span className="text-gray-400">เริ่ม:</span> {new Date(mItem.startActiveDatetime).toLocaleString('th-TH')}</span>}
                                                {mItem.endActiveDatetime && <span><span className="text-gray-400">สิ้นสุด:</span> {new Date(mItem.endActiveDatetime).toLocaleString('th-TH')}</span>}
                                              </div>
                                            ) : (
                                              <span className="text-gray-400 italic">ไม่จำกัดเวลา</span>
                                            )}
                                          </td>
                                          <td className="p-3 text-center">
                                            <button onClick={() => openEdit(mItem)} className="text-warning hover:text-yellow-700 mx-1 cursor-pointer" title="แก้ไข">
                                              <i className="fas fa-edit"></i>
                                            </button>
                                            <button onClick={() => handleDelete(mItem.id)} className="text-danger hover:text-red-700 mx-1 cursor-pointer" title="ลบ">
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
                        </Fragment>
                      );
                    })}
                    {mappings.length === 0 && (
                      <tr>
                        <td colSpan="7" className="text-center p-8 text-gray-500">ไม่มีข้อมูล</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEditModal && editItem && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="text-xl font-bold mb-4 text-warning">แก้ไขวิชาต่ออายุ</h3>
            <form onSubmit={handleUpdate}>
              <div className="mb-4 p-3 bg-gray-50 rounded border text-sm text-gray-700">
                <div><strong>Pillar:</strong> {editItem.pillarName}</div>
                <div><strong>Date:</strong> {editItem.dateDisplay}</div>
                <div><strong>Subject:</strong> {editItem.subjectName}</div>
              </div>

              <div className="mb-4 grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-sm font-medium text-gray-700 mb-1">ลำดับการแสดงผล</span>
                  <input 
                    type="number" 
                    required 
                    value={editItem.displayOrder || 0} 
                    onChange={e => setEditItem({...editItem, displayOrder: Number.parseInt(e.target.value)})} 
                    className="w-full border rounded p-2 focus:ring-2 focus:ring-warning outline-none" 
                  />
                </div>
                <div>
                  <span className="block text-sm font-medium text-gray-700 mb-1">ที่นั่งสูงสุด (0 = ไม่จำกัด)</span>
                  <input 
                    type="number" 
                    min="0"
                    value={editItem.maxSeats ?? 0} 
                    onChange={e => setEditItem({...editItem, maxSeats: Number.parseInt(e.target.value, 10) || 0})} 
                    className="w-full border rounded p-2 focus:ring-2 focus:ring-blue-500 outline-none" 
                  />
                </div>
              </div>

              <div className="mb-4">
                <label className="inline-flex items-center cursor-pointer">
                  <input 
                    type="checkbox" 
                    checked={Boolean(editItem.waitlistEnabled)} 
                    onChange={e => setEditItem({...editItem, waitlistEnabled: e.target.checked})}
                    className="rounded border-gray-300 text-amber-600 h-4 w-4"
                  />
                  <span className="ml-2 text-sm text-gray-700">เปิดรับรายชื่อสำรองเมื่อที่นั่งเต็ม (Waitlist)</span>
                </label>
              </div>

              <div className="mb-4 p-3 bg-gray-50 rounded-lg border border-gray-200">
                <div className="font-semibold text-sm text-gray-700 mb-2">การควบคุมการมองเห็น (Visibility Control)</div>
                <div className="flex flex-col gap-2">
                  <label className="inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={editItem.isActiveBackend !== false} 
                      onChange={e => setEditItem({...editItem, isActiveBackend: e.target.checked})}
                      className="rounded border-gray-300 text-blue-600 shadow-sm focus:ring-blue-500 h-4 w-4"
                    />
                    <span className="ml-2 text-sm text-gray-700">เปิดใช้งานในระบบ Admin/Backend</span>
                  </label>
                  <label className="inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={editItem.isActiveFrontend !== false} 
                      onChange={e => setEditItem({...editItem, isActiveFrontend: e.target.checked})}
                      className="rounded border-gray-300 text-emerald-600 shadow-sm focus:ring-emerald-500 h-4 w-4"
                    />
                    <span className="ml-2 text-sm text-gray-700">เปิดให้ผู้สมัครมองเห็นที่หน้าสมัคร (Frontend Active)</span>
                  </label>
                </div>
              </div>

              <div className="mb-6 p-3 bg-emerald-50/50 rounded-lg border border-emerald-200">
                <div className="font-semibold text-sm text-emerald-900 mb-2">
                  <i className="fas fa-calendar-alt mr-1"></i> ช่วงเวลากำหนดเปิดให้เห็นในหน้าสมัคร (Frontend)
                </div>
                <div className="flex flex-col gap-3">
                  <div>
                    <span className="block text-xs text-gray-600 mb-1">เริ่มเปิดใช้งาน (Start Datetime)</span>
                    <input 
                      type="datetime-local" 
                      value={editItem.startActiveDatetime || ''} 
                      onChange={e => setEditItem({...editItem, startActiveDatetime: e.target.value})}
                      className="w-full border rounded p-1.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div>
                    <span className="block text-xs text-gray-600 mb-1">สิ้นสุดการเปิดใช้งาน (End Datetime)</span>
                    <input 
                      type="datetime-local" 
                      value={editItem.endActiveDatetime || ''} 
                      onChange={e => setEditItem({...editItem, endActiveDatetime: e.target.value})}
                      className="w-full border rounded p-1.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-gray-500 mt-2">* หากไม่ระบุ จะเปิดใช้งานตลอดเวลา (ตาม Flag ด้านบน)</p>
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowEditModal(false)} className="px-4 py-2 border rounded hover:bg-gray-100">ยกเลิก</button>
                <button type="submit" className="px-4 py-2 bg-yellow-600 text-white rounded hover:bg-yellow-700">บันทึก</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
