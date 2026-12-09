/**
 * การ์ดแสดงข้อมูลติดต่อสาขาต้นสังกัด (ที่อยู่เต็ม, เบอร์โทรศัพท์, แฟกซ์, รหัสสาขา)
 * รองรับทั้งออบเจ็กต์จาก API /masterdata/agent-branches และ branchContact จาก /api/Enquiry & /api/person
 */
export function formatBranchAddress(branch) {
  if (!branch) return '';
  if (branch.fullAddress) return branch.fullAddress;

  const parts = [];
  if (branch.houseNo?.trim()) parts.push(`เลขที่ ${branch.houseNo.trim()}`);
  if (branch.buildingName?.trim()) parts.push(branch.buildingName.trim());
  if (branch.village?.trim()) parts.push(branch.village.trim());
  if (branch.soi?.trim()) {
    const s = branch.soi.trim();
    parts.push(s.startsWith('ซ.') || s.startsWith('ซอย') ? s : `ซ.${s}`);
  }
  if (branch.road?.trim()) {
    const r = branch.road.trim();
    parts.push(r.startsWith('ถ.') || r.startsWith('ถนน') ? r : `ถ.${r}`);
  }
  const isBkk = Boolean(branch.province && (branch.province.includes('กรุงเทพ') || branch.province.includes('กทม')));
  if (branch.subDistrict?.trim()) {
    const sd = branch.subDistrict.trim();
    parts.push(sd.startsWith('แขวง') || sd.startsWith('ต.') || sd.startsWith('ตำบล') ? sd : (isBkk ? `แขวง${sd}` : `ต.${sd}`));
  }
  if (branch.district?.trim()) {
    const dt = branch.district.trim();
    parts.push(dt.startsWith('เขต') || dt.startsWith('อ.') || dt.startsWith('อำเภอ') ? dt : (isBkk ? `เขต${dt}` : `อ.${dt}`));
  }
  if (branch.province?.trim()) {
    const pv = branch.province.trim();
    parts.push(pv.startsWith('จ.') || pv.startsWith('จังหวัด') || isBkk ? pv : `จ.${pv}`);
  }
  if (branch.postcode?.trim()) parts.push(branch.postcode.trim());
  return parts.join(' ');
}

export default function BranchContactCard({ branch, compact = false, title = 'ข้อมูลติดต่อสาขาต้นสังกัด' }) {
  if (!branch) return null;

  const fullAddress = formatBranchAddress(branch);
  const phone = branch.phone?.trim() || '';
  const fax = branch.fax?.trim() || '';
  const branchCode = branch.branchCode?.trim() || '';
  const deptName = branch.departmentName?.trim() || (branch.branchName ? `สาขา${branch.branchName}` : '');

  if (!fullAddress && !phone && !fax) return null;

  return (
    <div className={`rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50/80 to-indigo-50/50 ${compact ? 'p-3' : 'p-4'} text-slate-800 shadow-2xs`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <div className={`font-bold text-[#0033A2] flex items-center gap-2 ${compact ? 'text-xs' : 'text-sm'}`}>
          <i className="fas fa-building text-blue-600"></i>
          <span>{title}: {deptName || branch.branchName}</span>
        </div>
        {branchCode && (
          <span className="px-2 py-0.5 rounded-full bg-white border border-blue-200 text-blue-800 font-mono text-[11px] font-bold">
            รหัสสาขา {branchCode}
          </span>
        )}
      </div>

      <div className={`space-y-1 ${compact ? 'text-[11px]' : 'text-xs'} text-slate-700 leading-relaxed`}>
        {fullAddress && (
          <div className="flex items-start gap-2">
            <i className="fas fa-map-marker-alt text-rose-500 mt-0.5 shrink-0 w-3.5 text-center"></i>
            <span>{fullAddress}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
          {phone && (
            <a
              href={`tel:${phone.replace(/[^\d+]/g, '')}`}
              className="inline-flex items-center gap-1.5 font-semibold text-blue-800 hover:underline"
            >
              <i className="fas fa-phone-alt text-emerald-600 w-3.5 text-center"></i>
              <span>โทร: {phone}</span>
            </a>
          )}
          {fax && (
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <i className="fas fa-fax text-slate-500 w-3.5 text-center"></i>
              <span>แฟกซ์: {fax}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
