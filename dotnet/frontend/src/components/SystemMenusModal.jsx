import { useState, useEffect, useMemo } from 'react';
import { API_BASE_URL } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { Layers, X, Edit2, Trash2, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import { buildHierarchicalMenuRows, CORE_MENU_KEYS } from '../utils/menuHierarchy';

const EMPTY_FORM = {
  menuKey: '',
  menuName: '',
  category: 'Admin',
  path: '',
  icon: 'fas fa-circle',
  sortOrder: 0,
  parentMenuKey: '',
};

export default function SystemMenusModal({ isOpen, onClose, onMenusChanged, onAlert }) {
  const { user, token } = useAuth();
  const isSuperadmin = String(user?.role || '').toLowerCase() === 'superadmin';

  const [systemMenus, setSystemMenus] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [menuFormData, setMenuFormData] = useState(EMPTY_FORM);
  const [isEditingMenu, setIsEditingMenu] = useState(false);
  const [editingMenuId, setEditingMenuId] = useState(null);
  const [showDashboardBoards, setShowDashboardBoards] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  const getAuthToken = () => token || localStorage.getItem('authToken') || localStorage.getItem('admin_token') || '';

  const getAuthHeaders = () => {
    const t = getAuthToken();
    return {
      'Content-Type': 'application/json',
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    };
  };

  const getAuthOnlyHeaders = () => {
    const t = getAuthToken();
    return t ? { Authorization: `Bearer ${t}` } : {};
  };

  const notify = (type, message) => {
    setFeedback({ type, message });
    onAlert?.(type, message);
  };

  const fetchSystemMenus = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/roles/menus`, { headers: getAuthOnlyHeaders() });
      if (!res.ok) throw new Error('โหลดรายการเมนูไม่สำเร็จ');
      const data = await res.json();
      const list = Array.isArray(data) ? data : [];
      setSystemMenus(list);
      return list;
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'ไม่สามารถโหลดรายการเมนูได้' });
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setMenuFormData(EMPTY_FORM);
      setIsEditingMenu(false);
      setEditingMenuId(null);
      setFeedback({ type: '', message: '' });
      void fetchSystemMenus();
    }
  }, [isOpen]);

  const { tree, subBoards, rows } = useMemo(
    () => buildHierarchicalMenuRows(systemMenus, { includeDashboardBoards: showDashboardBoards }),
    [systemMenus, showDashboardBoards]
  );

  const editingNode = useMemo(() => {
    if (!isEditingMenu || !menuFormData.menuKey) return null;
    return tree.find(r => String(r.menuKey).toLowerCase() === String(menuFormData.menuKey).toLowerCase()) || null;
  }, [tree, isEditingMenu, menuFormData.menuKey]);

  const editingHasChildren = Boolean(editingNode && editingNode.children && editingNode.children.length > 0);
  const isParentSelectDisabled = menuFormData.category === 'DashboardBoard' || editingHasChildren;

  const availableParents = useMemo(() => {
    const currentKey = String(menuFormData.menuKey || '').toLowerCase();
    return tree.filter(r => String(r.menuKey || '').toLowerCase() !== currentKey);
  }, [tree, menuFormData.menuKey]);

  const resetForm = () => {
    setMenuFormData(EMPTY_FORM);
    setIsEditingMenu(false);
    setEditingMenuId(null);
  };

  const handleMenuSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback({ type: '', message: '' });
    try {
      const effectiveParent = menuFormData.category === 'DashboardBoard' ? '' : (menuFormData.parentMenuKey || '');
      if (isEditingMenu && editingMenuId) {
        const res = await fetch(`${API_BASE_URL}/roles/menus/${editingMenuId}`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            menuName: menuFormData.menuName,
            category: menuFormData.category,
            path: menuFormData.path,
            icon: menuFormData.icon,
            sortOrder: Number.parseInt(menuFormData.sortOrder, 10) || 0,
            parentMenuKey: effectiveParent,
          }),
        });
        const resData = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(resData.message || 'บันทึกเมนูไม่สำเร็จ');
        notify('success', 'แก้ไขข้อมูลเมนูสำเร็จ');
      } else {
        const res = await fetch(`${API_BASE_URL}/roles/menus`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            menuKey: menuFormData.menuKey,
            menuName: menuFormData.menuName,
            category: menuFormData.category,
            path: menuFormData.path,
            icon: menuFormData.icon,
            sortOrder: Number.parseInt(menuFormData.sortOrder, 10) || 0,
            parentMenuKey: effectiveParent,
          }),
        });
        const resData = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(resData.message || 'เพิ่มเมนูไม่สำเร็จ');
        notify('success', 'เพิ่มเมนูระบบใหม่สำเร็จ');
      }

      resetForm();
      const freshMenus = await fetchSystemMenus();
      if (freshMenus) {
        window.dispatchEvent(new CustomEvent('admin-menus-updated', { detail: freshMenus }));
        onMenusChanged?.(freshMenus);
      } else {
        window.dispatchEvent(new CustomEvent('admin-menus-updated'));
        onMenusChanged?.();
      }
    } catch (err) {
      notify('error', err.message || 'เกิดข้อผิดพลาดในการบันทึกเมนู');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteMenu = async (menuId, menuName) => {
    if (!confirm(`ยืนยันการลบเมนู "${menuName}" ใช่หรือไม่? (สิทธิ์ที่ผูกกับเมนูนี้จะถูกลบไปด้วย)`)) return;
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE_URL}/roles/menus/${menuId}`, {
        method: 'DELETE',
        headers: getAuthOnlyHeaders(),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(resData.message || 'ลบเมนูไม่สำเร็จ');

      if (isEditingMenu && editingMenuId === menuId) {
        resetForm();
      }
      notify('success', 'ลบเมนูระบบสำเร็จ');
      const freshMenus = await fetchSystemMenus();
      if (freshMenus) {
        window.dispatchEvent(new CustomEvent('admin-menus-updated', { detail: freshMenus }));
        onMenusChanged?.(freshMenus);
      } else {
        window.dispatchEvent(new CustomEvent('admin-menus-updated'));
        onMenusChanged?.();
      }
    } catch (err) {
      notify('error', err.message || 'ลบเมนูไม่สำเร็จ');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-4xl w-full p-6 shadow-2xl border border-slate-100 max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="flex justify-between items-center pb-4 border-b border-slate-100 mb-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-5 h-5 text-primary" />
              จัดการเมนูระบบ (System Menus Management)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              รายชื่อและโครงสร้างเมนูเรียงลำดับตามเมนูด้านซ้าย เมื่อเพิ่มหรือแก้ไขระบบจะอัปเดตเมนูด้านซ้ายและตารางสิทธิ์อัตโนมัติ
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Inline Feedback Banner */}
        {feedback.message && (
          <div
            className={`mb-3 px-3.5 py-2.5 rounded-xl border flex items-center gap-2 text-xs font-medium ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Form to add/edit menu */}
        <form onSubmit={handleMenuSubmit} className="bg-slate-50 p-4 rounded-xl border border-slate-200 mb-3">
          <div className="font-bold text-xs text-slate-700 mb-3 flex items-center justify-between">
            <span>{isEditingMenu ? '✏️ แก้ไขข้อมูลเมนู' : '➕ เพิ่มเมนูระบบใหม่'}</span>
            {isEditingMenu && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-red-600 hover:underline cursor-pointer"
              >
                ยกเลิกการแก้ไข
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="font-semibold text-slate-600 block mb-1">
                Menu Key (รหัสภาษาอังกฤษ) *
              </span>
              <input
                type="text"
                required
                disabled={isEditingMenu}
                placeholder="เช่น custom_reports"
                value={menuFormData.menuKey}
                onChange={(e) => setMenuFormData({ ...menuFormData, menuKey: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-primary disabled:bg-slate-100 font-mono"
              />
            </div>
            <div>
              <span className="font-semibold text-slate-600 block mb-1">ชื่อเมนูแสดงผล *</span>
              <input
                type="text"
                required
                placeholder="เช่น รายงานพิเศษ"
                value={menuFormData.menuName}
                onChange={(e) => setMenuFormData({ ...menuFormData, menuName: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <span className="font-semibold text-slate-600 block mb-1">หมวดหมู่</span>
              <select
                value={menuFormData.category}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setMenuFormData({
                    ...menuFormData,
                    category: nextCat,
                    parentMenuKey: nextCat === 'DashboardBoard' ? '' : menuFormData.parentMenuKey,
                  });
                }}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-primary"
              >
                <option value="Admin">Admin (เมนูระบบหลังบ้าน)</option>
                <option value="Applicant">Applicant (เมนูผู้สมัคร)</option>
                <option value="DashboardBoard">DashboardBoard (บอร์ดย่อยในหน้า Dashboard)</option>
              </select>
            </div>
            <div>
              <span className="font-semibold text-slate-600 block mb-1">URL Path (เช่น /admin/reports)</span>
              <input
                type="text"
                placeholder="/admin/..."
                value={menuFormData.path}
                onChange={(e) => setMenuFormData({ ...menuFormData, path: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-primary font-mono text-xs"
              />
            </div>
            <div>
              <span className="font-semibold text-slate-600 block mb-1">FontAwesome Icon Class</span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="fas fa-file-alt"
                  value={menuFormData.icon}
                  onChange={(e) => setMenuFormData({ ...menuFormData, icon: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-primary font-mono text-xs"
                />
                <div className="w-8 h-8 rounded-lg bg-slate-200 flex items-center justify-center shrink-0">
                  <i className={menuFormData.icon || 'fas fa-circle'}></i>
                </div>
              </div>
            </div>
            <div>
              <span className="font-semibold text-slate-600 block mb-1">เมนูหลัก (Parent Menu)</span>
              <select
                disabled={isParentSelectDisabled}
                value={isParentSelectDisabled ? '' : (menuFormData.parentMenuKey || '')}
                onChange={(e) => setMenuFormData({ ...menuFormData, parentMenuKey: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-primary disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">— เป็นเมนูหลัก (Top-Level) —</option>
                {availableParents.map((p) => (
                  <option key={p.menuKey} value={p.menuKey}>
                    {p.menuName} ({p.menuKey})
                  </option>
                ))}
              </select>
              {editingHasChildren && (
                <p className="text-[10px] text-amber-700 mt-1">เมนูนี้มีเมนูย่อยอยู่ จึงไม่สามารถซ้อนใต้เมนูอื่นได้</p>
              )}
            </div>
            <div className="sm:col-span-2 lg:col-span-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
              <div className="w-full sm:w-48">
                <span className="font-semibold text-slate-600 block mb-1">ลำดับการแสดงผล (Sort Order)</span>
                <input
                  type="number"
                  min="0"
                  value={menuFormData.sortOrder}
                  onChange={(e) => setMenuFormData({ ...menuFormData, sortOrder: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-primary"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-primary hover:bg-[#002882] disabled:bg-slate-400 text-white font-bold rounded-lg shrink-0 transition cursor-pointer"
              >
                {submitting ? 'กำลังบันทึก...' : isEditingMenu ? 'บันทึกแก้ไข' : '+ เพิ่มเมนู'}
              </button>
            </div>
          </div>
        </form>

        {/* Table Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
          <div className="text-slate-500 font-medium">
            แสดงโครงสร้างทั้งหมด <strong className="text-slate-700">{tree.length}</strong> เมนูหลัก
            {subBoards.length > 0 && (
              <span className="text-slate-400 ml-1">({subBoards.length} บอร์ดย่อย Dashboard)</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {subBoards.length > 0 && (
              <button
                type="button"
                onClick={() => setShowDashboardBoards(v => !v)}
                className={`px-2.5 py-1 rounded-lg border font-semibold transition cursor-pointer ${
                  showDashboardBoards
                    ? 'bg-sky-50 border-sky-300 text-sky-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {showDashboardBoards ? 'ซ่อน' : 'แสดง'}บอร์ดย่อย Dashboard ({subBoards.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => void fetchSystemMenus()}
              disabled={loading}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> รีเฟรช
            </button>
          </div>
        </div>

        {/* Hierarchical Menus List Table */}
        <div className="overflow-y-auto flex-1 border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700 uppercase">
                <th className="py-2.5 px-3 w-16 text-center">ลำดับ</th>
                <th className="py-2.5 px-3">ชื่อเมนู (Menu Name)</th>
                <th className="py-2.5 px-3">Key / Path</th>
                <th className="py-2.5 px-3 text-center w-28">หมวดหมู่</th>
                <th className="py-2.5 px-3 text-center w-20">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    กำลังโหลดข้อมูลเมนู...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    ไม่พบรายการเมนูในระบบ
                  </td>
                </tr>
              ) : (
                rows.map(({ item: m, level, isDashboardBoard, displayIndex, childCount, isLastChild }) => {
                  const isSubMenu = level === 1 && !isDashboardBoard;
                  const isCore = CORE_MENU_KEYS.includes(m.menuKey);
                  const isDashboardRoot = String(m.menuKey || '').toLowerCase() === 'dashboard';
                  const rowBg = isDashboardBoard
                    ? 'bg-sky-50/40 hover:bg-sky-50/75 border-l-4 border-l-sky-400'
                    : isSubMenu
                      ? 'bg-indigo-50/35 hover:bg-indigo-50/70 border-l-4 border-l-indigo-400'
                      : 'hover:bg-slate-50';

                  return (
                    <tr key={m.id || m.menuKey} className={`transition-colors ${rowBg}`}>
                      <td className="py-2.5 px-3 text-center font-bold text-slate-600">
                        {isDashboardBoard ? (
                          <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-mono">
                            {displayIndex}
                          </span>
                        ) : isSubMenu ? (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-mono">
                            {displayIndex}
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center min-w-6 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-mono">
                            {displayIndex}
                          </span>
                        )}
                      </td>

                      <td className={`py-2.5 ${level === 1 ? 'pl-8 pr-3' : 'px-3'}`}>
                        <div className={`font-bold flex flex-wrap items-center gap-2 ${level === 1 ? 'text-slate-700' : 'text-slate-800'}`}>
                          {level === 1 && (
                            <span className={`${isDashboardBoard ? 'text-sky-600' : 'text-indigo-500'} font-mono text-xs select-none`}>
                              {isLastChild ? '└─' : '├─'}
                            </span>
                          )}
                          <i
                            className={`${m.icon || 'fas fa-circle'} ${
                              isDashboardBoard ? 'text-sky-600' : isSubMenu ? 'text-indigo-600' : 'text-primary'
                            } w-4 text-center`}
                          ></i>
                          <span>{String(m.menuName || '').replace(/^บอร์ดย่อย:\s*/, '')}</span>

                          {level === 0 && childCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                              เมนูหลัก ({childCount} เมนูย่อย)
                            </span>
                          )}
                          {isSubMenu && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100/70 text-indigo-700 text-[10px] font-semibold">
                              เมนูย่อย
                            </span>
                          )}
                          {isDashboardRoot && subBoards.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowDashboardBoards(v => !v)}
                              className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-bold hover:bg-sky-200 cursor-pointer"
                            >
                              {showDashboardBoards ? 'ซ่อน' : 'แสดง'}บอร์ดย่อย Dashboard ({subBoards.length})
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                        <div>
                          Key: <span className="font-bold text-slate-700">{m.menuKey}</span>
                          {m.sortOrder !== undefined && (
                            <span className="ml-2 text-[10px] text-slate-400">(Sort: {m.sortOrder})</span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">Path: {m.path || '-'}</div>
                        {isSubMenu && m.parentMenuKey && (
                          <div className="text-[10px] text-indigo-600">Parent: {m.parentMenuKey}</div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                            m.category === 'DashboardBoard'
                              ? 'bg-sky-100 text-sky-800'
                              : m.category === 'Admin'
                                ? 'bg-purple-100 text-purple-700'
                                : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {m.category === 'DashboardBoard' ? 'บอร์ดย่อย Dashboard' : m.category}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingMenu(true);
                              setEditingMenuId(m.id);
                              setMenuFormData({
                                menuKey: m.menuKey,
                                menuName: m.menuName,
                                category: m.category || 'Admin',
                                path: m.path || '',
                                icon: m.icon || 'fas fa-circle',
                                sortOrder: m.sortOrder || 0,
                                parentMenuKey: m.parentMenuKey || '',
                              });
                            }}
                            className="p-1.5 text-slate-500 hover:text-primary hover:bg-slate-100 rounded-lg transition cursor-pointer"
                            title="แก้ไข"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {!isCore && isSuperadmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMenu(m.id, m.menuName)}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                              title="ลบ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="pt-4 border-t border-slate-100 flex justify-end mt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-semibold transition cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}
