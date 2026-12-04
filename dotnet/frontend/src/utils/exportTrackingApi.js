import { API_BASE_URL } from '../config/api';

export function getExportAuthHeaders(token = null, includeJson = false) {
  const tok = token || localStorage.getItem('authToken') || localStorage.getItem('admin_token') || '';
  const headers = {};
  if (tok) headers['Authorization'] = `Bearer ${tok}`;
  if (includeJson) headers['Content-Type'] = 'application/json';
  return headers;
}

export async function recordExportAudit({
  token = null,
  reportSource = 'export_data',
  reportTitle = '',
  fileFormat = 'xlsx',
  fileName = '',
  rowCount = 0,
  columnMode = null,
  filterCriteria = null,
  filterSummary = '',
  branchScope = null,
  status = 'Success',
  presetName = null,
  presetId = null,
}) {
  try {
    const res = await fetch(`${API_BASE_URL}/export-tracking/logs`, {
      method: 'POST',
      headers: getExportAuthHeaders(token, true),
      body: JSON.stringify({
        reportSource,
        reportTitle,
        fileFormat,
        fileName,
        rowCount,
        columnMode,
        filterCriteria,
        filterSummary,
        branchScope,
        status,
        presetName,
        presetId,
      }),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

export async function finalizeExportAudit(logId, payload, token = null) {
  if (!logId) return;
  try {
    await fetch(`${API_BASE_URL}/export-tracking/logs/${logId}/finalize`, {
      method: 'PATCH',
      headers: getExportAuthHeaders(token, true),
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking audit metadata enrichment
  }
}

export const EXPORT_COLUMN_GROUPS = [
  {
    groupId: 'identity',
    groupLabel: 'ข้อมูลส่วนตัวผู้สมัคร',
    columns: [
      { key: 'id', label: 'รหัสใบสมัคร (ID)' },
      { key: 'nationalId', label: 'เลขบัตรประชาชน' },
      { key: 'title', label: 'คำนำหน้า' },
      { key: 'firstName', label: 'ชื่อ (ไทย)' },
      { key: 'middleNameTh', label: 'ชื่อกลาง' },
      { key: 'lastName', label: 'นามสกุล (ไทย)' },
      { key: 'gender', label: 'เพศ' },
      { key: 'birthDate', label: 'วันเกิด' },
      { key: 'phone', label: 'เบอร์โทรศัพท์' },
      { key: 'email', label: 'อีเมล' },
      { key: 'lineId', label: 'LINE ID' },
      { key: 'religion', label: 'ศาสนา' },
      { key: 'bloodGroup', label: 'กรุ๊ปเลือด' },
    ],
  },
  {
    groupId: 'license',
    groupLabel: 'ข้อมูลใบอนุญาต & ส่วนลด',
    columns: [
      { key: 'licenseNo', label: 'เลขที่ใบอนุญาต' },
      { key: 'licenseIssueDate', label: 'วันออกใบอนุญาต' },
      { key: 'licenseExpiryDate', label: 'วันหมดอายุใบอนุญาต' },
      { key: 'courseType', label: 'ประเภทหลักสูตรล่าสุด' },
      { key: 'license_CourseTypeCode', label: 'รหัสระดับการอบรม' },
      { key: 'deductionPrivilege', label: 'สิทธิลดหย่อนชั่วโมง' },
      { key: 'masterDegreeStatus', label: 'สถานะวุฒิ ป.โท' },
    ],
  },
  {
    groupId: 'affiliation',
    groupLabel: 'สังกัดภาค / สาขา',
    columns: [
      { key: 'region', label: 'ภาค' },
      { key: 'branch', label: 'สาขา' },
      { key: 'affiliation_ViriyahAgentCode', label: 'รหัสตัวแทนวิริยะ' },
      { key: 'affiliation_BrokerType', label: 'ประเภทสังกัดนายหน้า' },
      { key: 'affiliation_BrokerCompany', label: 'บริษัทนายหน้า' },
      { key: 'affiliation_BrokerBranch', label: 'สาขาบริษัทนายหน้า' },
    ],
  },
  {
    groupId: 'courses',
    groupLabel: 'หลักสูตรและรอบที่ลงทะเบียน',
    columns: [
      { key: 'mergedSubjects', label: 'วิชาและรอบที่ลงทะเบียน (รวม)' },
      { key: 'course_CourseDateIds', label: 'รอบวันอบรม (ต่อ 1-3)' },
      { key: 'course_RenewOtherIds', label: 'รายวิชา/รอบ (ต่อ 4+ / Non-OIC)' },
      { key: 'training5y_CourseIds', label: 'ประวัติสะสม 5 ปีที่ผ่านแล้ว' },
      { key: 'createdAt', label: 'วันเวลาที่สมัคร' },
      { key: 'onboardDate', label: 'วันที่สมัคร (DD/MM/YYYY)' },
    ],
  },
  {
    groupId: 'address',
    groupLabel: 'ที่อยู่และข้อมูลติดต่อฉุกเฉิน',
    columns: [
      { key: 'address', label: 'ที่อยู่ตามทะเบียนบ้าน (รวม)' },
      { key: 'address_Province', label: 'จังหวัด (ทะเบียนบ้าน)' },
      { key: 'address_District', label: 'อำเภอ/เขต (ทะเบียนบ้าน)' },
      { key: 'address_SubDistrict', label: 'ตำบล/แขวง (ทะเบียนบ้าน)' },
      { key: 'address_Postcode', label: 'รหัสไปรษณีย์ (ทะเบียนบ้าน)' },
      { key: 'contactAddress', label: 'ที่อยู่ติดต่อได้ (รวม)' },
      { key: 'contact_Province', label: 'จังหวัด (ติดต่อ)' },
      { key: 'emergencyContactName', label: 'ผู้ติดต่อฉุกเฉิน' },
      { key: 'emergencyContactPhone', label: 'เบอร์ผู้ติดต่อฉุกเฉิน' },
      { key: 'foodAllergy', label: 'ประวัติแพ้อาหาร' },
      { key: 'medicalCondition', label: 'โรคประจำตัว' },
    ],
  },
];

export const ALL_CUSTOM_COLUMN_MAP = EXPORT_COLUMN_GROUPS.reduce((acc, g) => {
  g.columns.forEach((c) => {
    acc[c.key] = c.label;
  });
  return acc;
}, {});

export const DEFAULT_CUSTOM_COLUMNS = [
  'nationalId',
  'title',
  'firstName',
  'lastName',
  'phone',
  'email',
  'licenseNo',
  'licenseExpiryDate',
  'region',
  'branch',
  'affiliation_ViriyahAgentCode',
  'courseType',
  'mergedSubjects',
];
