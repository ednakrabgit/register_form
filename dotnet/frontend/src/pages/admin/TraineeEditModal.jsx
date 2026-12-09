import { API_BASE_URL, API_ORIGIN } from '../../config/api';
import { useState, useEffect } from 'react';
import Select from 'react-select';
import ThaiDatePicker from '../../components/ThaiDatePicker';
import ImagePreviewModal from '../../components/ImagePreviewModal';
import TrainingHours5ySummary from '../../components/TrainingHours5ySummary';
import TrainingCertificateModal from '../../components/TrainingCertificateModal';
import TrainingHistoryModal from '../../components/TrainingHistoryModal';
import { ALLOWED_IMAGE_ACCEPT, formatFileSize, formatUploadCorrectionNotice, prepareImageForUpload } from '../../utils/imageUploadHelper';
import { useAuth } from '../../context/AuthContext';

// Helper: Check if training result status is truly passed (mirrors TrainingImportService.IsTrainingPassed)
const isTrainingStatusPassed = (status) => {
  if (!status) return false;
  const s = status.trim().toLowerCase();
  if (s.startsWith('ไม่ผ่าน') || s.startsWith('ไม่สำเร็จ') || s === 'failed' || s === 'fail') return false;
  if (s.includes('ยืนยันวิชาแล้ว') || s.includes('ยืนยันครบ')) return true;
  if (s.includes('1/2') || s.includes('0 วิชา')) return false;
  return s.includes('ครบทุกวิชา') || s === 'ผ่าน' || s.startsWith('อนุมัติ') || s === 'passed' || s === 'pass' || s === 'approved' || s === 'สำเร็จ';
};

// Helper: Check if training result belongs to Renew 4+ (excludes Basic / Renew 1-3)
const isRenew4TrainingResult = (tr) => {
  const code = (tr?.trainingCourseCode || '').trim();
  const name = (tr?.trainingCourseName || '').trim();
  if (/^(ตว|นว|ตนว)[0-3]/i.test(code) || /^[AB][0-3]/i.test(code) || /(^|[_\s])(ตว|นว)\.[0-3]/i.test(name)) {
    return false;
  }
  if (code && (code.includes('464') || /^(ตนว4|ตว4|นว4|A4|B4)/i.test(code))) return true;
  if (name && (name.includes('ตนว.4') || name.includes('นว.4') || name.includes('ตว.4') || name.includes('ต่อ 4') || name.includes('ต่ออายุครั้งที่ 4') || name.includes('_4_') || name.includes('.4_'))) return true;
  return !name.includes('ขอรับ') && !name.includes('ครั้งที่ 1') && !name.includes('ครั้งที่ 2') && !name.includes('ครั้งที่ 3');
};

const normalizeCompact = (text) => (text || '').replace(/\s+/g, '').toLowerCase();

