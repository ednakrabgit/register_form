import { API_BASE_URL, API_ORIGIN } from '../../config/api';
import { useState, useEffect, useRef, Fragment } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import TraineeEditModal from './TraineeEditModal';
import ImagePreviewModal from '../../components/ImagePreviewModal';
import { ALLOWED_IMAGE_ACCEPT, formatFileSize, prepareImageForUpload } from '../../utils/imageUploadHelper';
import { useAuth } from '../../context/AuthContext';

const EXPORT_TIMEOUT_MS = 45000;

export default function TraineesList() {
  const { canEditMenu, user } = useAuth();
  const canEditTrainees = canEditMenu('trainees');
  const [searchParams] = useSearchParams();
  const [trainees, setTrainees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [sortBy, setSortBy] = useState('date');
  const [sortDir, setSortDir] = useState('desc');
  const [statusFilter, setStatusFilter] = useState('all');
  const [summary, setSummary] = useState({
    totalPersons: 0,
    confirmedCount: 0,
    pendingCount: 0,
    totalRegistrations: 0,
    totalCourses: 0
  });

  const [selectedTrainee, setSelectedTrainee] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportElapsedSec, setExportElapsedSec] = useState(0);
  const [exportStatusBanner, setExportStatusBanner] = useState(null);
  const exportAbortRef = useRef(null);
  const exportAbortReasonRef = useRef(null);
  const exportTimerRef = useRef(null);
  const [expandedRows, setExpandedRows] = useState({});
  const [editingTraineeId, setEditingTraineeId] = useState(null);
  const [viewingTraineeId, setViewingTraineeId] = useState(null);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current) clearInterval(exportTimerRef.current);
      if (exportAbortRef.current) exportAbortRef.current.abort();
    };
  }, []);
  
  const [masterMap, setMasterMap] = useState({});

  useEffect(() => {
    const fetchMasterData = async () => {
      try {
        const [
          provinces, districts, subdistricts, 
          branches, renewcourses, companies, territories, expertises, renewother,
          basicCourses, genders, bloods, religions
        ] = await Promise.all([
          fetch(`${API_BASE_URL}/masterdata/provinces`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/districts`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/subdistricts`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/agent-branches?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/renewcourse?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/company?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/territory?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/expertise?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/renew-other-courses?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/renew-courses?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/gender?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/blood?all=true`).then(r => r.json()),
          fetch(`${API_BASE_URL}/masterdata/religion?all=true`).then(r => r.json())
        ]);
        
        const map = {
          ProvinceId: provinces.reduce((a,c) => ({...a, [c.provinceId]: c.provinceThai, [String(c.provinceId)]: c.provinceThai}), {}),
          DistrictId: districts.reduce((a,c) => ({...a, [c.districtId]: c.districtThai, [String(c.districtId)]: c.districtThai}), {}),
          SubDistrictId: subdistricts.reduce((a,c) => ({...a, [c.subDistrictId]: c.subDistrictThai, [String(c.subDistrictId)]: c.subDistrictThai}), {}),
          BrokerBranch: branches.reduce((a,c) => ({...a, [c.branchId]: c.branchName, [String(c.branchId)]: c.branchName}), {}),
          AgentBranch: branches.reduce((a,c) => ({...a, [c.branchId]: c.branchName, [String(c.branchId)]: c.branchName}), {}),
          PreviousCourses: renewcourses.reduce((a,c) => ({...a, [c.id]: c.name || c.courseName, [String(c.id)]: c.name || c.courseName}), {}),
          OtherInsuranceCompanies: companies.reduce((a,c) => ({...a, [c.id]: c.name, [String(c.id)]: c.name}), {}),
          SalesArea: territories.reduce((a,c) => ({...a, [c.id]: c.name, [String(c.id)]: c.name}), {}),
          InsuranceSpecialty: expertises.reduce((a,c) => ({...a, [c.id]: c.name, [String(c.id)]: c.name}), {}),
          ExtraTrainingInterest: {
            ...renewcourses.reduce((a,c) => ({...a, [c.id]: c.name, [String(c.id)]: c.name}), {}),
            ...renewother.reduce((a,c) => ({...a, [c.id]: c.displayName || c.name || c.courseName, [String(c.id)]: c.displayName || c.name || c.courseName}), {})
          },
          courseType: basicCourses.reduce((a,c) => ({...a, [c.id]: c.courseName || c.name, [String(c.id)]: c.courseName || c.name}), {}),
          gender: genders.reduce((a,c) => ({...a, [c.id]: c.name, [String(c.id)]: c.name}), {}),
          blood: bloods.reduce((a,c) => ({...a, [c.id]: c.name, [String(c.id)]: c.name}), {}),
          religion: religions.reduce((a,c) => ({...a, [c.id]: c.name, [String(c.id)]: c.name}), {})
        };
        
        map.provinceId = map.ProvinceId;
        map.districtId = map.DistrictId;
        map.subDistrictId = map.SubDistrictId;
        map.brokerBranch = map.BrokerBranch;
        map.agentBranch = map.AgentBranch;
        map.previousCourses = map.PreviousCourses;
        map.otherInsuranceCompanies = map.OtherInsuranceCompanies;
        map.salesArea = map.SalesArea;
        map.insuranceSpecialty = map.InsuranceSpecialty;
        map.extraTrainingInterest = map.ExtraTrainingInterest;
        map.additionalCourseRequirement = map.ExtraTrainingInterest;
        map.AdditionalCourseRequirement = map.ExtraTrainingInterest;
        map.SelectedSubjects = map.ExtraTrainingInterest;
        map.selectedSubjects = map.ExtraTrainingInterest;
        map.CourseType = map.courseType;
        map.CourseId = map.courseType;
        map.courseId = map.courseType;
        map.agentType = { agent: 'ตัวแทน', broker: 'นายหน้า' };
        map.AgentType = map.agentType;
        map.brokerType = { individual: 'นายหน้าบุคคลธรรมดา', corporate: 'นายหน้านิติบุคคล' };
        map.BrokerType = map.brokerType;

        setMasterMap(map);
      } catch (e) { console.error('Failed to load master data for mapping', e); }
    };
    void fetchMasterData();
  }, []);

  const toggleRow = (id) => {
    setExpandedRows(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const fetchTrainees = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const paramsObj = {
        search: searchTerm,
        page,
        pageSize: String(pageSize) === 'All' ? 0 : pageSize,
        sortBy,
        sortDir
      };
      if (statusFilter !== 'all') {
        paramsObj.status = statusFilter;
      }
      const qs = new URLSearchParams(paramsObj);
      const response = await fetch(`${API_BASE_URL}/admin/trainees?${qs.toString()}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const res = await response.json();
        if (res.data) {
          setTrainees(res.data);
          setTotal(res.total);
          setSummary({
            totalPersons: res.summary?.totalPersons ?? res.total ?? 0,
            confirmedCount: res.summary?.confirmedCount ?? 0,
            pendingCount: res.summary?.pendingCount ?? 0,
            totalRegistrations: res.summary?.totalRegistrations ?? 0,
            totalCourses: res.summary?.totalCourses ?? 0
          });
        } else {
          setTrainees(res);
          setTotal(res.length);
          setSummary({
            totalPersons: res.length,
            confirmedCount: 0,
            pendingCount: 0,
            totalRegistrations: 0,
            totalCourses: 0
          });
        }
      }
    } catch (error) {
      console.error('Failed to fetch trainees', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchTrainees();
  }, [page, pageSize, sortBy, sortDir, statusFilter]);

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    void fetchTrainees();
  };

  const handleViewTrainee = async (trainee) => {
    setSelectedTrainee(trainee);
    setDocuments([]);
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/admin/trainees/${trainee.idCard}/documents?_t=${Date.now()}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        setDocuments(await res.json());
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleUploadDocument = async (e, docType) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;

    setIsUploading(true);
    try {
      const prepared = await prepareImageForUpload(rawFile);

      const formData = new FormData();
      formData.append('nationalId', selectedTrainee.idCard);
      formData.append('phone', '0000000000');
      formData.append(docType, prepared.file);

      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/upload`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      
      if (res.ok) {
        const upData = await res.json().catch(() => ({}));
        const upFile = upData?.files?.[0];
        const notes = [];
        if (prepared.wasCompressed) {
          notes.push(`ย่อขนาดจาก ${formatFileSize(prepared.originalSize)} เหลือ ${formatFileSize(upFile?.sizeBytes ?? prepared.finalSize)}`);
        } else {
          notes.push(formatFileSize(upFile?.sizeBytes ?? prepared.finalSize));
        }
        if (upFile?.wasAutoFlipped) {
          notes.push('กลับภาพซ้าย-ขวาอัตโนมัติ (แก้ Mirror)');
        }
        if (upFile?.wasAutoRotated) {
          notes.push(upFile.autoRotatedDegrees ? `หมุนปรับภาพกลับด้านอัตโนมัติ ${upFile.autoRotatedDegrees}°` : 'หมุนปรับทิศทางภาพอัตโนมัติ');
        }
        alert(`อัปโหลดไฟล์สำเร็จ (${notes.join(' • ')})`);
        void handleViewTrainee(selectedTrainee);
        void fetchTrainees();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.message || 'อัปโหลดไฟล์ไม่สำเร็จ');
      }
    } catch (err) {
      alert(err?.message || 'เกิดข้อผิดพลาดในการอัปโหลด');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const docTypes = [
    { key: 'Profile', altKeys: ['profile', 'Profile'], label: 'ภาพถ่ายหน้าตรง (Profile)' },
    { key: 'IDCardFace', altKeys: ['idCardWithFace', 'IDCardFace', 'idcardface', 'idcardwithface'], label: 'ภาพถ่ายคู่บัตร ปชช. (IDCardFace)' },
    { key: 'IDCard', altKeys: ['idCard', 'IDCard', 'idcard'], label: 'ภาพถ่ายบัตร ปชช. (IDCard)' }
  ];

  const formatDateThai = (val) => {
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

  const handleCancelExportExcel = () => {
    if (exportAbortRef.current) {
      exportAbortReasonRef.current = 'user';
      exportAbortRef.current.abort();
    }
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    setExportElapsedSec(0);
    setExportStatusBanner(null);
    const t0 = performance.now();
    const controller = new AbortController();
    exportAbortRef.current = controller;
    exportAbortReasonRef.current = null;

    if (exportTimerRef.current) clearInterval(exportTimerRef.current);
    exportTimerRef.current = setInterval(() => {
      setExportElapsedSec((performance.now() - t0) / 1000);
    }, 100);

    const timeoutId = setTimeout(() => {
      exportAbortReasonRef.current = 'timeout';
      controller.abort();
    }, EXPORT_TIMEOUT_MS);

    try {
      let queryTerm = searchTerm?.trim() || null;
      if (user?.role === 'Applicant') {
        queryTerm = user.nationalId || user.idCard || user.username || queryTerm;
      }

      const payload = {
        searchTerm: queryTerm,
        allColumns: true
      };

      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/reports/export`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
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
        throw new Error(`ไม่สามารถดึงข้อมูลได้ (HTTP ${res.status})`);
      }

      const rawData = await res.json();
      clearTimeout(timeoutId);
      if (!rawData || rawData.length === 0) {
        setExportStatusBanner({ type: 'warning', message: 'ไม่พบข้อมูลตามเงื่อนไขที่ระบุสำหรับการ Export' });
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 20));

      const rows = rawData.map((r, idx) => ({
        'ลำดับ': r.id || (idx + 1),
        'เลขประจำตัวประชาชน': r.nationalId || '',
        'คำนำหน้า': r.title || '',
        'ชื่อ': r.firstName || '',
        'ชื่อกลาง': r.middleNameTh || '',
        'นามสกุล': r.lastName || '',
        'เพศ': r.gender || '',
        'วันเดือนปีเกิด': formatDateThai(r.birthDate),
        'ศาสนา': r.religion || '',
        'กรุ๊ปเลือด': r.bloodGroup || '',
        'เบอร์โทรศัพท์': r.phone || '',
        'อีเมล': r.email || '',
        'Line ID': r.lineId || '',
        'Facebook': r.facebook || '',
        'ที่อยู่ตามทะเบียนบ้าน': r.address || '',
        'จังหวัด (ทะเบียนบ้าน)': r.address_Province || '',
        'อำเภอ/เขต (ทะเบียนบ้าน)': r.address_District || '',
        'ตำบล/แขวง (ทะเบียนบ้าน)': r.address_SubDistrict || '',
        'รหัสไปรษณีย์ (ทะเบียนบ้าน)': r.address_Postcode || '',
        'ที่อยู่ที่ติดต่อได้': r.contactAddress || '',
        'จังหวัด (ติดต่อ)': r.contact_Province || '',
        'อำเภอ/เขต (ติดต่อ)': r.contact_District || '',
        'ตำบล/แขวง (ติดต่อ)': r.contact_SubDistrict || '',
        'รหัสไปรษณีย์ (ติดต่อ)': r.contact_Postcode || '',
        'ภาค': r.region || '',
        'สาขา': r.branch || '',
        'รหัสตัวแทนวิริยะ': r.affiliation_ViriyahAgentCode || '',
        'ประเภทหลักสูตร': r.affiliation_BrokerType || r.courseType || '',
        'เลขที่ใบอนุญาต': r.licenseNo || '',
        'วันออกใบอนุญาต': formatDateThai(r.licenseIssueDate),
        'วันหมดอายุใบอนุญาต': formatDateThai(r.licenseExpiryDate),
        'วิชาที่เลือก': r.mergedSubjects || r.course_RenewOtherIds || '',
        'รอบวันที่อบรม': r.course_CourseDateIds || '',
        'วันที่สมัคร/ลงทะเบียน': r.createdAt || formatDateThai(r.onboardDate) || '',
        'อาหารที่แพ้': r.foodAllergy || '',
        'โรคประจำตัว': r.medicalCondition || '',
        'ผู้ติดต่อฉุกเฉิน': r.emergencyContactName || '',
        'เบอร์โทรฉุกเฉิน': r.emergencyContactPhone || '',
        'สถานะ': 'ยืนยันแล้ว'
      }));

      const ws = XLSX.utils.json_to_sheet(rows);

      if (rows.length > 0) {
        const colKeys = Object.keys(rows[0]);
        ws['!cols'] = colKeys.map(key => {
          let maxLen = key.length * 2;
          for (let i = 0; i < Math.min(rows.length, 50); i++) {
            const val = rows[i][key];
            if (val != null) {
              const strLen = String(val).length;
              if (strLen > maxLen) maxLen = strLen;
            }
          }
          return { wch: Math.min(Math.max(maxLen + 3, 12), 65) };
        });
      }

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'รายชื่อผู้ลงทะเบียน');

      const pad = (n) => String(n).padStart(2, '0');
      const d = new Date();
      const dateStr = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      const fileName = `Trainees_List_${dateStr}.xlsx`;

      const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([excelBuffer], { 
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' 
      });
      saveAs(blob, fileName);
      const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
      setExportStatusBanner({
        type: 'success',
        message: `ส่งออกไฟล์ Excel เรียบร้อยแล้ว (${rows.length.toLocaleString()} รายการ • ใช้เวลา ${elapsedSec} วินาที)`
      });

    } catch (err) {
      clearTimeout(timeoutId);
      console.error('Export Excel failed:', err);
      const isAbort = err?.name === 'AbortError';
      if (isAbort && exportAbortReasonRef.current === 'user') {
        setExportStatusBanner({ type: 'warning', message: 'ยกเลิกการส่งออกข้อมูลแล้ว' });
      } else if ((isAbort && exportAbortReasonRef.current === 'timeout') || err?.isTimeout) {
        setExportStatusBanner({
          type: 'timeout',
          message: `หมดเวลาการเชื่อมต่อ (Timeout เกิน ${Math.round(EXPORT_TIMEOUT_MS / 1000)} วินาที) — เซิร์ฟเวอร์ใช้เวลาประมวลผลนานเกินกำหนด กรุณาลองค้นหากรองข้อมูลให้น้อยลง หรือลองใหม่อีกครั้ง`
        });
      } else {
        setExportStatusBanner({
          type: 'error',
          message: 'เกิดข้อผิดพลาดในการ Export ข้อมูล: ' + (err.message || 'กรุณาลองใหม่อีกครั้ง')
        });
      }
    } finally {
      clearTimeout(timeoutId);
      if (exportTimerRef.current) {
        clearInterval(exportTimerRef.current);
        exportTimerRef.current = null;
      }
      exportAbortRef.current = null;
      exportAbortReasonRef.current = null;
      setIsExporting(false);
    }
  };

  if (loading) return <div className="text-center p-10">กำลังโหลดข้อมูล...</div>;

  return (
    <div>
      {String(user?.role || '').toLowerCase() === 'branch.manager' && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-sm flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <i className="fas fa-building text-teal-600"></i>
            <span>
              <strong>ขอบเขตสิทธิ์ผู้จัดการสาขา (branch.manager):</strong> แสดงและส่งออกข้อมูลเฉพาะสาขา{' '}
              <strong className="underline">
                {Array.isArray(user?.allowedBranches) && user.allowedBranches.length > 0
                  ? user.allowedBranches.map(b => b.branchName).join(', ')
                  : 'ยังไม่ได้กำหนดสาขา'}
              </strong>{' '}
              (ดูข้อมูลเท่านั้น / Read-Only)
            </span>
          </div>
        </div>
      )}
      <div className="flex flex-col md:flex-row justify-between md:items-center mb-5 gap-4">
        <h2 className="text-2xl font-bold text-primary">
          {user?.role === 'Applicant' ? 'ข้อมูลผู้สมัครของฉัน (My Trainee Profile)' : 'รายชื่อผู้ลงทะเบียนอบรม'}
        </h2>
        
        <div className="flex flex-wrap items-center gap-3">
          <form onSubmit={handleSearch} className="flex">
            <input 
              type="text" 
              placeholder="ค้นหา ชื่อ, บัตร ปชช, เบอร์..." 
              className="border border-gray-300 rounded-l px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-primary w-56 sm:w-64"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <button type="submit" className="bg-primary text-white px-4 py-2 rounded-r hover:bg-primary-light">
              <i className="fas fa-search"></i>
            </button>
          </form>

          <button 
            type="button"
            onClick={handleExportExcel}
            disabled={isExporting}
            className={`flex items-center px-4 py-2 rounded shadow text-white font-medium transition-colors whitespace-nowrap ${
              isExporting ? 'bg-green-400 cursor-not-allowed' : 'bg-green-600 hover:bg-green-700'
            }`}
            title="ส่งออกข้อมูลเป็นไฟล์ Excel (.xlsx)"
          >
            {isExporting ? (
              <>
                <i className="fas fa-spinner fa-spin mr-2"></i> กำลัง Export ({exportElapsedSec.toFixed(1)}s)...
              </>
            ) : (
              <>
                <i className="fas fa-file-excel mr-2"></i> Export
              </>
            )}
          </button>

          <Link 
            to="/admin/reports/export" 
            className="flex items-center px-3 py-2 border border-gray-300 rounded shadow bg-white hover:bg-gray-50 text-gray-700 text-sm transition-colors whitespace-nowrap"
            title="ไปยังระบบส่งออกข้อมูลขั้นสูง (แยกตามหลักสูตร / รูปแบบ LMS Bulk Import)"
          >
            <i className="fas fa-sliders-h mr-1.5 text-primary"></i> ส่งออกขั้นสูง
          </Link>
        </div>
      </div>

      {user?.role !== 'Applicant' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <button
            type="button"
            onClick={() => { setStatusFilter('all'); setPage(1); }}
            className={`text-left bg-white rounded-xl p-4 border shadow-xs transition-all cursor-pointer ${
              statusFilter === 'all'
                ? 'border-blue-500 ring-2 ring-blue-500/20'
                : 'border-slate-200 hover:border-blue-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">ผู้ลงทะเบียนทั้งหมด</span>
              <span className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                <i className="fas fa-users"></i>
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold text-slate-800">
                {summary.totalPersons.toLocaleString()}
              </span>
              <span className="text-xs text-slate-500">คน</span>
            </div>
            <div className="mt-1 text-[11px] text-blue-600 font-medium">
              คลิกเพื่อแสดงทุกสถานะ
            </div>
          </button>

          <button
            type="button"
            onClick={() => { setStatusFilter(prev => prev === 'confirmed' ? 'all' : 'confirmed'); setPage(1); }}
            className={`text-left bg-white rounded-xl p-4 border shadow-xs transition-all cursor-pointer ${
              statusFilter === 'confirmed'
                ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                : 'border-slate-200 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">ยืนยันแล้ว</span>
              <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <i className="fas fa-user-check"></i>
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold text-emerald-700">
                {summary.confirmedCount.toLocaleString()}
              </span>
              <span className="text-xs text-slate-500">คน</span>
              <span className="ml-auto text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
                {summary.totalPersons > 0 ? Math.round((summary.confirmedCount * 100) / summary.totalPersons) : 0}%
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {statusFilter === 'confirmed' ? 'กำลังกรองเฉพาะยืนยันแล้ว' : 'คลิกเพื่อกรองเฉพาะยืนยันแล้ว'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => { setStatusFilter(prev => prev === 'pending' ? 'all' : 'pending'); setPage(1); }}
            className={`text-left bg-white rounded-xl p-4 border shadow-xs transition-all cursor-pointer ${
              statusFilter === 'pending'
                ? 'border-amber-500 ring-2 ring-amber-500/20'
                : 'border-slate-200 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">รอยืนยัน</span>
              <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                <i className="fas fa-user-clock"></i>
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold text-amber-700">
                {summary.pendingCount.toLocaleString()}
              </span>
              <span className="text-xs text-slate-500">คน</span>
              <span className="ml-auto text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                {summary.totalPersons > 0 ? Math.round((summary.pendingCount * 100) / summary.totalPersons) : 0}%
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {statusFilter === 'pending' ? 'กำลังกรองเฉพาะรอยืนยัน' : 'คลิกเพื่อกรองเฉพาะรอยืนยัน'}
            </div>
          </button>

          <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">รายการลงทะเบียนสะสม</span>
              <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <i className="fas fa-book-open"></i>
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold text-indigo-700">
                {summary.totalCourses.toLocaleString()}
              </span>
              <span className="text-xs text-slate-500">วิชา</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              จากทั้งหมด {summary.totalRegistrations.toLocaleString()} ครั้งที่สมัคร
            </div>
          </div>
        </div>
      )}

      {isExporting && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-blue-50 border border-blue-300 text-blue-900 text-sm flex flex-wrap items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2.5 font-semibold">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-600"></span>
            </span>
            <i className="fas fa-circle-notch fa-spin text-blue-600"></i>
            <span>กำลังดึงข้อมูลและสร้างไฟล์ Excel (.xlsx) อยู่ กรุณารอสักครู่...</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-white border border-blue-200 text-blue-700">
              <i className="far fa-clock mr-1"></i>{exportElapsedSec.toFixed(1)} วินาที
            </span>
            <button
              type="button"
              onClick={handleCancelExportExcel}
              className="px-2.5 py-1 rounded-lg bg-white border border-red-300 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer"
            >
              <i className="fas fa-stop-circle mr-1"></i> ยกเลิก
            </button>
          </div>
        </div>
      )}

      {exportStatusBanner && (
        <div className={`mb-4 px-4 py-3 rounded-lg text-sm font-medium border flex items-start justify-between gap-2 ${
          exportStatusBanner.type === 'success'
            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
            : exportStatusBanner.type === 'warning'
            ? 'bg-amber-50 border-amber-300 text-amber-800'
            : exportStatusBanner.type === 'timeout'
            ? 'bg-orange-50 border-orange-400 text-orange-900'
            : 'bg-red-50 border-red-300 text-red-800'
        }`}>
          <div className="flex items-start gap-2.5">
            <i className={`fas mt-0.5 ${
              exportStatusBanner.type === 'success'
                ? 'fa-check-circle text-emerald-600'
                : exportStatusBanner.type === 'warning'
                ? 'fa-exclamation-triangle text-amber-600'
                : exportStatusBanner.type === 'timeout'
                ? 'fa-clock text-orange-600'
                : 'fa-times-circle text-red-600'
            }`}></i>
            <span>{exportStatusBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportStatusBanner(null)}
            className="text-current opacity-60 hover:opacity-100 ml-2 shrink-0 cursor-pointer"
          >
            <i className="fas fa-times"></i>
          </button>
        </div>
      )}

      <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
        <div className="text-sm text-gray-600 flex items-center flex-wrap gap-2">
          <div>
            แสดง 
            <select 
              className="mx-2 border rounded p-1" 
              value={pageSize} 
              onChange={(e) => {
                setPageSize(e.target.value === 'All' ? 'All' : Number(e.target.value));
                setPage(1);
              }}
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
              <option value={500}>500</option>
              <option value={1000}>1000</option>
              <option value="All">ทั้งหมด</option>
            </select>
            รายการต่อหน้า
          </div>
          {statusFilter !== 'all' && (
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
              statusFilter === 'confirmed'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}>
              <span>ตัวกรอง: {statusFilter === 'confirmed' ? 'ยืนยันแล้ว' : 'รอยืนยัน'}</span>
              <button
                type="button"
                onClick={() => { setStatusFilter('all'); setPage(1); }}
                className="hover:opacity-70 cursor-pointer"
                title="ล้างตัวกรองสถานะ"
              >
                <i className="fas fa-times"></i>
              </button>
            </span>
          )}
        </div>
        <div className="text-sm font-medium text-gray-700">พบทั้งหมด {total.toLocaleString()} รายการ</div>
      </div>

      <div className="overflow-x-auto bg-white rounded-lg shadow">
        <table className="min-w-full table-auto">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {[
                { key: 'registrationid', label: 'ลำดับ' },
                { key: 'name', label: 'ชื่อ-นามสกุล' },
                { key: 'idcard', label: 'เลขบัตร ปชช.' },
                { key: 'course', label: 'หลักสูตรล่าสุด' },
                { key: 'date', label: 'วันที่สมัครล่าสุด' },
                { key: 'status', label: 'สถานะ' }
              ].map(col => (
                <th key={col.key} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100" onClick={() => {
                  if (sortBy === col.key) {
                    setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
                  } else {
                    setSortBy(col.key);
                    setSortDir('asc');
                  }
                }}>
                  <div className="flex items-center space-x-1">
                    <span>{col.label}</span>
                    {sortBy === col.key && (
                      <i className={`fas fa-sort-${sortDir === 'asc' ? 'up' : 'down'}`}></i>
                    )}
                    {sortBy !== col.key && (
                      <i className="fas fa-sort text-gray-300"></i>
                    )}
                  </div>
                </th>
              ))}
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">จัดการ</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {trainees.length > 0 ? (
              trainees.map((t, index) => (
                <Fragment key={t.nationId}>
                  <tr className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      <button onClick={() => toggleRow(t.nationId)} className="mr-2 text-gray-500 hover:text-gray-700">
                        <i className={`fas fa-chevron-${expandedRows[t.nationId] ? 'down' : 'right'}`}></i>
                      </button>
                      {t.registrationId || '-'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{t.name}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{t.idCard}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{t.course}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{t.date}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${t.status === 'ยืนยันแล้ว' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}>
                        {t.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                      <button 
                        onClick={() => setViewingTraineeId(t.nationId)} 
                        className="text-blue-600 hover:text-blue-900 mr-3 inline-flex items-center gap-1 font-semibold" 
                        title="ดูรายละเอียดข้อมูลทั้งหมด"
                      >
                        <i className="fas fa-file-alt"></i> ดูข้อมูล
                      </button>
                      <button onClick={() => handleViewTrainee(t)} className="text-primary hover:text-primary-light mr-3" title="ดูรูปภาพเอกสาร">
                        <i className="fas fa-image"></i> ดูรูปภาพ
                      </button>
                      {canEditTrainees && (
                        <>
                          <button onClick={() => setEditingTraineeId(t.nationId)} className="text-yellow-600 hover:text-yellow-900 mr-3" title="แก้ไขข้อมูล/ประวัติ">
                            <i className="fas fa-edit"></i> แก้ไข
                          </button>
                          <button className="text-red-600 hover:text-red-900" title="ลบข้อมูล">
                            <i className="fas fa-trash"></i>
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                  
                  {expandedRows[t.nationId] && (
                    <tr className="bg-blue-50/50">
                      <td colSpan="7" className="px-6 py-4">
                        <div className="text-sm text-gray-700 bg-white p-4 rounded border shadow-inner">
                          <h4 className="font-bold mb-3 text-primary">
                            <i className="fas fa-history mr-2"></i>ประวัติการทำรายการ (Transactions)
                          </h4>
                          
                          {t.transactions && t.transactions.length > 0 ? (
                            <div className="overflow-x-auto">
                              <table className="w-full text-sm text-left border-collapse">
                                <thead className="bg-gray-100 text-gray-600">
                                  <tr>
                                    <th className="px-4 py-2 border">ครั้งที่</th>
                                    <th className="px-4 py-2 border">ชื่อ-นามสกุล</th>
                                    <th className="px-4 py-2 border">เลขบัตร ปชช.</th>
                                    <th className="px-4 py-2 border">หลักสูตร</th>
                                    <th className="px-4 py-2 border">วันที่ทำรายการ</th>
                                    <th className="px-4 py-2 border">สถานะ</th>
                                    <th className="px-4 py-2 border text-red-600">สิ่งที่แก้ไขจากครั้งก่อน</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {t.transactions.map((trans, i) => {
                                    // Parse NewData
                                    let currentData = {};
                                    let prevData = {};
                                    try { currentData = JSON.parse(trans.newData || '{}'); } catch(e){}
                                    if (i + 1 < t.transactions.length) {
                                      for (let j = i + 1; j < t.transactions.length; j++) {
                                        try {
                                          const candidate = JSON.parse(t.transactions[j].newData || '{}');
                                          if (candidate) {
                                            prevData = candidate;
                                            const hasProfileKeys = Boolean(candidate.TitleTh || candidate.titleTh || candidate.FirstNameTh || candidate.firstNameTh || candidate.HouseNo || candidate.houseNo);
                                            if (hasProfileKeys || j === t.transactions.length - 1) {
                                              break;
                                            }
                                          }
                                        } catch(e){}
                                      }
                                    }
                                    
                                    // Compute diffs
                                    let diffs = [];
                                    const isImageAction = currentData.Action && (currentData.Action.includes('รูปภาพ') || currentData.UploadedFiles);
                                    
                                    if (isImageAction) {
                                      const fileList = currentData.UploadedFiles || [];
                                      diffs.push(
                                        <div key="upload-action" className="text-xs space-y-1">
                                          <div className="font-bold text-primary flex items-center gap-1">
                                            <i className="fas fa-camera text-blue-600"></i> อัปโหลด / เปลี่ยนรูปภาพเอกสาร:
                                          </div>
                                          {fileList.length > 0 ? (
                                            <ul className="list-disc ml-5 text-gray-700 space-y-0.5">
                                              {fileList.map((uf, idx) => (
                                                <li key={idx}>
                                                  <span className="font-semibold text-gray-800">
                                                    {uf.DocumentType === 'Profile' ? 'ภาพถ่ายหน้าตรง (Profile)' :
                                                     uf.DocumentType === 'IDCardFace' ? 'ภาพถ่ายคู่บัตร ปชช. (IDCardFace)' :
                                                     uf.DocumentType === 'IDCard' ? 'ภาพถ่ายบัตร ปชช. (IDCard)' : uf.DocumentType}
                                                  </span>
                                                  {uf.FileName ? <span className="text-gray-500 text-[11px]"> ({uf.FileName})</span> : ''}
                                                </li>
                                              ))}
                                            </ul>
                                          ) : (
                                            <div className="text-green-600 font-medium">อัปเดตไฟล์รูปภาพเรียบร้อย</div>
                                          )}
                                        </div>
                                      );
                                    } else if (i + 1 < t.transactions.length) {
                                      const comparisonFields = [
                                        { label: 'คำนำหน้า', keys: ['TitleTh', 'titleTh', 'title_th'] },
                                        { label: 'ชื่อ', keys: ['FirstNameTh', 'firstNameTh', 'first_name_th'] },
                                        { label: 'ชื่อกลาง', keys: ['MiddleNameTh', 'middleNameTh', 'middle_name_th'] },
                                        { label: 'นามสกุล', keys: ['LastNameTh', 'lastNameTh', 'last_name_th'] },
                                        { label: 'คำนำหน้าเดิม', keys: ['TitleOldTh', 'titleOldTh', 'title_old_th'] },
                                        { label: 'ชื่อเดิม', keys: ['FirstNameOldTh', 'firstNameOldTh', 'first_name_old_th'] },
                                        { label: 'ชื่อกลางเดิม', keys: ['MiddleNameOldTh', 'middleNameOldTh', 'middle_name_old_th'] },
                                        { label: 'นามสกุลเดิม', keys: ['LastNameOldTh', 'lastNameOldTh', 'last_name_old_th'] },
                                        { label: 'วันเกิด', keys: ['BirthDate', 'birthDate', 'birth_date'] },
                                        { label: 'เพศ', keys: ['GenderId', 'genderId', 'gender_id', 'Gender', 'gender'], mapType: 'gender' },
                                        { label: 'หมู่เลือด', keys: ['BloodGroupId', 'bloodGroupId', 'blood_group_id', 'BloodGroup', 'bloodGroup'], mapType: 'blood' },
                                        { label: 'ศาสนา', keys: ['ReligionId', 'religionId', 'religion_id', 'Religion', 'religion'], mapType: 'religion' },
                                        { label: 'แพ้อาหาร/ข้อจำกัด', keys: ['FoodAllergy', 'foodAllergy', 'food_allergy'] },
                                        { label: 'โรคประจำตัว', keys: ['MedicalCondition', 'medicalCondition', 'medical_condition'] },
                                        { label: 'วันหมดอายุบัตร ปชช.', keys: ['IdCardExpiry', 'idCardExpiry', 'id_card_expiry'] },
                                        { label: 'เบอร์โทร', keys: ['PhoneOtp', 'phone', 'phoneOtp', 'phone_otp'] },
                                        { label: 'อีเมล', keys: ['EmailAlt', 'email', 'emailAlt', 'email_alt'] },
                                        { label: 'Line ID', keys: ['LineId', 'lineId', 'line_id'] },
                                        { label: 'Facebook', keys: ['Facebook', 'facebook'] },
                                        { label: 'Instagram', keys: ['Instagram', 'instagram'] },
                                        { label: 'ชื่อ-สกุล ผู้ติดต่อฉุกเฉิน', keys: ['EmergencyContactName', 'emergencyContactName', 'emergency_contact_name'] },
                                        { label: 'เบอร์โทรฉุกเฉิน', keys: ['EmergencyContactPhone', 'emergencyContactPhone', 'emergency_contact_phone'] },
                                        { label: 'บ้านเลขที่', keys: ['HouseNo', 'houseNo', 'AddrHouseNo', 'addrHouseNo', 'addr_house_no'] },
                                        { label: 'หมู่', keys: ['Moo', 'moo', 'AddrMoo', 'addrMoo', 'addr_moo'] },
                                        { label: 'หมู่บ้าน/อาคาร', keys: ['Village', 'village', 'AddrVillage', 'addrVillage', 'addr_village'] },
                                        { label: 'ซอย', keys: ['Soi', 'soi', 'AddrSoi', 'addrSoi', 'addr_soi'] },
                                        { label: 'ถนน', keys: ['Road', 'road', 'AddrRoad', 'addrRoad', 'addr_road'] },
                                        { label: 'จังหวัด', keys: ['ProvinceId', 'provinceId', 'AddrProvinceId', 'addrProvinceId', 'province_id'], mapType: 'ProvinceId' },
                                        { label: 'อำเภอ/เขต', keys: ['DistrictId', 'districtId', 'AddrDistrictId', 'addrDistrictId', 'district_id'], mapType: 'DistrictId' },
                                        { label: 'ตำบล/แขวง', keys: ['SubDistrictId', 'subDistrictId', 'AddrSubDistrictId', 'addrSubDistrictId', 'sub_district_id'], mapType: 'SubDistrictId' },
                                        { label: 'รหัสไปรษณีย์', keys: ['Postcode', 'postcode', 'zipCode', 'ZipCode', 'AddrPostcode', 'addrPostcode', 'postal_code'] },
                                        { label: 'บ้านเลขที่ (จัดส่งเอกสาร)', keys: ['ContactHouseNo', 'contactHouseNo', 'DeliveryHouseNo', 'deliveryHouseNo'] },
                                        { label: 'หมู่ (จัดส่งเอกสาร)', keys: ['ContactMoo', 'contactMoo'] },
                                        { label: 'หมู่บ้าน/อาคาร (จัดส่งเอกสาร)', keys: ['ContactVillage', 'contactVillage'] },
                                        { label: 'ซอย (จัดส่งเอกสาร)', keys: ['ContactSoi', 'contactSoi'] },
                                        { label: 'ถนน (จัดส่งเอกสาร)', keys: ['ContactRoad', 'contactRoad'] },
                                        { label: 'จังหวัด (จัดส่งเอกสาร)', keys: ['ContactProvinceId', 'contactProvinceId'], mapType: 'ProvinceId' },
                                        { label: 'อำเภอ/เขต (จัดส่งเอกสาร)', keys: ['ContactDistrictId', 'contactDistrictId'], mapType: 'DistrictId' },
                                        { label: 'ตำบล/แขวง (จัดส่งเอกสาร)', keys: ['ContactSubDistrictId', 'contactSubDistrictId'], mapType: 'SubDistrictId' },
                                        { label: 'รหัสไปรษณีย์ (จัดส่งเอกสาร)', keys: ['ContactPostcode', 'contactPostcode'] },
                                        { label: 'สาขาวิริยะ', keys: ['AgentBranch', 'agentBranch', 'BranchId', 'branchId'], mapType: 'AgentBranch' },
                                        { label: 'ประเภทนายหน้า', keys: ['BrokerType', 'brokerType'], mapType: 'brokerType' },
                                        { label: 'ข้อมูลสังกัดบริษัทโบรกเกอร์', keys: ['BrokerCompany', 'brokerCompany', 'broker_company'] },
                                        { label: 'สาขาของบริษัทนายหน้าที่สังกัด', keys: ['BrokerBranch', 'brokerBranch', 'broker_branch'] },
                                        { label: 'รหัสตัวแทนวิริยะ', keys: ['viriyahAgentCode', 'ViriyahAgentCode', 'viriyah_agent_code'] },
                                        { label: 'ระดับคอร์ส', keys: ['CourseId', 'courseId', 'CourseType', 'courseType', 'course_type'], mapType: 'courseType' },
                                        { label: 'ประเภทใบอนุญาต', keys: ['AgentType', 'agentType', 'agent_type'], mapType: 'agentType' },
                                        { label: 'เลขที่ใบอนุญาต', keys: ['LicenseNo', 'licenseNo', 'license_no'] },
                                        { label: 'วันออกบัตรใบอนุญาต', keys: ['LicenseIssueDate', 'licenseIssueDate', 'license_issue_date'] },
                                        { label: 'วันหมดอายุใบอนุญาต', keys: ['LicenseExpiryDate', 'licenseExpiryDate', 'license_expiry_date'] },
                                        { label: 'วันที่อบรม', keys: ['TrainingDate', 'trainingDate', 'CourseDateId', 'courseDateId'] },
                                        { label: 'วิชาลงทะเบียน', keys: ['SelectedSubjects', 'selectedSubjects'], mapType: 'ExtraTrainingInterest', isList: true },
                                        { label: 'วิชาที่เคยอบรม', keys: ['PreviousCourses', 'previousCourses'], mapType: 'PreviousCourses', isList: true },
                                        { label: 'วิชาที่ประสงค์จะอบรม', keys: ['ExtraTrainingInterest', 'extraTrainingInterest', 'AdditionalCourseRequirement', 'additionalCourseRequirement'], mapType: 'ExtraTrainingInterest', isList: true },
                                        { label: 'ธุรกิจอื่น', keys: ['MainBusiness', 'mainBusiness', 'OtherBusiness', 'otherBusiness'] },
                                        { label: 'ปีประสบการณ์', keys: ['InsuranceExperienceYears', 'insuranceExperienceYears'] },
                                        { label: 'พื้นที่ขาย', keys: ['SalesArea', 'salesArea'], mapType: 'SalesArea', isList: true },
                                        { label: 'ความเชี่ยวชาญ', keys: ['InsuranceSpecialty', 'insuranceSpecialty'], mapType: 'InsuranceSpecialty', isList: true },
                                        { label: 'บริษัทประกันอื่น', keys: ['OtherInsuranceCompanies', 'otherInsuranceCompanies'], mapType: 'OtherInsuranceCompanies', isList: true },
                                        { label: 'สำเร็จการศึกษาตั้งแต่ระดับปริญญาโทขึ้นไป หรือ ไม่', keys: ['DeductionPrivilege', 'deductionPrivilege'] },
                                        { label: 'สถานะการยื่นเอกสาร', keys: ['MasterDegreeStatus', 'masterDegreeStatus'] }
                                      ];

                                      const getVal = (data, keys) => {
                                        for (const k of keys) {
                                          if (data && data[k] !== undefined && data[k] !== null && data[k] !== '') {
                                            return data[k];
                                          }
                                        }
                                        return undefined;
                                      };

                                      const getValFromHistory = (startIndex, keys) => {
                                        for (let j = startIndex; j < t.transactions.length; j++) {
                                          try {
                                            const data = JSON.parse(t.transactions[j].newData || '{}');
                                            const v = getVal(data, keys);
                                            if (v !== undefined) return v;
                                          } catch(e) {}
                                        }
                                        return undefined;
                                      };

                                      comparisonFields.forEach(field => {
                                        const rawNew = getVal(currentData, field.keys);
                                        if (rawNew === undefined) return;
                                        const rawOld = getValFromHistory(i + 1, field.keys);

                                        const resolveValue = (val, mapType, label) => {
                                          if (val === null || val === undefined || val === '') return '';
                                          if (['วันเกิด', 'วันหมดอายุบัตร ปชช.', 'วันออกบัตรใบอนุญาต', 'วันหมดอายุใบอนุญาต', 'วันที่อบรม'].includes(label)) {
                                            const dStr = String(val).split('T')[0];
                                            const parts = dStr.split('-');
                                            if (parts.length === 3) {
                                              let year = Number.parseInt(parts[0], 10);
                                              const month = parts[1];
                                              const day = parts[2];
                                              if (year < 2400) year += 543;
                                              return `${day}/${month}/${year}`;
                                            }
                                            return dStr;
                                          }
                                          if (label === 'สำเร็จการศึกษาตั้งแต่ระดับปริญญาโทขึ้นไป หรือ ไม่') {
                                            if (Array.isArray(val)) return val.includes('MasterDegree') ? 'ใช่' : 'ไม่ใช่';
                                            if (typeof val === 'string') return val.includes('MasterDegree') ? 'ใช่' : 'ไม่ใช่';
                                            return 'ไม่ใช่';
                                          }
                                          if (label === 'คำนำหน้า') {
                                            return [1, "1", 1].includes(val) ? 'นาย' : [2, "2", 2].includes(val) ? 'นาง' : [3, "3", 3].includes(val) ? 'นางสาว' : val;
                                          }
                                          if (label === 'สถานะการยื่นเอกสาร') {
                                            if (val === 'เคยยื่นเอกสารลดหย่อนก่อนหน้านี้แล้ว') return 'เคยยื่นเอกสาร';
                                            if (val === 'ไม่เคยยื่นเอกสารลดหย่อนก่อนหน้านี้แล้ว') return 'ไม่เคยยื่นเอกสาร';
                                            return val;
                                          }
                                          const mapObj = mapType ? masterMap[mapType] : null;
                                          if (mapObj) {
                                            if (Array.isArray(val)) {
                                              const unique = Array.from(new Set(val.map(id => mapObj[id] || id).filter(Boolean)));
                                              return unique.join(', ');
                                            }
                                            if (typeof val === 'string' && val.includes(',')) {
                                              const unique = Array.from(new Set(val.split(',').map(id => mapObj[id.trim()] || id.trim()).filter(Boolean)));
                                              return unique.join(', ');
                                            }
                                            return mapObj[val] || val;
                                          }
                                          if (Array.isArray(val)) {
                                            return Array.from(new Set(val.filter(Boolean))).join(', ');
                                          }
                                          if (typeof val === 'string' && val.includes(',')) {
                                            return Array.from(new Set(val.split(',').map(s => s.trim()).filter(Boolean))).join(', ');
                                          }
                                          return val;
                                        };

                                        let oldVal = resolveValue(rawOld, field.mapType, field.label);
                                        let newVal = resolveValue(rawNew, field.mapType, field.label);

                                        if (field.isList) {
                                          const norm = (v) => Array.from(new Set(String(v || '').split(',').map(s => s.trim()))).filter(Boolean).sort((a, b) => a.localeCompare(b, 'th')).join(', ');
                                          oldVal = norm(oldVal);
                                          newVal = norm(newVal);
                                        }

                                        // Only skip if both are empty or both are equal
                                        if ((!oldVal && !newVal) || String(oldVal || '').trim() === String(newVal || '').trim()) {
                                          return;
                                        }

                                        const isMultiVal = (v) => typeof v === 'string' && v.includes(', ');
                                        if (field.isList && (isMultiVal(oldVal) || isMultiVal(newVal))) {
                                          const renderList = (v) => {
                                            if (!v) return '-';
                                            return (
                                              <ul className="list-disc ml-5 mt-1 mb-1">
                                                {String(v).split(', ').map((item, idx) => <li key={idx}>{item}</li>)}
                                              </ul>
                                            );
                                          };
                                          diffs.push(
                                            <div key={field.label} className="mb-2 text-xs">
                                              <div className="font-semibold text-gray-700">{field.label}:</div>
                                              {oldVal && <div className="text-gray-400 line-through">{renderList(oldVal)}</div>}
                                              {newVal && <div className="text-green-600 font-medium">{renderList(newVal)}</div>}
                                            </div>
                                          );
                                        } else {
                                          diffs.push(
                                            <div key={field.label} className="mb-1 text-xs">
                                              <span className="font-semibold text-gray-700">{field.label}:</span>{' '}
                                              <span className="text-gray-400 line-through">{oldVal || '-'}</span>{' '}
                                              <span className="text-green-600 font-medium">&rarr; {newVal || '-'}</span>
                                            </div>
                                          );
                                        }
                                      });
                                    } else {
                                      diffs.push(<div key="first" className="text-blue-500 font-medium text-xs">ลงทะเบียนครั้งแรก</div>);
                                    }

                                    const titleRaw = currentData.titleTh || currentData.TitleTh;
                                    const titleResolved = [1, "1", 1].includes(titleRaw) ? 'นาย' : [2, "2", 2].includes(titleRaw) ? 'นาง' : [3, "3", 3].includes(titleRaw) ? 'นางสาว' : (titleRaw || '');
                                    const fName = currentData.firstNameTh || currentData.FirstNameTh;
                                    const lName = currentData.lastNameTh || currentData.LastNameTh;
                                    const displayName = fName ? `${titleResolved}${fName} ${lName || ''}`.trim() : (t.name || '-');
                                    const displayIdCard = currentData.idCard || currentData.NationalId || currentData.NationId || t.idCard || t.nationId || '-';
                                    
                                    const rawCourse = currentData.courseType || currentData.CourseType || currentData.CourseId || currentData.courseId || currentData.Course || currentData.course;
                                    const displayCourse = (masterMap.courseType && masterMap.courseType[rawCourse]) 
                                      ? masterMap.courseType[rawCourse] 
                                      : ((rawCourse && Number.isNaN(rawCourse) && rawCourse !== 'agent' && rawCourse !== 'broker') ? rawCourse : (t.course || '-'));

                                    return (
                                      <tr key={trans.id} className="border-b hover:bg-gray-50">
                                        <td className="px-4 py-2 border text-center">{t.transactions.length - i}</td>
                                        <td className="px-4 py-2 border">{displayName}</td>
                                        <td className="px-4 py-2 border">{displayIdCard}</td>
                                        <td className="px-4 py-2 border">{displayCourse}</td>
                                        <td className="px-4 py-2 border">{trans.createdAt}</td>
                                        <td className="px-4 py-2 border">บันทึกระบบ</td>
                                        <td className="px-4 py-2 border text-left">
                                          {diffs.length > 0 ? diffs : <span className="text-gray-400">-</span>}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <p className="text-gray-500 italic">ไม่มีประวัติการทำรายการ</p>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))
            ) : (
              <tr>
                <td colSpan="7" className="px-6 py-8 text-center text-gray-500">
                  ไม่พบข้อมูลผู้สมัครที่ตรงกับคำค้นหา
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {String(pageSize) !== 'All' && total > 0 && (
        <div className="flex justify-center mt-6">
          <nav className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px" aria-label="Pagination">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="relative inline-flex items-center px-2 py-2 rounded-l-md border border-gray-300 bg-white text-sm font-medium text-gray-500 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="sr-only">Previous</span>
              <i className="fas fa-chevron-left"></i>
            </button>
            <span className="relative inline-flex items-center px-4 py-2 border border-gray-300 bg-white text-sm font-medium text-gray-700">
              หน้า {page} จาก {Math.ceil(total / pageSize) || 1}
            </span>
            <button
              onClick={() => setPage(p => Math.min(Math.ceil(total / pageSize), p + 1))}
              disabled={page >= Math.ceil(total / pageSize)}
              className="relative inline-flex items-center px-2 py-2 rounded-r-md border border-gray-300 bg-white text-sm font-medium text-gray-500 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="sr-only">Next</span>
              <i className="fas fa-chevron-right"></i>
            </button>
          </nav>
        </div>
      )}

      {selectedTrainee && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/60 z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden relative">
            <div className="px-6 py-4 border-b border-gray-200 flex justify-between items-center bg-gray-50">
              <h3 className="text-lg font-bold text-gray-800">
                ข้อมูลรูปภาพ: {selectedTrainee.name} (รหัส ปชช. {selectedTrainee.idCard})
              </h3>
              <button 
                onClick={() => setSelectedTrainee(null)}
                className="text-gray-400 hover:text-gray-600 focus:outline-none"
              >
                <i className="fas fa-times text-xl"></i>
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {docTypes.map(type => {
                  const doc = documents.find(d => 
                    d.documentType?.toLowerCase() === type.key.toLowerCase() || 
                    (type.altKeys && type.altKeys.some(k => k.toLowerCase() === d.documentType?.toLowerCase()))
                  );
                  const isExternalUrl = doc?.publicUrl && (doc.publicUrl.startsWith('http://') || doc.publicUrl.startsWith('https://'));
                  const fallbackApiUrl = doc ? `${API_ORIGIN}${doc.filePath}` : '';
                  const displayUrl = doc
                    ? (isExternalUrl ? doc.publicUrl : `${fallbackApiUrl}?t=${new Date(doc.uploadedAt || Date.now()).getTime()}`)
                    : '';
                  const publicUrl = doc
                    ? (isExternalUrl ? doc.publicUrl : (fallbackApiUrl.startsWith('http') ? fallbackApiUrl : `${window.location.origin}${fallbackApiUrl}`))
                    : '';

                  return (
                    <div key={type.key} className="border border-gray-200 rounded-lg p-4 flex flex-col items-center bg-gray-50">
                      <h4 className="font-semibold text-sm mb-3 text-center">{type.label}</h4>
                      <div className="w-full aspect-[3/4] bg-gray-200 rounded flex items-center justify-center mb-4 overflow-hidden border border-gray-300 relative group">
                        {doc ? (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc({
                              imageUrl: displayUrl,
                              publicUrl,
                              title: `${type.label} — ${selectedTrainee?.name || ''}`,
                              subtitle: doc.uploadedAt ? `อัปเดตล่าสุด: ${new Date(doc.uploadedAt).toLocaleString('th-TH')}` : ''
                            })}
                            aria-label={`ดูภาพขยาย ${type.label}`}
                            className="w-full h-full block relative cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <img 
                              src={displayUrl} 
                              alt={type.label} 
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" 
                            />
                            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/75 via-slate-900/35 to-transparent text-white text-xs font-semibold py-2 px-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                              <i className="fas fa-search-plus mr-1"></i>คลิกเพื่อดูภาพขยาย / Copy Link
                            </span>
                          </button>
                        ) : (
                          <span className="text-gray-400 text-sm flex flex-col items-center">
                            <i className="fas fa-image text-3xl mb-2"></i>ไม่มีรูปภาพ
                          </span>
                        )}
                      </div>
                      <div className="w-full mt-auto relative">
                        {(canEditTrainees || user?.role === 'Applicant') && (
                          <label className={`w-full block text-center text-sm font-medium py-2 px-4 rounded cursor-pointer transition-colors ${isUploading ? 'bg-gray-300 text-gray-500' : 'bg-primary text-white hover:bg-primary-light'}`}>
                            {isUploading ? 'กำลังอัปโหลด...' : (doc ? 'เปลี่ยนรูปภาพ' : 'อัปโหลดรูปภาพ')}
                            <input 
                              type="file" 
                              accept={ALLOWED_IMAGE_ACCEPT} 
                              className="hidden" 
                              disabled={isUploading}
                              onChange={(e) => handleUploadDocument(e, type.key)} 
                            />
                          </label>
                        )}
                        {doc && <p className="text-xs text-gray-500 text-center mt-2">อัปเดตล่าสุด: {new Date(doc.uploadedAt).toLocaleString('th-TH')}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {viewingTraineeId && (
        <TraineeEditModal 
          nationId={viewingTraineeId} 
          isReadOnly={true}
          onClose={() => setViewingTraineeId(null)} 
        />
      )}

      {editingTraineeId && (
        <TraineeEditModal 
          nationId={editingTraineeId} 
          isReadOnly={false}
          onClose={() => setEditingTraineeId(null)} 
          onSuccess={(closeModal = false) => {
            if (closeModal) {
              setEditingTraineeId(null);
            }
            void fetchTrainees();
          }} 
        />
      )}

      <ImagePreviewModal
        isOpen={Boolean(previewDoc)}
        imageUrl={previewDoc?.imageUrl || ''}
        publicUrl={previewDoc?.publicUrl || ''}
        title={previewDoc?.title || 'แสดงรูปภาพ'}
        subtitle={previewDoc?.subtitle || ''}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
}
