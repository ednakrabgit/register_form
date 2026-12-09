import { useState, useEffect } from 'react';
import { API_BASE_URL } from '../config/api';
import {
  GripVertical, ArrowUp, ArrowDown, CornerLeftUp, ChevronDown, ChevronRight,
  Save, RotateCcw, RefreshCw, CheckCircle2, AlertTriangle, FolderTree, Eye,
  ChevronsDownUp, ChevronsUpDown, Sparkles, Layers
} from 'lucide-react';
import SystemMenusModal from './SystemMenusModal';

function buildTreeFromMenus(rawMenus) {
  const sidebarMenus = (Array.isArray(rawMenus) ? rawMenus : [])
    .filter(m => m.category !== 'DashboardBoard')
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.id ?? 0) - (b.id ?? 0));

  const rootKeys = new Set(
    sidebarMenus
      .filter(m => !String(m.parentMenuKey || '').trim())
      .map(m => String(m.menuKey || '').toLowerCase())
  );

  const childrenMap = new Map();
  const roots = [];

  for (const m of sidebarMenus) {
    const pKey = String(m.parentMenuKey || '').trim().toLowerCase();
    if (pKey && rootKeys.has(pKey)) {
      if (!childrenMap.has(pKey)) childrenMap.set(pKey, []);
      childrenMap.get(pKey).push({ ...m, parentMenuKey: pKey });
    } else {
      roots.push({ ...m, parentMenuKey: null, children: [] });
    }
  }

  return roots.map(r => ({
    ...r,
    children: childrenMap.get(String(r.menuKey || '').toLowerCase()) || []
  }));
}

function cloneTree(tree) {
  return tree.map(r => ({ ...r, children: r.children.map(c => ({ ...c })) }));
}