// Helper: Check if training result matches a specific Renew 4+ subject (supports all 36 OIC courses)
const isSubjectMatch = (tr, courseName) => {
  if (!tr || !courseName) return false;
  if (!isTrainingStatusPassed(tr.trainingStatus)) return false;
  if (!isRenew4TrainingResult(tr)) return false;

  const sText = `${tr.subjectNames || ''} ${tr.trainingCourseName || ''} ${tr.trainingCourseCode || ''}`;
  const sCompact = normalizeCompact(sText);
  const cCompact = normalizeCompact(courseName);

  return sText.includes(courseName) ||
    (cCompact && sCompact.includes(cCompact)) ||
    (courseName === 'การกำกับดูแลบริษัทประกันภัยตามระดับความเสี่ยง' && sText.includes('ระดับความเสี่ยง')) ||
    (courseName === 'การจัดการสินไหมทดแทน Non-Motor' && (sText.toLowerCase().includes('non-motor') || sText.toLowerCase().includes('nonmotor'))) ||
    (courseName === 'การประกันภัยความเสี่ยงภัยทรัพย์สิน' && sText.includes('ความเสี่ยงภัยทรัพย์สิน')) ||
    (courseName === 'การวางแผนเพื่อวัยเกษียณ' && sText.includes('วัยเกษียณ')) ||
    (courseName.includes('การวางแผนภาษีสำหรับตัวแทนและนายหน้า') && sText.includes('การวางแผนภาษี')) ||
    (courseName === 'การประกันภัยต่อ' && sText.includes('การประกันภัยต่อ')) ||
    (courseName === 'จรรยาบรรณและศีลธรรมของตัวแทน/นายหน้าประกันภัย' && sText.includes('จรรยาบรรณและศีลธรรม')) ||
    (courseName.includes('จราจรทางบก') && sText.includes('จราจร')) ||
    (courseName === 'พระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล' && (sText.includes('คุ้มครองข้อมูลส่วนบุคคล') || sText.toLowerCase().includes('pdpa'))) ||
    (courseName === 'เสนอขายถูกหลักประกันภัยเติบโต' && sText.includes('เสนอขายถูกหลัก')) ||
    (courseName === 'กฎหมายว่าด้วยการป้องกันและปราบปรามการฟอกเงินและต่อต้านการสนับสนุนทางการเงินแก่การก่อการร้าย' && sText.includes('ฟอกเงิน')) ||
    (courseName === 'กรมธรรม์ประกันภัยรถยนต์ไฟฟ้ารวมการคุ้มครองผู้ประสบภัยจากรถ' && sText.includes('รถยนต์ไฟฟ้า')) ||
    (courseName === 'พ.ร.บ.การทวงถามหนี้' && sText.includes('ทวงถามหนี้')) ||
    (courseName.includes('ความเสี่ยงต่อความรับผิดในฐานะตัวแทน/นายหน้า') && sText.includes('ความรับผิดในฐานะตัวแทน')) ||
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

export default function TraineeEditModal({ nationId, isReadOnly = false, onClose, onSuccess }) {
  const { user, canEditMenu } = useAuth();
  const storedUser = (() => {
    try {
      return JSON.parse(localStorage.getItem('admin_user') || localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  })();
  const effectiveRole = (user?.role || storedUser?.role || '').toLowerCase();
  const effectiveReadOnly = isReadOnly || !canEditMenu('trainees');
  const canManageRemark = effectiveRole === 'superadmin' || effectiveRole.startsWith('admin') || canEditMenu('trainees');
  const callerAllowedBranchIds = Array.isArray(user?.allowedBranchIds)
    ? user.allowedBranchIds
    : (Array.isArray(storedUser?.allowedBranchIds) ? storedUser.allowedBranchIds : []);
  const isBranchScopedUser = effectiveRole === 'branch.manager' || (callerAllowedBranchIds.length > 0 && effectiveRole !== 'superadmin' && effectiveRole !== 'applicant');
  const [activeTab, setActiveTab] = useState('personal'); // 'personal' | 'address' | 'license' | 'course' | 'other' | 'documents'
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingRemark, setSavingRemark] = useState(false);
  const [remarkSaveSuccess, setRemarkSaveSuccess] = useState(false);
  const [sameAddress, setSameAddress] = useState(true);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');
  const [documents, setDocuments] = useState([]);
  const [uploadingDocType, setUploadingDocType] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [transformingDoc, setTransformingDoc] = useState(false);
  const [showCertModal, setShowCertModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showHeaderResetConfirm, setShowHeaderResetConfirm] = useState(false);
  const [headerResetting, setHeaderResetting] = useState(false);
  const [trainingSummaryRefreshKey, setTrainingSummaryRefreshKey] = useState(0);
  const [verifyingDocId, setVerifyingDocId] = useState(null);
  const [rejectPromptDoc, setRejectPromptDoc] = useState(null);
  const [rejectPromptReason, setRejectPromptReason] = useState('');

  const [formData, setFormData] = useState({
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

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
        
        const safeFetchArray = (url, opts) => 
          fetch(url, opts).then(r => r.ok ? r.json() : []).then(data => Array.isArray(data) ? data : []).catch(() => []);

        const [
          titles, religions, genders, bloods, provinces, courses, agentBranches, 
          territories, expertises, companies, renewCourseCheckboxes, renewOtherOptions, fullData, docsData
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
          safeFetchArray(`${API_BASE_URL}/masterdata/renew-other-courses?all=true&nationId=${encodeURIComponent(nationId)}`),
          fetch(`${API_BASE_URL}/admin/trainees/${nationId}/full`, { 
            headers: token ? { 'Authorization': `Bearer ${token}` } : {} 
          }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
          safeFetchArray(`${API_BASE_URL}/admin/trainees/${nationId}/documents?_t=${Date.now()}`, {
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
          })
        ]);

        // Ensure addresses has A and C/M
        const rawAddrs = fullData.addresses || [];
        const hasAddrC = rawAddrs.some(a => a.addressType === 'C' || a.addressType === 'M');
        setSameAddress(!hasAddrC);

        let addrs = [...rawAddrs.filter(a => a.addressType === 'A' || a.addressType === 'C' || a.addressType === 'M')];
        if (!addrs.some(a => a.addressType === 'A')) {
          addrs.push({ addressType: 'A', houseNo: '', moo: '', village: '', soi: '', road: '', provinceId: null, districtId: null, subDistrictId: null, postcode: '' });
        }
        if (!addrs.some(a => a.addressType === 'C' || a.addressType === 'M')) {
          addrs.push({ addressType: 'C', houseNo: '', moo: '', village: '', soi: '', road: '', provinceId: null, districtId: null, subDistrictId: null, postcode: '' });
        }

        fullData.addresses = addrs;

        fullData.birthDate = fullData.birthDate ? fullData.birthDate.split('T')[0] : '';
        fullData.idCardExpiry = fullData.idCardExpiry ? fullData.idCardExpiry.split('T')[0] : '';
        fullData.licenses = fullData.licenses?.length > 0 ? fullData.licenses : [{ licenseNo: '', courseType: 'agent', licenseIssueDate: null, licenseExpiryDate: null }];
        fullData.affiliations = fullData.affiliations?.length > 0
          ? fullData.affiliations.map(a => ({
              oldAgentCodeVoluntary: '',
              oldAgentCodeCompulsory: '',
              ...a
            }))
          : [{ brokerType: 'agent', branchId: null, brokerCompany: '', brokerBranch: '', viriyahAgentCode: '', oldAgentCodeVoluntary: '', oldAgentCodeCompulsory: '' }];
        fullData.courses = fullData.courses || [];
        fullData.trainings = fullData.trainings || [];
        fullData.others = fullData.others?.length > 0 ? fullData.others : [{ otherBusiness: '', insuranceExperienceYears: null, salesAreas: [], specialties: [], otherCompanies: [] }];
        fullData.registrations = fullData.registrations?.length > 0 ? fullData.registrations : [{ DeductionPrivilege: null, MasterDegreeStatus: null }];

        if (fullData.titleTh) {
          const matchedTitle = (Array.isArray(titles) ? titles : []).find(t => t.name === fullData.titleTh || t.id?.toString() === fullData.titleTh?.toString());
          if (matchedTitle) {
            fullData.titleTh = matchedTitle.id.toString();
          }
        }

        const rawAgentBranches = Array.isArray(agentBranches) ? agentBranches : [];
        const scopedAgentBranches = isBranchScopedUser
          ? rawAgentBranches.filter(b => callerAllowedBranchIds.includes(b.id ?? b.branchId))
          : rawAgentBranches;

        setMasterData({ 
          titles: Array.isArray(titles) ? titles : [],
          religions: Array.isArray(religions) ? religions : [],
          genders: Array.isArray(genders) ? genders : [],
          bloods: Array.isArray(bloods) ? bloods : [],
          provinces: Array.isArray(provinces) ? provinces : [],
          courses: Array.isArray(courses) ? courses : [],
          agentBranches: scopedAgentBranches,
          territories: Array.isArray(territories) ? territories : [],
          expertises: Array.isArray(expertises) ? expertises : [],
          companies: Array.isArray(companies) ? companies : [],
          renewCourseCheckboxes: Array.isArray(renewCourseCheckboxes) ? renewCourseCheckboxes : [],
          renewOtherOptions: Array.isArray(renewOtherOptions) ? renewOtherOptions : []
        });
        setFormData(fullData);
        setDocuments(Array.isArray(docsData) ? docsData : []);
      } catch (err) {
        console.error('Failed to load trainee full data', err);
      } finally {
        setLoading(false);
      }
    };

    if (nationId) void fetchData();
  }, [nationId]);

  const addrAProvince = formData?.addresses?.find(a => a.addressType === 'A')?.provinceId ?? formData?.addresses?.[0]?.provinceId;
  const addrADistrict = formData?.addresses?.find(a => a.addressType === 'A')?.districtId ?? formData?.addresses?.[0]?.districtId;
  const addrCProvince = formData?.addresses?.find(a => a.addressType === 'C' || a.addressType === 'M')?.provinceId ?? formData?.addresses?.[1]?.provinceId;
  const addrCDistrict = formData?.addresses?.find(a => a.addressType === 'C' || a.addressType === 'M')?.districtId ?? formData?.addresses?.[1]?.districtId;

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

  // Form Handlers
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleArrayChange = (e, arrayName, index) => {
    const { name, value } = e.target;
    setFormData(prev => {
      const newArray = [...prev[arrayName]];
      newArray[index] = { ...newArray[index], [name]: value };
      return { ...prev, [arrayName]: newArray };
    });
  };

  const handleReactSelectChange = (selectedOption, actionMeta, arrayName, index, fieldName) => {
    const value = selectedOption ? selectedOption.value : null;
    setFormData(prev => {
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
    const addrA = formData.addresses.find(a => a.addressType === 'A') || formData.addresses[0];
    const updatedAddrs = formData.addresses.map(a => {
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
    setFormData(prev => ({ ...prev, addresses: updatedAddrs }));
  };

  const handleSameAddressChange = (isSame) => {
    setSameAddress(isSame);
    if (isSame) {
      const addrA = formData.addresses.find(a => a.addressType === 'A') || formData.addresses[0];
      if (addrA) {
        setFormData(prev => ({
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
      nationId: nationId
    }];

    setFormData(prev => ({
      ...prev,
      courses: newCourses
    }));
  };

  const handleCourseDateChange = (dateId) => {
    const newCourses = [...(formData.courses || [])];
    if (newCourses.length === 0) {
      newCourses.push({ courseDateId: dateId, nationId: nationId });
    } else {
      newCourses[0] = { ...newCourses[0], courseDateId: dateId };
    }
    setFormData(prev => ({ ...prev, courses: newCourses }));
  };

  const handleTrainingChange = (courseId, isChecked) => {
    let newTrainings = [...(formData.trainings || [])];
    if (isChecked) {
      if (!newTrainings.some(t => t.courseId?.toString() === courseId.toString())) {
        newTrainings.push({ courseId: Number.parseInt(courseId), nationId: nationId });
      }
    } else {
      newTrainings = newTrainings.filter(t => t.courseId?.toString() !== courseId.toString());
    }
    setFormData(prev => ({ ...prev, trainings: newTrainings }));
  };

  const handleCourseSubjectChange = (otherCourseId, isChecked) => {
    const currentCourseId = formData.courses?.[0]?.courseId || null;
    let newCourses = [...(formData.courses || [])];
    
    if (isChecked) {
      if (newCourses.length === 1 && !newCourses[0].renewOtherId) {
        newCourses[0].renewOtherId = otherCourseId;
      } else if (!newCourses.some(c => c.renewOtherId === otherCourseId)) {
        newCourses.push({
          courseId: currentCourseId,
          courseDateId: null,
          renewOtherId: otherCourseId,
          nationId: nationId
        });
      }
    } else {
      newCourses = newCourses.filter(c => c.renewOtherId !== otherCourseId);
      if (newCourses.length === 0) {
        newCourses.push({
          courseId: currentCourseId,
          courseDateId: null,
          renewOtherId: null,
          nationId: nationId
        });
      }
    }
    setFormData(prev => ({ ...prev, courses: newCourses }));
  };

  const handleRegistrationChange = (e, field) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    const newRegs = [...(formData.registrations || [])];
    if (newRegs.length === 0) newRegs.push({});
    const camelField = field.charAt(0).toLowerCase() + field.slice(1);
    const pascalField = field.charAt(0).toUpperCase() + field.slice(1);
    newRegs[0][camelField] = value;
    newRegs[0][pascalField] = value;
    setFormData(prev => ({ ...prev, registrations: newRegs }));
  };

  // Other Tab Handlers
  const handleOtherChange = (e, field) => {
    const value = e.target.value;
    const newOthers = [...(formData.others || [])];
    if (newOthers.length === 0) newOthers.push({ salesAreas: [], specialties: [], otherCompanies: [] });
    newOthers[0][field] = value;
    setFormData(prev => ({ ...prev, others: newOthers }));
  };

  const handleOtherCheckboxChange = (collectionName, idField, idValue, isChecked) => {
    const newOthers = [...(formData.others || [])];
    if (newOthers.length === 0) newOthers.push({ salesAreas: [], specialties: [], otherCompanies: [] });
    
    let currentList = newOthers[0][collectionName] || [];
    if (isChecked) {
      if (!currentList.some(item => item[idField]?.toString() === idValue.toString())) {
        currentList.push({ [idField]: Number.parseInt(idValue), nationId: nationId });
      }
    } else {
      currentList = currentList.filter(item => item[idField]?.toString() !== idValue.toString());
    }
    
    newOthers[0][collectionName] = currentList;
    setFormData(prev => ({ ...prev, others: newOthers }));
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

    const phone = data.phoneOtp;
    if (!phone?.trim()) {
      errors.push({ tab: 'personal', msg: 'กรุณากรอกเบอร์โทรศัพท์มือถือ' });
    } else if (!/^\d{10}$/.test(phone.replace(/\D/g, ''))) {
      errors.push({ tab: 'personal', msg: 'เบอร์โทรศัพท์มือถือต้องเป็นตัวเลข 10 หลัก' });
    }

    const email = data.emailAlt;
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
    if (!affil.branchId) errors.push({ tab: 'license', msg: 'กรุณาเลือกสังกัดสาขาวิริยะ' });
    
    if (!affil.viriyahAgentCode?.trim()) {
      errors.push({ tab: 'license', msg: 'กรุณากรอกรหัสที่มีสัญญากับ บมจ.วิริยะประกันภัย (5 หลัก)' });
    } else if (!/^\d{5}$/.test(affil.viriyahAgentCode.trim())) {
      errors.push({ tab: 'license', msg: 'รหัสตัวแทนวิริยะต้องเป็นตัวเลข 5 หลัก' });
    }

    if (affil.brokerType === 'corporate' && !affil.brokerCompany?.trim()) {
      errors.push({ tab: 'license', msg: 'กรุณาระบุข้อมูลสังกัดบริษัทโบรกเกอร์' });
    }

    // ตรวจสอบหลักสูตรและการต่ออายุ
    const courseId = data.courses?.[0]?.courseId;
    const selectedCourse = master?.courses?.find(c => c.id === courseId);
    const isRenewal = selectedCourse?.courseName?.includes('ต่อ') || ['2', '3', '4', '6', '7', '8', '9', '10'].includes(courseId?.toString());

    if (isRenewal) {
      if (!lic.licenseNo?.trim()) {
        errors.push({ tab: 'license', msg: 'คอร์สขอต่อใบอนุญาตต้องระบุ "เลขที่ใบอนุญาต" (10 หลัก)' });
      } else if (!/^\d{10}$/.test(lic.licenseNo.trim())) {
        errors.push({ tab: 'license', msg: 'เลขที่ใบอนุญาตต้องเป็นตัวเลข 10 หลัก' });
      } else if (!/^\d{2}(02|04|06)\d{6}$/.test(lic.licenseNo.trim())) {
        errors.push({ tab: 'license', msg: 'เลขที่ใบอนุญาตในหลักที่ 3 และ 4 ต้องเป็น 02, 04 หรือ 06 เท่านั้น' });
      }

      if (!lic.licenseExpiryDate) {
        errors.push({ tab: 'license', msg: 'คอร์สขอต่อใบอนุญาตต้องระบุ "วันหมดอายุใบอนุญาต"' });
      } else {
        const expDate = new Date(lic.licenseExpiryDate);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (expDate <= today) {
          errors.push({ tab: 'license', msg: 'วันที่บัตรหมดอายุต้องมากกว่าวันปัจจุบัน (บัตรต้องยังไม่หมดอายุ)' });
        }
      }
    } else {
      if (lic.licenseNo?.trim()) {
        if (!/^\d{10}$/.test(lic.licenseNo.trim())) {
          errors.push({ tab: 'license', msg: 'เลขที่ใบอนุญาตต้องเป็นตัวเลข 10 หลัก' });
        } else if (!/^\d{2}(02|04|06)\d{6}$/.test(lic.licenseNo.trim())) {
          errors.push({ tab: 'license', msg: 'เลขที่ใบอนุญาตในหลักที่ 3 และ 4 ต้องเป็น 02, 04 หรือ 06 เท่านั้น' });
        }
        if (lic.licenseExpiryDate) {
          const expDate = new Date(lic.licenseExpiryDate);
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          if (expDate <= today) {
            errors.push({ tab: 'license', msg: 'วันที่บัตรหมดอายุต้องมากกว่าวันปัจจุบัน (บัตรต้องยังไม่หมดอายุ)' });
          }
        }
      }
    }

    // 4. หลักสูตรที่อบรม
    // ในโหมด Admin: อนุญาตให้บันทึกได้แม้ว่าจะเคลียร์วิชาลงทะเบียนออกทั้งหมดก็ตาม เพื่อรองรับกรณีที่อบรมผ่านแล้วและต้องการเคลียร์วิชาที่ค้างออก
    if (courseId) {
      const isComplex = selectedCourse && selectedCourse.dateId === null;
      if (isComplex) {
        const deduction = data.registrations?.[0]?.DeductionPrivilege;
        const degStatus = data.registrations?.[0]?.MasterDegreeStatus;
        if (deduction?.includes('MasterDegree') && !degStatus) {
          errors.push({ tab: 'course', msg: 'กรณีสำเร็จการศึกษาปริญญาโท กรุณาระบุสถานะการยื่นเอกสารลดหย่อน' });
        }
      }
    }

    return errors;
  };

  // Submit Handler
  // Submit Handler (Keeps modal open on save without browser alert)
  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (effectiveReadOnly) return;
    setSaveSuccessMsg('');
    setSaveErrorMsg('');

    const validationErrors = validateForm(formData, masterData);
    if (validationErrors.length > 0) {
      setActiveTab(validationErrors[0].tab);
      setSaveErrorMsg(`⚠️ กรุณาตรวจสอบข้อมูล: ${validationErrors[0].msg}`);
      return;
    }

    setSaving(true);
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      
      const addrA = formData.addresses?.find(a => a.addressType === 'A') || formData.addresses?.[0];
      const addrC = formData.addresses?.find(a => a.addressType === 'C' || a.addressType === 'M') || formData.addresses?.[1];

      const finalAddresses = [];
      if (addrA) {
        finalAddresses.push({ ...addrA, addressType: 'A' });
      }
      if (!sameAddress && addrC) {
        finalAddresses.push({ ...addrC, addressType: 'C' });
      }

      const selectedTitleObj = masterData.titles.find(t => t.id?.toString() === formData.titleTh?.toString() || t.name === formData.titleTh);
      const resolvedTitleTh = selectedTitleObj ? selectedTitleObj.name : formData.titleTh;

      const payload = {
        ...formData,
        titleTh: resolvedTitleTh,
        addresses: finalAddresses,
        birthDate: formData.birthDate ? new Date(formData.birthDate).toISOString() : null,
        idCardExpiry: formData.idCardExpiry ? new Date(formData.idCardExpiry).toISOString() : null,
        religionId: formData.religionId ? Number.parseInt(formData.religionId) : null,
        genderId: formData.genderId ? Number.parseInt(formData.genderId) : null,
        bloodGroupId: formData.bloodGroupId ? Number.parseInt(formData.bloodGroupId) : null
      };

      const res = await fetch(`${API_BASE_URL}/admin/trainees/${nationId}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        setSaveSuccessMsg('บันทึกข้อมูลและประวัติการแก้ไขเรียบร้อยแล้ว');
        if (onSuccess) {
          onSuccess(false); // Update background list silently, DO NOT close modal
        }
        setTimeout(() => {
          setSaveSuccessMsg('');
        }, 5000);
      } else {
        const err = await res.json().catch(() => ({}));
        setSaveErrorMsg(err.message || 'ไม่สามารถบันทึกข้อมูลได้');
      }
    } catch (err) {
      console.error(err);
      setSaveErrorMsg('เกิดข้อผิดพลาดในการบันทึก: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRemarkOnly = async () => {
    if (!canManageRemark) return;
    setSavingRemark(true);
    setRemarkSaveSuccess(false);
    setSaveErrorMsg('');
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/admin/trainees/${nationId}/remark`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ remark: formData.remark || '' })
      });

      if (res.ok) {
        setRemarkSaveSuccess(true);
        if (onSuccess) {
          onSuccess(false); // Silently refresh the list in background
        }
        setTimeout(() => {
          setRemarkSaveSuccess(false);
        }, 4000);
      } else {
        const errData = await res.json().catch(() => ({}));
        setSaveErrorMsg(errData.message || 'บันทึกหมายเหตุไม่สำเร็จ');
      }
    } catch (err) {
      setSaveErrorMsg(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSavingRemark(false);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-black/60 z-[60] backdrop-blur-sm">
        <div className="bg-white px-8 py-6 rounded-2xl shadow-2xl flex items-center gap-3 font-semibold text-slate-700">
          <i className="fas fa-spinner fa-spin text-primary text-xl"></i> กำลังโหลดข้อมูล...
        </div>
      </div>
    );
  }

  const currentCourseType = formData.courses?.[0]?.courseId;
  const selectedCourseObj = masterData?.courses?.find(c => c.id === currentCourseType);
  const isComplexCourse = selectedCourseObj && selectedCourseObj.dateId === null;
  const showDeductionPrivilege = currentCourseType === 9 || currentCourseType === 10 || currentCourseType === '9' || currentCourseType === '10';

  const deductionVal = formData.registrations?.[0]?.DeductionPrivilege || formData.registrations?.[0]?.deductionPrivilege || '';
  const isDeductionMaster = deductionVal === 'Y' || deductionVal.includes('MasterDegree') || deductionVal.includes('ปริญญาโท') || deductionVal.includes('สำเร็จการศึกษา');
  const masterStatusVal = formData.registrations?.[0]?.MasterDegreeStatus || formData.registrations?.[0]?.masterDegreeStatus || '';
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

  const documentTypes = [
    { key: 'Profile', altKeys: ['profile', 'Profile'], label: 'ภาพถ่ายหน้าตรง (Profile)' },
    { key: 'IDCardFace', altKeys: ['idCardWithFace', 'IDCardFace', 'idcardface', 'idcardwithface'], label: 'ภาพถ่ายคู่บัตร ปชช. (IDCardFace)' },
    { key: 'IDCard', altKeys: ['idCard', 'IDCard', 'idcard'], label: 'ภาพถ่ายบัตร ปชช. (IDCard)' },
    { key: 'MasterDegreeDoc', altKeys: ['masterdegreedoc', 'masterdegree', 'MasterDegreeDoc'], label: 'เอกสารขอยกเว้นวุฒิ ป.โท / ลดหย่อน' },
    { key: 'LicenseDoc', altKeys: ['licensedoc', 'license', 'LicenseDoc'], label: 'สำเนาใบอนุญาตตัวแทน/นายหน้า' }
  ];

  const handleVerifyDocument = async (docId, status, reason = '') => {
    if (!docId || effectiveReadOnly) return;
    setVerifyingDocId(docId);
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/documents/${docId}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ status, rejectReason: reason })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveErrorMsg(json.message || 'บันทึกผลตรวจสอบเอกสารไม่สำเร็จ');
        return;
      }
      setDocuments(prev => prev.map(d => d.id === docId ? {
        ...d,
        verifyStatus: json.verifyStatus || status,
        rejectReason: json.rejectReason ?? (status === 'Rejected' ? reason : null),
        verifiedBy: json.verifiedBy,
        verifiedAt: json.verifiedAt
      } : d));
      setRejectPromptDoc(null);
      setRejectPromptReason('');
      setSaveSuccessMsg(json.message || 'อัปเดตสถานะตรวจเอกสารเรียบร้อยแล้ว');
    } catch (err) {
      setSaveErrorMsg(err?.message || 'เกิดข้อผิดพลาดในการตรวจสอบเอกสาร');
    } finally {
      setVerifyingDocId(null);
    }
  };

  const handleUploadDocument = async (e, docType) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile || effectiveReadOnly) return;

    const targetNationId = formData?.nationId || nationId;
    if (!targetNationId) return;

    setUploadingDocType(docType);
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
    try {
      const prepared = await prepareImageForUpload(rawFile);

      const fd = new FormData();
      fd.append('nationalId', targetNationId);
      fd.append('phone', formData?.phoneOtp || '0000000000');
      fd.append(docType, prepared.file);

      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/upload`, {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
        body: fd
      });

      if (res.ok) {
        const upData = await res.json().catch(() => ({}));
        const upFile = upData?.files?.[0];
        const docRes = await fetch(`${API_BASE_URL}/admin/trainees/${targetNationId}/documents?_t=${Date.now()}`, {
          headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        if (docRes.ok) {
          const updatedDocs = await docRes.json();
          setDocuments(Array.isArray(updatedDocs) ? updatedDocs : []);
        }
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
        setSaveSuccessMsg(`อัปโหลดรูปภาพเรียบร้อยแล้ว (${notes.join(' • ')})`);
      } else {
        const errData = await res.json().catch(() => ({}));
        setSaveErrorMsg(errData.message || 'อัปโหลดรูปภาพไม่สำเร็จ');
      }
    } catch (err) {
      console.error('Failed to upload document:', err);
      setSaveErrorMsg(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อเพื่ออัปโหลดรูปภาพ');
    } finally {
      setUploadingDocType(null);
      e.target.value = '';
    }
  };

  const handleTransformPreviewDoc = async ({ rotateDegrees = 0, flipHorizontal = false }) => {
    if (!previewDoc?.documentId || effectiveReadOnly || transformingDoc) return;
    const targetNationId = formData?.nationId || nationId;
    setTransformingDoc(true);
    setSaveErrorMsg('');
    try {
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE_URL}/upload/transform/${previewDoc.documentId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ rotateDegrees, flipHorizontal })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveErrorMsg(data.message || 'ปรับทิศทางรูปภาพไม่สำเร็จ');
        return;
      }
      const nextUrl = data.publicUrl || `${API_ORIGIN}${data.filePath}?t=${Date.now()}`;
      setPreviewDoc(prev => prev ? {
        ...prev,
        imageUrl: nextUrl,
        publicUrl: data.publicUrl || nextUrl,
        subtitle: `อัปเดตล่าสุด: ${new Date(data.uploadedAt || Date.now()).toLocaleString('th-TH')}`
      } : null);
      if (targetNationId) {
        const docRes = await fetch(`${API_BASE_URL}/admin/trainees/${targetNationId}/documents?_t=${Date.now()}`, {
          headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        if (docRes.ok) {
          const updatedDocs = await docRes.json();
          setDocuments(Array.isArray(updatedDocs) ? updatedDocs : []);
        }
      }
      setSaveSuccessMsg(flipHorizontal ? 'กลับภาพซ้าย-ขวาและบันทึกเรียบร้อยแล้ว' : `หมุนภาพ ${rotateDegrees}° และบันทึกเรียบร้อยแล้ว`);
    } catch (err) {
      setSaveErrorMsg(err?.message || 'เกิดข้อผิดพลาดในการปรับทิศทางรูปภาพ');
    } finally {
      setTransformingDoc(false);
    }
  };

  const handleHeaderReset5y = async () => {
    const targetNationId = formData?.nationId || nationId;
    if (!targetNationId || headerResetting) return;
    setHeaderResetting(true);
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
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
        setSaveErrorMsg(data.message || 'ไม่สามารถรีเซ็ตผลการอบรมรอบ 5 ปีได้ กรุณาตรวจสอบสิทธิ์');
        setShowHeaderResetConfirm(false);
        return;
      }

      const nonOicIds = (masterData?.renewCourseCheckboxes || [])
        .filter(c => c.defaultPillarId === 4)
        .map(c => c.id?.toString());
      setFormData(prev => ({
        ...prev,
        trainingCycleResetAt: data?.resetAt || new Date().toISOString(),
        trainings: (prev.trainings || []).filter(t => nonOicIds.includes(t.courseId?.toString()))
      }));
      setTrainingSummaryRefreshKey(k => k + 1);
      setShowHeaderResetConfirm(false);
      setSaveSuccessMsg(data.message || 'รีเซ็ตผลการอบรมรอบ 5 ปีเรียบร้อยแล้ว เริ่มสะสมใหม่ (0 ชม.) และเก็บประวัติรอบเดิมไว้แล้ว');
    } catch (err) {
      setSaveErrorMsg(err?.message || 'เกิดข้อผิดพลาดในการรีเซ็ตผลการอบรม');
      setShowHeaderResetConfirm(false);
    } finally {
      setHeaderResetting(false);
    }
  };

  const selectTab = (tabKey, event) => {
    setActiveTab(tabKey);
    event?.currentTarget?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', container: 'nearest' });
  };

  const fieldsetDisabledClass = "border-0 p-0 m-0 min-w-0 space-y-4 disabled:opacity-100 [&_input:disabled]:bg-gray-100 [&_input:disabled]:text-gray-800 [&_input:disabled]:cursor-not-allowed [&_select:disabled]:bg-gray-100 [&_select:disabled]:text-gray-800 [&_select:disabled]:cursor-not-allowed [&_textarea:disabled]:bg-gray-100 [&_textarea:disabled]:text-gray-800 [&_textarea:disabled]:cursor-not-allowed";

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black/60 z-[60] p-4 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden relative animate-in fade-in duration-200">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 flex justify-between items-center bg-gray-50 flex-shrink-0">
          <div>
            <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
              <i className={`fas ${effectiveReadOnly ? 'fa-id-card text-blue-600' : 'fa-user-edit text-primary'}`}></i> 
              {effectiveReadOnly ? 'รายละเอียดข้อมูลผู้สมัคร:' : 'แก้ไขข้อมูลผู้สมัคร:'} {formData?.firstNameTh} {formData?.lastNameTh}
              {effectiveReadOnly && (
                <span className="ml-2 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800 border border-blue-200 inline-flex items-center gap-1">
                  <i className="fas fa-lock text-[10px]"></i> ดูข้อมูลเท่านั้น (Read-Only)
                </span>
              )}
            </h3>
            <p className="text-xs text-gray-500 font-mono">Nation ID: {formData?.nationId || nationId}</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowHistoryModal(true)}
              className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer transition"
              title="ดูประวัติผลการอบรมย้อนหลังก่อน Reset และประวัติผล Stamp ทั้งหมด"
            >
              <i className="fas fa-history text-indigo-600"></i>
              <span>ผลการอบรมย้อนหลัง</span>
            </button>
            {!effectiveReadOnly && (
              <button
                type="button"
                onClick={() => setShowHeaderResetConfirm(true)}
                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer transition"
                title="รีเซ็ตวิชาสะสม 5 ปีเป็น 0 เพื่อเริ่มรอบใหม่หลังต่ออายุบัตร (เก็บประวัติรอบเดิมไว้ดูย้อนหลังได้)"
              >
                <i className="fas fa-rotate-left"></i>
                <span>reset ผลการอบรม</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCertModal(true)}
              className="px-3 py-1.5 rounded-lg bg-[#003B6F] hover:bg-[#00284d] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
              title="พิมพ์หนังสือรับรองผ่านอบรม / สรุปชั่วโมง 5 ปี (PDF + QR)"
            >
              <i className="fas fa-certificate text-[#ffc107]"></i>
              <span>ใบรับรอง / สรุป 5 ปี (PDF)</span>
            </button>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 focus:outline-none p-1 rounded-lg hover:bg-gray-200" title="ปิดหน้าต่าง">
              <i className="fas fa-times text-xl"></i>
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div
          role="tablist"
          aria-label="หมวดหมู่ข้อมูลผู้สมัคร"
          className="flex border-b border-gray-200 bg-white overflow-x-auto flex-shrink-0 px-4"
        >
          <button 
            type="button"
            role="tab"
            id="trainee-tab-personal"
            aria-selected={activeTab === 'personal'}
            onClick={(e) => selectTab('personal', e)} 
            className="px-4 py-3 text-sm font-bold whitespace-nowrap flex-shrink-0 border-b-2 transition-all border-transparent text-gray-500 hover:text-gray-700 aria-selected:border-primary aria-selected:text-primary"
          >
            1. ข้อมูลส่วนตัว
          </button>

          <button 
            type="button"
            role="tab"
            id="trainee-tab-address"
            aria-selected={activeTab === 'address'}
            onClick={(e) => selectTab('address', e)} 
            className="px-4 py-3 text-sm font-bold whitespace-nowrap flex-shrink-0 border-b-2 transition-all border-transparent text-gray-500 hover:text-gray-700 aria-selected:border-primary aria-selected:text-primary"
          >
            2. ข้อมูลที่อยู่
          </button>

          <button 
            type="button"
            role="tab"
            id="trainee-tab-license"
            aria-selected={activeTab === 'license'}
            onClick={(e) => selectTab('license', e)} 
            className="px-4 py-3 text-sm font-bold whitespace-nowrap flex-shrink-0 border-b-2 transition-all border-transparent text-gray-500 hover:text-gray-700 aria-selected:border-primary aria-selected:text-primary"
          >
            3. ใบอนุญาตและการทำงาน
          </button>

          <button 
            type="button"
            role="tab"
            id="trainee-tab-course"
            aria-selected={activeTab === 'course'}
            onClick={(e) => selectTab('course', e)} 
            className="px-4 py-3 text-sm font-bold whitespace-nowrap flex-shrink-0 border-b-2 transition-all border-transparent text-gray-500 hover:text-gray-700 aria-selected:border-primary aria-selected:text-primary"
          >
            4. หลักสูตรที่อบรม
          </button>

          <button 
            type="button"
            role="tab"
            id="trainee-tab-other"
            aria-selected={activeTab === 'other'}
            onClick={(e) => selectTab('other', e)} 
            className="px-4 py-3 text-sm font-bold whitespace-nowrap flex-shrink-0 border-b-2 transition-all border-transparent text-gray-500 hover:text-gray-700 aria-selected:border-primary aria-selected:text-primary"
          >
            5. ข้อมูลอื่นๆ & ธุรกิจ
          </button>

          <button 
            type="button"
            role="tab"
            id="trainee-tab-documents"
            aria-selected={activeTab === 'documents'}
            onClick={(e) => selectTab('documents', e)} 
            className="px-4 py-3 text-sm font-bold whitespace-nowrap flex-shrink-0 border-b-2 transition-all border-transparent text-gray-500 hover:text-gray-700 aria-selected:border-primary aria-selected:text-primary inline-flex items-center gap-1.5"
          >
            <span>6. รูปภาพ & เอกสาร</span>
            {documents.length > 0 && (
              <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-blue-100 text-primary">
                {documents.length}
              </span>
            )}
          </button>
        </div>

        {/* In-Modal Notification Banners */}
        {saveSuccessMsg && (
          <div className="mx-6 mt-3 p-3.5 bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-xl flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2 duration-200 flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center flex-shrink-0 text-emerald-600">
                <i className="fas fa-check text-base"></i>
              </div>
              <div>
                <p className="font-bold text-sm text-emerald-900">{saveSuccessMsg}</p>
                <p className="text-xs text-emerald-700">ระบบบันทึกข้อมูลและประวัติการแก้ไขเรียบร้อยแล้ว หน้าต่างนี้ยังคงเปิดอยู่เพื่อให้คุณแก้ไขหรือตรวจสอบต่อได้</p>
              </div>
            </div>
            <button 
              type="button" 
              onClick={() => setSaveSuccessMsg('')} 
              className="text-emerald-500 hover:text-emerald-700 p-1.5 rounded-lg hover:bg-emerald-100 transition-colors"
            >
              <i className="fas fa-times text-sm"></i>
            </button>
          </div>
        )}

        {saveErrorMsg && (
          <div className="mx-6 mt-3 p-3.5 bg-red-50 border border-red-300 text-red-800 rounded-xl flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2 duration-200 flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0 text-red-600">
                <i className="fas fa-exclamation text-base"></i>
              </div>
              <div>
                <p className="font-bold text-sm text-red-900">ไม่สามารถบันทึกข้อมูลได้</p>
                <p className="text-xs text-red-700">{saveErrorMsg}</p>
              </div>
            </div>
            <button 
              type="button" 
              onClick={() => setSaveErrorMsg('')} 
              className="text-red-500 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-100 transition-colors"
            >
              <i className="fas fa-times text-sm"></i>
            </button>
          </div>
        )}

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 bg-gray-50">
          <form id="editPersonForm" onSubmit={handleSubmit}>
            
            {/* TAB 1: PERSONAL INFO */}
            {activeTab === 'personal' && (
              <div className="space-y-4 animate-in fade-in duration-150">
                {canManageRemark && (
                  <div className="bg-white p-5 rounded-xl border border-amber-200 shadow-sm space-y-3 bg-amber-50/20">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-gray-800 flex items-center gap-2">
                        <i className="fas fa-sticky-note text-amber-600"></i> หมายเหตุ
                        <span className="text-xs font-normal text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                          เฉพาะ Super Admin / Admin
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={handleSaveRemarkOnly}
                        disabled={savingRemark}
                        className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white rounded-lg text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
                        title="บันทึกหมายเหตุทันที"
                      >
                        {savingRemark ? (
                          <>
                            <i className="fas fa-spinner fa-spin"></i> กำลังบันทึก...
                          </>
                        ) : (
                          <>
                            <i className="fas fa-save"></i> บันทึกหมายเหตุ
                          </>
                        )}
                      </button>
                    </div>
                    <textarea
                      name="remark"
                      rows={3}
                      value={formData.remark || ''}
                      onChange={handleChange}
                      placeholder="กรอกหมายเหตุเกี่ยวกับผู้ใช้งาน/ผู้สมัคร..."
                      className="w-full px-3.5 py-2.5 bg-white border border-amber-300 rounded-lg text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 transition-all resize-y shadow-inner"
                    />
                    {remarkSaveSuccess && (
                      <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5 animate-in fade-in">
                        <i className="fas fa-check-circle text-emerald-600"></i> บันทึกหมายเหตุเรียบร้อยแล้ว
                      </p>
                    )}
                  </div>
                )}

                <fieldset disabled={effectiveReadOnly} className={fieldsetDisabledClass}>
                  <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
                  <h4 className="font-bold text-gray-700 border-b pb-2 flex items-center gap-2">
                    <i className="fas fa-id-badge text-primary"></i> ข้อมูลส่วนบุคคลพื้นฐาน
                  </h4>
                  
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">คำนำหน้า (ไทย)</span>
                      <select 
                        name="titleTh" 
                        value={masterData.titles.find(t => t.name === formData?.titleTh || t.id?.toString() === formData?.titleTh?.toString())?.id?.toString() || formData?.titleTh || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm bg-white focus:ring-2 focus:ring-primary focus:outline-none"
                      >
                        <option value="">-- เลือกคำนำหน้า --</option>
                        {masterData.titles.map(t => (
                          <option key={t.id} value={t.id.toString()}>{t.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">ชื่อ (ไทย)</span>
                      <input 
                        type="text" 
                        name="firstNameTh" 
                        value={formData?.firstNameTh || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">นามสกุล (ไทย)</span>
                      <input 
                        type="text" 
                        name="lastNameTh" 
                        value={formData?.lastNameTh || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <ThaiDatePicker
                        label="วัน/เดือน/ปี เกิด"
                        id="birthDate"
                        name="birthDate"
                        value={formData?.birthDate ? formData.birthDate.split('T')[0] : ''}
                        onChange={handleChange}
                        disabled={effectiveReadOnly}
                        inputClassName="!py-2 !text-sm !rounded-lg"
                      />
                    </div>

                    <div>
                      <ThaiDatePicker
                        label="วันหมดอายุบัตรประชาชน"
                        id="idCardExpiry"
                        name="idCardExpiry"
                        value={formData?.idCardExpiry ? formData.idCardExpiry.split('T')[0] : ''}
                        onChange={handleChange}
                        disabled={effectiveReadOnly}
                        inputClassName="!py-2 !text-sm !rounded-lg"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">เพศ</span>
                      <select 
                        name="genderId" 
                        value={formData?.genderId || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm bg-white focus:ring-2 focus:ring-primary focus:outline-none"
                      >
                        <option value="">-- เลือกเพศ --</option>
                        {masterData.genders.map(g => (
                          <option key={g.id} value={g.id.toString()}>{g.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">ศาสนา</span>
                      <select 
                        name="religionId" 
                        value={formData?.religionId || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm bg-white focus:ring-2 focus:ring-primary focus:outline-none"
                      >
                        <option value="">-- เลือกศาสนา --</option>
                        {masterData.religions.map(r => (
                          <option key={r.id} value={r.id.toString()}>{r.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">กรุ๊ปเลือด</span>
                      <select 
                        name="bloodGroupId" 
                        value={formData?.bloodGroupId || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm bg-white focus:ring-2 focus:ring-primary focus:outline-none"
                      >
                        <option value="">-- เลือกกรุ๊ปเลือด --</option>
                        {masterData.bloods.map(b => (
                          <option key={b.id} value={b.id.toString()}>{b.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
                  <h4 className="font-bold text-gray-700 border-b pb-2 flex items-center gap-2">
                    <i className="fas fa-phone-alt text-primary"></i> ข้อมูลการติดต่อและโซเชียล
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">เบอร์โทรศัพท์ (มือถือ)</span>
                      <input 
                        type="text" 
                        name="phoneOtp" 
                        value={formData?.phoneOtp || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">อีเมล (Email)</span>
                      <input 
                        type="email" 
                        name="emailAlt" 
                        value={formData?.emailAlt || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">Line ID</span>
                      <input 
                        type="text" 
                        name="lineId" 
                        value={formData?.lineId || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">Facebook</span>
                      <input 
                        type="text" 
                        name="facebook" 
                        value={formData?.facebook || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">Instagram</span>
                      <input 
                        type="text" 
                        name="instagram" 
                        value={formData?.instagram || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">แพ้อาหาร / ข้อจำกัด</span>
                      <input 
                        type="text" 
                        name="foodAllergy" 
                        value={formData?.foodAllergy || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">โรคประจำตัว</span>
                      <input 
                        type="text" 
                        name="medicalCondition" 
                        value={formData?.medicalCondition || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">ผู้ติดต่อฉุกเฉิน (ชื่อ-สกุล)</span>
                      <input 
                        type="text" 
                        name="emergencyContactName" 
                        value={formData?.emergencyContactName || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">เบอร์ผู้ติดต่อฉุกเฉิน</span>
                      <input 
                        type="text" 
                        name="emergencyContactPhone" 
                        value={formData?.emergencyContactPhone || ''} 
                        onChange={handleChange} 
                        className="w-full border rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-primary focus:outline-none" 
                      />
                    </div>
                  </div>
                </div>
              </fieldset>
            </div>
          )}

          {/* TAB 2: ADDRESSES */}
          {activeTab === 'address' && (() => {
            const idxA = formData?.addresses?.findIndex(a => a.addressType === 'A') ?? -1;
            const idxC = formData?.addresses?.findIndex(a => a.addressType === 'C' || a.addressType === 'M') ?? -1;
            const actualIdxA = idxA !== -1 ? idxA : 0;
            const actualIdxC = idxC !== -1 ? idxC : 1;
            const addrA = formData?.addresses?.[actualIdxA] || {};
            const addrC = formData?.addresses?.[actualIdxC] || {};

            return (
              <fieldset disabled={effectiveReadOnly} className={fieldsetDisabledClass}>
                <div className="space-y-4 animate-in fade-in duration-150">
                  {/* 1. ที่อยู่ตามทะเบียนบ้าน */}
                  <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
                    <div className="flex justify-between items-center border-b pb-2">
                      <h4 className="font-bold text-gray-700 flex items-center gap-2">
                        <i className="fas fa-map-marker-alt text-primary"></i> ที่อยู่ตามทะเบียนบ้าน
                      </h4>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">บ้านเลขที่ <span className="text-red-500">*</span></span>
                        <input 
                          type="text" 
                          name="houseNo" 
                          value={addrA.houseNo || ''} 
                          onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)} 
                          className="w-full border rounded-lg p-2.5 text-sm" 
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">หมู่ที่</span>
                        <input 
                          type="text" 
                          name="moo" 
                          value={addrA.moo || ''} 
                          onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)} 
                          className="w-full border rounded-lg p-2.5 text-sm" 
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">หมู่บ้าน / อาคาร</span>
                        <input 
                          type="text" 
                          name="village" 
                          value={addrA.village || ''} 
                          onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)} 
                          className="w-full border rounded-lg p-2.5 text-sm" 
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">ซอย</span>
                        <input 
                          type="text" 
                          name="soi" 
                          value={addrA.soi || ''} 
                          onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)} 
                          className="w-full border rounded-lg p-2.5 text-sm" 
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">ถนน</span>
                        <input 
                          type="text" 
                          name="road" 
                          value={addrA.road || ''} 
                          onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)} 
                          className="w-full border rounded-lg p-2.5 text-sm" 
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">จังหวัด <span className="text-red-500">*</span></span>
                        <Select
                          options={masterData.provinces.map(p => ({ value: p.provinceId, label: p.provinceThai }))}
                          value={masterData.provinces.filter(p => p.provinceId === addrA.provinceId).map(p => ({ value: p.provinceId, label: p.provinceThai }))[0] || null}
                          onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxA, 'provinceId')}
                          placeholder="เลือกจังหวัด..."
                          isDisabled={effectiveReadOnly}
                          isClearable
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">อำเภอ/เขต <span className="text-red-500">*</span></span>
                        <Select
                          options={districtsA.map(d => ({ value: d.districtId, label: d.districtThai }))}
                          value={districtsA.filter(d => d.districtId === addrA.districtId).map(d => ({ value: d.districtId, label: d.districtThai }))[0] || null}
                          onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxA, 'districtId')}
                          placeholder={addrA.provinceId ? "เลือกอำเภอ/เขต..." : "กรุณาเลือกจังหวัดก่อน"}
                          isDisabled={effectiveReadOnly || !addrA.provinceId}
                          isClearable
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">ตำบล/แขวง <span className="text-red-500">*</span></span>
                        <Select
                          options={subDistrictsA.map(s => ({ value: s.subDistrictId, label: s.subDistrictThai, zipcode: s.zipcode }))}
                          value={subDistrictsA.filter(s => s.subDistrictId === addrA.subDistrictId).map(s => ({ value: s.subDistrictId, label: s.subDistrictThai, zipcode: s.zipcode }))[0] || null}
                          onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxA, 'subDistrictId')}
                          placeholder={addrA.districtId ? "เลือกตำบล/แขวง..." : "กรุณาเลือกอำเภอก่อน"}
                          isDisabled={effectiveReadOnly || !addrA.districtId}
                          isClearable
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">รหัสไปรษณีย์ <span className="text-red-500">*</span></span>
                        <input 
                          type="text" 
                          name="postcode" 
                          value={addrA.postcode || ''} 
                          onChange={(e) => handleArrayChange(e, 'addresses', actualIdxA)} 
                          className="w-full border rounded-lg p-2.5 text-sm font-mono" 
                        />
                      </div>
                    </div>
                  </div>

                  {/* 2. ที่อยู่สำหรับจัดส่งเอกสาร */}
                  <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
                    <div className="flex justify-between items-center border-b pb-2">
                      <h4 className="font-bold text-gray-700 flex items-center gap-2">
                        <i className="fas fa-map-marker-alt text-primary"></i> ที่อยู่สำหรับจัดส่งเอกสาร
                      </h4>
                    </div>

                    {/* Radio selection */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <label className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-all ${sameAddress ? 'border-primary bg-blue-50/50 text-primary ring-1 ring-primary/20 shadow-xs' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
                        <input 
                          type="radio" 
                          name="traineeSameAddressChoice"
                          className="w-4 h-4 text-primary focus:ring-primary accent-primary"
                          checked={sameAddress}
                          onChange={() => handleSameAddressChange(true)}
                        />
                        <span className="font-bold text-sm">ใช้ที่อยู่เดียวกับที่อยู่ตามทะเบียนบ้าน</span>
                      </label>

                      <label className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-all ${!sameAddress ? 'border-primary bg-blue-50/50 text-primary ring-1 ring-primary/20 shadow-xs' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
                        <input 
                          type="radio" 
                          name="traineeSameAddressChoice"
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
                          <i className="fas fa-check-circle text-lg"></i>
                        </div>
                        <div>
                          <div className="font-bold text-slate-700">ใช้ที่อยู่เดียวกับที่อยู่ตามทะเบียนบ้าน</div>
                          <div className="text-xs text-slate-500 mt-0.5">ระบบจะใช้ที่อยู่ตามทะเบียนบ้านที่ระบุด้านบนเป็นที่อยู่สำหรับจัดส่งเอกสารโดยอัตโนมัติ</div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4 pt-2">
                        {!effectiveReadOnly && (
                          <div className="flex justify-end">
                            <button 
                              type="button" 
                              onClick={handleCopyAddress} 
                              className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-3 py-1.5 rounded-lg transition-all"
                            >
                              📋 คัดลอกจากที่อยู่ตามทะเบียนบ้าน
                            </button>
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">บ้านเลขที่ <span className="text-red-500">*</span></span>
                            <input 
                              type="text" 
                              name="houseNo" 
                              value={addrC.houseNo || ''} 
                              onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)} 
                              className="w-full border rounded-lg p-2.5 text-sm" 
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">หมู่ที่</span>
                            <input 
                              type="text" 
                              name="moo" 
                              value={addrC.moo || ''} 
                              onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)} 
                              className="w-full border rounded-lg p-2.5 text-sm" 
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">หมู่บ้าน / อาคาร</span>
                            <input 
                              type="text" 
                              name="village" 
                              value={addrC.village || ''} 
                              onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)} 
                              className="w-full border rounded-lg p-2.5 text-sm" 
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">ซอย</span>
                            <input 
                              type="text" 
                              name="soi" 
                              value={addrC.soi || ''} 
                              onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)} 
                              className="w-full border rounded-lg p-2.5 text-sm" 
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">ถนน</span>
                            <input 
                              type="text" 
                              name="road" 
                              value={addrC.road || ''} 
                              onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)} 
                              className="w-full border rounded-lg p-2.5 text-sm" 
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">จังหวัด <span className="text-red-500">*</span></span>
                            <Select
                              options={masterData.provinces.map(p => ({ value: p.provinceId, label: p.provinceThai }))}
                              value={masterData.provinces.filter(p => p.provinceId === addrC.provinceId).map(p => ({ value: p.provinceId, label: p.provinceThai }))[0] || null}
                              onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxC, 'provinceId')}
                              placeholder="เลือกจังหวัด..."
                              isDisabled={effectiveReadOnly}
                              isClearable
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">อำเภอ/เขต <span className="text-red-500">*</span></span>
                            <Select
                              options={districtsC.map(d => ({ value: d.districtId, label: d.districtThai }))}
                              value={districtsC.filter(d => d.districtId === addrC.districtId).map(d => ({ value: d.districtId, label: d.districtThai }))[0] || null}
                              onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxC, 'districtId')}
                              placeholder={addrC.provinceId ? "เลือกอำเภอ/เขต..." : "กรุณาเลือกจังหวัดก่อน"}
                              isDisabled={effectiveReadOnly || !addrC.provinceId}
                              isClearable
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">ตำบล/แขวง <span className="text-red-500">*</span></span>
                            <Select
                              options={subDistrictsC.map(s => ({ value: s.subDistrictId, label: s.subDistrictThai, zipcode: s.zipcode }))}
                              value={subDistrictsC.filter(s => s.subDistrictId === addrC.subDistrictId).map(s => ({ value: s.subDistrictId, label: s.subDistrictThai, zipcode: s.zipcode }))[0] || null}
                              onChange={(sel) => handleReactSelectChange(sel, null, 'addresses', actualIdxC, 'subDistrictId')}
                              placeholder={addrC.districtId ? "เลือกตำบล/แขวง..." : "กรุณาเลือกอำเภอก่อน"}
                              isDisabled={effectiveReadOnly || !addrC.districtId}
                              isClearable
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">รหัสไปรษณีย์ <span className="text-red-500">*</span></span>
                            <input 
                              type="text" 
                              name="postcode" 
                              value={addrC.postcode || ''} 
                              onChange={(e) => handleArrayChange(e, 'addresses', actualIdxC)} 
                              className="w-full border rounded-lg p-2.5 text-sm font-mono" 
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </fieldset>
            );
          })()}

          {/* TAB 3: LICENSES & AFFILIATION */}
          {activeTab === 'license' && (
            <fieldset disabled={effectiveReadOnly} className={fieldsetDisabledClass}>
              <div className="space-y-4 animate-in fade-in duration-150">
                <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
                  <h4 className="font-bold text-gray-700 border-b pb-2 flex items-center gap-2">
                    <i className="fas fa-certificate text-primary"></i> ข้อมูลใบอนุญาต
                  </h4>

                  {formData?.licenses.map((license, index) => (
                    <div key={index} className="grid grid-cols-1 md:grid-cols-4 gap-4">
                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">ประเภทใบอนุญาต</span>
                        <select 
                          name="courseType" 
                          value={license.courseType || 'agent'} 
                          onChange={(e) => handleArrayChange(e, 'licenses', index)} 
                          className="w-full border rounded-lg p-2.5 text-sm bg-white"
                        >
                          <option value="agent">ตัวแทนประกันวินาศภัย</option>
                          <option value="broker">นายหน้าประกันวินาศภัย</option>
                        </select>
                      </div>

                      <div>
                        <span className="block text-xs font-bold text-gray-600 mb-1">เลขที่ใบอนุญาต (10 หลัก)</span>
                        <input 
                          type="text" 
                          maxLength={10}
                          name="licenseNo" 
                          value={license.licenseNo || ''} 
                          onChange={(e) => handleArrayChange(e, 'licenses', index)} 
                          className="w-full border rounded-lg p-2.5 text-sm font-mono" 
                        />
                      </div>

                      <div>
                        <ThaiDatePicker
                          label="วันที่ออกใบอนุญาต"
                          id={`licenseIssueDate_${index}`}
                          name="licenseIssueDate"
                          value={license.licenseIssueDate ? license.licenseIssueDate.split('T')[0] : ''}
                          onChange={(e) => handleArrayChange(e, 'licenses', index)}
                          disabled={effectiveReadOnly}
                          inputClassName="!py-2 !text-sm !rounded-lg"
                        />
                      </div>

                      <div>
                        <ThaiDatePicker
                          label="วันหมดอายุใบอนุญาต"
                          id={`licenseExpiryDate_${index}`}
                          name="licenseExpiryDate"
                          value={license.licenseExpiryDate ? license.licenseExpiryDate.split('T')[0] : ''}
                          onChange={(e) => handleArrayChange(e, 'licenses', index)}
                          disabled={effectiveReadOnly}
                          inputClassName="!py-2 !text-sm !rounded-lg"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
                  <h4 className="font-bold text-gray-700 border-b pb-2 flex items-center gap-2">
                    <i className="fas fa-building text-primary"></i> ข้อมูลสังกัดและสาขาวิริยะ
                  </h4>

                  {formData?.affiliations.map((affil, index) => {
                    const isBroker = formData?.licenses?.[0]?.courseType === 'broker' || formData?.licenses?.[0]?.courseType === 'นายหน้า' || formData?.licenses?.[0]?.courseType === 'นายหน้าประกันวินาศภัย';
                    return (
                      <div key={index} className="space-y-4">
                        <div className={`grid grid-cols-1 ${isBroker ? 'md:grid-cols-4' : 'md:grid-cols-3'} gap-4`}>
                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">สังกัดสาขาวิริยะ</span>
                            <Select
                              options={masterData.agentBranches.map(b => ({ value: b.branchId, label: b.branchName, regionId: b.regionId, regionName: b.regionName }))}
                              value={masterData.agentBranches.filter(b => b.branchId === affil.branchId).map(b => ({ value: b.branchId, label: b.branchName }))[0] || null}
                              onChange={(sel) => {
                                if (effectiveReadOnly) return;
                                if (sel) {
                                  handleReactSelectChange(sel, null, 'affiliations', index, 'branchId');
                                  const eRegion = { target: { name: 'regionId', value: sel.regionId } };
                                  handleArrayChange(eRegion, 'affiliations', index);
                                } else {
                                  handleReactSelectChange(null, null, 'affiliations', index, 'branchId');
                                  const eRegion = { target: { name: 'regionId', value: null } };
                                  handleArrayChange(eRegion, 'affiliations', index);
                                }
                              }}
                              placeholder="ค้นหาสาขา..."
                              isDisabled={effectiveReadOnly}
                              isClearable
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">ภาค</span>
                            <input 
                              type="text" 
                              value={masterData.agentBranches.find(b => b.branchId === affil.branchId)?.regionName || ''} 
                              className="w-full border rounded-lg p-2.5 text-sm bg-gray-100 text-gray-500" 
                              readOnly 
                            />
                          </div>

                          {isBroker && (
                            <div>
                              <span className="block text-xs font-bold text-gray-600 mb-1">ประเภทนายหน้า (ถ้ามี)</span>
                              <select 
                                name="brokerType" 
                                value={affil.brokerType === 'corporate' ? 'corporate' : 'individual'} 
                                onChange={(e) => handleArrayChange(e, 'affiliations', index)} 
                                className="w-full border rounded-lg p-2.5 text-sm bg-white"
                              >
                                <option value="individual">นายหน้าบุคคลธรรมดา</option>
                                <option value="corporate">นายหน้านิติบุคคล</option>
                              </select>
                            </div>
                          )}

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">รหัสตัวแทนวิริยะ (5 หลัก)</span>
                            <input 
                              type="text" 
                              maxLength={5}
                              name="viriyahAgentCode" 
                              value={affil.viriyahAgentCode || ''} 
                              onChange={(e) => handleArrayChange(e, 'affiliations', index)} 
                              className="w-full border rounded-lg p-2.5 text-sm font-mono" 
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">
                              รหัสตัวแทนเก่า - ภาคสมัครใจ <span className="font-normal text-gray-400">(ไม่บังคับ / Option)</span>
                            </span>
                            <input
                              type="text"
                              maxLength={50}
                              name="oldAgentCodeVoluntary"
                              value={affil.oldAgentCodeVoluntary || ''}
                              onChange={(e) => handleArrayChange(e, 'affiliations', index)}
                              placeholder="ระบุรหัสตัวแทนเก่า - ภาคสมัครใจ (ถ้ามี)"
                              className="w-full border rounded-lg p-2.5 text-sm font-mono"
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-bold text-gray-600 mb-1">
                              รหัสตัวแทนเก่า - ภาคบังคับ <span className="font-normal text-gray-400">(ไม่บังคับ / Option)</span>
                            </span>
                            <input
                              type="text"
                              maxLength={50}
                              name="oldAgentCodeCompulsory"
                              value={affil.oldAgentCodeCompulsory || ''}
                              onChange={(e) => handleArrayChange(e, 'affiliations', index)}
                              placeholder="ระบุรหัสตัวแทนเก่า - ภาคบังคับ (ถ้ามี)"
                              className="w-full border rounded-lg p-2.5 text-sm font-mono"
                            />
                          </div>
                        </div>

                        {isBroker && affil.brokerType === 'corporate' && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-blue-50/50 border border-blue-100 rounded-xl animate-in fade-in">
                            <div>
                              <span className="block text-xs font-bold text-gray-600 mb-1">ข้อมูลสังกัดบริษัทโบรกเกอร์</span>
                              <input 
                                type="text" 
                                name="brokerCompany" 
                                value={affil.brokerCompany || ''} 
                                onChange={(e) => handleArrayChange(e, 'affiliations', index)} 
                                placeholder="ระบุชื่อบริษัทโบรกเกอร์" 
                                className="w-full border rounded-lg p-2.5 text-sm bg-white" 
                              />
                            </div>
                            <div>
                              <span className="block text-xs font-bold text-gray-600 mb-1">สาขาของบริษัทนายหน้าที่สังกัด</span>
                              <input 
                                type="text" 
                                name="brokerBranch" 
                                value={affil.brokerBranch || ''} 
                                onChange={(e) => handleArrayChange(e, 'affiliations', index)} 
                                placeholder="ระบุสาขา (ถ้ามี)" 
                                className="w-full border rounded-lg p-2.5 text-sm bg-white" 
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </fieldset>
          )}

          {/* TAB 4: COURSES & SUBJECTS */}
          {activeTab === 'course' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              {/* กล่องสรุปชั่วโมงสะสม 5 ปี (แสดงเฉพาะผู้สมัครสถานะ ตนว.4 เท่านั้น) */}
              <TrainingHours5ySummary
                nationId={nationId}
                forceShowRenew4={isComplexCourse}
                allowReset={!effectiveReadOnly}
                refreshKey={trainingSummaryRefreshKey}
                onResetSuccess={(data) => {
                  const nonOicIds = (masterData?.renewCourseCheckboxes || [])
                    .filter(c => c.defaultPillarId === 4)
                    .map(c => c.id?.toString());
                  setFormData(prev => ({
                    ...prev,
                    trainingCycleResetAt: data?.resetAt || new Date().toISOString(),
                    trainings: (prev.trainings || []).filter(t => nonOicIds.includes(t.courseId?.toString()))
                  }));
                }}
              />

              <fieldset disabled={effectiveReadOnly} className={fieldsetDisabledClass}>
                <div className="space-y-4">
                <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
                  <h4 className="font-bold text-gray-700 border-b pb-2 flex items-center gap-2">
                    <i className="fas fa-graduation-cap text-primary"></i> หลักสูตรที่ประสงค์เข้าอบรม
                  </h4>

                  {/* Level Radio List */}
                  <div>
                    <span className="block text-xs font-bold text-gray-600 mb-2">ระดับคอร์สที่ต้องการอบรม</span>
                    <div className="flex flex-col gap-2">
                      {masterData?.courses?.filter(course => {
                        const licType = formData?.licenses?.[0]?.courseType;
                        const isBroker = (licType === 'broker' || licType === 'นายหน้า' || licType === 'นายหน้าประกันวินาศภัย');
                        const targetAgentType = isBroker ? 'broker' : 'agent';
                        return !course.agentType || course.agentType === targetAgentType || course.agentType === 'all';
                      }).map((course, idx) => {
                        const passed = isCoursePassed(course, formData);
                        return (
                          <label key={idx} className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-all ${
                            currentCourseType === course.id ? 'border-primary bg-blue-50/40 text-primary font-bold' : 'hover:bg-gray-50 text-gray-700'
                          }`}>
                            <input
                              type="radio"
                              name="courseType"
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
                          checked={formData.courses?.[0]?.courseDateId === selectedCourseObj.dateId} 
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
                            const isCheckedInForm = formData.trainings?.some(t => t.courseId?.toString() === course.id.toString());

                            const resetTs = formData.trainingCycleResetAt ? new Date(formData.trainingCycleResetAt).getTime() : null;
                            // Check if this course was passed in stamped trainingResults (after last 5y cycle reset)
                            const matchedResults = (formData.trainingResults || []).filter(tr => {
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
                                } ${effectiveReadOnly ? 'cursor-default' : 'cursor-pointer'}`}
                              >
                                <span className="sr-only">{course.name}</span>
                                <input
                                  type="checkbox"
                                  className="mt-1 w-4 h-4 accent-emerald-600 rounded"
                                  checked={isChecked}
                                  disabled={effectiveReadOnly || isPassedFromStamp}
                                  onChange={(e) => {
                                    if (isPassedFromStamp) return;
                                    handleTrainingChange(course.id, e.target.checked);
                                  }}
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
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <label className="block text-sm font-bold text-primary">
                              {selectedCourseObj.courseName} (เลือกวิชาที่ต้องการเข้าอบรม)
                            </label>
                            <span className="text-xs text-slate-500 block">
                              * เลือกได้มากกว่า 1 วิชา (วิชาที่เคยอบรมจะไม่สามารถเลือกซ้ำได้ หรือสามารถเคลียร์ออกทั้งหมดได้หากผ่านการอบรมแล้ว)
                            </span>
                          </div>
                          {!effectiveReadOnly && formData.courses?.some(c => c.renewOtherId) && (
                            <button
                              type="button"
                              onClick={() => {
                                const currentCourseId = formData.courses?.[0]?.courseId || null;
                                setFormData(prev => ({
                                  ...prev,
                                  courses: [{
                                    courseId: currentCourseId,
                                    courseDateId: null,
                                    renewOtherId: null,
                                    nationId: nationId
                                  }]
                                }));
                              }}
                              className="self-start sm:self-auto text-xs text-rose-600 hover:text-rose-700 font-semibold px-2.5 py-1.5 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer transition shadow-2xs flex items-center gap-1.5"
                              title="คลิกเพื่อยกเลิกการเลือกวิชาลงทะเบียนทั้งหมด"
                            >
                              <i className="fas fa-trash-alt text-[11px]"></i>
                              <span>เคลียร์วิชาที่เลือกลงทะเบียนออกทั้งหมด</span>
                            </button>
                          )}
                        </div>

                        <div className="flex flex-col gap-2 pt-1">
                          {masterData?.renewOtherOptions?.slice().sort((a, b) => {
                            const dateA = a.courseDate ? new Date(a.courseDate).getTime() : 0;
                            const dateB = b.courseDate ? new Date(b.courseDate).getTime() : 0;
                            if (dateA !== dateB) return dateA - dateB;
                            return (a.pillarId || 0) - (b.pillarId || 0);
                          }).map((otherCourse, idx) => {
                            const isNonOic = Boolean(otherCourse.isNonOic || otherCourse.pillarId === 4);
                            const resetTs = formData.trainingCycleResetAt ? new Date(formData.trainingCycleResetAt).getTime() : null;
                            const isPassedInCurrentCycle = !isNonOic && (
                              Boolean(otherCourse.isAlreadyPassed) ||
                              formData.trainings?.some(t => t.courseId?.toString() === otherCourse.subjectId?.toString()) ||
                              (formData.trainingResults || []).some(tr => {
                                if (resetTs && tr.stampDate && new Date(tr.stampDate).getTime() <= resetTs) return false;
                                return otherCourse.subjectName && isSubjectMatch(tr, otherCourse.subjectName);
                              })
                            );
                            const isChecked = formData.courses?.some(c => c.renewOtherId === otherCourse.id);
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
                                    disabled={effectiveReadOnly || isPassedInCurrentCycle}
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
                                name="deductionPrivilege"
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
                                name="deductionPrivilege"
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
                                    name="masterDegreeStatus"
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
                                    name="masterDegreeStatus"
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
              </fieldset>
            </div>
          )}

          {/* TAB 5: OTHER INFO & BUSINESS */}
          {activeTab === 'other' && (
            <fieldset disabled={effectiveReadOnly} className={fieldsetDisabledClass}>
              <div className="space-y-4 animate-in fade-in duration-150">
                <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
                  <h4 className="font-bold text-gray-700 border-b pb-2 flex items-center gap-2">
                    <i className="fas fa-briefcase text-primary"></i> ข้อมูลธุรกิจและประสบการณ์
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">ธุรกิจอื่นที่ท่านทำ (ระบุประเภทธุรกิจ)</span>
                      <input 
                        type="text" 
                        value={formData?.others?.[0]?.otherBusiness || ''} 
                        onChange={(e) => handleOtherChange(e, 'otherBusiness')} 
                        className="w-full border rounded-lg p-2.5 text-sm" 
                        placeholder="กรุณาระบุ..." 
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-gray-600 mb-1">ประสบการณ์ในธุรกิจประกันภัย (ปี)</span>
                      <input 
                        type="number" 
                        min="0"
                        value={formData?.others?.[0]?.insuranceExperienceYears || ''} 
                        onChange={(e) => handleOtherChange(e, 'insuranceExperienceYears')} 
                        className="w-full border rounded-lg p-2.5 text-sm" 
                        placeholder="จำนวนปี เช่น 3" 
                      />
                    </div>
                  </div>

                  {/* Territories */}
                  <div className="pt-2">
                    <span className="block text-xs font-bold text-gray-600 mb-2">เขตพื้นที่ขาย</span>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      {(Array.isArray(masterData?.territories) ? masterData.territories : []).map((territory, idx) => {
                        const checked = formData?.others?.[0]?.salesAreas?.some(sa => sa.territoriesId?.toString() === territory.id.toString());
                        return (
                          <label key={idx} className="flex items-center gap-2 p-2 border rounded-lg bg-gray-50 hover:bg-gray-100 cursor-pointer text-xs">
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
                        const checked = formData?.others?.[0]?.specialties?.some(sp => sp.expertiseId?.toString() === specialty.id.toString());
                        return (
                          <label key={idx} className="flex items-center gap-2 p-2 border rounded-lg bg-gray-50 hover:bg-gray-100 cursor-pointer text-xs">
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
                        const checked = formData?.others?.[0]?.otherCompanies?.some(oc => oc.companyId?.toString() === company.id.toString());
                        return (
                          <label key={idx} className="flex items-center gap-2 p-2 bg-white border rounded-lg hover:bg-gray-100 cursor-pointer text-xs">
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
            </fieldset>
          )}

          {/* TAB 6: DOCUMENTS & PHOTOS (kept outside disabled fieldset so Read-Only users can click images & copy public link) */}
          {activeTab === 'documents' && (
            <div
              role="tabpanel"
              aria-labelledby="trainee-tab-documents"
              className="space-y-4 animate-in fade-in duration-150"
            >
              <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-5">
                <div className="border-b pb-3">
                  <h4 className="font-bold text-gray-700 flex items-center gap-2">
                    <i className="fas fa-images text-primary"></i> รูปภาพและเอกสารประจำตัว (Documents & Photos)
                  </h4>
                  <p className="text-xs text-gray-500 mt-1">
                    คลิกที่รูปภาพเพื่อเปิดหน้าต่างดูภาพขยายและคัดลอก Public Link{!effectiveReadOnly ? ' • รองรับเฉพาะไฟล์ภาพ JPG, PNG, WebP, GIF ที่แสดงตัวอย่างได้ (หากใหญ่กว่า 500 KB ระบบจะย่อขนาดให้อัตโนมัติ)' : ''}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {documentTypes.map(type => {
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
                    const traineeFullName = `${formData?.firstNameTh || ''} ${formData?.lastNameTh || ''}`.trim();

                    return (
                      <div key={type.key} className="border border-gray-200 rounded-xl p-4 flex flex-col items-center bg-gray-50 shadow-sm">
                        <h5 className="font-bold text-sm text-gray-700 mb-3 text-center">{type.label}</h5>

                        <div className="w-full aspect-[3/4] bg-gray-200 rounded-xl flex items-center justify-center mb-4 overflow-hidden border border-gray-300 relative group">
                          {doc ? (
                            <button
                              type="button"
                              onClick={() => setPreviewDoc({
                                documentId: doc.id,
                                imageUrl: displayUrl,
                                publicUrl,
                                title: traineeFullName ? `${type.label} — ${traineeFullName}` : type.label,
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
                              <i className="fas fa-image text-3xl mb-2 opacity-60"></i>
                              ไม่มีรูปภาพ
                            </span>
                          )}
                        </div>

                        <div className="w-full mt-auto space-y-2">
                          {!effectiveReadOnly && (
                            <label className={`w-full block text-center text-sm font-semibold py-2 px-4 rounded-xl cursor-pointer transition-colors ${
                              isUploadingThis ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-primary text-white hover:bg-[#002882]'
                            }`}>
                              {isUploadingThis ? (
                                <span><i className="fas fa-spinner fa-spin mr-1.5"></i>กำลังอัปโหลด...</span>
                              ) : (
                                <span><i className="fas fa-upload mr-1.5"></i>{doc ? 'เปลี่ยนรูปภาพ' : 'อัปโหลดรูปภาพ'}</span>
                              )}
                              <input
                                type="file"
                                accept={ALLOWED_IMAGE_ACCEPT}
                                className="hidden"
                                disabled={isUploadingThis}
                                onChange={(e) => handleUploadDocument(e, type.key)}
                              />
                            </label>
                          )}
                          {doc?.uploadedAt && (
                            <p className="text-xs text-gray-500 text-center">
                              <i className="far fa-clock mr-1"></i>อัปเดตล่าสุด: {new Date(doc.uploadedAt).toLocaleString('th-TH')}
                            </p>
                          )}
                          {doc && (
                            <div className="pt-2 border-t border-gray-200 space-y-2">
                              <div className="flex items-center justify-center">
                                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                                  doc.verifyStatus === 'Approved'
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : doc.verifyStatus === 'Rejected'
                                      ? 'bg-rose-100 text-rose-800 border-rose-300'
                                      : 'bg-amber-100 text-amber-800 border-amber-300'
                                }`}>
                                  {doc.verifyStatus === 'Approved' ? '✓ อนุมัติแล้ว' : doc.verifyStatus === 'Rejected' ? '✗ ไม่ผ่าน — รอแก้ไข' : '⏳ รอตรวจสอบ'}
                                </span>
                              </div>
                              {doc.rejectReason && (
                                <p className="text-[11px] text-rose-700 text-center bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                                  เหตุผล: {doc.rejectReason}
                                </p>
                              )}
                              {!effectiveReadOnly && (
                                <div className="grid grid-cols-2 gap-1.5">
                                  <button
                                    type="button"
                                    disabled={verifyingDocId === doc.id}
                                    onClick={() => void handleVerifyDocument(doc.id, 'Approved')}
                                    className="py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    <i className="fas fa-check mr-1"></i>อนุมัติ
                                  </button>
                                  <button
                                    type="button"
                                    disabled={verifyingDocId === doc.id}
                                    onClick={() => {
                                      setRejectPromptDoc({ doc, typeLabel: type.label });
                                      setRejectPromptReason(doc.rejectReason || 'ภาพไม่ชัดเจน กรุณาถ่ายและอัปโหลดใหม่');
                                    }}
                                    className="py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    <i className="fas fa-times mr-1"></i>ไม่อนุมัติ
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          </form>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex justify-between items-center flex-shrink-0">
          <div className="flex items-center gap-2">
            {effectiveReadOnly ? (
              <span className="text-gray-600 font-medium text-xs flex items-center gap-1.5 bg-gray-200/80 border border-gray-300 px-3 py-1.5 rounded-lg">
                <i className="fas fa-lock text-gray-500"></i> โหมดแสดงผล (Viewer): ดูข้อมูลรายละเอียดทั้งหมดเท่านั้น {canManageRemark ? '(สามารถแก้ไขและบันทึกหมายเหตุได้)' : 'ไม่สามารถแก้ไขได้'}
              </span>
            ) : (
              <>
                {saveSuccessMsg && (
                  <span className="text-emerald-700 font-semibold text-xs flex items-center gap-1.5 bg-emerald-100/70 border border-emerald-300 px-3 py-1.5 rounded-lg animate-in fade-in">
                    <i className="fas fa-check-circle text-emerald-600"></i> บันทึกข้อมูลสำเร็จ (หน้าต่างยังคงเปิดอยู่)
                  </span>
                )}
                {saveErrorMsg && (
                  <span className="text-red-700 font-semibold text-xs flex items-center gap-1.5 bg-red-100/70 border border-red-300 px-3 py-1.5 rounded-lg animate-in fade-in">
                    <i className="fas fa-exclamation-circle text-red-600"></i> บันทึกไม่สำเร็จ
                  </span>
                )}
              </>
            )}
          </div>
          <div className="flex items-center gap-3">
            {effectiveReadOnly && canManageRemark && (
              <button 
                type="button" 
                onClick={handleSaveRemarkOnly} 
                disabled={savingRemark}
                className="px-4 py-2.5 rounded-xl font-semibold text-sm bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white shadow-md transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {savingRemark ? (
                  <>
                    <i className="fas fa-spinner fa-spin"></i> กำลังบันทึกหมายเหตุ...
                  </>
                ) : (
                  <>
                    <i className="fas fa-save"></i> บันทึกหมายเหตุ
                  </>
                )}
              </button>
            )}
            <button 
              type="button" 
              onClick={onClose} 
              className={`px-5 py-2.5 rounded-xl font-semibold text-sm transition-all flex items-center gap-1.5 ${
                effectiveReadOnly
                  ? 'bg-primary hover:bg-[#002882] text-white shadow-md'
                  : 'border border-gray-300 text-gray-700 hover:bg-gray-100'
              }`}
            >
              <i className="fas fa-times text-xs"></i> ปิดหน้าต่าง
            </button>
            {!effectiveReadOnly && (
              <button 
                type="submit" 
                form="editPersonForm" 
                disabled={saving} 
                className="px-6 py-2.5 bg-primary hover:bg-[#002882] text-white rounded-xl font-bold text-sm shadow-md transition-all flex items-center gap-2 disabled:opacity-50"
              >
                {saving ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-save"></i>}
                {saving ? 'กำลังบันทึก...' : 'บันทึกข้อมูล (Update Current)'}
              </button>
            )}
          </div>
        </div>

      </div>

      <ImagePreviewModal
        isOpen={Boolean(previewDoc)}
        imageUrl={previewDoc?.imageUrl || ''}
        publicUrl={previewDoc?.publicUrl || ''}
        title={previewDoc?.title || 'แสดงรูปภาพ'}
        subtitle={previewDoc?.subtitle || ''}
        canTransform={!effectiveReadOnly && Boolean(previewDoc?.documentId)}
        transforming={transformingDoc}
        onTransform={handleTransformPreviewDoc}
        onClose={() => setPreviewDoc(null)}
      />

      <TrainingCertificateModal
        isOpen={showCertModal}
        onClose={() => setShowCertModal(false)}
        nationId={formData?.nationId || nationId}
      />

      <TrainingHistoryModal
        isOpen={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
        nationId={formData?.nationId || nationId}
        traineeName={`${formData?.firstNameTh || ''} ${formData?.lastNameTh || ''}`.trim()}
      />

      {showHeaderResetConfirm && (
        <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <i className="fas fa-rotate-left text-lg"></i>
              </div>
              <div>
                <h4 className="font-bold text-slate-900 text-base">ยืนยันการ reset ผลการอบรม (เริ่มรอบ 5 ปีใหม่)</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {formData?.firstNameTh} {formData?.lastNameTh} • Nation ID: {formData?.nationId || nationId}
                </p>
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 leading-relaxed space-y-1.5">
              <p>
                เมื่อกดยืนยัน ระบบจะรีเซ็ตวิชาที่สะสมในรอบ 5 ปี (ตนว.4) ปัจจุบันให้กลับเป็น <strong>0 วิชา (0 ชม.)</strong> เพื่อเริ่มนับสะสมใหม่สำหรับรอบต่ออายุถัดไป
              </p>
              <p className="text-rose-700">
                <i className="fas fa-history mr-1"></i>
                รายวิชาและผล Stamp ของรอบก่อนหน้าจะถูกเก็บไว้ทั้งหมด สามารถกดดูได้ที่ปุ่ม <strong>&quot;ผลการอบรมย้อนหลัง&quot;</strong> ตลอดเวลา
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={headerResetting}
                onClick={() => setShowHeaderResetConfirm(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={headerResetting}
                onClick={() => void handleHeaderReset5y()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {headerResetting ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-check"></i>}
                <span>ยืนยัน reset ผลการอบรม</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {rejectPromptDoc && (
        <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3">
            <h4 className="font-bold text-rose-700 text-sm flex items-center gap-2">
              <i className="fas fa-times-circle"></i>
              ระบุเหตุผลที่ไม่อนุมัติ ({rejectPromptDoc.typeLabel})
            </h4>
            <textarea
              rows={3}
              value={rejectPromptReason}
              onChange={e => setRejectPromptReason(e.target.value)}
              className="w-full border border-slate-300 rounded-xl p-2.5 text-sm"
              placeholder="เช่น รูปไม่ชัด / ข้อมูลไม่ตรงกับบัตร..."
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectPromptDoc(null)}
                className="px-3.5 py-1.5 rounded-lg border text-xs font-bold text-slate-700 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={!rejectPromptReason.trim() || verifyingDocId === rejectPromptDoc.doc.id}
                onClick={() => void handleVerifyDocument(rejectPromptDoc.doc.id, 'Rejected', rejectPromptReason)}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                ยืนยันไม่อนุมัติ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
