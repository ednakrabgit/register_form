import { API_BASE_URL, API_ORIGIN } from '../../config/api';
import { useState, useEffect } from 'react';
import { 
  User, Shield, Lock, MapPin, Briefcase, BookOpen, History, 
  Save, CheckCircle2, AlertCircle, RefreshCw, Key, Eye, EyeOff,
  Phone, Mail, Calendar, Building, Award, Clock, Image, Upload, FileText, Loader2
} from 'lucide-react';
import Select from 'react-select';
import ThaiDatePicker from '../../components/ThaiDatePicker';
import HistorySnapshotViewer from '../../components/HistorySnapshotViewer';
import ImagePreviewModal from '../../components/ImagePreviewModal';
import TrainingHours5ySummary from '../../components/TrainingHours5ySummary';
import { ALLOWED_IMAGE_ACCEPT, formatFileSize, prepareImageForUpload } from '../../utils/imageUploadHelper';
import { useAuth } from '../../context/AuthContext';

// Helper: Check if training result matches a specific subject
const isSubjectMatch = (tr, courseName) => {
  if (!tr || !courseName) return false;
  const isPassed = tr.trainingStatus && (tr.trainingStatus.includes('ผ่าน') || tr.trainingStatus.includes('อนุมัติ'));
  if (!isPassed) return false;
  const sText = `${tr.subjectNames || ''} ${tr.trainingCourseName || ''} ${tr.trainingCourseCode || ''}`;
  return sText.includes(courseName) ||
    (courseName === 'การกำกับดูแลบริษัทประกันภัยตามระดับความเสี่ยง' && sText.includes('ระดับความเสี่ยง')) ||
    (courseName === 'การจัดการสินไหมทดแทน Non-Motor' && (sText.toLowerCase().includes('non-motor') || sText.toLowerCase().includes('nonmotor'))) ||
    (courseName === 'การประกันภัยความเสี่ยงภัยทรัพย์สิน' && sText.includes('ความเสี่ยงภัยทรัพย์สิน')) ||
    (courseName.includes('ทรัพย์สิน') && sText.includes('ทรัพย์สิน')) ||
    (courseName === 'การวางแผนเพื่อวัยเกษียณ' && sText.includes('วัยเกษียณ')) ||
    (courseName === 'การวางแผนภาษีสำหรับตัวแทนและนายหน้าประกันภัย' && sText.includes('การวางแผนภาษี')) ||
    (courseName === 'การประกันภัยต่อ' && sText.includes('การประกันภัยต่อ')) ||
    (courseName === 'จรรยาบรรณและศีลธรรมของตัวแทน/นายหน้าประกันภัย' && sText.includes('จรรยาบรรณและศีลธรรม')) ||
    (courseName === 'พระราชบัญญัติจราจรทางบก พ.ศ.2522 (แก้ไขเพิ่มเติม 2562)และการพิจารณาคดีแพ่ง/คดีอาญา จากเหตุที่เกิดจากอุบัติเหตุจราจร' && sText.includes('จราจร')) ||
    (courseName.includes('จราจร') && sText.includes('จราจร')) ||
    (courseName === 'พระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล' && (sText.includes('คุ้มครองข้อมูลส่วนบุคคล') || sText.toLowerCase().includes('pdpa'))) ||
    (courseName === 'เสนอขายถูกหลักประกันภัยเติบโต' && sText.includes('เสนอขายถูกหลัก')) ||
    (courseName === 'กฎหมายว่าด้วยการป้องกันและปราบปรามการฟอกเงินและต่อต้านการสนับสนุนทางการเงินแก่การก่อการร้าย' && sText.includes('ฟอกเงิน')) ||
    (courseName === 'กรมธรรม์ประกันภัยรถยนต์ไฟฟ้ารวมการคุ้มครองผู้ประสบภัยจากรถ' && sText.includes('รถยนต์ไฟฟ้า')) ||
    (courseName === 'พ.ร.บ.การทวงถามหนี้' && sText.includes('ทวงถามหนี้')) ||
    (courseName === 'ความเสี่ยงต่อความรับผิดในฐานะตัวแทน/นายหน้าประกันภัย' && sText.includes('ความรับผิดในฐานะตัวแทน')) ||
    (courseName === 'การตลาดยุคใหม่' && sText.includes('การตลาดยุคใหม่')) ||
    (courseName === 'รู้จักประกันภัยสุขภาพ' && sText.includes('ประกันภัยสุขภาพ')) ||
    (courseName === 'การพิจารณารับประกันภัยรถยนต์' && sText.includes('รับประกันภัยรถยนต์'));
};