export default function MenuHierarchyPanel({ canEdit = true }) {
  const [tree, setTree] = useState([]);
  const [expanded, setExpanded] = useState({});
  const [previewExpanded, setPreviewExpanded] = useState({ config: true });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });
  const [isMenuModalOpen, setIsMenuModalOpen] = useState(false);

  // Drag-and-drop state
  const [dragItem, setDragItem] = useState(null); // { menuKey, fromParentKey, hasChildren }
  const [dropTarget, setDropTarget] = useState(null); // string identifier for visual highlight

  const applyServerMenus = (data, markClean = true) => {
    const built = buildTreeFromMenus(data);
    setTree(built);
    const exp = {};
    built.forEach(r => {
      if (r.children.length > 0) exp[String(r.menuKey).toLowerCase()] = true;
    });
    setExpanded(exp);
    setPreviewExpanded(exp);
    if (markClean) setIsDirty(false);
  };

  const fetchMenus = async () => {
    setIsLoading(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE_URL}/roles/menus`);
      if (!res.ok) throw new Error('โหลดรายการเมนูไม่สำเร็จ');
      const data = await res.json();
      applyServerMenus(data, true);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์เพื่อดึงข้อมูลเมนูได้' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchMenus();
  }, []);

  const getAuthHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('authToken') || localStorage.getItem('admin_token') || ''}`
  });

  // Tree mutation helpers
  const mutateTree = (fn) => {
    setTree(prev => fn(cloneTree(prev)));
    setIsDirty(true);
    setFeedback({ type: '', message: '' });
  };

  const moveRoot = (idx, delta) => {
    const target = idx + delta;
    if (target < 0 || target >= tree.length) return;
    mutateTree(next => {
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const moveChild = (parentKey, childIdx, delta) => {
    mutateTree(next => {
      const parent = next.find(r => r.menuKey.toLowerCase() === parentKey.toLowerCase());
      if (!parent) return next;
      const target = childIdx + delta;
      if (target < 0 || target >= parent.children.length) return next;
      const [child] = parent.children.splice(childIdx, 1);
      parent.children.splice(target, 0, child);
      return next;
    });
  };

  const promoteToRoot = (parentKey, childKey, insertAtRootIndex = null) => {
    mutateTree(next => {
      const parentIdx = next.findIndex(r => r.menuKey.toLowerCase() === parentKey.toLowerCase());
      if (parentIdx === -1) return next;
      const cIdx = next[parentIdx].children.findIndex(c => c.menuKey.toLowerCase() === childKey.toLowerCase());
      if (cIdx === -1) return next;
      const [child] = next[parentIdx].children.splice(cIdx, 1);
      const promoted = { ...child, parentMenuKey: null, children: [] };
      const dest = insertAtRootIndex !== null ? insertAtRootIndex : parentIdx + 1;
      next.splice(Math.max(0, Math.min(next.length, dest)), 0, promoted);
      return next;
    });
  };

  const nestIntoParent = (itemKey, fromParentKey, targetParentKey, insertChildIndex = null) => {
    if (!targetParentKey || itemKey.toLowerCase() === targetParentKey.toLowerCase()) return;
    mutateTree(next => {
      let movedItem = null;
      if (!fromParentKey) {
        const idx = next.findIndex(r => r.menuKey.toLowerCase() === itemKey.toLowerCase());
        if (idx === -1 || next[idx].children.length > 0) return next; // cannot nest a parent that already has children
        [movedItem] = next.splice(idx, 1);
      } else {
        const srcParent = next.find(r => r.menuKey.toLowerCase() === fromParentKey.toLowerCase());
        if (!srcParent) return next;
        const cIdx = srcParent.children.findIndex(c => c.menuKey.toLowerCase() === itemKey.toLowerCase());
        if (cIdx === -1) return next;
        [movedItem] = srcParent.children.splice(cIdx, 1);
      }

      const destParent = next.find(r => r.menuKey.toLowerCase() === targetParentKey.toLowerCase());
      if (!destParent) return next;

      const newChild = {
        ...movedItem,
        parentMenuKey: destParent.menuKey
      };
      delete newChild.children;

      if (insertChildIndex !== null) {
        destParent.children.splice(Math.max(0, Math.min(destParent.children.length, insertChildIndex)), 0, newChild);
      } else {
        destParent.children.push(newChild);
      }
      return next;
    });
    setExpanded(prev => ({ ...prev, [targetParentKey.toLowerCase()]: true }));
    setPreviewExpanded(prev => ({ ...prev, [targetParentKey.toLowerCase()]: true }));
  };

  const reorderWithinOrAcrossRoots = (dragged, targetRootKey, position = 'before') => {
    mutateTree(next => {
      let movedNode = null;
      if (!dragged.fromParentKey) {
        const srcIdx = next.findIndex(r => r.menuKey.toLowerCase() === dragged.menuKey.toLowerCase());
        if (srcIdx === -1) return next;
        [movedNode] = next.splice(srcIdx, 1);
      } else {
        const srcParent = next.find(r => r.menuKey.toLowerCase() === dragged.fromParentKey.toLowerCase());
        if (!srcParent) return next;
        const cIdx = srcParent.children.findIndex(c => c.menuKey.toLowerCase() === dragged.menuKey.toLowerCase());
        if (cIdx === -1) return next;
        const [child] = srcParent.children.splice(cIdx, 1);
        movedNode = { ...child, parentMenuKey: null, children: [] };
      }

      const destIdx = next.findIndex(r => r.menuKey.toLowerCase() === targetRootKey.toLowerCase());
      if (destIdx === -1) {
        next.push(movedNode);
      } else {
        const insertIdx = position === 'after' ? destIdx + 1 : destIdx;
        next.splice(insertIdx, 0, movedNode);
      }
      return next;
    });
  };

  // Drag handlers
  const handleDragStart = (e, menuKey, fromParentKey, hasChildren) => {
    if (!canEdit) return;
    e.stopPropagation();
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', menuKey);
    setDragItem({ menuKey, fromParentKey: fromParentKey || null, hasChildren: Boolean(hasChildren) });
  };

  const handleDragEnd = () => {
    setDragItem(null);
    setDropTarget(null);
  };

  const handleDropOnRootCard = (e, targetRootKey) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragItem || dragItem.menuKey.toLowerCase() === targetRootKey.toLowerCase()) {
      handleDragEnd();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const isBottomHalf = (e.clientY - rect.top) > rect.height / 2;
    reorderWithinOrAcrossRoots(dragItem, targetRootKey, isBottomHalf ? 'after' : 'before');
    handleDragEnd();
  };

  const handleDropIntoParent = (e, targetParentKey) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragItem || dragItem.hasChildren || dragItem.menuKey.toLowerCase() === targetParentKey.toLowerCase()) {
      handleDragEnd();
      return;
    }
    nestIntoParent(dragItem.menuKey, dragItem.fromParentKey, targetParentKey);
    handleDragEnd();
  };

  const handleDropOnChild = (e, targetParentKey, targetChildKey) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragItem || dragItem.hasChildren || dragItem.menuKey.toLowerCase() === targetChildKey.toLowerCase()) {
      handleDragEnd();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const isBottomHalf = (e.clientY - rect.top) > rect.height / 2;

    mutateTree(next => {
      let movedChild = null;
      if (!dragItem.fromParentKey) {
        const rIdx = next.findIndex(r => r.menuKey.toLowerCase() === dragItem.menuKey.toLowerCase());
        if (rIdx === -1 || next[rIdx].children.length > 0) return next;
        const [removed] = next.splice(rIdx, 1);
        movedChild = { ...removed };
        delete movedChild.children;
      } else {
        const srcParent = next.find(r => r.menuKey.toLowerCase() === dragItem.fromParentKey.toLowerCase());
        if (!srcParent) return next;
        const cIdx = srcParent.children.findIndex(c => c.menuKey.toLowerCase() === dragItem.menuKey.toLowerCase());
        if (cIdx === -1) return next;
        [movedChild] = srcParent.children.splice(cIdx, 1);
      }

      const destParent = next.find(r => r.menuKey.toLowerCase() === targetParentKey.toLowerCase());
      if (!destParent) return next;
      movedChild.parentMenuKey = destParent.menuKey;
      const targetIdx = destParent.children.findIndex(c => c.menuKey.toLowerCase() === targetChildKey.toLowerCase());
      const insertIdx = targetIdx === -1 ? destParent.children.length : (isBottomHalf ? targetIdx + 1 : targetIdx);
      destParent.children.splice(insertIdx, 0, movedChild);
      return next;
    });
    handleDragEnd();
  };

  const handleDropPromoteRoot = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragItem || !dragItem.fromParentKey) {
      handleDragEnd();
      return;
    }
    promoteToRoot(dragItem.fromParentKey, dragItem.menuKey, tree.length);
    handleDragEnd();
  };

  const handleSave = async () => {
    if (!canEdit || isSaving) return;
    setIsSaving(true);
    setFeedback({ type: '', message: '' });

    const flatItems = [];
    let seq = 1;
    for (const root of tree) {
      flatItems.push({
        id: root.id,
        menuKey: root.menuKey,
        menuName: root.menuName,
        parentMenuKey: null,
        sortOrder: seq++
      });
      for (const child of root.children) {
        flatItems.push({
          id: child.id,
          menuKey: child.menuKey,
          menuName: child.menuName,
          parentMenuKey: root.menuKey,
          sortOrder: seq++
        });
      }
    }

    try {
      const res = await fetch(`${API_BASE_URL}/roles/menus/hierarchy`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ items: flatItems })
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(resData.message || 'บันทึกโครงสร้างเมนูไม่สำเร็จ');
      }
      if (Array.isArray(resData.menus)) {
        applyServerMenus(resData.menus, true);
        window.dispatchEvent(new CustomEvent('admin-menus-updated', { detail: resData.menus }));
      } else {
        setIsDirty(false);
        window.dispatchEvent(new CustomEvent('admin-menus-updated'));
      }
      setFeedback({ type: 'success', message: resData.message || 'บันทึกโครงสร้างเมนูและอัปเดตแถบด้านซ้ายเรียบร้อยแล้ว' });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'เกิดข้อผิดพลาดในการบันทึก' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefault = async () => {
    if (!canEdit || isSaving) return;
    if (!window.confirm('ต้องการคืนค่าโครงสร้างเมนูหลัก / เมนูย่อยเป็นค่ามาตรฐานของระบบ (ตั้งค่าระบบ เป็นเมนูหลักของ RBAC, Master Data, Audit Logs, System Logs) ใช่หรือไม่?')) {
      return;
    }
    setIsSaving(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE_URL}/roles/menus/hierarchy/reset`, {
        method: 'POST',
        headers: getAuthHeaders()
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(resData.message || 'คืนค่าโครงสร้างเมนูไม่สำเร็จ');
      }
      if (Array.isArray(resData.menus)) {
        applyServerMenus(resData.menus, true);
        window.dispatchEvent(new CustomEvent('admin-menus-updated', { detail: resData.menus }));
      } else {
        await fetchMenus();
        window.dispatchEvent(new CustomEvent('admin-menus-updated'));
      }
      setFeedback({ type: 'success', message: resData.message || 'คืนค่าโครงสร้างเมนูมาตรฐานเรียบร้อยแล้ว' });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'เกิดข้อผิดพลาดในการคืนค่า' });
    } finally {
      setIsSaving(false);
    }
  };

  const expandAll = (val) => {
    const next = {};
    tree.forEach(r => {
      next[String(r.menuKey).toLowerCase()] = val;
    });
    setExpanded(next);
  };

  if (isLoading) {
    return (
      <div className="py-12 text-center text-slate-500">
        <RefreshCw className="w-7 h-7 animate-spin mx-auto mb-2 text-primary" />
        <p className="text-sm font-medium">กำลังโหลดโครงสร้างเมนู...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      {/* Header & Actions Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FolderTree className="w-5 h-5 text-primary" />
            จัดการลำดับเมนูหลัก และเมนูย่อย (Menu Hierarchy Manager)
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            ลากจับเมนู (<GripVertical className="w-3.5 h-3.5 inline -mt-0.5" />) เพื่อจัดเรียงลำดับ หรือลากวางลงในกล่องเมนูย่อยของเมนูอื่น (รองรับสูงสุด 2 ระดับ: เมนูหลัก → เมนูย่อย) พร้อมกดปุ่มบันทึกเพื่อให้แถบเมนูด้านซ้ายอัปเดตทันที
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => expandAll(true)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 flex items-center gap-1"
          >
            <ChevronsUpDown className="w-3.5 h-3.5" /> ขยายทั้งหมด
          </button>
          <button
            type="button"
            onClick={() => expandAll(false)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 flex items-center gap-1"
          >
            <ChevronsDownUp className="w-3.5 h-3.5" /> ย่อทั้งหมด
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setIsMenuModalOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-primary" /> + จัดการ / เพิ่มเมนูระบบ (Manage Menus)
              </button>
              <button
                type="button"
                onClick={handleResetDefault}
                disabled={isSaving}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" /> คืนค่ามาตรฐาน
              </button>
              <button
                type="button"
                onClick={fetchMenus}
                disabled={isSaving}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> โหลดใหม่
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className={`px-4 py-1.5 text-xs font-bold rounded-lg text-white shadow-sm flex items-center gap-1.5 transition ${
                  isSaving
                    ? 'bg-slate-400 cursor-not-allowed'
                    : isDirty
                      ? 'bg-emerald-600 hover:bg-emerald-700 ring-2 ring-emerald-300'
                      : 'bg-primary hover:bg-[#2B375F]'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                {isSaving ? 'กำลังบันทึก...' : isDirty ? 'บันทึกการเปลี่ยนแปลง*' : 'บันทึกโครงสร้างเมนู'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback.message && (
        <div className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-xs font-medium ${
          feedback.type === 'success'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : 'bg-rose-50 text-rose-800 border-rose-200'
        }`}>
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {isDirty && !feedback.message && (
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/90 text-amber-900 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
            <span>มีการปรับเปลี่ยนโครงสร้างเมนูที่ยังไม่ได้บันทึก กรุณากดปุ่ม <strong>&quot;บันทึกการเปลี่ยนแปลง*&quot;</strong> เพื่อบันทึกผลจริง</span>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={handleSave}
              className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
            >
              บันทึกทันที
            </button>
          )}
        </div>
      )}

      {/* 2-Column Layout: Hierarchy Editor + Live Sidebar Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Drag & Drop Tree Builder */}
        <div className="lg:col-span-8 space-y-3">
          {/* Quick Promote Zone when dragging a sub-menu */}
          {canEdit && dragItem?.fromParentKey && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDropTarget('promote-root');
              }}
              onDragLeave={() => setDropTarget(null)}
              onDrop={handleDropPromoteRoot}
              className={`p-3 rounded-xl border-2 border-dashed text-center text-xs font-semibold transition ${
                dropTarget === 'promote-root'
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                  : 'border-blue-300 bg-blue-50/70 text-blue-800'
              }`}
            >
              <CornerLeftUp className="w-4 h-4 inline mr-1.5" />
              วางที่นี่เพื่อแยกเป็น <strong>เมนูหลัก (ระดับบนสุด)</strong> หรือลากวางระหว่างการ์ดเมนูหลักด้านล่าง
            </div>
          )}

          {tree.map((root, rIdx) => {
            const rKeyLower = String(root.menuKey).toLowerCase();
            const hasChildren = root.children.length > 0;
            const isExpanded = !!expanded[rKeyLower];
            const isDraggingThis = dragItem?.menuKey?.toLowerCase() === rKeyLower;
            const canAcceptChild = Boolean(
              canEdit &&
              dragItem &&
              !dragItem.hasChildren &&
              dragItem.menuKey.toLowerCase() !== rKeyLower
            );

            // Other valid parent candidates for the quick "Move into..." dropdown (only top-level menus without self)
            const parentCandidates = tree.filter(t => t.menuKey.toLowerCase() !== rKeyLower);

            return (
              <div
                key={root.menuKey}
                draggable={canEdit}
                onDragStart={(e) => handleDragStart(e, root.menuKey, null, hasChildren)}
                onDragEnd={handleDragEnd}
                onDragOver={(e) => {
                  if (!dragItem || dragItem.menuKey.toLowerCase() === rKeyLower) return;
                  e.preventDefault();
                  setDropTarget(`root:${rKeyLower}`);
                }}
                onDragLeave={() => {
                  if (dropTarget === `root:${rKeyLower}`) setDropTarget(null);
                }}
                onDrop={(e) => handleDropOnRootCard(e, root.menuKey)}
                className={`rounded-xl border bg-white transition shadow-xs ${
                  isDraggingThis
                    ? 'opacity-50 border-dashed border-primary'
                    : dropTarget === `root:${rKeyLower}`
                      ? 'border-primary ring-2 ring-primary/25 bg-blue-50/30'
                      : hasChildren
                        ? 'border-blue-200'
                        : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Root Row */}
                <div className="p-3 flex flex-wrap items-center gap-2.5">
                  {canEdit && (
                    <span
                      className="text-slate-400 hover:text-slate-700 cursor-grab active:cursor-grabbing p-1"
                      title="ลากเพื่อจัดลำดับหรือย้ายเข้ากลุ่ม"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>
                  )}

                  <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-600 font-bold text-xs flex items-center justify-center shrink-0">
                    {rIdx + 1}
                  </span>

                  <div className="w-8 h-8 rounded-lg bg-[#0033A2]/10 text-[#0033A2] flex items-center justify-center shrink-0">
                    <i className={`${root.icon || 'fas fa-circle'} text-sm`}></i>
                  </div>

                  <div className="flex-1 min-w-[160px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{root.menuName}</span>
                      {hasChildren && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                          เมนูหลัก ({root.children.length} เมนูย่อย)
                        </span>
                      )}
                      {root.category === 'Applicant' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-100 text-amber-800 border border-amber-200">
                          Applicant (เฉพาะ Superadmin)
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono truncate">
                      key: {root.menuKey} • {root.path || '-'}
                    </div>
                  </div>

                  {/* Quick controls */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {canEdit && !hasChildren && parentCandidates.length > 0 && (
                      <select
                        aria-label={`ย้าย ${root.menuName} เข้าเป็นเมนูย่อยของ`}
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            nestIntoParent(root.menuKey, null, e.target.value);
                          }
                        }}
                        className="text-[11px] px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 focus:outline-none focus:border-primary max-w-[155px]"
                        title="เลือกเมนูหลักเพื่อนำเมนูนี้ไปอยู่ใต้เมนูนั้น"
                      >
                        <option value="">↳ ย้ายเป็นเมนูย่อยของ...</option>
                        {parentCandidates.map(p => (
                          <option key={p.menuKey} value={p.menuKey}>
                            {p.menuName}
                          </option>
                        ))}
                      </select>
                    )}

                    {canEdit && (
                      <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                        <button
                          type="button"
                          onClick={() => moveRoot(rIdx, -1)}
                          disabled={rIdx === 0}
                          title="เลื่อนขึ้น"
                          className="p-1.5 text-slate-600 hover:bg-white disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveRoot(rIdx, 1)}
                          disabled={rIdx === tree.length - 1}
                          title="เลื่อนลง"
                          className="p-1.5 text-slate-600 hover:bg-white disabled:opacity-30 border-l border-slate-200"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {hasChildren && (
                      <button
                        type="button"
                        onClick={() => setExpanded(prev => ({ ...prev, [rKeyLower]: !prev[rKeyLower] }))}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                        title={isExpanded ? 'ย่อเมนูย่อย' : 'ขยายเมนูย่อย'}
                      >
                        {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                </div>

                {/* Drop Zone to Nest Inside this Root (shown when dragging a valid leaf item OR when it already has children expanded) */}
                {(hasChildren && isExpanded) || canAcceptChild ? (
                  <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 pl-10 space-y-2 rounded-b-xl">
                    {hasChildren && isExpanded && root.children.map((child, cIdx) => {
                      const cKeyLower = String(child.menuKey).toLowerCase();
                      const isDraggingChild = dragItem?.menuKey?.toLowerCase() === cKeyLower;
                      return (
                        <div
                          key={child.menuKey}
                          draggable={canEdit}
                          onDragStart={(e) => handleDragStart(e, child.menuKey, root.menuKey, false)}
                          onDragEnd={handleDragEnd}
                          onDragOver={(e) => {
                            if (!canAcceptChild || dragItem?.menuKey?.toLowerCase() === cKeyLower) return;
                            e.preventDefault();
                            e.stopPropagation();
                            setDropTarget(`child:${cKeyLower}`);
                          }}
                          onDragLeave={(e) => {
                            e.stopPropagation();
                            if (dropTarget === `child:${cKeyLower}`) setDropTarget(null);
                          }}
                          onDrop={(e) => handleDropOnChild(e, root.menuKey, child.menuKey)}
                          className={`flex flex-wrap items-center gap-2 p-2 rounded-lg border bg-white transition ${
                            isDraggingChild
                              ? 'opacity-45 border-dashed border-primary'
                              : dropTarget === `child:${cKeyLower}`
                                ? 'border-primary ring-2 ring-primary/25 bg-blue-50/40'
                                : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {canEdit && (
                            <span className="text-slate-400 hover:text-slate-700 cursor-grab active:cursor-grabbing p-0.5">
                              <GripVertical className="w-3.5 h-3.5" />
                            </span>
                          )}
                          <span className="text-[11px] font-bold text-slate-400 w-5 text-center">
                            {rIdx + 1}.{cIdx + 1}
                          </span>
                          <div className="w-6 h-6 rounded bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                            <i className={`${child.icon || 'fas fa-circle'} text-xs`}></i>
                          </div>
                          <div className="flex-1 min-w-[140px]">
                            <div className="text-xs font-semibold text-slate-800">{child.menuName}</div>
                            <div className="text-[10px] text-slate-400 font-mono truncate">
                              {child.menuKey} • {child.path || '-'}
                            </div>
                          </div>

                          {canEdit && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => promoteToRoot(root.menuKey, child.menuKey, rIdx + 1)}
                                title="แยกออกไปเป็นเมนูหลัก"
                                className="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-600 hover:text-blue-700 text-[11px] font-medium flex items-center gap-1"
                              >
                                <CornerLeftUp className="w-3 h-3" /> แยกเป็นเมนูหลัก
                              </button>
                              <div className="flex items-center border border-slate-200 rounded overflow-hidden bg-slate-50">
                                <button
                                  type="button"
                                  onClick={() => moveChild(root.menuKey, cIdx, -1)}
                                  disabled={cIdx === 0}
                                  title="เลื่อนขึ้น"
                                  className="p-1 text-slate-600 hover:bg-white disabled:opacity-30"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveChild(root.menuKey, cIdx, 1)}
                                  disabled={cIdx === root.children.length - 1}
                                  title="เลื่อนลง"
                                  className="p-1 text-slate-600 hover:bg-white disabled:opacity-30 border-l border-slate-200"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {canAcceptChild && (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDropTarget(`into:${rKeyLower}`);
                        }}
                        onDragLeave={(e) => {
                          e.stopPropagation();
                          if (dropTarget === `into:${rKeyLower}`) setDropTarget(null);
                        }}
                        onDrop={(e) => handleDropIntoParent(e, root.menuKey)}
                        className={`p-2 rounded-lg border-2 border-dashed text-center text-[11px] font-semibold transition ${
                          dropTarget === `into:${rKeyLower}`
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                            : 'border-slate-300 bg-white/80 text-slate-500'
                        }`}
                      >
                        ↳ วางที่นี่เพื่อเพิ่มเป็นเมนูย่อยของ <strong>{root.menuName}</strong>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Right: Live Sidebar Preview */}
        <div className="lg:col-span-4 lg:sticky lg:top-6 space-y-3">
          <div className="rounded-2xl bg-[#0033A2] text-white shadow-xl overflow-hidden border border-[#2B375F]">
            <div className="px-4 py-3 border-b border-white/15 flex items-center justify-between bg-black/15">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Eye className="w-4 h-4 text-[#FCAF17]" />
                <span>ตัวอย่างเมนูด้านซ้าย (Live Preview)</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/15 text-white/90">
                {tree.length} หลัก
              </span>
            </div>

            <div className="py-3 flex flex-col gap-0.5 text-[13px]">
              {tree.map(menu => {
                const hasChildren = menu.children.length > 0;
                const pKey = String(menu.menuKey).toLowerCase();
                const isExp = !!previewExpanded[pKey];
                if (!hasChildren) {
                  return (
                    <div
                      key={menu.menuKey}
                      className="flex items-center gap-2.5 px-4 py-2 text-white/90 hover:bg-white/10 transition-colors"
                    >
                      <i className={`${menu.icon || 'fas fa-circle'} w-4 text-center text-xs shrink-0`}></i>
                      <span className="flex-1 truncate">{menu.menuName}</span>
                    </div>
                  );
                }
                return (
                  <div key={menu.menuKey} className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => setPreviewExpanded(prev => ({ ...prev, [pKey]: !prev[pKey] }))}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-left text-white font-semibold bg-white/10 hover:bg-white/15 transition-colors"
                    >
                      <i className={`${menu.icon || 'fas fa-circle'} w-4 text-center text-xs text-[#FCAF17] shrink-0`}></i>
                      <span className="flex-1 truncate">{menu.menuName}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/15">{menu.children.length}</span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExp ? 'rotate-0' : '-rotate-90'}`} />
                    </button>
                    {isExp && (
                      <div className="bg-black/20 py-1 border-l-2 border-[#FCAF17]/60 ml-4 pl-2 space-y-0.5">
                        {menu.children.map(child => (
                          <div
                            key={child.menuKey}
                            className="flex items-center gap-2 px-3 py-1.5 text-[12px] text-white/80 rounded hover:bg-white/10"
                          >
                            <i className={`${child.icon || 'fas fa-circle'} w-3.5 text-center text-[11px] shrink-0`}></i>
                            <span className="truncate">{child.menuName}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1.5 leading-relaxed">
            <div className="font-bold text-slate-800">คำแนะนำการใช้งาน:</div>
            <ul className="list-disc pl-4 space-y-1">
              <li>ลากกล่องเมนูหลักขึ้น/ลง เพื่อจัดเรียงลำดับ</li>
              <li>ลากเมนูที่ไม่มีเมนูย่อยไปวางในพื้นที่ <em>&quot;วางที่นี่เพื่อเพิ่มเป็นเมนูย่อย&quot;</em> หรือเลือกจากช่อง <em>&quot;↳ ย้ายเป็นเมนูย่อยของ...&quot;</em></li>
              <li>กด <strong>&quot;แยกเป็นเมนูหลัก&quot;</strong> เพื่อดึงเมนูย่อยกลับขึ้นมาระดับบนสุด</li>
              <li>ผู้ใช้แต่ละ Role จะเห็นเฉพาะเมนูหลัก/เมนูย่อยที่ได้รับสิทธิ์ view ในเมนู RBAC</li>
            </ul>
          </div>
        </div>
      </div>

      <SystemMenusModal
        isOpen={isMenuModalOpen}
        onClose={() => setIsMenuModalOpen(false)}
        onMenusChanged={(freshMenus) => {
          if (Array.isArray(freshMenus)) {
            applyServerMenus(freshMenus, true);
          } else {
            void fetchMenus();
          }
        }}
      />
    </div>
  );
}
