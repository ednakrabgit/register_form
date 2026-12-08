import { API_BASE_URL } from '../../config/api';
import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';

const API_BASE = API_BASE_URL;

const formatBranchAddress = (item) => {
  const parts = [];
  if (item.houseNo) parts.push(item.houseNo);
  if (item.buildingName) parts.push(item.buildingName);
  if (item.soi) parts.push(`ซอย ${item.soi}`);
  if (item.village) parts.push(item.village);
  if (item.road) parts.push(`ถนน${item.road}`);
  if (item.subDistrict) {
    const isBkk = (item.province || '').includes('กรุงเทพ');
    parts.push(`${isBkk ? 'แขวง' : 'ต.'}${item.subDistrict}`);
  }
  if (item.district) {
    const isBkk = (item.province || '').includes('กรุงเทพ');
    parts.push(`${isBkk ? 'เขต' : 'อ.'}${item.district}`);
  }
  if (item.province) {
    const isBkk = item.province.includes('กรุงเทพ');
    parts.push(isBkk ? item.province : `จ.${item.province}`);
  }
  if (item.postcode) parts.push(item.postcode);
  return parts.join(' ');
};

export default function AgentMasterCrud({ type: propType }) {
  const { type: paramType } = useParams();
  const type = propType || paramType;
  const isBranches = type === 'agent-branches';

  const [data, setData] = useState([]);
  const [regions, setRegions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterRegionId, setFilterRegionId] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [formData, setFormData] = useState({});

  useEffect(() => {
    void fetchData();
    if (isBranches) {
      void fetchRegions();
    }
  }, [type]);

  const fetchData = async () => {
    try {
      setLoading(true);
      const endpoint = type === 'agent-regions' ? 'regions' : 'branches';
      const res = await fetch(`${API_BASE}/AgentMaster/${endpoint}?all=true`);
      if (!res.ok) throw new Error('Failed to fetch data');
      const json = await res.json();
      setData(json);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchRegions = async () => {
    try {
      const res = await fetch(`${API_BASE}/AgentMaster/regions?all=true`);
      if (res.ok) {
        setRegions(await res.json());
      }
    } catch (err) {
      console.error(err);
    }
  };

  const getTypeTitle = () => {
    if (type === 'agent-regions') return 'จัดการภูมิภาค (ตัวแทน)';
    if (isBranches) return 'จัดการสาขา (ตัวแทน)';
    return 'จัดการข้อมูล';
  };

  const openAddModal = () => {
    setEditItem(null);
    setFormData(isBranches ? {
      name: '',
      regionId: '',
      branchCode: '',
      departmentName: '',
      workGroup: '',
      houseNo: '',
      buildingName: '',
      soi: '',
      road: '',
      village: '',
      subDistrict: '',
      district: '',
      province: '',
      postcode: '',
      phone: '',
      fax: '',
      isActiveBackend: true,
      isActiveFrontend: true,
      startActiveDatetime: '',
      endActiveDatetime: ''
    } : {
      name: '',
      isActiveBackend: true,
      isActiveFrontend: true,
      startActiveDatetime: '',
      endActiveDatetime: ''
    });
    setShowModal(true);
  };

  const openEditModal = (item) => {
    setEditItem(item);
    setFormData({
      ...item,
      branchCode: item.branchCode || '',
      departmentName: item.departmentName || '',
      workGroup: item.workGroup || '',
      houseNo: item.houseNo || '',
      buildingName: item.buildingName || '',
      soi: item.soi || '',
      road: item.road || '',
      village: item.village || '',
      subDistrict: item.subDistrict || '',
      district: item.district || '',
      province: item.province || '',
      postcode: item.postcode || '',
      phone: item.phone || '',
      fax: item.fax || '',
      isActiveBackend: item.isActiveBackend !== false,
      isActiveFrontend: item.isActiveFrontend !== false,
      startActiveDatetime: item.startActiveDatetime ? item.startActiveDatetime.slice(0, 16) : '',
      endActiveDatetime: item.endActiveDatetime ? item.endActiveDatetime.slice(0, 16) : ''
    });
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const endpoint = type === 'agent-regions' ? 'regions' : 'branches';
      const url = editItem
        ? `${API_BASE}/AgentMaster/${endpoint}/${editItem.id}`
        : `${API_BASE}/AgentMaster/${endpoint}`;

      const payload = {
        ...formData,
        startActiveDatetime: formData.startActiveDatetime || null,
        endActiveDatetime: formData.endActiveDatetime || null
      };

      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(url, {
        method: editItem ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error('Failed to save');

      setShowModal(false);
      void fetchData();
    } catch (err) {
      alert('Error: ' + err.message);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('คุณต้องการลบข้อมูลนี้ใช่หรือไม่?')) return;
    try {
      const endpoint = type === 'agent-regions' ? 'regions' : 'branches';
      const token = localStorage.getItem('authToken') || localStorage.getItem('admin_token');
      const res = await fetch(`${API_BASE}/AgentMaster/${endpoint}/${id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Failed to delete');
      }
      void fetchData();
    } catch (err) {
      alert('Error: ' + err.message);
    }
  };

  const filteredData = data.filter(item => {
    if (isBranches && filterRegionId && String(item.regionId) !== String(filterRegionId)) {
      return false;
    }
    if (!searchTerm.trim()) return true;
    const q = searchTerm.trim().toLowerCase();
    return [
      item.name,
      item.departmentName,
      item.branchCode,
      item.workGroup,
      item.houseNo,
      item.buildingName,
      item.soi,
      item.road,
      item.village,
      item.subDistrict,
      item.district,
      item.province,
      item.postcode,
      item.phone,
      item.fax
    ].some(v => (v || '').toString().toLowerCase().includes(q));
  });

  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-6 border-b-2 border-primary pb-4 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-primary mb-2">{getTypeTitle()}</h2>
          <p className="text-gray-500 text-sm">เพิ่ม ลบ หรือแก้ไขข้อมูล ({filteredData.length} รายการ)</p>
        </div>
        <Link to="/admin/master-data" className="px-4 py-2 border border-gray-400 text-gray-600 rounded hover:bg-gray-100 transition-colors">
          <i className="fas fa-arrow-left mr-2"></i> กลับหน้ารวม Master Data
        </Link>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          {isBranches ? (
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="ค้นหาชื่อสาขา, รหัสสาขา, จังหวัด, เบอร์โทร..."
                  className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none"
                />
              </div>
              <select
                value={filterRegionId}
                onChange={e => setFilterRegionId(e.target.value)}
                className="border rounded-lg px-3 py-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none"
              >
                <option value="">ทุกภูมิภาค</option>
                {regions.map(r => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
          ) : <div />}

          <button onClick={openAddModal} className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 transition">
            <i className="fas fa-plus mr-2"></i> เพิ่มข้อมูล
          </button>
        </div>

        {loading ? (
          <div className="text-center py-10"><i className="fas fa-spinner fa-spin text-3xl text-primary"></i></div>
        ) : error ? (
          <div className="text-red-600 text-center py-5">{error}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-gray-100 text-gray-600">
                  <th className="p-3 border-b w-16 text-center">ID</th>
                  {isBranches && <th className="p-3 border-b w-24 text-center">รหัสสาขา</th>}
                  <th className="p-3 border-b min-w-[180px]">{isBranches ? 'ชื่อสาขา / หน่วยงาน' : 'ชื่อ'}</th>
                  {isBranches && <th className="p-3 border-b min-w-[180px]">ภูมิภาค / กลุ่มปฏิบัติงาน</th>}
                  {isBranches && <th className="p-3 border-b min-w-[260px]">ที่อยู่</th>}
                  {isBranches && <th className="p-3 border-b min-w-[140px]">เบอร์โทร / แฟกซ์</th>}
                  <th className="p-3 border-b text-center w-20">Backend</th>
                  <th className="p-3 border-b text-center w-20">Frontend</th>
                  {!isBranches && <th className="p-3 border-b">ช่วงเวลาเปิดใช้งาน (Frontend)</th>}
                  <th className="p-3 border-b text-center w-20">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filteredData.map(item => {
                  const fullAddress = isBranches ? formatBranchAddress(item) : '';
                  return (
                    <tr key={item.id} className="border-b hover:bg-gray-50 align-top">
                      <td className="p-3 text-center text-gray-500">#{item.id}</td>
                      {isBranches && (
                        <td className="p-3 text-center">
                          {item.branchCode ? (
                            <span className="px-2 py-0.5 bg-slate-100 text-slate-700 font-mono text-xs font-semibold rounded border border-slate-200">
                              {item.branchCode}
                            </span>
                          ) : <span className="text-gray-300">-</span>}
                        </td>
                      )}
                      <td className="p-3">
                        <div className="font-semibold text-gray-800">{item.name}</div>
                        {isBranches && item.departmentName && item.departmentName !== item.name && (
                          <div className="text-xs text-gray-500 mt-0.5">{item.departmentName}</div>
                        )}
                      </td>
                      {isBranches && (
                        <td className="p-3">
                          <div className="text-gray-700 font-medium text-xs">
                            {regions.find(r => r.id === item.regionId)?.name || `Region ID: ${item.regionId}`}
                          </div>
                          {item.workGroup && (
                            <div className="text-[11px] text-gray-500 mt-0.5">{item.workGroup}</div>
                          )}
                        </td>
                      )}
                      {isBranches && (
                        <td className="p-3 text-xs text-gray-600 leading-relaxed">
                          {fullAddress || <span className="text-gray-300 italic">ยังไม่ระบุที่อยู่</span>}
                        </td>
                      )}
                      {isBranches && (
                        <td className="p-3 text-xs text-gray-600">
                          {item.phone && (
                            <div className="flex items-center gap-1">
                              <i className="fas fa-phone text-[10px] text-emerald-600"></i>
                              <span>{item.phone}</span>
                            </div>
                          )}
                          {item.fax && (
                            <div className="flex items-center gap-1 text-gray-500 mt-0.5">
                              <i className="fas fa-fax text-[10px] text-slate-400"></i>
                              <span>{item.fax}</span>
                            </div>
                          )}
                          {!item.phone && !item.fax && <span className="text-gray-300">-</span>}
                        </td>
                      )}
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
                      {!isBranches && (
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
                      )}
                      <td className="p-3 text-center whitespace-nowrap">
                        <button onClick={() => openEditModal(item)} className="text-blue-600 hover:text-blue-800 mx-1" title="แก้ไข">
                          <i className="fas fa-edit"></i>
                        </button>
                        <button onClick={() => handleDelete(item.id)} className="text-red-600 hover:text-red-800 mx-1" title="ลบ">
                          <i className="fas fa-trash"></i>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredData.length === 0 && (
                  <tr>
                    <td colSpan={isBranches ? 9 : 6} className="text-center p-8 text-gray-500">ไม่มีข้อมูล</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className={`bg-white rounded-lg shadow-xl w-full ${isBranches ? 'max-w-3xl' : 'max-w-md'} p-6 max-h-[90vh] overflow-y-auto`}>
            <h3 className="text-xl font-bold mb-4 text-primary border-b pb-2">
              {editItem ? 'แก้ไขข้อมูล' : 'เพิ่มข้อมูล'}{isBranches ? 'สาขา (ตัวแทน)' : 'ภูมิภาค'}
            </h3>
            <form onSubmit={handleSave}>
              {isBranches ? (
                <div className="space-y-5">
                  {/* Section 1: Basic Info */}
                  <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-3">
                    <div className="font-semibold text-sm text-slate-800">1. ข้อมูลสาขาและสังกัด</div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">ชื่อสาขา (แสดงในระบบ) <span className="text-red-500">*</span></span>
                        <input type="text" required value={formData.name || ''} onChange={e => setFormData({ ...formData, name: e.target.value })} className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">ชื่อหน่วยงาน (ทางการ)</span>
                        <input type="text" value={formData.departmentName || ''} onChange={e => setFormData({ ...formData, departmentName: e.target.value })} placeholder="เช่น สาขาเชียงราย" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">รหัสศูนย์ฯ/สาขา</span>
                        <input type="text" value={formData.branchCode || ''} onChange={e => setFormData({ ...formData, branchCode: e.target.value })} placeholder="เช่น 506, 003" className="w-full border rounded p-2 text-sm font-mono bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">ภูมิภาค <span className="text-red-500">*</span></span>
                        <select required value={formData.regionId || ''} onChange={e => setFormData({ ...formData, regionId: Number.parseInt(e.target.value) })} className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none">
                          <option value="" disabled>เลือกภูมิภาค...</option>
                          {regions.map(r => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <span className="block text-xs font-medium text-gray-700 mb-1">กลุ่ม / สถานที่ปฏิบัติงาน</span>
                        <input type="text" value={formData.workGroup || ''} onChange={e => setFormData({ ...formData, workGroup: e.target.value })} placeholder="เช่น ภาค 1 (ภาคเหนือ) ด้านสาขา" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Structured Address */}
                  <div className="p-4 bg-blue-50/40 rounded-lg border border-blue-200 space-y-3">
                    <div className="font-semibold text-sm text-blue-900">2. ที่อยู่สาขา (แยกฟิลด์)</div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">เลขที่</span>
                        <input type="text" value={formData.houseNo || ''} onChange={e => setFormData({ ...formData, houseNo: e.target.value })} placeholder="เช่น 249, 59/4" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div className="md:col-span-2">
                        <span className="block text-xs font-medium text-gray-700 mb-1">ชื่ออาคาร</span>
                        <input type="text" value={formData.buildingName || ''} onChange={e => setFormData({ ...formData, buildingName: e.target.value })} placeholder="เช่น อาคารอาร์เอส, เซ็นทรัลเฟสติวัล เชียงใหม่ ชั้น 3" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">ถนน</span>
                        <input type="text" value={formData.road || ''} onChange={e => setFormData({ ...formData, road: e.target.value })} placeholder="เช่น พหลโยธิน, รัชดาภิเษก" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">หมู่บ้าน / หมู่ที่</span>
                        <input type="text" value={formData.village || ''} onChange={e => setFormData({ ...formData, village: e.target.value })} placeholder="เช่น หมู่ 10" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">ซอย</span>
                        <input type="text" value={formData.soi || ''} onChange={e => setFormData({ ...formData, soi: e.target.value })} placeholder="เช่น พหลโยธิน 89" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">ตำบล / แขวง</span>
                        <input type="text" value={formData.subDistrict || ''} onChange={e => setFormData({ ...formData, subDistrict: e.target.value })} placeholder="เช่น สันทราย, ดินแดง" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">อำเภอ / เขต</span>
                        <input type="text" value={formData.district || ''} onChange={e => setFormData({ ...formData, district: e.target.value })} placeholder="เช่น เมืองเชียงราย, ดินแดง" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">จังหวัด</span>
                        <input type="text" value={formData.province || ''} onChange={e => setFormData({ ...formData, province: e.target.value })} placeholder="เช่น เชียงราย, กรุงเทพมหานคร" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">รหัสไปรษณีย์</span>
                        <input type="text" maxLength={10} value={formData.postcode || ''} onChange={e => setFormData({ ...formData, postcode: e.target.value })} placeholder="เช่น 57000" className="w-full border rounded p-2 text-sm font-mono bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Contact Info */}
                  <div className="p-4 bg-amber-50/40 rounded-lg border border-amber-200 space-y-3">
                    <div className="font-semibold text-sm text-amber-900">3. ข้อมูลติดต่อ</div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">เบอร์โทรศัพท์</span>
                        <input type="text" value={formData.phone || ''} onChange={e => setFormData({ ...formData, phone: e.target.value })} placeholder="เช่น 0 5315 1888" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                      <div>
                        <span className="block text-xs font-medium text-gray-700 mb-1">เบอร์แฟกซ์</span>
                        <input type="text" value={formData.fax || ''} onChange={e => setFormData({ ...formData, fax: e.target.value })} placeholder="เช่น 053774639,053774694" className="w-full border rounded p-2 text-sm bg-white focus:ring-2 focus:ring-primary outline-none" />
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mb-4">
                  <span className="block text-sm font-medium text-gray-700 mb-1">ชื่อ</span>
                  <input type="text" required value={formData.name || ''} onChange={e => setFormData({ ...formData, name: e.target.value })} className="w-full border rounded p-2 focus:ring-2 focus:ring-primary outline-none" />
                </div>
              )}

              {/* Dual Active Flags */}
              <div className="mt-4 mb-4 p-3 bg-gray-50 rounded-lg border border-gray-200">
                <div className="font-semibold text-sm text-gray-700 mb-2">การควบคุมการมองเห็น (Visibility Control)</div>
                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.isActiveBackend !== false}
                      onChange={e => setFormData({ ...formData, isActiveBackend: e.target.checked })}
                      className="rounded border-gray-300 text-blue-600 shadow-sm focus:ring-blue-500 h-4 w-4"
                    />
                    <span className="ml-2 text-sm text-gray-700">เปิดใช้งานในระบบ Admin/Backend</span>
                  </label>
                  <label className="inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.isActiveFrontend !== false}
                      onChange={e => setFormData({ ...formData, isActiveFrontend: e.target.checked })}
                      className="rounded border-gray-300 text-emerald-600 shadow-sm focus:ring-emerald-500 h-4 w-4"
                    />
                    <span className="ml-2 text-sm text-gray-700">เปิดให้ผู้สมัครมองเห็นที่หน้าสมัคร (Frontend Active)</span>
                  </label>
                </div>
              </div>

              {/* Active Datetime Range for Frontend */}
              <div className="mb-6 p-3 bg-emerald-50/50 rounded-lg border border-emerald-200">
                <div className="font-semibold text-sm text-emerald-900 mb-2">
                  <i className="fas fa-calendar-alt mr-1"></i> ช่วงเวลากำหนดเปิดให้เห็นในหน้าสมัคร (Frontend)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <span className="block text-xs text-gray-600 mb-1">เริ่มเปิดใช้งาน (Start Datetime)</span>
                    <input
                      type="datetime-local"
                      value={formData.startActiveDatetime || ''}
                      onChange={e => setFormData({ ...formData, startActiveDatetime: e.target.value })}
                      className="w-full border rounded p-1.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div>
                    <span className="block text-xs text-gray-600 mb-1">สิ้นสุดการเปิดใช้งาน (End Datetime)</span>
                    <input
                      type="datetime-local"
                      value={formData.endActiveDatetime || ''}
                      onChange={e => setFormData({ ...formData, endActiveDatetime: e.target.value })}
                      className="w-full border rounded p-1.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-gray-500 mt-2">* หากไม่ระบุ จะเปิดใช้งานตลอดเวลา (ตาม Flag ด้านบน)</p>
              </div>

              <div className="flex justify-end gap-2 mt-6">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 border rounded hover:bg-gray-100">ยกเลิก</button>
                <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">บันทึก</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