// Helper: Format stamp date nicely for tooltips
const formatStampDateDisplay = (dateStr) => {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    const day = d.getDate();
    const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const month = months[d.getMonth()];
    const year = d.getFullYear() < 2500 ? d.getFullYear() + 543 : d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${day} ${month} ${year} ${hours}:${mins} น.`;
  } catch {
    return dateStr;
  }
};

export default function UserProfile({ readOnly = false } = {}) {
  const { user: authUser, token } = useAuth();
  const storedUser = (() => {
    try {
      return JSON.parse(localStorage.getItem('admin_user') || localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  })();
  const effectiveRole = (authUser?.role || storedUser?.role || '').toLowerCase();
  const canManageRemark = effectiveRole === 'superadmin' || effectiveRole.startsWith('admin');

  const [activeTab, setActiveTab] = useState('personal'); // 'personal' | 'address' | 'affiliation' | 'courses' | 'other' | 'documents' | 'password' | 'history'
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingRemark, setSavingRemark] = useState(false);
  const [remarkSaveSuccess, setRemarkSaveSuccess] = useState(false);
  const [alert, setAlert] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [uploadingDocType, setUploadingDocType] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);

  // Form State
  const [accountData, setAccountData] = useState({
    fullName: '',
    email: '',
    phone: ''
  });

  const [personData, setPersonData] = useState({
    nationId: '',
    titleTh: '',
    firstNameTh: '',
    middleNameTh: '',
    lastNameTh: '',
    titleOldTh: '',
    firstNameOldTh: '',
    lastNameOldTh: '',
    birthDate: '',
    idCardExpiry: '',
    religionId: null,
    genderId: null,
    bloodGroupId: null,
    phoneOtp: '',
    emailAlt: '',
    lineId: '',
    facebook: '',
    instagram: '',
    foodAllergy: '',
    medicalCondition: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    remark: '',
    addresses: [],
    affiliations: [],
    licenses: [],
    courses: [],
    trainings: [],
    others: [],
    registrations: []
  });

  // Password Change State
  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [showPassword, setShowPassword] = useState({
    current: false,
    new: false,
    confirm: false
  });

  // Address Mode State
  const [sameAddress, setSameAddress] = useState(true);

  // Edit History State
  const [histories, setHistories] = useState([]);
  const [selectedHistory, setSelectedHistory] = useState(null);

  // Master Data Dropdowns
  const [masterData, setMasterData] = useState({
    titles: [],
    religions: [],
    genders: [],
    bloods: [],
    provinces: [],
    courses: [],
    agentBranches: [],
    territories: [],
    expertises: [],
    companies: [],
    renewCourseCheckboxes: [],
    renewOtherOptions: []
  });

  const [districtsA, setDistrictsA] = useState([]);
  const [subDistrictsA, setSubDistrictsA] = useState([]);
  const [districtsC, setDistrictsC] = useState([]);
  const [subDistrictsC, setSubDistrictsC] = useState([]);

  const showAlert = (type, message) => {
    setAlert({ type, message });
    setTimeout(() => setAlert(null), 5000);
  };

  const getAuthHeaders = () => {
    const currentToken = token || localStorage.getItem('authToken') || localStorage.getItem('admin_token');
    return {
      'Content-Type': 'application/json',
      ...(currentToken ? { 'Authorization': `Bearer ${currentToken}` } : {})
    };
  };

  const fetchProfile = async () => {
    setLoading(true);
    try {
      const safeFetchArray = (url, opts) => 
        fetch(url, opts).then(r => r.ok ? r.json() : []).then(data => Array.isArray(data) ? data : []).catch(() => []);

      const [
        titles, religions, genders, bloods, provinces, courses, agentBranches, 
        territories, expertises, companies, renewCourseCheckboxes, renewOtherOptions, profileRes
      ] = await Promise.all([
        safeFetchArray(`${API_BASE_URL}/masterdata/titles?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/religion?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/gender?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/blood?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/provinces`),
        safeFetchArray(`${API_BASE_URL}/masterdata/renew-courses?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/agent-branches?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/territories?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/expertises?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/companies?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/renewcourse?all=true`),
        safeFetchArray(`${API_BASE_URL}/masterdata/renew-other-courses?all=true${authUser?.nationId ? `&nationId=${encodeURIComponent(authUser.nationId)}` : ''}`),
        fetch(`${API_BASE_URL}/auth/profile`, { headers: getAuthHeaders() }).then(r => r.ok ? r.json() : {}).catch(() => ({}))
      ]);

      setMasterData({
        titles: Array.isArray(titles) ? titles : [],
        religions: Array.isArray(religions) ? religions : [],
        genders: Array.isArray(genders) ? genders : [],
        bloods: Array.isArray(bloods) ? bloods : [],
        provinces: Array.isArray(provinces) ? provinces : [],
        courses: Array.isArray(courses) ? courses : [],
        agentBranches: Array.isArray(agentBranches) ? agentBranches : [],
        territories: Array.isArray(territories) ? territories : [],
        expertises: Array.isArray(expertises) ? expertises : [],
        companies: Array.isArray(companies) ? companies : [],
        renewCourseCheckboxes: Array.isArray(renewCourseCheckboxes) ? renewCourseCheckboxes : [],
        renewOtherOptions: Array.isArray(renewOtherOptions) ? renewOtherOptions : []
      });

      if (profileRes.user) {
        setAccountData({
          fullName: profileRes.user.fullName || '',
          email: profileRes.user.email || '',
          phone: profileRes.user.phone || ''
        });
      }

      if (profileRes.person) {
        const p = profileRes.person;
        const rawAddrs = p.addresses || [];
        const hasAddrC = rawAddrs.some(a => a.addressType === 'C' || a.addressType === 'M');
        setSameAddress(!hasAddrC);

        let addrs = [...rawAddrs.filter(a => a.addressType === 'A' || a.addressType === 'C' || a.addressType === 'M')];
        if (!addrs.some(a => a.addressType === 'A')) {
          addrs.push({ addressType: 'A', houseNo: '', moo: '', village: '', soi: '', road: '', provinceId: null, districtId: null, subDistrictId: null, postcode: '' });
        }
        if (!addrs.some(a => a.addressType === 'C' || a.addressType === 'M')) {
          addrs.push({ addressType: 'C', houseNo: '', moo: '', village: '', soi: '', road: '', provinceId: null, districtId: null, subDistrictId: null, postcode: '' });
        }

        const formatDate = (d) => d ? d.split('T')[0] : '';

        setPersonData({
          nationId: p.nationId || profileRes.user.nationId || '',
          titleTh: p.titleTh || '',
          firstNameTh: p.firstNameTh || '',
          middleNameTh: p.middleNameTh || '',
          lastNameTh: p.lastNameTh || '',
          titleOldTh: p.titleOldTh || '',
          firstNameOldTh: p.firstNameOldTh || '',
          lastNameOldTh: p.lastNameOldTh || '',
          birthDate: formatDate(p.birthDate),
          idCardExpiry: formatDate(p.idCardExpiry),
          religionId: p.religionId || null,
          genderId: p.genderId || null,
          bloodGroupId: p.bloodGroupId || null,
          phoneOtp: p.phoneOtp || profileRes.user.phone || '',
          emailAlt: p.emailAlt || profileRes.user.email || '',
          lineId: p.lineId || '',
          facebook: p.facebook || '',
          instagram: p.instagram || '',
          foodAllergy: p.foodAllergy || '',
          medicalCondition: p.medicalCondition || '',
          emergencyContactName: p.emergencyContactName || '',
          emergencyContactPhone: p.emergencyContactPhone || '',
          remark: p.remark || '',
          addresses: addrs,
          affiliations: p.affiliations?.length > 0 ? p.affiliations : [{ brokerType: 'agent', branchId: null, brokerCompany: '', brokerBranch: '', viriyahAgentCode: '' }],
          licenses: p.licenses?.map(l => ({
            ...l,
            licenseIssueDate: formatDate(l.licenseIssueDate),
            licenseExpiryDate: formatDate(l.licenseExpiryDate)
          })) || [{ licenseNo: '', courseType: 'agent', licenseIssueDate: '', licenseExpiryDate: '' }],
          trainingCycleResetAt: p.trainingCycleResetAt || null,
          courses: p.courses || [],
          trainings: p.trainings || [],
          others: p.others?.length > 0 ? p.others : [{ otherBusiness: '', insuranceExperienceYears: null, salesAreas: [], specialties: [], otherCompanies: [] }],
          registrations: p.registrations?.length > 0 ? p.registrations : [{ DeductionPrivilege: null, MasterDegreeStatus: null }]
        });
      }

      if (profileRes.histories) {
        setHistories(profileRes.histories);
      }

      // Fetch Documents / Images
      const targetNationId = profileRes.person?.nationId || authUser?.nationId;
      if (targetNationId) {
        try {
          const docRes = await fetch(`${API_BASE_URL}/admin/trainees/${targetNationId}/documents`, {
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
          });
          if (docRes.ok) setDocuments(await docRes.json());
        } catch (docErr) {
          console.error('Failed to load trainee documents', docErr);
        }
      }
    } catch (err) {
      console.error(err);
      showAlert('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchProfile();
  }, []);

  const addrAProvince = personData.addresses.find(a => a.addressType === 'A')?.provinceId ?? personData.addresses[0]?.provinceId;
  const addrADistrict = personData.addresses.find(a => a.addressType === 'A')?.districtId ?? personData.addresses[0]?.districtId;
  const addrCProvince = personData.addresses.find(a => a.addressType === 'C' || a.addressType === 'M')?.provinceId ?? personData.addresses[1]?.provinceId;
  const addrCDistrict = personData.addresses.find(a => a.addressType === 'C' || a.addressType === 'M')?.districtId ?? personData.addresses[1]?.districtId;

  useEffect(() => {
    if (addrAProvince) {
      fetch(`${API_BASE_URL}/masterdata/districts/${addrAProvince}`)
        .then(r => r.json())
        .then(data => setDistrictsA(Array.isArray(data) ? data : []))
        .catch(() => setDistrictsA([]));
    } else {
      setDistrictsA([]);
    }
  }, [addrAProvince]);

  useEffect(() => {
    if (addrADistrict) {
      fetch(`${API_BASE_URL}/masterdata/subdistricts/${addrADistrict}`)
        .then(r => r.json())
        .then(data => setSubDistrictsA(Array.isArray(data) ? data : []))
        .catch(() => setSubDistrictsA([]));
    } else {
      setSubDistrictsA([]);
    }
  }, [addrADistrict]);

  useEffect(() => {
    if (addrCProvince) {
      fetch(`${API_BASE_URL}/masterdata/districts/${addrCProvince}`)
        .then(r => r.json())
        .then(data => setDistrictsC(Array.isArray(data) ? data : []))
        .catch(() => setDistrictsC([]));
    } else {
      setDistrictsC([]);
    }
  }, [addrCProvince]);

  useEffect(() => {
    if (addrCDistrict) {
      fetch(`${API_BASE_URL}/masterdata/subdistricts/${addrCDistrict}`)
        .then(r => r.json())
        .then(data => setSubDistrictsC(Array.isArray(data) ? data : []))
        .catch(() => setSubDistrictsC([]));
    } else {
      setSubDistrictsC([]);
    }
  }, [addrCDistrict]);

  const handleUploadDoc = async (e, docType) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;

    const nationId = personData.nationId || authUser?.nationId;
    if (!nationId) {
      showAlert('error', 'ไม่พบรหัสประจำตัวประชาชนสำหรับอัปโหลด');
      return;
    }

    setUploadingDocType(docType);
    try {
      const prepared = await prepareImageForUpload(rawFile);

      const formData = new FormData();
      formData.append('nationalId', nationId);
      formData.append('phone', accountData.phone || personData.phoneOtp || '0000000000');
      formData.append(docType, prepared.file);

      const res = await fetch(`${API_BASE_URL}/upload`, {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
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
        showAlert('success', `อัปโหลดรูปภาพเรียบร้อยแล้ว (${notes.join(' • ')})`);
        const docRes = await fetch(`${API_BASE_URL}/admin/trainees/${nationId}/documents?_t=${Date.now()}`, {
          headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        if (docRes.ok) setDocuments(await docRes.json());
      } else {
        const errData = await res.json().catch(() => ({}));
        showAlert('error', errData.message || 'ไม่สามารถอัปโหลดรูปภาพได้');
      }
    } catch (err) {
      showAlert('error', err?.message || 'เกิดข้อผิดพลาดในการอัปโหลดรูปภาพ');
    } finally {
      setUploadingDocType(null);
      e.target.value = '';
    }
  };

  // Handlers
  const handlePersonChange = (e) => {
    const { name, value } = e.target;
    setPersonData(prev => ({ ...prev, [name]: value }));
  };

  const handleArrayChange = (e, arrayName, index) => {
    const { name, value } = e.target;
    setPersonData(prev => {
      const newArray = [...prev[arrayName]];
      newArray[index] = { ...newArray[index], [name]: value };
      return { ...prev, [arrayName]: newArray };
    });
  };

  const handleReactSelectChange = (selectedOption, actionMeta, arrayName, index, fieldName) => {
    const value = selectedOption ? selectedOption.value : null;
    setPersonData(prev => {
      const newArray = [...prev[arrayName]];
      newArray[index] = { ...newArray[index], [fieldName]: value };
      if (fieldName === 'provinceId') {
        newArray[index].districtId = null;
        newArray[index].subDistrictId = null;
        newArray[index].postcode = '';
      } else if (fieldName === 'districtId') {
        newArray[index].subDistrictId = null;
        newArray[index].postcode = '';
      } else if (fieldName === 'subDistrictId') {
        const zip = selectedOption?.zipcode || selectedOption?.zipCode || selectedOption?.postalCode || selectedOption?.postal_code || '';
        if (zip) {
          newArray[index].postcode = zip;
        }
      }
      return { ...prev, [arrayName]: newArray };
    });
  };

  const handleCopyAddress = () => {
    const addrA = personData.addresses.find(a => a.addressType === 'A') || personData.addresses[0];
    const updatedAddrs = personData.addresses.map(a => {
      if (a.addressType === 'C' || a.addressType === 'M') {
        return {
          ...a,
          houseNo: addrA.houseNo,
          moo: addrA.moo,
          village: addrA.village,
          soi: addrA.soi,
          road: addrA.road,
          provinceId: addrA.provinceId,
          districtId: addrA.districtId,
          subDistrictId: addrA.subDistrictId,
          postcode: addrA.postcode
        };
      }
      return a;
    });
    setPersonData(prev => ({ ...prev, addresses: updatedAddrs }));
    showAlert('success', 'คัดลอกข้อมูลที่อยู่ตามทะเบียนบ้านเรียบร้อยแล้ว');
  };

  const handleSameAddressChange = (isSame) => {
    setSameAddress(isSame);
    if (isSame) {
      const addrA = personData.addresses.find(a => a.addressType === 'A') || personData.addresses[0];
      if (addrA) {
        setPersonData(prev => ({
          ...prev,
          addresses: prev.addresses.map(a => {
            if (a.addressType === 'C' || a.addressType === 'M') {
              return {
                ...a,
                houseNo: addrA.houseNo,
                moo: addrA.moo,
                village: addrA.village,
                soi: addrA.soi,
                road: addrA.road,
                provinceId: addrA.provinceId,
                districtId: addrA.districtId,
                subDistrictId: addrA.subDistrictId,
                postcode: addrA.postcode
              };
            }
            return a;
          })
        }));
      }
    }
  };

  // Course Handlers
  const handleCourseTypeChange = (courseId) => {
    const selectedCourseObj = masterData?.courses?.find(c => c.id === courseId);
    const dateId = selectedCourseObj?.dateId || null;
    
    const newCourses = [{
      courseId: courseId,
      courseDateId: dateId,
      renewOtherId: null,
      nationId: personData.nationId
    }];

    setPersonData(prev => ({
      ...prev,
      courses: newCourses
    }));
  };

  const handleCourseDateChange = (dateId) => {
    const newCourses = [...(personData.courses || [])];
    if (newCourses.length === 0) {
      newCourses.push({ courseDateId: dateId, nationId: personData.nationId });
    } else {
      newCourses[0] = { ...newCourses[0], courseDateId: dateId };
    }
    setPersonData(prev => ({ ...prev, courses: newCourses }));
  };

  const handleTrainingChange = (courseId, isChecked) => {
    let newTrainings = [...(personData.trainings || [])];
    if (isChecked) {
      if (!newTrainings.some(t => t.courseId?.toString() === courseId.toString())) {
        newTrainings.push({ courseId: Number.parseInt(courseId), nationId: personData.nationId });
      }
    } else {
      newTrainings = newTrainings.filter(t => t.courseId?.toString() !== courseId.toString());
    }
    setPersonData(prev => ({ ...prev, trainings: newTrainings }));
  };

  const handleCourseSubjectChange = (otherCourseId, isChecked) => {
    const currentCourseId = personData.courses?.[0]?.courseId || null;
    let newCourses = [...(personData.courses || [])];
    
    if (isChecked) {
      if (newCourses.length === 1 && !newCourses[0].renewOtherId) {
        newCourses[0].renewOtherId = otherCourseId;
      } else if (!newCourses.some(c => c.renewOtherId === otherCourseId)) {
        newCourses.push({
          courseId: currentCourseId,
          courseDateId: null,
          renewOtherId: otherCourseId,
          nationId: personData.nationId
        });
      }
    } else {
      newCourses = newCourses.filter(c => c.renewOtherId !== otherCourseId);
      if (newCourses.length === 0) {
        newCourses.push({
          courseId: currentCourseId,
          courseDateId: null,
          renewOtherId: null,
          nationId: personData.nationId
        });
      }
    }
    setPersonData(prev => ({ ...prev, courses: newCourses }));
  };

  const handleRegistrationChange = (e, field) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    const newRegs = [...(personData.registrations || [])];
    if (newRegs.length === 0) newRegs.push({});
    const camelField = field.charAt(0).toLowerCase() + field.slice(1);
    const pascalField = field.charAt(0).toUpperCase() + field.slice(1);
    newRegs[0][camelField] = value;
    newRegs[0][pascalField] = value;
    setPersonData(prev => ({ ...prev, registrations: newRegs }));
  };

  // Other Handlers
  const handleOtherChange = (e, field) => {
    const value = e.target.value;
    const newOthers = [...(personData.others || [])];
    if (newOthers.length === 0) newOthers.push({ salesAreas: [], specialties: [], otherCompanies: [] });
    newOthers[0][field] = value;
    setPersonData(prev => ({ ...prev, others: newOthers }));
  };

  const handleOtherCheckboxChange = (collectionName, idField, idValue, isChecked) => {
    const newOthers = [...(personData.others || [])];
    if (newOthers.length === 0) newOthers.push({ salesAreas: [], specialties: [], otherCompanies: [] });
    
    let currentList = newOthers[0][collectionName] || [];
    if (isChecked) {
      if (!currentList.some(item => item[idField]?.toString() === idValue.toString())) {
        currentList.push({ [idField]: Number.parseInt(idValue), nationId: personData.nationId });
      }
    } else {
      currentList = currentList.filter(item => item[idField]?.toString() !== idValue.toString());
    }
    
    newOthers[0][collectionName] = currentList;
    setPersonData(prev => ({ ...prev, others: newOthers }));
  };

  const validateForm = (data, master) => {
    const errors = [];

    // 1. ข้อมูลส่วนบุคคล
    if (!data.firstNameTh?.trim()) errors.push({ tab: 'personal', msg: 'กรุณากรอกชื่อ (ภาษาไทย)' });
    if (!data.lastNameTh?.trim()) errors.push({ tab: 'personal', msg: 'กรุณากรอกนามสกุล (ภาษาไทย)' });
    
    // Validate Birth Date (Age >= 20)
    if (!data.birthDate) {
      errors.push({ tab: 'personal', msg: 'กรุณาระบุวัน/เดือน/ปี เกิด' });
    } else {
      const birthDate = new Date(data.birthDate);
      const today = new Date();
      let age = today.getFullYear() - birthDate.getFullYear();
      const m = today.getMonth() - birthDate.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
        age--;
      }
      if (age < 20) {
        errors.push({ tab: 'personal', msg: 'วัน/เดือน/ปี เกิด คำนวณแล้วต้องมีอายุ 20 ปีขึ้นไป (ผู้สมัครต้องมีอายุ 20 ปีบริบูรณ์ขึ้นไป)' });
      }
    }

    // Validate ID Card Expiry (Expiry > Today)
    if (!data.idCardExpiry) {
      errors.push({ tab: 'personal', msg: 'กรุณาระบุวันหมดอายุบัตรประชาชน' });
    } else {
      const expiryDate = new Date(data.idCardExpiry);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (expiryDate <= today) {
        errors.push({ tab: 'personal', msg: 'วันหมดอายุบัตรประชาชนต้องมากกว่าวันที่ปัจจุบัน (บัตรประชาชนต้องยังไม่หมดอายุ)' });
      }
    }

    if (!data.genderId) errors.push({ tab: 'personal', msg: 'กรุณาเลือกเพศ' });
    if (!data.religionId) errors.push({ tab: 'personal', msg: 'กรุณาเลือกศาสนา' });
    if (!data.bloodGroupId) errors.push({ tab: 'personal', msg: 'กรุณาเลือกกรุ๊ปเลือด' });

    const phone = data.phoneOtp || accountData.phone;
    if (!phone?.trim()) {
      errors.push({ tab: 'personal', msg: 'กรุณากรอกเบอร์โทรศัพท์มือถือ' });
    } else if (!/^\d{10}$/.test(phone.replace(/\D/g, ''))) {
      errors.push({ tab: 'personal', msg: 'เบอร์โทรศัพท์มือถือต้องเป็นตัวเลข 10 หลัก' });
    }

    const email = data.emailAlt || accountData.email;
    if (!email?.trim()) {
      errors.push({ tab: 'personal', msg: 'กรุณากรอกอีเมล' });
    } else if (!/^[^\s@]+@[^\s@.]+\.[^\s@.]+$/.test(email.trim())) {
      errors.push({ tab: 'personal', msg: 'รูปแบบอีเมลไม่ถูกต้อง' });
    }

    if (!data.emergencyContactName?.trim()) errors.push({ tab: 'personal', msg: 'กรุณากรอกชื่อผู้ติดต่อฉุกเฉิน' });
    if (!data.emergencyContactPhone?.trim()) {
      errors.push({ tab: 'personal', msg: 'กรุณากรอกเบอร์โทรผู้ติดต่อฉุกเฉิน' });
    } else if (!/^\d{9,10}$/.test(data.emergencyContactPhone.replace(/\D/g, ''))) {
      errors.push({ tab: 'personal', msg: 'เบอร์โทรผู้ติดต่อฉุกเฉินต้องเป็นตัวเลข 9-10 หลัก' });
    }

    // 2. ข้อมูลที่อยู่
    const addrA = data.addresses?.find(a => a.addressType === 'A') || data.addresses?.[0];
    if (!addrA?.houseNo?.trim()) errors.push({ tab: 'address', msg: 'กรุณากรอกบ้านเลขที่ (ที่อยู่ตามทะเบียนบ้าน)' });
    if (!addrA?.provinceId) errors.push({ tab: 'address', msg: 'กรุณาเลือกจังหวัด (ที่อยู่ตามทะเบียนบ้าน)' });
    if (!addrA?.postcode?.trim() || !/^\d{5}$/.test(addrA.postcode.toString().trim())) errors.push({ tab: 'address', msg: 'กรุณาระบุรหัสไปรษณีย์ 5 หลัก (ที่อยู่ตามทะเบียนบ้าน)' });

    if (!sameAddress) {
      const addrC = data.addresses?.find(a => a.addressType === 'C' || a.addressType === 'M') || data.addresses?.[1];
      if (!addrC?.houseNo?.trim()) errors.push({ tab: 'address', msg: 'กรุณากรอกบ้านเลขที่ (ที่อยู่จัดส่งเอกสาร)' });
      if (!addrC?.provinceId) errors.push({ tab: 'address', msg: 'กรุณาเลือกจังหวัด (ที่อยู่จัดส่งเอกสาร)' });
      if (!addrC?.postcode?.trim() || !/^\d{5}$/.test(addrC.postcode.toString().trim())) errors.push({ tab: 'address', msg: 'กรุณาระบุรหัสไปรษณีย์ 5 หลัก (ที่อยู่จัดส่งเอกสาร)' });
    }

    // 3. สังกัด & ใบอนุญาต
    const affil = data.affiliations?.[0] || {};
    const lic = data.licenses?.[0] || {};
    if (!affil.branchId) errors.push({ tab: 'affiliation', msg: 'กรุณาเลือกสังกัดสาขาวิริยะ' });
    
    if (!affil.viriyahAgentCode?.trim()) {
      errors.push({ tab: 'affiliation', msg: 'กรุณากรอกรหัสที่มีสัญญากับ บมจ.วิริยะประกันภัย (5 หลัก)' });
    } else if (!/^\d{5}$/.test(affil.viriyahAgentCode.trim())) {
      errors.push({ tab: 'affiliation', msg: 'รหัสตัวแทนวิริยะต้องเป็นตัวเลข 5 หลัก' });
    }

    if (affil.brokerType === 'corporate' && !affil.brokerCompany?.trim()) {
      errors.push({ tab: 'affiliation', msg: 'กรุณาระบุข้อมูลสังกัดบริษัทโบรกเกอร์' });
    }

    // ตรวจสอบหลักสูตรและการต่ออายุ
    const courseId = data.courses?.[0]?.courseId;
    const selectedCourse = master?.courses?.find(c => c.id === courseId);
    const isRenewal = selectedCourse?.courseName?.includes('ต่อ') || ['2', '3', '4', '6', '7', '8', '9', '10'].includes(courseId?.toString());

    if (isRenewal) {
      if (!lic.licenseNo?.trim()) {
        errors.push({ tab: 'affiliation', msg: 'คอร์สขอต่อใบอนุญาตต้องระบุ "เลขที่ใบอนุญาต" (10 หลัก)' });
      } else if (!/^\d{10}$/.test(lic.licenseNo.trim())) {
        errors.push({ tab: 'affiliation', msg: 'เลขที่ใบอนุญาตต้องเป็นตัวเลข 10 หลัก' });
      } else if (!/^\d{2}(02|04|06)\d{6}$/.test(lic.licenseNo.trim())) {
        errors.push({ tab: 'affiliation', msg: 'เลขที่ใบอนุญาตในหลักที่ 3 และ 4 ต้องเป็น 02, 04 หรือ 06 เท่านั้น' });
      }

      if (!lic.licenseExpiryDate) {
        errors.push({ tab: 'affiliation', msg: 'คอร์สขอต่อใบอนุญาตต้องระบุ "วันหมดอายุใบอนุญาต"' });
      } else {
        const expDate = new Date(lic.licenseExpiryDate);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (expDate <= today) {
          errors.push({ tab: 'affiliation', msg: 'วันที่บัตรหมดอายุต้องมากกว่าวันปัจจุบัน (บัตรต้องยังไม่หมดอายุ)' });
        }
      }
    } else {
      if (lic.licenseNo?.trim()) {
        if (!/^\d{10}$/.test(lic.licenseNo.trim())) {
          errors.push({ tab: 'affiliation', msg: 'เลขที่ใบอนุญาตต้องเป็นตัวเลข 10 หลัก' });
        } else if (!/^\d{2}(02|04|06)\d{6}$/.test(lic.licenseNo.trim())) {
          errors.push({ tab: 'affiliation', msg: 'เลขที่ใบอนุญาตในหลักที่ 3 และ 4 ต้องเป็น 02, 04 หรือ 06 เท่านั้น' });
        }
        if (lic.licenseExpiryDate) {
          const expDate = new Date(lic.licenseExpiryDate);
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          if (expDate <= today) {
            errors.push({ tab: 'affiliation', msg: 'วันที่บัตรหมดอายุต้องมากกว่าวันปัจจุบัน (บัตรต้องยังไม่หมดอายุ)' });
          }
        }
      }
    }

    // 4. หลักสูตรที่อบรม
    // อนุญาตให้บันทึกได้แม้ว่าจะเคลียร์วิชาลงทะเบียนออกทั้งหมดก็ตาม เพื่อรองรับกรณีที่อบรมผ่านแล้ว
    if (courseId) {
      const isComplex = selectedCourse && selectedCourse.dateId === null;
      if (isComplex) {
        const deduction = data.registrations?.[0]?.DeductionPrivilege;
        const degStatus = data.registrations?.[0]?.MasterDegreeStatus;
        if (deduction?.includes('MasterDegree') && !degStatus) {
          errors.push({ tab: 'courses', msg: 'กรณีสำเร็จการศึกษาปริญญาโท กรุณาระบุสถานะการยื่นเอกสารลดหย่อน' });
        }
      }
    }

    return errors;
  };

  // Save Profile
  const handleSaveProfile = async (e) => {
    e?.preventDefault();

    // Run Validation
    const validationErrors = validateForm(personData, masterData);
    if (validationErrors.length > 0) {
      setActiveTab(validationErrors[0].tab);
      showAlert('error', `⚠️ ข้อมูลไม่ถูกต้อง: ${validationErrors[0].msg}`);
      return;
    }

    setSaving(true);
    try {
      const addrA = personData.addresses?.find(a => a.addressType === 'A') || personData.addresses?.[0];
      const addrC = personData.addresses?.find(a => a.addressType === 'C' || a.addressType === 'M') || personData.addresses?.[1];

      const finalAddresses = [];
      if (addrA) {
        finalAddresses.push({ ...addrA, addressType: 'A' });
      }
      if (!sameAddress && addrC) {
        finalAddresses.push({ ...addrC, addressType: 'C' });
      }

      const finalFullName = `${personData.titleTh || ''}${personData.firstNameTh || ''} ${personData.lastNameTh || ''}`.trim()
        || `${personData.firstNameTh || ''} ${personData.lastNameTh || ''}`.trim()
        || accountData.fullName
        || authUser?.username;

      const payload = {
        fullName: finalFullName,
        phone: accountData.phone || personData.phoneOtp,
        email: accountData.email || personData.emailAlt,
        personData: {
          ...personData,
          addresses: finalAddresses,
          birthDate: personData.birthDate ? new Date(personData.birthDate).toISOString() : null,
          idCardExpiry: personData.idCardExpiry ? new Date(personData.idCardExpiry).toISOString() : null,
          licenses: personData.licenses.map(l => ({
            ...l,
            licenseIssueDate: l.licenseIssueDate ? new Date(l.licenseIssueDate).toISOString() : null,
            licenseExpiryDate: l.licenseExpiryDate ? new Date(l.licenseExpiryDate).toISOString() : null
          }))
        }
      };

      const res = await fetch(`${API_BASE_URL}/auth/profile`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        let errMsg = data.message;
        if (!errMsg && data.errors) {
          errMsg = Object.values(data.errors).flat().join(', ');
        }
        throw new Error(errMsg || 'บันทึกข้อมูลไม่สำเร็จ');
      }

      setAccountData(prev => ({
        ...prev,
        fullName: finalFullName
      }));

      try {
        const stored = JSON.parse(localStorage.getItem('authUser') || '{}');
        localStorage.setItem('authUser', JSON.stringify({ ...stored, fullName: finalFullName }));
      } catch {}

      showAlert('success', 'บันทึกข้อมูลและประวัติการแก้ไขสำเร็จ (History Saved)');
      void fetchProfile();
    } catch (err) {
      showAlert('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRemarkOnly = async () => {
    if (!canManageRemark) return;
    const nId = personData.nationId || authUser?.nationId;
    if (!nId) return;
    setSavingRemark(true);
    setRemarkSaveSuccess(false);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/trainees/${nId}/remark`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ remark: personData.remark || '' })
      });
      if (res.ok) {
        setRemarkSaveSuccess(true);
        showAlert('success', 'บันทึกหมายเหตุเรียบร้อยแล้ว');
        setTimeout(() => setRemarkSaveSuccess(false), 4000);
      } else {
        const err = await res.json().catch(() => ({}));
        showAlert('error', err.message || 'บันทึกหมายเหตุไม่สำเร็จ');
      }
    } catch (e) {
      showAlert('error', e.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSavingRemark(false);
    }
  };

  // Change Password
  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!passwordData.currentPassword || !passwordData.newPassword) {
      showAlert('error', 'กรุณากรอกรหัสผ่านปัจจุบันและรหัสผ่านใหม่');
      return;
    }
    if (passwordData.newPassword.length < 4) {
      showAlert('error', 'รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 4 ตัวอักษร');
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      showAlert('error', 'รหัสผ่านใหม่และการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/change-password`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          currentPassword: passwordData.currentPassword,
          newPassword: passwordData.newPassword
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'เปลี่ยนรหัสผ่านไม่สำเร็จ');
      }

      showAlert('success', 'เปลี่ยนรหัสผ่านสำเร็จเรียบร้อยแล้ว');
      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      void fetchProfile();
    } catch (err) {
      showAlert('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 text-primary animate-spin" />
          <span className="text-sm font-medium text-slate-500">กำลังโหลดข้อมูลโปรไฟล์ส่วนตัว...</span>
        </div>
      </div>
    );
  }

  const currentCourseType = personData.courses?.[0]?.courseId;
  const selectedCourseObj = masterData?.courses?.find(c => c.id === currentCourseType);
  const isComplexCourse = selectedCourseObj && selectedCourseObj.dateId === null;
  const showDeductionPrivilege = currentCourseType === 9 || currentCourseType === 10 || currentCourseType === '9' || currentCourseType === '10';

  const deductionVal = personData.registrations?.[0]?.DeductionPrivilege || personData.registrations?.[0]?.deductionPrivilege || '';
  const isDeductionMaster = deductionVal === 'Y' || deductionVal.includes('MasterDegree') || deductionVal.includes('ปริญญาโท') || deductionVal.includes('สำเร็จการศึกษา');
  const masterStatusVal = personData.registrations?.[0]?.MasterDegreeStatus || personData.registrations?.[0]?.masterDegreeStatus || '';
  const isMasterStatusSubmitted = masterStatusVal === 'เคยยื่นเอกสาร' || masterStatusVal === 'ปริญญาโท' || (isDeductionMaster && !masterStatusVal.includes('ไม่เคย'));

  const isCoursePassed = (course, pData) => {
    if (!course) return false;
    const cName = course.courseName || '';

    // Only apply to ขอรับ / ขอต่อ 1 / ขอต่อ 2 / ขอต่อ 3 (exclude 4 เป็นต้นไป)
    if (cName.includes('4 เป็นต้นไป')) return false;

    const isBasicCourse = 
      cName.includes('ขอรับ') || 
      (cName.includes('ขอต่อ') && (
        cName.includes('1') || cName.includes('2') || cName.includes('3')
      ));

    if (!isBasicCourse) return false;

    // 1. Check if person is registered for this course and confirmed === true
    const isRegisteredForThis = pData?.courses?.some(c => Number(c.courseId) === Number(course.id));
    const isConfirmed = pData?.registrations?.some(r => r.confirmed === true || r.confirmed === 1 || r.confirmed === 'true');
    if (isRegisteredForThis && isConfirmed) {
      return true;
    }

    // 2. Check trainingResults
    const trainingResults = pData?.trainingResults || [];
    const cid = Number(course.id);
    const isBroker = cName.includes('นายหน้า');
    const isAgent = cName.includes('ตัวแทน') && !isBroker;

    return trainingResults.some(tr => {
      const status = (tr.trainingStatus || '').trim();
      if (!status.startsWith('ผ่าน') && !status.startsWith('อนุมัติ')) return false;

      const code = (tr.trainingCourseCode || '').trim();
      const name = (tr.trainingCourseName || '').trim();

      if (cid === 1 || (isAgent && cName.includes('ขอรับ'))) {
        if (code.includes('ตว0') || name.includes('ตว.0') || name.includes('ตว0')) return true;
      }
      if (cid === 2 || (isAgent && cName.includes('1'))) {
        if (code.includes('ตว1') || name.includes('ตว.1') || name.includes('ตว1')) return true;
      }
      if (cid === 3 || (isAgent && cName.includes('2'))) {
        if (code.includes('ตว2') || name.includes('ตว.2') || name.includes('ตว2')) return true;
      }
      if (cid === 4 || (isAgent && cName.includes('3'))) {
        if (code.includes('ตว3') || name.includes('ตว.3') || name.includes('ตว3')) return true;
      }
      if (cid === 5 || (isBroker && cName.includes('ขอรับ'))) {
        if (code.includes('นว0') || name.includes('นว.0') || name.includes('นว0')) return true;
      }
      if (cid === 6 || (isBroker && cName.includes('1'))) {
        if (code.includes('นว1') || name.includes('นว.1') || name.includes('นว1')) return true;
      }
      if (cid === 7 || (isBroker && cName.includes('2'))) {
        if (code.includes('นว2') || name.includes('นว.2') || name.includes('นว2')) return true;
      }
      if (cid === 8 || (isBroker && cName.includes('3'))) {
        if (code.includes('นว3') || name.includes('นว.3') || name.includes('นว3')) return true;
      }

      if (name.includes(cName)) return true;

      return false;
    });
  };

  const thaiName = `${personData.titleTh || ''}${personData.firstNameTh || ''} ${personData.lastNameTh || ''}`.trim()
    || `${personData.firstNameTh || ''} ${personData.lastNameTh || ''}`.trim();
  const displayedFullName = thaiName || accountData.fullName || authUser?.username || 'ผู้ใช้งาน';

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 animate-in fade-in duration-200">
      {/* Alert Banner */}
      {alert && (
        <div className={`p-4 rounded-xl flex items-center gap-3 shadow-md transition-all ${
          alert.type === 'success' ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-800 border border-red-200'
        }`}>
          {alert.type === 'success' ? <CheckCircle2 className="w-5 h-5 text-green-600" /> : <AlertCircle className="w-5 h-5 text-red-600" />}
          <span className="text-sm font-semibold">{alert.message}</span>
        </div>
      )}

      {/* Header Profile Card */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary to-[#002882] text-white flex items-center justify-center text-2xl font-black shadow-md">
            {(displayedFullName || 'U').charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">{displayedFullName}</h1>
              <span className="bg-blue-100 text-blue-800 text-xs px-2.5 py-0.5 rounded-full font-bold">
                {authUser?.role || 'Applicant'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-3 flex-wrap">
              <span><strong>Username:</strong> {authUser?.username}</span>
              <span><strong>เลขบัตรประชาชน:</strong> {personData.nationId || '-'}</span>
              <span><strong>อีเมล:</strong> {accountData.email || '-'}</span>
            </p>
          </div>
        </div>

        <button
          onClick={handleSaveProfile}
          disabled={saving}
          className="inline-flex items-center gap-2 bg-primary hover:bg-[#002882] text-white px-5 py-2.5 rounded-xl font-bold text-sm shadow-md transition-all disabled:opacity-50"
        >
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          บันทึกการเปลี่ยนแปลงทั้งหมด
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex border-b border-slate-200 bg-white px-4 rounded-2xl shadow-sm overflow-x-auto gap-1">
        <button
          onClick={() => setActiveTab('personal')}
          className={`py-3 px-4 text-sm font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
            activeTab === 'personal' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <User className="w-4 h-4" /> 1. ข้อมูลส่วนบุคคล & บัญชี
        </button>

        <button
          onClick={() => setActiveTab('address')}
          className={`py-3 px-4 text-sm font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
            activeTab === 'address' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <MapPin className="w-4 h-4" /> 2. ที่อยู่ (Addresses)
        </button>

        <button
          onClick={() => setActiveTab('affiliation')}
          className={`py-3 px-4 text-sm font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
            activeTab === 'affiliation' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Briefcase className="w-4 h-4" /> 3. สังกัด & ใบอนุญาต
        </button>

        <button
          onClick={() => setActiveTab('courses')}
          className={`py-3 px-4 text-sm font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
            activeTab === 'courses' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <BookOpen className="w-4 h-4" /> 4. หลักสูตร & วิชาที่เลือก
        </button>

        <button
          onClick={() => setActiveTab('other')}
          className={`py-3 px-4 text-sm font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
            activeTab === 'other' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Award className="w-4 h-4" /> 5. ข้อมูลอื่นๆ & ธุรกิจ
        </button>

        <button
          onClick={() => setActiveTab('documents')}
          className={`py-3 px-4 text-sm font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
            activeTab === 'documents' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Image className="w-4 h-4" /> 6. รูปภาพ & เอกสาร
        </button>

        <button
          onClick={() => setActiveTab('password')}
          className={`py-3 px-4 text-sm font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
            activeTab === 'password' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Lock className="w-4 h-4" /> เปลี่ยนรหัสผ่าน
        </button>

        <button
          onClick={() => setActiveTab('history')}
          className={`py-3 px-4 text-sm font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
            activeTab === 'history' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <History className="w-4 h-4" /> ประวัติการแก้ไข
          {histories.length > 0 && (
            <span className="bg-slate-100 text-slate-700 text-xs px-2 py-0.5 rounded-full font-mono font-bold">
              {histories.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: PERSONAL INFO */}
      {activeTab === 'personal' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {canManageRemark && (
            <div className="bg-white rounded-2xl p-6 border border-amber-200 shadow-sm space-y-3 bg-amber-50/20">
              <div className="flex items-center justify-between">
                <label className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-amber-600" /> หมายเหตุ
                  <span className="text-xs font-normal text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                    เฉพาะ Super Admin / Admin
                  </span>
                </label>
                <button
                  type="button"
                  onClick={handleSaveRemarkOnly}
                  disabled={savingRemark}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white rounded-lg text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
                  title="บันทึกหมายเหตุทันที"
                >
                  {savingRemark ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> กำลังบันทึก...
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" /> บันทึกหมายเหตุ
                    </>
                  )}
                </button>
              </div>
              <textarea
                name="remark"
                rows={3}
                value={personData.remark || ''}
                onChange={handlePersonChange}
                placeholder="กรอกหมายเหตุเกี่ยวกับผู้ใช้งาน/ผู้สมัคร..."
                className="w-full px-4 py-2.5 bg-white border border-amber-300 rounded-xl text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 transition-all resize-y shadow-inner"
              />
              {remarkSaveSuccess && (
                <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5 animate-in fade-in">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> บันทึกหมายเหตุเรียบร้อยแล้ว
                </p>
              )}
            </div>
          )}

          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h2 className="text-base font-bold text-slate-800 border-b pb-3 flex items-center gap-2">
              <User className="w-5 h-5 text-primary" /> ข้อมูลส่วนบุคคลพื้นฐาน
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">เลขประจำตัวประชาชน (Readonly)</span>
                <input
                  type="text"
                  value={personData.nationId}
                  disabled
                  className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-sm font-mono text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">คำนำหน้า (ไทย)</span>
                <select
                  name="titleTh"
                  value={masterData.titles.find(t => t.name === personData.titleTh || t.id?.toString() === personData.titleTh?.toString())?.id?.toString() || personData.titleTh || ''}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:ring-2 focus:ring-primary focus:outline-none"
                >
                  <option value="">-- เลือกคำนำหน้า --</option>
                  {masterData.titles.map(t => (
                    <option key={t.id} value={t.id.toString()}>{t.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">ชื่อ (ภาษาไทย)</span>
                <input
                  type="text"
                  name="firstNameTh"
                  value={personData.firstNameTh}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">นามสกุล (ภาษาไทย)</span>
                <input
                  type="text"
                  name="lastNameTh"
                  value={personData.lastNameTh}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <ThaiDatePicker
                  label="วัน/เดือน/ปี เกิด"
                  id="birthDate"
                  name="birthDate"
                  value={personData.birthDate}
                  onChange={handlePersonChange}
                  inputClassName="!py-2 !text-sm !rounded-xl !border-slate-300"
                />
              </div>

              <div>
                <ThaiDatePicker
                  label="วันหมดอายุบัตรประชาชน"
                  id="idCardExpiry"
                  name="idCardExpiry"
                  value={personData.idCardExpiry || ''}
                  onChange={handlePersonChange}
                  inputClassName="!py-2 !text-sm !rounded-xl !border-slate-300"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">เพศ</span>
                <select
                  name="genderId"
                  value={personData.genderId || ''}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:ring-2 focus:ring-primary focus:outline-none"
                >
                  <option value="">-- เลือกเพศ --</option>
                  {masterData.genders.map(g => (
                    <option key={g.id} value={g.id.toString()}>{g.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">ศาสนา</span>
                <select
                  name="religionId"
                  value={personData.religionId || ''}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:ring-2 focus:ring-primary focus:outline-none"
                >
                  <option value="">-- เลือกศาสนา --</option>
                  {masterData.religions.map(r => (
                    <option key={r.id} value={r.id.toString()}>{r.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">กรุ๊ปเลือด</span>
                <select
                  name="bloodGroupId"
                  value={personData.bloodGroupId || ''}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:ring-2 focus:ring-primary focus:outline-none"
                >
                  <option value="">-- เลือกกรุ๊ปเลือด --</option>
                  {masterData.bloods.map(b => (
                    <option key={b.id} value={b.id.toString()}>{b.name}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-800 border-b pb-3 flex items-center gap-2">
              <Phone className="w-4 h-4 text-primary" /> ข้อมูลการติดต่อ & โซเชียล
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">เบอร์โทรศัพท์ (มือถือ)</span>
                <input
                  type="text"
                  value={accountData.phone}
                  onChange={e => {
                    setAccountData({ ...accountData, phone: e.target.value });
                    setPersonData({ ...personData, phoneOtp: e.target.value });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">อีเมล (Email)</span>
                <input
                  type="email"
                  value={accountData.email}
                  onChange={e => {
                    setAccountData({ ...accountData, email: e.target.value });
                    setPersonData({ ...personData, emailAlt: e.target.value });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">Line ID</span>
                <input
                  type="text"
                  name="lineId"
                  value={personData.lineId}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">Facebook</span>
                <input
                  type="text"
                  name="facebook"
                  value={personData.facebook}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">Instagram</span>
                <input
                  type="text"
                  name="instagram"
                  value={personData.instagram}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">ผู้ติดต่อฉุกเฉิน (ชื่อ-สกุล)</span>
                <input
                  type="text"
                  name="emergencyContactName"
                  value={personData.emergencyContactName}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">เบอร์ผู้ติดต่อฉุกเฉิน</span>
                <input
                  type="text"
                  name="emergencyContactPhone"
                  value={personData.emergencyContactPhone}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">แพ้อาหาร / ข้อจำกัด</span>
                <input
                  type="text"
                  name="foodAllergy"
                  value={personData.foodAllergy}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">โรคประจำตัว</span>
                <input
                  type="text"
                  name="medicalCondition"
                  value={personData.medicalCondition}
                  onChange={handlePersonChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ADDRESSES */}
      {activeTab === 'address' && (() => {
        const idxA = personData.addresses.findIndex(a => a.addressType === 'A');
        const idxC = personData.addresses.findIndex(a => a.addressType === 'C' || a.addressType === 'M');
        const actualIdxA = idxA !== -1 ? idxA : 0;
        const actualIdxC = idxC !== -1 ? idxC : 1;
        const addrA = personData.addresses[actualIdxA] || {};
        const addrC = personData.addresses[actualIdxC] || {};

        return (
          <div className="space-y-4 animate-in fade-in duration-150">
            {/* 1. ที่อยู่ตามทะเบียนบ้าน */}
            <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
              <div className="flex justify-between items-center border-b pb-3">
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-primary" /> ที่อยู่ตามทะเบียนบ้าน
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">บ้านเลขที่ <span className="text-red-500">*</span></span>
                  <input
                    type="text"
                    name="houseNo"
                    value={addrA.houseNo || ''}
                    onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">หมู่ที่</span>
                  <input
                    type="text"
                    name="moo"
                    value={addrA.moo || ''}
                    onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">หมู่บ้าน / อาคาร</span>
                  <input
                    type="text"
                    name="village"
                    value={addrA.village || ''}
                    onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">ซอย</span>
                  <input
                    type="text"
                    name="soi"
                    value={addrA.soi || ''}
                    onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">ถนน</span>
                  <input
                    type="text"
                    name="road"
                    value={addrA.road || ''}
                    onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">จังหวัด <span className="text-red-500">*</span></span>
                  <Select
                    options={masterData.provinces.map(p => ({ value: p.provinceId, label: p.provinceThai }))}
                    value={masterData.provinces.filter(p => p.provinceId === addrA.provinceId).map(p => ({ value: p.provinceId, label: p.provinceThai }))[0] || null}
                    onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxA, 'provinceId')}
                    placeholder="เลือกจังหวัด..."
                    isClearable
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">อำเภอ/เขต <span className="text-red-500">*</span></span>
                  <Select
                    options={districtsA.map(d => ({ value: d.districtId, label: d.districtThai }))}
                    value={districtsA.filter(d => d.districtId === addrA.districtId).map(d => ({ value: d.districtId, label: d.districtThai }))[0] || null}
                    onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxA, 'districtId')}
                    placeholder={addrA.provinceId ? "เลือกอำเภอ/เขต..." : "กรุณาเลือกจังหวัดก่อน"}
                    isDisabled={!addrA.provinceId}
                    isClearable
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">ตำบล/แขวง <span className="text-red-500">*</span></span>
                  <Select
                    options={subDistrictsA.map(s => ({ value: s.subDistrictId, label: s.subDistrictThai, zipcode: s.zipcode }))}
                    value={subDistrictsA.filter(s => s.subDistrictId === addrA.subDistrictId).map(s => ({ value: s.subDistrictId, label: s.subDistrictThai, zipcode: s.zipcode }))[0] || null}
                    onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxA, 'subDistrictId')}
                    placeholder={addrA.districtId ? "เลือกตำบล/แขวง..." : "กรุณาเลือกอำเภอก่อน"}
                    isDisabled={!addrA.districtId}
                    isClearable
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">รหัสไปรษณีย์ <span className="text-red-500">*</span></span>
                  <input
                    type="text"
                    name="postcode"
                    value={addrA.postcode || ''}
                    onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
                  />
                </div>
              </div>
            </div>

            {/* 2. ที่อยู่สำหรับจัดส่งเอกสาร */}
            <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center border-b pb-3 gap-2">
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-primary" /> ที่อยู่สำหรับจัดส่งเอกสาร
                </h3>
              </div>

              {/* Radio selection */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className={`flex items-center gap-3 p-3.5 border rounded-xl cursor-pointer transition-all ${sameAddress ? 'border-primary bg-blue-50/50 text-primary ring-1 ring-primary/20 shadow-xs' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                  <input 
                    type="radio" 
                    name="sameAddressChoice"
                    className="w-4 h-4 text-primary focus:ring-primary accent-primary"
                    checked={sameAddress}
                    onChange={() => handleSameAddressChange(true)}
                  />
                  <span className="font-bold text-sm">ใช้ที่อยู่เดียวกับที่อยู่ตามทะเบียนบ้าน</span>
                </label>

                <label className={`flex items-center gap-3 p-3.5 border rounded-xl cursor-pointer transition-all ${!sameAddress ? 'border-primary bg-blue-50/50 text-primary ring-1 ring-primary/20 shadow-xs' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                  <input 
                    type="radio" 
                    name="sameAddressChoice"
                    className="w-4 h-4 text-primary focus:ring-primary accent-primary"
                    checked={!sameAddress}
                    onChange={() => handleSameAddressChange(false)}
                  />
                  <span className="font-bold text-sm">ระบุที่อยู่จัดส่งเอกสารใหม่</span>
                </label>
              </div>

              {sameAddress ? (
                <div className="p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-sm text-slate-600 flex items-center gap-3">
                  <div className="p-2 bg-blue-100 text-primary rounded-lg shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-slate-700">ใช้ที่อยู่เดียวกับที่อยู่ตามทะเบียนบ้าน</div>
                    <div className="text-xs text-slate-500 mt-0.5">ระบบจะใช้ที่อยู่ตามทะเบียนบ้านที่ระบุด้านบนเป็นที่อยู่สำหรับจัดส่งเอกสารโดยอัตโนมัติ</div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 pt-2">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleCopyAddress}
                      className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-3 py-1.5 rounded-lg transition-all"
                    >
                      📋 คัดลอกจากที่อยู่ตามทะเบียนบ้าน
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">บ้านเลขที่ <span className="text-red-500">*</span></span>
                      <input
                        type="text"
                        name="houseNo"
                        value={addrC.houseNo || ''}
                        onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">หมู่ที่</span>
                      <input
                        type="text"
                        name="moo"
                        value={addrC.moo || ''}
                        onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">หมู่บ้าน / อาคาร</span>
                      <input
                        type="text"
                        name="village"
                        value={addrC.village || ''}
                        onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">ซอย</span>
                      <input
                        type="text"
                        name="soi"
                        value={addrC.soi || ''}
                        onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">ถนน</span>
                      <input
                        type="text"
                        name="road"
                        value={addrC.road || ''}
                        onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">จังหวัด <span className="text-red-500">*</span></span>
                      <Select
                        options={masterData.provinces.map(p => ({ value: p.provinceId, label: p.provinceThai }))}
                        value={masterData.provinces.filter(p => p.provinceId === addrC.provinceId).map(p => ({ value: p.provinceId, label: p.provinceThai }))[0] || null}
                        onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxC, 'provinceId')}
                        placeholder="เลือกจังหวัด..."
                        isClearable
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">อำเภอ/เขต <span className="text-red-500">*</span></span>
                      <Select
                        options={districtsC.map(d => ({ value: d.districtId, label: d.districtThai }))}
                        value={districtsC.filter(d => d.districtId === addrC.districtId).map(d => ({ value: d.districtId, label: d.districtThai }))[0] || null}
                        onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxC, 'districtId')}
                        placeholder={addrC.provinceId ? "เลือกอำเภอ/เขต..." : "กรุณาเลือกจังหวัดก่อน"}
                        isDisabled={!addrC.provinceId}
                        isClearable
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">ตำบล/แขวง <span className="text-red-500">*</span></span>
                      <Select
                        options={subDistrictsC.map(s => ({ value: s.subDistrictId, label: s.subDistrictThai, zipcode: s.zipcode }))}
                        value={subDistrictsC.filter(s => s.subDistrictId === addrC.subDistrictId).map(s => ({ value: s.subDistrictId, label: s.subDistrictThai, zipcode: s.zipcode }))[0] || null}
                        onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxC, 'subDistrictId')}
                        placeholder={addrC.districtId ? "เลือกตำบล/แขวง..." : "กรุณาเลือกอำเภอก่อน"}
                        isDisabled={!addrC.districtId}
                        isClearable
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">รหัสไปรษณีย์ <span className="text-red-500">*</span></span>
                      <input
                        type="text"
                        name="postcode"
                        value={addrC.postcode || ''}
                        onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB 3: AFFILIATION & LICENSES */}
      {activeTab === 'affiliation' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-800 border-b pb-3 flex items-center gap-2">
              <Award className="w-5 h-5 text-primary" /> ข้อมูลใบอนุญาต
            </h3>

            {personData.licenses.map((lic, idx) => (
              <div key={idx} className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">ประเภทใบอนุญาต</span>
                  <select
                    name="courseType"
                    value={lic.courseType || 'agent'}
                    onChange={(e) => handleArrayChange(e, 'licenses', idx)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    <option value="agent">ตัวแทนประกันวินาศภัย</option>
                    <option value="broker">นายหน้าประกันวินาศภัย</option>
                  </select>
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-600 mb-1">เลขที่ใบอนุญาต (10 หลัก)</span>
                  <input
                    type="text"
                    maxLength={10}
                    name="licenseNo"
                    value={lic.licenseNo || ''}
                    onChange={(e) => handleArrayChange(e, 'licenses', idx)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
                  />
                </div>

                <div>
                  <ThaiDatePicker
                    label="วันที่ออกใบอนุญาต"
                    id={`licenseIssueDate_${idx}`}
                    name="licenseIssueDate"
                    value={lic.licenseIssueDate || ''}
                    onChange={(e) => handleArrayChange(e, 'licenses', idx)}
                    inputClassName="!py-2 !text-sm !rounded-xl !border-slate-300"
                  />
                </div>

                <div>
                  <ThaiDatePicker
                    label="วันหมดอายุใบอนุญาต"
                    id={`licenseExpiryDate_${idx}`}
                    name="licenseExpiryDate"
                    value={lic.licenseExpiryDate || ''}
                    onChange={(e) => handleArrayChange(e, 'licenses', idx)}
                    inputClassName="!py-2 !text-sm !rounded-xl !border-slate-300"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-800 border-b pb-3 flex items-center gap-2">
              <Building className="w-5 h-5 text-primary" /> ข้อมูลสังกัดและสาขาวิริยะ
            </h3>

            {personData.affiliations.map((aff, idx) => {
              const isBroker = personData?.licenses?.[0]?.courseType === 'broker' || personData?.licenses?.[0]?.courseType === 'นายหน้า' || personData?.licenses?.[0]?.courseType === 'นายหน้าประกันวินาศภัย';
              return (
                <div key={idx} className="space-y-4">
                  <div className={`grid grid-cols-1 ${isBroker ? 'md:grid-cols-4' : 'md:grid-cols-3'} gap-4`}>
                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">สังกัดสาขาวิริยะ</span>
                      <Select
                        options={masterData.agentBranches.map(b => ({ value: b.branchId, label: b.branchName, regionId: b.regionId, regionName: b.regionName }))}
                        value={masterData.agentBranches.filter(b => b.branchId === aff.branchId).map(b => ({ value: b.branchId, label: b.branchName }))[0] || null}
                        onChange={(sel) => {
                          if (sel) {
                            handleReactSelectChange(sel, null, 'affiliations', idx, 'branchId');
                            const eRegion = { target: { name: 'regionId', value: sel.regionId } };
                            handleArrayChange(eRegion, 'affiliations', idx);
                          } else {
                            handleReactSelectChange(null, null, 'affiliations', idx, 'branchId');
                            const eRegion = { target: { name: 'regionId', value: null } };
                            handleArrayChange(eRegion, 'affiliations', idx);
                          }
                        }}
                        placeholder="ค้นหาสาขา..."
                        isClearable
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">ภาค</span>
                      <input 
                        type="text" 
                        value={masterData.agentBranches.find(b => b.branchId === aff.branchId)?.regionName || ''} 
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-gray-100 text-gray-500" 
                        readOnly 
                      />
                    </div>

                    {isBroker && (
                      <div>
                        <span className="block text-xs font-bold text-slate-600 mb-1">ประเภทนายหน้า (ถ้ามี)</span>
                        <select
                          name="brokerType"
                          value={aff.brokerType === 'corporate' ? 'corporate' : 'individual'}
                          onChange={(e) => handleArrayChange(e, 'affiliations', idx)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                        >
                          <option value="individual">นายหน้าบุคคลธรรมดา</option>
                          <option value="corporate">นายหน้านิติบุคคล</option>
                        </select>
                      </div>
                    )}

                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">รหัสตัวแทนวิริยะ (5 หลัก)</span>
                      <input
                        type="text"
                        maxLength={5}
                        name="viriyahAgentCode"
                        value={aff.viriyahAgentCode || ''}
                        onChange={(e) => handleArrayChange(e, 'affiliations', idx)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
                      />
                    </div>
                  </div>

                  {isBroker && aff.brokerType === 'corporate' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-blue-50/50 border border-blue-100 rounded-xl animate-in fade-in">
                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">ข้อมูลสังกัดบริษัทโบรกเกอร์</span>
                      <input 
                        type="text" 
                        name="brokerCompany" 
                        value={aff.brokerCompany || ''} 
                        onChange={(e) => handleArrayChange(e, 'affiliations', idx)} 
                        placeholder="ระบุชื่อบริษัทโบรกเกอร์" 
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white" 
                      />
                    </div>
                    <div>
                      <span className="block text-xs font-bold text-slate-600 mb-1">สาขาของบริษัทนายหน้าที่สังกัด</span>
                      <input 
                        type="text" 
                        name="brokerBranch" 
                        value={aff.brokerBranch || ''} 
                        onChange={(e) => handleArrayChange(e, 'affiliations', idx)} 
                        placeholder="ระบุสาขา (ถ้ามี)" 
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white" 
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* TAB 4: COURSES & SUBJECTS */}
      {activeTab === 'courses' && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-6 animate-in fade-in duration-150">
          <h2 className="text-base font-bold text-slate-800 border-b pb-3 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-primary" /> หลักสูตรและวิชาที่เลือก (Courses & Subjects)
          </h2>

          {/* กล่องสรุปชั่วโมงสะสม 5 ปี (แสดงเฉพาะสถานะ ตนว.4 เท่านั้น) */}
          <TrainingHours5ySummary
            nationId={personData.nationId || authUser?.nationId}
            forceShowRenew4={isComplexCourse}
            allowReset={!readOnly}
            onResetSuccess={(data) => {
              const nonOicIds = (masterData?.renewCourseCheckboxes || [])
                .filter(c => c.defaultPillarId === 4)
                .map(c => c.id?.toString());
              setPersonData(prev => ({
                ...prev,
                trainingCycleResetAt: data?.resetAt || new Date().toISOString(),
                trainings: (prev.trainings || []).filter(t => nonOicIds.includes(t.courseId?.toString()))
              }));
            }}
          />

          <div className="space-y-4">
            {/* Level Radio List */}
            <div>
              <span className="block text-xs font-bold text-slate-600 mb-2">ระดับคอร์สที่ต้องการอบรม</span>
              <div className="flex flex-col gap-2">
                {masterData?.courses?.filter(course => {
                  const licType = personData?.licenses?.[0]?.courseType;
                  const isBroker = (licType === 'broker' || licType === 'นายหน้า' || licType === 'นายหน้าประกันวินาศภัย');
                  const targetAgentType = isBroker ? 'broker' : 'agent';
                  return !course.agentType || course.agentType === targetAgentType || course.agentType === 'all';
                }).map((course, idx) => {
                  const passed = isCoursePassed(course, personData);
                  return (
                    <label key={idx} className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-all ${
                      currentCourseType === course.id ? 'border-primary bg-blue-50/40 text-primary font-bold' : 'hover:bg-gray-50 text-gray-700'
                    }`}>
                      <input
                        type="radio"
                        name="profileCourseType"
                        className="w-4 h-4 accent-primary flex-shrink-0"
                        value={course.id}
                        checked={currentCourseType === course.id}
                        onChange={() => handleCourseTypeChange(course.id)}
                      />
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm">{course.courseName}</span>
                        {passed && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-xs animate-in fade-in">
                            <i className="fas fa-check-circle text-emerald-600 text-[11px]"></i>
                            (ผ่านแล้ว)
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Single Date Course */}
            {!isComplexCourse && selectedCourseObj?.dateDisplay && (
              <div className="bg-gray-50 p-4 border rounded-xl space-y-2 animate-in fade-in">
                <label className="block text-sm font-bold text-primary">{selectedCourseObj.courseName}</label>
                <label className="flex items-center gap-2 p-3 border rounded-xl bg-white cursor-pointer hover:bg-blue-50/30">
                  <input 
                    type="radio" 
                    className="w-4 h-4 accent-primary" 
                    checked={personData.courses?.[0]?.courseDateId === selectedCourseObj.dateId} 
                    onChange={() => handleCourseDateChange(selectedCourseObj.dateId)} 
                  />
                  <span className="text-sm font-medium">{selectedCourseObj.dateDisplay}</span>
                </label>
              </div>
            )}

            {/* Complex Course (Course 4+ Multi-Subject) */}
            {isComplexCourse && (
              <div className="space-y-6 pt-2 animate-in fade-in">
                {/* 5 Years Previous Trainings */}
                <div className="p-4 border rounded-xl bg-slate-50 space-y-3">
                  <span className="block text-sm font-bold text-slate-800">
                    วิชาที่ท่านเคยเข้าอบรมในรอบการสะสมชั่วโมงอบรมปัจจุบัน (5 ปี)
                  </span>
                  <span className="text-xs text-red-500 block">
                    * สำคัญ : ท่านจะต้องไม่อบรมวิชาที่เคยเข้าอบรมซ้ำอีก ตามข้อกำหนดของ คปภ.
                  </span>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                    {masterData?.renewCourseCheckboxes?.filter(c => c.defaultPillarId !== 4).map((course, idx) => {
                      const isCheckedInForm = personData.trainings?.some(t => t.courseId?.toString() === course.id.toString());

                      const resetTs = personData.trainingCycleResetAt ? new Date(personData.trainingCycleResetAt).getTime() : null;
                      // Check if this course was passed in stamped trainingResults (after last 5y cycle reset)
                      const matchedResults = (personData.trainingResults || []).filter(tr => {
                        if (resetTs && tr.stampDate && new Date(tr.stampDate).getTime() <= resetTs) return false;
                        return isSubjectMatch(tr, course.name);
                      });
                      const isPassedFromStamp = matchedResults.length > 0;
                      const isChecked = isCheckedInForm || isPassedFromStamp;

                      return (
                        <label 
                          key={idx} 
                          aria-label={course.name}
                          className={`group/stamp relative flex items-start gap-2.5 p-2 rounded-lg border transition-all ${
                            isPassedFromStamp 
                              ? 'bg-emerald-50/80 border-emerald-300 shadow-2xs hover:border-emerald-400 hover:bg-emerald-50' 
                              : isChecked 
                                ? 'bg-blue-50/50 border-blue-200' 
                                : 'bg-white border-gray-200 hover:bg-gray-50'
                          } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
                        >
                          <span className="sr-only">{course.name}</span>
                          <input
                            type="checkbox"
                            className="mt-1 w-4 h-4 accent-emerald-600 rounded"
                            checked={isChecked}
                            disabled={readOnly}
                            onChange={(e) => handleTrainingChange(course.id, e.target.checked)}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1 flex-wrap">
                              <span className={`text-xs ${isPassedFromStamp ? 'font-semibold text-emerald-950' : 'text-slate-700'}`}>
                                {course.name}
                              </span>
                              {isPassedFromStamp && (
                                <div className="relative shrink-0">
                                  <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-300 shrink-0 flex items-center gap-1 shadow-2xs cursor-pointer hover:bg-emerald-200 transition">
                                    <i className="fas fa-check-circle text-emerald-600"></i> ผ่านการอบรมแล้ว (Stamp ผล)
                                    <i className="fas fa-info-circle text-emerald-700 ml-0.5 text-[9px]"></i>
                                  </span>

                                  {/* Floating Tooltip on Mouse Over */}
                                  <div className="pointer-events-none absolute right-0 bottom-full mb-2 hidden group-hover/stamp:flex flex-col z-50 w-72 sm:w-80 p-3 bg-slate-900/95 text-white rounded-xl shadow-2xl text-xs border border-slate-700 backdrop-blur-sm animate-in fade-in zoom-in-95 duration-150">
                                    <div className="flex items-center justify-between pb-1.5 border-b border-slate-700/80">
                                      <div className="flex items-center gap-1.5 font-bold text-amber-300">
                                        <i className="fas fa-calendar-check text-amber-400"></i>
                                        <span>รายละเอียดรอบที่อบรมผ่านแล้ว</span>
                                      </div>
                                      <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.2 rounded font-semibold">
                                        {matchedResults.length} รายการ
                                      </span>
                                    </div>

                                    <div className="space-y-2 pt-2">
                                      {matchedResults.map((tr, rIdx) => (
                                        <div key={rIdx} className={rIdx > 0 ? 'pt-2 border-t border-slate-800' : ''}>
                                          <div className="flex items-center justify-between gap-1 text-slate-200">
                                            <span className="font-semibold text-emerald-300 flex items-center gap-1">
                                              <i className="far fa-calendar-alt text-slate-400 text-[11px]"></i> 
                                              รอบวันที่: <span className="text-white font-bold">{tr.trainingDateDisplay || tr.trainingDate || '-'}</span>
                                            </span>
                                            <span className="text-[10px] text-emerald-300 bg-emerald-950/80 border border-emerald-600/40 px-1.5 py-0.5 rounded font-medium">
                                              {tr.trainingStatus || 'ผ่าน'}
                                            </span>
                                          </div>

                                          <div className="text-[11px] text-slate-300 mt-1 flex flex-col gap-0.5">
                                            <div className="flex items-start gap-1">
                                              <span className="text-slate-400 shrink-0">รอบ/รุ่น:</span>
                                              <span className="font-mono text-[10.5px] text-sky-300 break-all">{tr.trainingCourseName || tr.trainingCourseCode || '-'}</span>
                                            </div>
                                            {tr.trainingCourseCode && tr.trainingCourseName && tr.trainingCourseName !== tr.trainingCourseCode && (
                                              <div className="flex items-center gap-1">
                                                <span className="text-slate-400 shrink-0">รหัสหลักสูตร:</span>
                                                <span className="font-mono text-[10.5px] text-slate-200">{tr.trainingCourseCode}</span>
                                              </div>
                                            )}
                                            {(tr.scorePercent || tr.progressPercent) && (
                                              <div className="flex items-center gap-2 text-[10.5px] text-slate-300">
                                                {tr.scorePercent && <span>ผลสอบ: <strong className="text-amber-300">{tr.scorePercent}</strong></span>}
                                                {tr.progressPercent && <span>ความคืบหน้า: <strong className="text-sky-300">{tr.progressPercent}</strong></span>}
                                              </div>
                                            )}
                                            {tr.stampDate && (
                                              <div className="text-[9.5px] text-slate-400 mt-0.5 flex items-center gap-1">
                                                <i className="far fa-clock text-[9px]"></i>
                                                <span>ประทับผลเมื่อ: {formatStampDateDisplay(tr.stampDate)}</span>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>

                                    {/* Pointer triangle */}
                                    <div className="w-2.5 h-2.5 bg-slate-900 rotate-45 absolute right-6 -bottom-1 border-r border-b border-slate-700"></div>
                                  </div>
                                </div>
                              )}
                              {!isPassedFromStamp && isCheckedInForm && (
                                <div className="relative shrink-0">
                                  <span className="text-[10px] bg-blue-100 text-blue-800 font-medium px-2 py-0.5 rounded-full border border-blue-200 shrink-0 flex items-center gap-1 shadow-2xs">
                                    <i className="fas fa-check text-blue-600 text-[9px]"></i> ข้อมูลจากผู้อบรม
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Desired Subjects Selection */}
                <div className="p-4 border rounded-xl bg-blue-50/30 space-y-3">
                  <label className="block text-sm font-bold text-primary">
                    {selectedCourseObj.courseName} (เลือกวิชาที่ต้องการเข้าอบรม)
                  </label>
                  <span className="text-xs text-red-500 block">
                    * เลือกได้มากกว่า 1 วิชา (วิชา คปภ. ที่เคยอบรมผ่านแล้วจะไม่สามารถเลือกซ้ำได้ • หลักสูตร Non-OIC สามารถอบรมซ้ำได้ไม่จำกัดครั้ง)
                  </span>

                  <div className="flex flex-col gap-2 pt-1">
                    {masterData?.renewOtherOptions?.slice().sort((a, b) => {
                      const dateA = a.courseDate ? new Date(a.courseDate).getTime() : 0;
                      const dateB = b.courseDate ? new Date(b.courseDate).getTime() : 0;
                      if (dateA !== dateB) return dateA - dateB;
                      return (a.pillarId || 0) - (b.pillarId || 0);
                    }).map((otherCourse, idx) => {
                      const isNonOic = Boolean(otherCourse.isNonOic || otherCourse.pillarId === 4);
                      const resetTs = personData.trainingCycleResetAt ? new Date(personData.trainingCycleResetAt).getTime() : null;
                      const isPassedInCurrentCycle = !isNonOic && (
                        Boolean(otherCourse.isAlreadyPassed) ||
                        personData.trainings?.some(t => t.courseId?.toString() === otherCourse.subjectId?.toString()) ||
                        (personData.trainingResults || []).some(tr => {
                          if (resetTs && tr.stampDate && new Date(tr.stampDate).getTime() <= resetTs) return false;
                          return otherCourse.subjectName && isSubjectMatch(tr, otherCourse.subjectName);
                        })
                      );
                      const isChecked = personData.courses?.some(c => c.renewOtherId === otherCourse.id);
                      return (
                        <label
                          key={idx}
                          className={`flex flex-wrap items-center justify-between gap-2 p-2.5 border rounded-lg ${
                            isPassedInCurrentCycle
                              ? 'bg-gray-100 opacity-75 cursor-not-allowed border-gray-200'
                              : isNonOic
                                ? 'bg-teal-50/40 hover:bg-teal-50/70 border-teal-200 cursor-pointer'
                                : 'bg-white hover:bg-blue-50/20 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 flex-1 min-w-[220px]">
                            <input
                              type="checkbox"
                              className="mt-1 w-4 h-4 accent-primary"
                              checked={isChecked}
                              disabled={readOnly || isPassedInCurrentCycle}
                              onChange={(e) => {
                                if (isPassedInCurrentCycle) return;
                                handleCourseSubjectChange(otherCourse.id, e.target.checked);
                              }}
                            />
                            <span className="text-xs text-slate-800">{otherCourse.displayName}</span>
                          </div>
                          {isPassedInCurrentCycle && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0">
                              ✓ ผ่านแล้ว — ลงซ้ำไม่ได้
                            </span>
                          )}
                          {isNonOic && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800 border border-teal-300 shrink-0">
                              Non-OIC (อบรมซ้ำได้)
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Master Degree Deduction Privilege */}
                {showDeductionPrivilege && (
                  <div className="p-4 border rounded-xl bg-white space-y-4">
                    <span className="block text-sm font-bold text-gray-700">
                      สำเร็จการศึกษาตั้งแต่ระดับปริญญาโทขึ้นไป หรือไม่
                    </span>

                    <div className="flex gap-6">
                      <label className="flex items-center gap-2 cursor-pointer text-sm">
                        <input
                          type="radio"
                          name="profileDeductionPrivilege"
                          className="w-4 h-4 accent-primary"
                          value="MasterDegree"
                          checked={isDeductionMaster}
                          onChange={() => {
                            const synthetic = { target: { type: 'radio', value: 'MasterDegree' } };
                            handleRegistrationChange(synthetic, 'DeductionPrivilege');
                            if (!masterStatusVal) {
                              handleRegistrationChange({ target: { type: 'radio', value: 'เคยยื่นเอกสาร' } }, 'MasterDegreeStatus');
                            }
                          }}
                        />
                        <span>ใช่ (ระดับปริญญาโทขึ้นไป)</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer text-sm">
                        <input
                          type="radio"
                          name="profileDeductionPrivilege"
                          className="w-4 h-4 accent-primary"
                          value="None"
                          checked={!isDeductionMaster}
                          onChange={() => {
                            const synthetic = { target: { type: 'radio', value: null } };
                            handleRegistrationChange(synthetic, 'DeductionPrivilege');
                            const synthetic2 = { target: { type: 'radio', value: null } };
                            handleRegistrationChange(synthetic2, 'MasterDegreeStatus');
                          }}
                        />
                        <span>ไม่ใช่</span>
                      </label>
                    </div>

                    {isDeductionMaster && (
                      <div className="pt-3 border-t space-y-2">
                        <span className="block text-xs font-bold text-gray-600">สถานะการยื่นเอกสารลดหย่อน</span>
                        <div className="flex gap-4">
                          <label className="flex items-center gap-2 text-sm cursor-pointer">
                            <input 
                              type="radio" 
                              name="profileMasterDegreeStatus"
                              className="w-4 h-4 accent-primary" 
                              value="เคยยื่นเอกสาร" 
                              checked={isMasterStatusSubmitted} 
                              onChange={(e) => handleRegistrationChange(e, 'MasterDegreeStatus')}
                            />
                            <span>เคยยื่นเอกสาร</span>
                          </label>

                          <label className="flex items-center gap-2 text-sm cursor-pointer">
                            <input 
                              type="radio" 
                              name="profileMasterDegreeStatus"
                              className="w-4 h-4 accent-primary" 
                              value="ไม่เคยยื่นเอกสาร" 
                              checked={masterStatusVal === "ไม่เคยยื่นเอกสาร"} 
                              onChange={(e) => handleRegistrationChange(e, 'MasterDegreeStatus')}
                            />
                            <span>ไม่เคยยื่นเอกสาร</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: OTHER INFO & BUSINESS */}
      {activeTab === 'other' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h4 className="font-bold text-gray-700 border-b pb-2 flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-primary" /> ข้อมูลธุรกิจและประสบการณ์
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-bold text-gray-600 mb-1">ธุรกิจอื่นที่ท่านทำ (ระบุประเภทธุรกิจ)</span>
                <input 
                  type="text" 
                  value={personData?.others?.[0]?.otherBusiness || ''} 
                  onChange={(e) => handleOtherChange(e, 'otherBusiness')} 
                  className="w-full border rounded-xl p-2.5 text-sm" 
                  placeholder="กรุณาระบุ..." 
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-gray-600 mb-1">ประสบการณ์ในธุรกิจประกันภัย (ปี)</span>
                <input 
                  type="number" 
                  min="0"
                  value={personData?.others?.[0]?.insuranceExperienceYears || ''} 
                  onChange={(e) => handleOtherChange(e, 'insuranceExperienceYears')} 
                  className="w-full border rounded-xl p-2.5 text-sm" 
                  placeholder="จำนวนปี เช่น 3" 
                />
              </div>
            </div>

            {/* Territories */}
            <div className="pt-2">
              <span className="block text-xs font-bold text-gray-600 mb-2">เขตพื้นที่ขาย</span>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {(Array.isArray(masterData?.territories) ? masterData.territories : []).map((territory, idx) => {
                  const checked = personData?.others?.[0]?.salesAreas?.some(sa => sa.territoriesId?.toString() === territory.id.toString());
                  return (
                    <label key={idx} className="flex items-center gap-2 p-2 border rounded-xl bg-gray-50 hover:bg-gray-100 cursor-pointer text-xs">
                      <input 
                        type="checkbox" 
                        className="w-4 h-4 accent-primary" 
                        checked={checked || false} 
                        onChange={(e) => handleOtherCheckboxChange('salesAreas', 'territoriesId', territory.id, e.target.checked)} 
                      />
                      <span>{territory.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Specialties */}
            <div className="pt-2">
              <span className="block text-xs font-bold text-gray-600 mb-2">ความเชี่ยวชาญประกันภัย</span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {(Array.isArray(masterData?.expertises) ? masterData.expertises : []).map((specialty, idx) => {
                  const checked = personData?.others?.[0]?.specialties?.some(sp => sp.expertiseId?.toString() === specialty.id.toString());
                  return (
                    <label key={idx} className="flex items-center gap-2 p-2 border rounded-xl bg-gray-50 hover:bg-gray-100 cursor-pointer text-xs">
                      <input 
                        type="checkbox" 
                        className="w-4 h-4 accent-primary" 
                        checked={checked || false} 
                        onChange={(e) => handleOtherCheckboxChange('specialties', 'expertiseId', specialty.id, e.target.checked)} 
                      />
                      <span>{specialty.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Other Companies */}
            <div className="pt-2">
              <span className="block text-xs font-bold text-gray-600 mb-2">บริษัทประกันภัยอื่นที่ท่านส่งงานในปัจจุบัน</span>
              <div className="max-h-52 overflow-y-auto p-3 border rounded-xl bg-gray-50 grid grid-cols-1 md:grid-cols-2 gap-2">
                {(Array.isArray(masterData?.companies) ? masterData.companies : []).map((company, idx) => {
                  const checked = personData?.others?.[0]?.otherCompanies?.some(oc => oc.companyId?.toString() === company.id.toString());
                  return (
                    <label key={idx} className="flex items-center gap-2 p-2 bg-white border rounded-xl hover:bg-gray-100 cursor-pointer text-xs">
                      <input 
                        type="checkbox" 
                        className="w-4 h-4 accent-primary" 
                        checked={checked || false} 
                        onChange={(e) => handleOtherCheckboxChange('otherCompanies', 'companyId', company.id, e.target.checked)} 
                      />
                      <span>{company.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

          </div>
        </div>
      )}

      {/* TAB 6: DOCUMENTS & PHOTOS */}
      {activeTab === 'documents' && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-6 animate-in fade-in duration-150">
          <div className="border-b pb-4">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Image className="w-5 h-5 text-primary" /> รูปภาพและเอกสารประจำตัว (Documents & Photos)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              ท่านสามารถคลิกที่รูปภาพเพื่อดูภาพขยายพร้อมคัดลอก Public Link หรือคลิกปุ่ม <strong>"เปลี่ยนรูปภาพ / อัปโหลดใหม่"</strong> • รองรับเฉพาะไฟล์ภาพ JPG, PNG, WebP, GIF ที่แสดงตัวอย่างได้ (หากใหญ่กว่า 500 KB ระบบจะย่อขนาดให้อัตโนมัติ)
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { key: 'Profile', altKeys: ['profile', 'Profile'], label: 'ภาพถ่ายหน้าตรง (Profile)' },
              { key: 'IDCardFace', altKeys: ['idCardWithFace', 'IDCardFace', 'idcardface', 'idcardwithface'], label: 'ภาพถ่ายคู่บัตร ปชช. (IDCardFace)' },
              { key: 'IDCard', altKeys: ['idCard', 'IDCard', 'idcard'], label: 'ภาพถ่ายบัตร ปชช. (IDCard)' }
            ].map(type => {
              const doc = documents.find(d => 
                d.documentType?.toLowerCase() === type.key.toLowerCase() || 
                (type.altKeys && type.altKeys.some(k => k.toLowerCase() === d.documentType?.toLowerCase()))
              );
              const isUploadingThis = uploadingDocType === type.key;
              const isExternalUrl = doc?.publicUrl && (doc.publicUrl.startsWith('http://') || doc.publicUrl.startsWith('https://'));
              const fallbackApiUrl = doc ? `${API_ORIGIN}${doc.filePath}` : '';
              const displayUrl = doc
                ? (isExternalUrl ? doc.publicUrl : `${fallbackApiUrl}?t=${new Date(doc.uploadedAt || Date.now()).getTime()}`)
                : '';
              const publicUrl = doc
                ? (isExternalUrl ? doc.publicUrl : (fallbackApiUrl.startsWith('http') ? fallbackApiUrl : `${window.location.origin}${fallbackApiUrl}`))
                : '';

              return (
                <div key={type.key} className="border border-slate-200 rounded-2xl p-5 flex flex-col items-center bg-slate-50 shadow-sm hover:shadow-md transition-all">
                  <h4 className="font-bold text-sm text-slate-700 mb-3 text-center">{type.label}</h4>
                  
                  <div className="w-full aspect-[3/4] bg-slate-200 rounded-xl flex items-center justify-center mb-4 overflow-hidden border border-slate-300 relative group">
                    {doc ? (
                      <button
                        type="button"
                        onClick={() => setPreviewDoc({
                          imageUrl: displayUrl,
                          publicUrl,
                          title: type.label,
                          subtitle: doc.uploadedAt ? `อัปเดต: ${new Date(doc.uploadedAt).toLocaleString('th-TH')}` : ''
                        })}
                        aria-label={`ดูภาพขยาย ${type.label}`}
                        className="w-full h-full block relative cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <img 
                          src={displayUrl} 
                          alt={type.label} 
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" 
                        />
                        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/75 via-slate-900/35 to-transparent text-white text-xs font-semibold py-2.5 px-3 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" /> คลิกเพื่อดูภาพขยาย / Copy Link
                        </span>
                      </button>
                    ) : (
                      <span className="text-slate-400 text-sm flex flex-col items-center">
                        <Image className="w-10 h-10 mb-2 opacity-40" />
                        ไม่มีรูปภาพ
                      </span>
                    )}
                  </div>

                  <div className="w-full mt-auto space-y-2">
                    <label className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-bold cursor-pointer transition-all shadow-sm ${
                      isUploadingThis 
                        ? 'bg-slate-300 text-slate-500 cursor-not-allowed' 
                        : 'bg-primary hover:bg-[#002882] text-white active:scale-95'
                    }`}>
                      {isUploadingThis ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" /> กำลังอัปโหลด...
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4" /> {doc ? 'เปลี่ยนรูปภาพ' : 'อัปโหลดรูปภาพ'}
                        </>
                      )}
                      <input 
                        type="file" 
                        accept={ALLOWED_IMAGE_ACCEPT} 
                        className="hidden" 
                        disabled={isUploadingThis}
                        onChange={(e) => handleUploadDoc(e, type.key)} 
                      />
                    </label>

                    {doc && (
                      <p className="text-[11px] text-slate-500 text-center flex items-center justify-center gap-1">
                        <Clock className="w-3 h-3" /> อัปเดต: {new Date(doc.uploadedAt).toLocaleString('th-TH')}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 7: CHANGE PASSWORD */}
      {activeTab === 'password' && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm max-w-xl mx-auto space-y-6 animate-in fade-in duration-150">
          <h2 className="text-base font-bold text-slate-800 border-b pb-3 flex items-center gap-2">
            <Lock className="w-5 h-5 text-primary" /> เปลี่ยนรหัสผ่านของฉัน (Change Password)
          </h2>

          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <span className="block text-xs font-bold text-slate-600 mb-1">รหัสผ่านปัจจุบัน</span>
              <div className="relative">
                <input
                  type={showPassword.current ? 'text' : 'password'}
                  value={passwordData.currentPassword}
                  onChange={e => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm pr-10 focus:ring-2 focus:ring-primary focus:outline-none"
                  placeholder="กรอกรหัสผ่านเดิม..."
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword({ ...showPassword, current: !showPassword.current })}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword.current ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-bold text-slate-600 mb-1">รหัสผ่านใหม่</span>
              <div className="relative">
                <input
                  type={showPassword.new ? 'text' : 'password'}
                  value={passwordData.newPassword}
                  onChange={e => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm pr-10 focus:ring-2 focus:ring-primary focus:outline-none"
                  placeholder="อย่างน้อย 4 ตัวอักษร..."
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword({ ...showPassword, new: !showPassword.new })}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword.new ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-bold text-slate-600 mb-1">ยืนยันรหัสผ่านใหม่</span>
              <div className="relative">
                <input
                  type={showPassword.confirm ? 'text' : 'password'}
                  value={passwordData.confirmPassword}
                  onChange={e => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm pr-10 focus:ring-2 focus:ring-primary focus:outline-none"
                  placeholder="กรอกรหัสผ่านใหม่อีกครั้ง..."
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword({ ...showPassword, confirm: !showPassword.confirm })}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword.confirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="w-full bg-primary hover:bg-[#002882] text-white py-2.5 rounded-xl font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Key className="w-4 h-4" />}
                ยืนยันเปลี่ยนรหัสผ่าน
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 7: EDIT HISTORY */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4 animate-in fade-in duration-150">
          <h2 className="text-base font-bold text-slate-800 border-b pb-3 flex items-center gap-2">
            <History className="w-5 h-5 text-primary" /> ประวัติการบันทึก & แก้ไขข้อมูล (Register History)
          </h2>

          {histories.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-sm">
              <History className="w-12 h-12 mx-auto mb-2 opacity-30" />
              ยังไม่มีประวัติการแก้ไขข้อมูล
            </div>
          ) : (
            <div className="space-y-3">
              {histories.map((h, i) => {
                const isSelected = selectedHistory?.id === (h.id || i);
                return (
                  <div key={h.id || i} className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-xs">
                    <div className="p-4 bg-slate-50/70 hover:bg-slate-50 transition-colors flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={`text-xs px-2.5 py-0.5 rounded font-bold uppercase ${
                            h.editedByType === 'admin' 
                              ? 'bg-purple-100 text-purple-800' 
                              : 'bg-blue-100 text-blue-800'
                          }`}>
                            {h.editedByType || 'applicant'}
                          </span>
                          <span className="text-sm font-bold text-slate-800">
                            แก้ไขโดย: {h.createdBy || authUser?.username}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {new Date(h.createdAt).toLocaleString('th-TH')}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedHistory(isSelected ? null : { ...h, id: h.id || i })}
                        className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all border ${
                          isSelected 
                            ? 'bg-primary text-white border-primary shadow-sm' 
                            : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {isSelected ? 'ซ่อนรายละเอียด' : 'ดูรายละเอียด Snapshot'}
                      </button>
                    </div>

                    {isSelected && (
                      <div className="p-4 border-t border-slate-200 bg-slate-50/30">
                        <HistorySnapshotViewer 
                          oldData={h.oldData} 
                          newData={h.newData} 
                          masterData={masterData}
                          title={`ข้อมูลการเปลี่ยนแปลง #${h.id || i + 1} (${new Date(h.createdAt).toLocaleString('th-TH')})`}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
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
