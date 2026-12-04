import { API_BASE_URL, API_ORIGIN } from '../../config/api';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';

const EXPORT_TIMEOUT_MS = 45000; // 45 seconds timeout threshold

export default function ExportDataReport() {
  const [searchTerm, setSearchTerm] = useState('');
  const [idRanges, setIdRanges] = useState('');

  const [searchResults, setSearchResults] = useState([]);
  const [selectedPersons, setSelectedPersons] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  const [courses, setCourses] = useState([]);
  const [groupedCourses, setGroupedCourses] = useState([]);
  const [yearGroups, setYearGroups] = useState([]);
  const [selectedCourses, setSelectedCourses] = useState({});

  const [exportType, setExportType] = useState('all');
  const [loading, setLoading] = useState(false);
  const [exportingFormat, setExportingFormat] = useState(null);
  const [exportStage, setExportStage] = useState('');
  const [exportElapsedSec, setExportElapsedSec] = useState(0);
  const [exportStatus, setExportStatus] = useState(null);
  const [expandedYears, setExpandedYears] = useState({});
  const [expandedCourses, setExpandedCourses] = useState({});
  const [courseTypeFilter, setCourseTypeFilter] = useState('ทั้งหมด');

  const abortControllerRef = useRef(null);
  const abortReasonRef = useRef(null); // 'timeout' | 'user' | null
  const timerIntervalRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, []);

  const extractBuddhistYear = (courseDate, dateDisplay) => {
    if (courseDate) {
      const str = String(courseDate).trim();
      const isoMatch = str.match(/^(\d{4})-/);
      if (isoMatch) {
        const y = Number.parseInt(isoMatch[1], 10);
        return String(y < 2400 ? y + 543 : y);
      }
      const parsed = new Date(courseDate);
      if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        return String(y < 2400 ? y + 543 : y);
      }
    }
    if (dateDisplay) {
      const text = String(dateDisplay);
      const beMatch = text.match(/\b(2[56]\d{2})\b/);
      if (beMatch) return beMatch[1];
      const adMatch = text.match(/\b(20\d{2})\b/);
      if (adMatch) return String(Number.parseInt(adMatch[1], 10) + 543);
    }
    return 'ไม่ระบุปี';
  };

  useEffect(() => {
    Promise.all([
      fetch(`${API_BASE_URL}/masterdata/renew-courses?all=true`).then(res => res.json()),
      fetch(`${API_BASE_URL}/masterdata/renew-other-courses?all=true`).then(res => res.json())
    ])
      .then(([coursesData, otherCoursesData]) => {
        const groups = {};
        coursesData.forEach(item => {
          if (!groups[item.courseName]) {
            groups[item.courseName] = {
              courseId: item.id,
              courseName: item.courseName,
              dates: []
            };
          }
          if (item.dateId && item.dateDisplay) {
            if (!groups[item.courseName].dates.find(d => d.dateId === item.dateId)) {
              groups[item.courseName].dates.push({
                dateId: item.dateId,
                display: item.dateDisplay,
                courseDate: item.courseDate,
                year: extractBuddhistYear(item.courseDate, item.dateDisplay)
              });
            }
          }
        });

        const tor4Name = "ขอต่อใบอนุญาตเป็นตัวแทน/นายหน้าประกันวินาศภัย 4 เป็นต้นไป";
        if (groups[tor4Name]) {
          groups[tor4Name].dates = otherCoursesData.map(o => ({
            dateId: o.id,
            display: o.displayName,
            courseDate: o.courseDate,
            year: extractBuddhistYear(o.courseDate, o.dateDisplay || o.displayName)
          }));
        }

        // Sort dates chronologically within each course
        Object.values(groups).forEach(g => {
          if (g.courseName !== tor4Name && g.dates.length > 1) {
            g.dates.sort((a, b) => {
              const da = a.courseDate ? new Date(a.courseDate).getTime() : 0;
              const db = b.courseDate ? new Date(b.courseDate).getTime() : 0;
              return da - db;
            });
          }
        });

        const courseList = Object.values(groups);
        setGroupedCourses(courseList);

        // Build 3-level hierarchy: Year -> Course -> Dates
        const byYear = {};
        courseList.forEach(course => {
          if (course.dates.length === 0) {
            const yr = 'ไม่ระบุปี';
            if (!byYear[yr]) byYear[yr] = {};
            byYear[yr][course.courseId] = {
              courseId: course.courseId,
              courseName: course.courseName,
              dates: []
            };
            return;
          }

          course.dates.forEach(d => {
            const yr = d.year || 'ไม่ระบุปี';
            if (!byYear[yr]) byYear[yr] = {};
            if (!byYear[yr][course.courseId]) {
              byYear[yr][course.courseId] = {
                courseId: course.courseId,
                courseName: course.courseName,
                dates: []
              };
            }
            byYear[yr][course.courseId].dates.push(d);
          });
        });

        const sortedYears = Object.keys(byYear).sort((a, b) => {
          const na = Number.parseInt(a, 10);
          const nb = Number.parseInt(b, 10);
          if (Number.isNaN(na) && Number.isNaN(nb)) return a.localeCompare(b);
          if (Number.isNaN(na)) return 1;
          if (Number.isNaN(nb)) return -1;
          return nb - na; // Newest year first
        });

        const structured = sortedYears.map(yr => ({
          year: yr,
          courses: Object.values(byYear[yr])
        }));

        setYearGroups(structured);

        // Expand the latest year by default for immediate visibility
        if (structured.length > 0) {
          setExpandedYears({ [structured[0].year]: true });
        }
      })
      .catch(err => console.error('Failed to fetch courses:', err));
  }, []);

  const handleYearCheck = (yearCourses, checked) => {
    setSelectedCourses(prev => {
      const next = { ...prev };
      yearCourses.forEach(course => {
        const yearDateIds = course.dates.map(d => d.dateId);
        const existing = new Set(next[course.courseId] || []);
        if (checked) {
          yearDateIds.forEach(id => existing.add(id));
          if (existing.size > 0) next[course.courseId] = Array.from(existing);
        } else {
          yearDateIds.forEach(id => existing.delete(id));
          if (existing.size === 0) {
            delete next[course.courseId];
          } else {
            next[course.courseId] = Array.from(existing);
          }
        }
      });
      return next;
    });
  };

  const handleCourseCheck = (courseId, dateIdsInYear, checked) => {
    setSelectedCourses(prev => {
      const next = { ...prev };
      const existing = new Set(next[courseId] || []);
      if (checked) {
        dateIdsInYear.forEach(id => existing.add(id));
        if (existing.size > 0) next[courseId] = Array.from(existing);
      } else {
        dateIdsInYear.forEach(id => existing.delete(id));
        if (existing.size === 0) {
          delete next[courseId];
        } else {
          next[courseId] = Array.from(existing);
        }
      }
      return next;
    });
  };

  const handleDateCheck = (courseId, dateId, checked) => {
    setSelectedCourses(prev => {
      const courseDates = prev[courseId] || [];
      if (checked) {
        if (courseDates.includes(dateId)) return prev;
        return { ...prev, [courseId]: [...courseDates, dateId] };
      } else {
        const newDates = courseDates.filter(d => d !== dateId);
        if (newDates.length === 0) {
          const newSelected = { ...prev };
          delete newSelected[courseId];
          return newSelected;
        }
        return { ...prev, [courseId]: newDates };
      }
    });
  };

  const toggleYearExpand = (year) => {
    setExpandedYears(prev => ({ ...prev, [year]: !prev[year] }));
  };

  const toggleCourseExpand = (year, courseId) => {
    const key = `${year}__${courseId}`;
    setExpandedCourses(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const formatDateToDDMMYYYY = (val) => {
    if (!val) return '';
    if (typeof val === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(val)) return val;
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
      const parts = str.substring(0, 10).split('-');
      const y = Number.parseInt(parts[0], 10);
      const yearStr = y < 2400 ? String(y + 543) : String(y);
      return `${parts[2]}/${parts[1]}/${yearStr}`;
    }
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) {
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      let year = d.getFullYear();
      if (year < 2400) year += 543;
      return `${day}/${month}/${year}`;
    }
    return val;
  };

  const formatGender = (g) => {
    if (!g) return 'UNSPECIFIC';
    const s = String(g).trim().toLowerCase();
    if (s === '1' || s === 'ชาย' || s === 'male' || s === 'm') return 'MALE';
    if (s === '2' || s === 'หญิง' || s === 'female' || s === 'f') return 'FEMALE';
    return 'UNSPECIFIC';
  };

  const getFilteredColumns = (data) => {
    if (!data || data.length === 0) return [];

    if (exportType === 'bulk_lms') {
      return data.map(r => {
        let deductVal = '';
        if (r.deductionPrivilege) {
          if (Array.isArray(r.deductionPrivilege)) {
            if (r.deductionPrivilege.includes('MasterDegree')) deductVal = 'ปริญญาโท';
          } else if (typeof r.deductionPrivilege === 'string' && r.deductionPrivilege.includes('MasterDegree')) {
            deductVal = 'ปริญญาโท';
          }
        }

        return {
          'username*': r.nationalId || '',
          'email*': r.email || '',
          'salute*': r.title || '',
          'firstname*': r.firstName || '',
          'middlename': r.middleNameTh || '',
          'lastname*': r.lastName || '',
          'citizenId': r.nationalId || '',
          'phone_no': r.phone || '',
          'oic_license_nonlife': r.licenseNo || '',
          'oic_startdate_nonlife_(DD/MM/YYYY)': formatDateToDDMMYYYY(r.licenseIssueDate),
          'oic_enddate_nonlife_(DD/MM/YYYY)': formatDateToDDMMYYYY(r.licenseExpiryDate),
          'gender_(FEMALE/MALE/UNSPECIFIC)': formatGender(r.gender),
          'date_of_birth_(DD/MM/YYYY)': formatDateToDDMMYYYY(r.birthDate),
          'partner_name': '',
          'onboard_date': '',
          'sales_id': r.affiliation_ViriyahAgentCode || '',
          'region_description': r.region || '',
          'branch_name': r.branch || '',
          'branch_code': '',
          'qualification1': '',
          'qualification2': '',
          'educational_qualification': '',
          'remark1': '',
          'remark2': '',
          'employment_group': '',
          'next_renewal_time': '',
          'oic_deduct': deductVal,
          'upline': ''
        };
      });
    }

    if (exportType === 'main') {
      return data.map(r => ({
        Id: r.id,
        Title: r.title,
        FirstName: r.firstName,
        LastName: r.lastName,
        Email: r.email,
        NationalId: r.nationalId,
        Phone: r.phone,
        LicenseNo: r.licenseNo,
        LicenseIssueDate: r.licenseIssueDate,
        LicenseExpiryDate: r.licenseExpiryDate,
        CourseType: r.courseType,
        MergedSubjects: r.mergedSubjects
      }));
    }

    return data;
  };

  const sanitizeFileSegment = (value) => {
    const cleaned = String(value || 'Unknown')
      .replace(/[\\/:*?"<>|\r\n]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned.slice(0, 80) || 'Unknown';
  };

  const buildCsvString = (rows) => {
    if (!rows || rows.length === 0) return '';
    const headers = Object.keys(rows[0]);
    const escapeCell = (val) => {
      if (val === null || val === undefined) return '';
      const str = String(val);
      if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };
    const lines = new Array(rows.length + 1);
    lines[0] = headers.map(escapeCell).join(',');
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const cells = new Array(headers.length);
      for (let j = 0; j < headers.length; j++) {
        cells[j] = escapeCell(row[headers[j]]);
      }
      lines[i + 1] = cells.join(',');
    }
    return lines.join('\r\n');
  };

  const sanitizeSheetRows = (rows) => {
    // Prevent Excel/BIFF8 32,767-char cell overflow
    return rows.map(row => {
      const out = {};
      for (const [k, v] of Object.entries(row)) {
        if (typeof v === 'string' && v.length > 32700) {
          out[k] = v.slice(0, 32700);
        } else {
          out[k] = v ?? '';
        }
      }
      return out;
    });
  };

  const handleSearchPerson = async () => {
    if (!searchTerm && !idRanges) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const params = { page: 1, pageSize: 50 };
      if (searchTerm) params.search = searchTerm;
      if (idRanges) params.idRanges = idRanges;

      const qs = new URLSearchParams(params);
      const response = await fetch(`${API_BASE_URL}/admin/trainees?${qs.toString()}`, {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (response.ok) {
        const res = await response.json();
        const data = res.data || res;
        setSearchResults(Array.isArray(data) ? data : []);
      }
    } catch (error) {
      console.error('Failed to fetch trainees', error);
    } finally {
      setIsSearching(false);
    }
  };

  const handleCancelExport = () => {
    if (abortControllerRef.current) {
      abortReasonRef.current = 'user';
      abortControllerRef.current.abort();
    }
  };

  const handleExport = async (format) => {
    setLoading(true);
    setExportingFormat(format);
    setExportStage(`ขั้นตอน 1/2: กำลังดึงข้อมูลจากเซิร์ฟเวอร์สำหรับไฟล์ ${format.toUpperCase()}...`);
    setExportElapsedSec(0);
    setExportStatus(null);

    const t0 = performance.now();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    abortReasonRef.current = null;

    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    timerIntervalRef.current = setInterval(() => {
      setExportElapsedSec(((performance.now() - t0) / 1000));
    }, 100);

    const timeoutId = setTimeout(() => {
      abortReasonRef.current = 'timeout';
      controller.abort();
    }, EXPORT_TIMEOUT_MS);

    try {
      const payload = {
        searchTerm: searchTerm || null,
        idRanges: idRanges || null,
        selectedNationalIds: selectedPersons.map(p => p.nationalId),
        selectedCourses: Object.entries(selectedCourses).map(([cid, dids]) => ({
          courseId: Number.parseInt(cid, 10),
          dateIds: dids
        })),
        allColumns: exportType === 'all',
        mainInfoOnly: exportType === 'main',
        customColumns: exportType === 'custom',
        bulkLms: exportType === 'bulk_lms'
      };

      const authToken = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/reports/export`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (res.status === 408 || res.status === 504) {
        const timeoutErr = new Error('หมดเวลาการเชื่อมต่อกับเซิร์ฟเวอร์ (Gateway Timeout)');
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`เซิร์ฟเวอร์ตอบกลับ HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`);
      }

      setExportStage('ขั้นตอน 1/2: กำลังรับข้อมูลจากเซิร์ฟเวอร์...');
      const rawData = await res.json();
      clearTimeout(timeoutId);

      if (!Array.isArray(rawData) || rawData.length === 0) {
        setExportStatus({ type: 'warning', message: 'ไม่พบข้อมูลตามเงื่อนไขที่ระบุ' });
        return;
      }

      const dataByCourse = {};
      rawData.forEach(row => {
        const cType = row.courseType || 'Unknown';
        if (!dataByCourse[cType]) dataByCourse[cType] = [];
        dataByCourse[cType].push(row);
      });

      const keys = Object.keys(dataByCourse);
      setExportStage(
        keys.length > 1
          ? `ขั้นตอน 2/2: ได้รับข้อมูล ${rawData.length.toLocaleString()} รายการ — กำลังสร้างไฟล์ ${format.toUpperCase()} (${keys.length} หลักสูตร) และบีบอัด .zip...`
          : `ขั้นตอน 2/2: ได้รับข้อมูล ${rawData.length.toLocaleString()} รายการ — กำลังสร้างไฟล์ ${format.toUpperCase()}...`
      );

      // Yield so browser renders updated stage text & spinner before spreadsheet encoding
      await new Promise((resolve) => setTimeout(resolve, 30));

      const extension = format === 'csv' ? '.csv' : (format === 'xls' ? '.xls' : '.xlsx');

      const pad = (n) => n.toString().padStart(2, '0');
      const d = new Date();
      const dateStr = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      const filePrefix = exportType === 'bulk_lms' ? 'Export_Course_LMS_' : 'Export_Course_';

      if (keys.length === 1) {
        const cType = keys[0];
        const safeCourse = sanitizeFileSegment(cType);
        const rows = getFilteredColumns(dataByCourse[cType]);
        const fileName = `${filePrefix}${safeCourse}_${dateStr}${extension}`;

        if (format === 'csv') {
          const csv = buildCsvString(rows);
          const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csv], { type: 'text/csv;charset=utf-8;' });
          saveAs(blob, fileName);
        } else {
          const ws = XLSX.utils.json_to_sheet(sanitizeSheetRows(rows));
          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, ws, 'Data');
          const isXls = format === 'xls';
          const excelBuffer = XLSX.write(wb, {
            bookType: isXls ? 'biff8' : 'xlsx',
            type: 'array',
            compression: !isXls
          });
          const mimeType = isXls
            ? 'application/vnd.ms-excel'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
          const blob = new Blob([excelBuffer], { type: mimeType });
          saveAs(blob, fileName);
        }
      } else {
        const zip = new JSZip();
        keys.forEach(cType => {
          const safeCourse = sanitizeFileSegment(cType);
          const rows = getFilteredColumns(dataByCourse[cType]);

          if (format === 'csv') {
            const csv = buildCsvString(rows);
            zip.file(`${filePrefix}${safeCourse}_${dateStr}${extension}`, '\uFEFF' + csv);
          } else {
            const ws = XLSX.utils.json_to_sheet(sanitizeSheetRows(rows));
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Data');
            const isXls = format === 'xls';
            const excelBuffer = XLSX.write(wb, {
              bookType: isXls ? 'biff8' : 'xlsx',
              type: 'array',
              compression: !isXls
            });
            zip.file(`${filePrefix}${safeCourse}_${dateStr}${extension}`, excelBuffer);
          }
        });

        const zipContent = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
        saveAs(zipContent, `ExportData_${dateStr}.zip`);
      }

      const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
      setExportStatus({
        type: 'success',
        message: `ส่งออกไฟล์ ${format.toUpperCase()} เรียบร้อยแล้ว (${rawData.length.toLocaleString()} รายการ${keys.length > 1 ? ` แยก ${keys.length} ไฟล์ใน .zip` : ''} • ใช้เวลา ${elapsedSec} วินาที)`
      });
    } catch (err) {
      clearTimeout(timeoutId);
      console.error('Export failed:', err);
      const isAbort = err?.name === 'AbortError';
      if (isAbort && abortReasonRef.current === 'user') {
        setExportStatus({
          type: 'warning',
          message: 'ยกเลิกการส่งออกข้อมูลแล้ว'
        });
      } else if ((isAbort && abortReasonRef.current === 'timeout') || err?.isTimeout) {
        const timeoutSecs = Math.round(EXPORT_TIMEOUT_MS / 1000);
        setExportStatus({
          type: 'timeout',
          message: `หมดเวลาการเชื่อมต่อ (Timeout เกิน ${timeoutSecs} วินาที) — เซิร์ฟเวอร์ใช้เวลาประมวลผลนานเกินกำหนด กรุณาลองเลือกกรองรอบหลักสูตรให้น้อยลง หรือลองกดส่งออกใหม่อีกครั้ง`
        });
      } else {
        setExportStatus({
          type: 'error',
          message: `เกิดข้อผิดพลาดในการ Export Data: ${err?.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง'}`
        });
      }
    } finally {
      clearTimeout(timeoutId);
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      abortControllerRef.current = null;
      abortReasonRef.current = null;
      setLoading(false);
      setExportingFormat(null);
      setExportStage('');
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-6 bg-white rounded shadow border border-gray-200">
      <div className="flex justify-between items-center mb-6">
        <Link to="/admin/reports" className="px-4 py-2 border rounded text-gray-600 hover:bg-gray-100 text-sm">
          <i className="fas fa-arrow-left mr-2"></i> กลับหน้ารายงาน
        </Link>
      </div>

      <div className="text-center mb-8">
        <h2 className="text-2xl font-bold text-primary mb-2">ระบบส่งออกข้อมูล (Export Data)</h2>
        <p className="text-sm text-gray-500">
          กรุณาเลือกรูปแบบที่ต้องการเพื่อดาวน์โหลดข้อมูลการลงทะเบียนล่าสุด ระบบจะทำการรวบรวมข้อมูลจากฐานข้อมูลให้โดยอัตโนมัติ
        </p>
      </div>

      <div className="bg-blue-50/50 p-6 rounded-lg border border-blue-100 mb-8">
        <h3 className="text-lg font-semibold text-blue-800 mb-4">
          <i className="fas fa-search mr-2"></i> ค้นหาและระบุตัวบุคคล
        </h3>
        <p className="text-xs text-gray-500 mb-4">
          หากเลือกระบุบุคคลในส่วนนี้ ระบบจะทำการส่งออกเฉพาะบุคคลที่อยู่ในรายชื่อ (ข้ามการกรองตามหลักสูตร)<br />
          <span className="font-semibold">สามารถค้นหาได้จาก:</span> ชื่อ (เช่น สมชาย), นามสกุล (เช่น ใจดี), บัตรประชาชน (เช่น 1111111111111), เลขใบอนุญาต (เช่น 6304000000), เพศ (เช่น ชาย), ภาค (เช่น ภาค 1 (ภาคเหนือ)), สาขา (เช่น ชลบุรี), ช่วงอายุ (เช่น 20-30)
        </p>

        <div className="flex gap-2 mb-4">
          <input
            type="text"
            placeholder="ค้นหา ชื่อ, นามสกุล, บัตรฯ, ใบอนุญาต, เพศ, ภาค, สาขา, ช่วงอายุ (เช่น 20-30)..."
            className="flex-1 border border-gray-300 rounded px-4 py-2 focus:ring-2 focus:ring-primary focus:outline-none"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearchPerson()}
          />
          <button
            type="button"
            onClick={handleSearchPerson}
            disabled={isSearching}
            className="px-4 py-2 border border-primary text-primary rounded hover:bg-primary hover:text-white transition-colors"
          >
            {isSearching ? 'กำลังค้นหา...' : 'ค้นหา'}
          </button>
        </div>

        {/* Search Results */}
        {searchResults.length > 0 && (
          <div className="mb-4 max-h-40 overflow-y-auto border border-gray-200 bg-white rounded p-2">
            {searchResults.map((person, idx) => {
              const nid = person.nationId || person.idCard || '';
              const fullName = person.name || `${person.firstNameTh || ''} ${person.lastNameTh || ''}`.trim() || '-';
              return (
                <div key={nid || person.registrationId || idx} className="flex justify-between items-center py-2 border-b last:border-b-0 text-sm">
                  <div>
                    <span className="font-medium">{fullName}</span>
                    <span className="text-gray-500 ml-2">บัตรประชาชน: {nid}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (nid && !selectedPersons.find(p => p.nationalId === nid)) {
                        setSelectedPersons([...selectedPersons, { nationalId: nid, fullName }]);
                      }
                    }}
                    className="px-3 py-1 bg-blue-600 text-white rounded text-xs hover:bg-blue-700 cursor-pointer"
                  >
                    + เพิ่ม
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Selected Persons */}
        {selectedPersons.length > 0 && (
          <div className="mb-4">
            <h4 className="text-sm font-semibold mb-2">รายชื่อที่ถูกเลือก:</h4>
            <div className="max-h-40 overflow-y-auto border border-blue-200 rounded p-2 bg-blue-100/50">
              {selectedPersons.map(person => (
                <div key={person.nationalId} className="flex justify-between items-center py-2 border-b border-blue-200 last:border-b-0 text-sm">
                  <div>
                    <span className="font-medium">{person.fullName || `${person.firstNameTh || ''} ${person.lastNameTh || ''}`.trim()}</span>
                    <span className="text-gray-500 ml-2">บัตรประชาชน: {person.nationalId}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPersons(selectedPersons.filter(p => p.nationalId !== person.nationalId))}
                    className="px-3 py-1 bg-red-500 text-white rounded text-xs hover:bg-red-600 cursor-pointer"
                  >
                    - ลบ
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mb-4">
          <span className="block text-sm text-gray-700 mb-1">ช่วง ID (เช่น 50-100, 150-200)</span>
          <input
            type="text"
            placeholder="{50-100},{150-200}"
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:ring-2 focus:ring-primary focus:outline-none"
            value={idRanges}
            onChange={(e) => setIdRanges(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearchPerson()}
          />
        </div>
      </div>

      <div className="bg-gray-50 p-6 rounded-lg border border-gray-200 mb-8">
        <span className="block text-sm font-semibold text-gray-700 mb-3">เลือกระดับและวันที่ (ส่งออกแยกไฟล์หากเลือกหลายรายการ)</span>

        <div className="flex gap-4 mb-4">
          <label className="flex items-center cursor-pointer">
            <input type="radio" value="ทั้งหมด" checked={courseTypeFilter === 'ทั้งหมด'} onChange={(e) => setCourseTypeFilter(e.target.value)} className="w-4 h-4 mr-2 accent-primary" />
            <span className="text-sm text-gray-700">ทั้งหมด</span>
          </label>
          <label className="flex items-center cursor-pointer">
            <input type="radio" value="ตัวแทน" checked={courseTypeFilter === 'ตัวแทน'} onChange={(e) => setCourseTypeFilter(e.target.value)} className="w-4 h-4 mr-2 accent-primary" />
            <span className="text-sm text-gray-700">ตัวแทน</span>
          </label>
          <label className="flex items-center cursor-pointer">
            <input type="radio" value="นายหน้า" checked={courseTypeFilter === 'นายหน้า'} onChange={(e) => setCourseTypeFilter(e.target.value)} className="w-4 h-4 mr-2 accent-primary" />
            <span className="text-sm text-gray-700">นายหน้า</span>
          </label>
        </div>

        <div className="bg-white border border-gray-300 rounded mb-6 overflow-hidden">
          {yearGroups.map((yg) => {
            const visibleCourses = yg.courses.filter(c => {
              if (courseTypeFilter === 'ทั้งหมด') return true;
              return c.courseName.includes(courseTypeFilter);
            });

            if (visibleCourses.length === 0) return null;

            const totalYearDates = visibleCourses.reduce((sum, c) => sum + c.dates.length, 0);
            const selectedYearDates = visibleCourses.reduce(
              (sum, c) => sum + c.dates.filter(d => (selectedCourses[c.courseId] || []).includes(d.dateId)).length,
              0
            );
            const allYearSelected = totalYearDates > 0 && selectedYearDates === totalYearDates;
            const someYearSelected = selectedYearDates > 0 && selectedYearDates < totalYearDates;
            const isYearExpanded = !!expandedYears[yg.year];
            const yearLabel = yg.year === 'ไม่ระบุปี' ? 'ไม่ระบุปี' : `ปี พ.ศ. ${yg.year}`;

            return (
              <div key={yg.year} className="border-b last:border-b-0 border-gray-200">
                {/* Level 1: Year */}
                <div className="flex items-center justify-between p-3 bg-blue-50/70 hover:bg-blue-50 transition-colors">
                  <div className="flex items-center">
                    <button
                      type="button"
                      className="w-6 h-6 flex items-center justify-center text-blue-600 hover:text-blue-800 mr-2 focus:outline-none"
                      onClick={() => toggleYearExpand(yg.year)}
                      aria-label={`สลับการแสดง ${yearLabel}`}
                    >
                      <i className={`fas fa-${isYearExpanded ? 'minus' : 'plus'}`}></i>
                    </button>
                    <input
                      type="checkbox"
                      className="w-4 h-4 mr-3 accent-primary cursor-pointer"
                      checked={allYearSelected}
                      ref={el => {
                        if (el) el.indeterminate = someYearSelected;
                      }}
                      onChange={(e) => handleYearCheck(visibleCourses, e.target.checked)}
                    />
                    <button
                      type="button"
                      onClick={() => toggleYearExpand(yg.year)}
                      className="text-sm font-bold text-blue-900 flex items-center gap-2 text-left"
                    >
                      <i className="fas fa-calendar-alt text-blue-600"></i>
                      <span>{yearLabel}</span>
                      <span className="font-normal text-xs text-blue-700">
                        ({visibleCourses.length} หลักสูตร • {totalYearDates} รอบ)
                      </span>
                    </button>
                  </div>
                  {selectedYearDates > 0 && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-600 text-white">
                      เลือกแล้ว {selectedYearDates} รอบ
                    </span>
                  )}
                </div>

                {/* Level 2: Courses inside Year */}
                {isYearExpanded && (
                  <div className="divide-y divide-gray-200 border-t border-blue-100">
                    {visibleCourses.map((c) => {
                      const courseKey = `${yg.year}__${c.courseId}`;
                      const courseDateIds = c.dates.map(d => d.dateId);
                      const selectedInCourse = courseDateIds.filter(id => (selectedCourses[c.courseId] || []).includes(id)).length;
                      const allCourseSelected = c.dates.length > 0 && selectedInCourse === c.dates.length;
                      const someCourseSelected = selectedInCourse > 0 && selectedInCourse < c.dates.length;
                      const isCourseExpanded = !!expandedCourses[courseKey];

                      return (
                        <div key={courseKey}>
                          <div className="flex items-center pl-8 pr-3 py-2.5 hover:bg-gray-50">
                            <button
                              type="button"
                              className="w-6 h-6 flex items-center justify-center text-gray-400 hover:text-gray-600 mr-2 focus:outline-none"
                              onClick={() => toggleCourseExpand(yg.year, c.courseId)}
                            >
                              <i className={`fas fa-${isCourseExpanded ? 'minus' : 'plus'}`}></i>
                            </button>
                            <input
                              type="checkbox"
                              className="w-4 h-4 mr-3 accent-primary cursor-pointer"
                              checked={allCourseSelected}
                              ref={el => {
                                if (el) el.indeterminate = someCourseSelected;
                              }}
                              onChange={(e) => handleCourseCheck(c.courseId, courseDateIds, e.target.checked)}
                            />
                            <span className="text-sm font-medium text-gray-800">
                              {c.courseName} <span className="text-gray-500 font-normal">({c.dates.length} รอบ)</span>
                            </span>
                          </div>

                          {/* Level 3: Dates / Rounds inside Course */}
                          {isCourseExpanded && (
                            <div className="pl-16 pr-4 pb-2 bg-gray-50/50 border-t border-gray-100">
                              {c.dates.map(d => (
                                <div key={`${courseKey}__${d.dateId}`} className="flex items-center py-2 border-b last:border-0 border-gray-100">
                                  <input
                                    type="checkbox"
                                    className="w-4 h-4 mr-3 accent-primary cursor-pointer"
                                    checked={(selectedCourses[c.courseId] || []).includes(d.dateId)}
                                    onChange={(e) => handleDateCheck(c.courseId, d.dateId, e.target.checked)}
                                  />
                                  <span className="text-sm text-gray-600">{d.display}</span>
                                </div>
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
        </div>

        <div className="space-y-2 mb-6">
          <label className="flex items-center">
            <input
              type="radio"
              name="exportType"
              value="all"
              checked={exportType === 'all'}
              onChange={() => setExportType('all')}
              className="w-4 h-4 mr-3 accent-primary"
            />
            <span className="text-sm text-gray-700">แสดงทั้งหมด (ทุกคอลัมน์)</span>
          </label>
          <label className="flex items-center">
            <input
              type="radio"
              name="exportType"
              value="main"
              checked={exportType === 'main'}
              onChange={() => setExportType('main')}
              className="w-4 h-4 mr-3 accent-primary"
            />
            <span className="text-sm text-gray-700">แสดงเฉพาะข้อมูลหลัก (คำนำหน้า, ชื่อ, นามสกุล, อีเมล, บัตรประชาชน, เบอร์โทร, เลขใบอนุญาต)</span>
          </label>
          <label className="flex items-center">
            <input
              type="radio"
              name="exportType"
              value="bulk_lms"
              checked={exportType === 'bulk_lms'}
              onChange={() => setExportType('bulk_lms')}
              className="w-4 h-4 mr-3 accent-primary"
            />
            <span className="text-sm text-gray-700">
              Template LMS (Add Users)
            </span>
          </label>
        </div>

        {/* Live Working Status Banner */}
        {loading && (
          <div className="mb-4 px-4 py-3.5 rounded-xl bg-blue-50 border border-blue-300 text-blue-900 shadow-sm space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-sm font-semibold">
                <span className="relative flex h-3 w-3 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-600"></span>
                </span>
                <i className="fas fa-circle-notch fa-spin text-blue-600 text-base"></i>
                <span>{exportStage || `กำลังเตรียมส่งออกไฟล์ ${exportingFormat?.toUpperCase() || ''}...`}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-white border border-blue-200 text-blue-700">
                  <i className="far fa-clock mr-1"></i>
                  {exportElapsedSec.toFixed(1)} วินาที
                </span>
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="px-2.5 py-1 rounded-lg bg-white border border-red-300 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                >
                  <i className="fas fa-stop-circle mr-1"></i> ยกเลิก
                </button>
              </div>
            </div>
            <div className="w-full h-1.5 bg-blue-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 rounded-full transition-all duration-200"
                style={{ width: `${Math.min(95, Math.max(12, (exportElapsedSec / (EXPORT_TIMEOUT_MS / 1000)) * 100))}%` }}
              />
            </div>
            <div className="text-[11px] text-blue-700 flex items-center justify-between">
              <span>ระบบกำลังทำงานอยู่ กรุณาอย่าปิดหน้าต่างนี้จนกว่าการดาวน์โหลดจะเสร็จสิ้น</span>
              <span>Timeout สูงสุด {Math.round(EXPORT_TIMEOUT_MS / 1000)} วินาที</span>
            </div>
          </div>
        )}

        {exportStatus && (
          <div className={`mb-4 px-4 py-3 rounded-lg text-sm font-medium border flex items-start justify-between gap-2 ${
            exportStatus.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : exportStatus.type === 'warning'
              ? 'bg-amber-50 border-amber-300 text-amber-800'
              : exportStatus.type === 'timeout'
              ? 'bg-orange-50 border-orange-400 text-orange-900'
              : 'bg-red-50 border-red-300 text-red-800'
          }`}>
            <div className="flex items-start gap-2.5">
              <i className={`fas mt-0.5 text-base ${
                exportStatus.type === 'success'
                  ? 'fa-check-circle text-emerald-600'
                  : exportStatus.type === 'warning'
                  ? 'fa-exclamation-triangle text-amber-600'
                  : exportStatus.type === 'timeout'
                  ? 'fa-clock text-orange-600'
                  : 'fa-times-circle text-red-600'
              }`}></i>
              <span>{exportStatus.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setExportStatus(null)}
              className="text-current opacity-60 hover:opacity-100 ml-2 shrink-0 cursor-pointer"
              title="ปิดข้อความแจ้งเตือน"
            >
              <i className="fas fa-times"></i>
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-4">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleExport('csv')}
            className={`flex items-center px-6 py-2 rounded text-white font-medium transition-colors ${loading ? 'bg-gray-400 cursor-not-allowed' : 'bg-yellow-500 hover:bg-yellow-600 cursor-pointer'}`}
          >
            <i className={`fas ${exportingFormat === 'csv' ? 'fa-spinner fa-spin' : 'fa-file-csv'} mr-2`}></i>
            {exportingFormat === 'csv' ? `กำลังส่งออก CSV (${exportElapsedSec.toFixed(1)}s)...` : 'Export to CSV'}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => handleExport('xls')}
            className={`flex items-center px-6 py-2 rounded text-white font-medium transition-colors ${loading ? 'bg-gray-400 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'}`}
          >
            <i className={`fas ${exportingFormat === 'xls' ? 'fa-spinner fa-spin' : 'fa-file-excel'} mr-2`}></i>
            {exportingFormat === 'xls' ? `กำลังส่งออก .xls (${exportElapsedSec.toFixed(1)}s)...` : 'Export to Excel (.xls)'}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => handleExport('xlsx')}
            className={`flex items-center px-6 py-2 rounded text-white font-medium transition-colors ${loading ? 'bg-gray-400 cursor-not-allowed' : 'bg-green-600 hover:bg-green-700 cursor-pointer'}`}
          >
            <i className={`fas ${exportingFormat === 'xlsx' ? 'fa-spinner fa-spin' : 'fa-file-excel'} mr-2`}></i>
            {exportingFormat === 'xlsx' ? `กำลังส่งออก .xlsx (${exportElapsedSec.toFixed(1)}s)...` : 'Export to Excel (.xlsx)'}
          </button>
        </div>
      </div>
    </div>
  );
}
