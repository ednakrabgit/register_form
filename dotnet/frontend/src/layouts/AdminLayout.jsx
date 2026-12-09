import { useState, useEffect, useMemo } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ErrorBoundary from '../components/ErrorBoundary';
import BroadcastBanner from '../components/BroadcastBanner';
import { API_BASE_URL } from '../config/api';
import { ViriyahHotlineBadge, ViriyahSlogan } from '../components/ViriyahBrandElements';

const DEFAULT_ADMIN_MENUS = [
  { menuKey: 'dashboard', menuName: 'หน้าแรก (Dashboard)', path: '/admin', icon: 'fas fa-home', sortOrder: 1, category: 'Admin', parentMenuKey: null },
  { menuKey: 'profile', menuName: 'ข้อมูลส่วนตัว (My Profile)', path: '/admin/profile', icon: 'fas fa-id-card', sortOrder: 11, category: 'Admin', parentMenuKey: null },
  { menuKey: 'trainees', menuName: 'ข้อมูลผู้สมัคร/ผู้อบรม', path: '/admin/trainees', icon: 'fas fa-users', sortOrder: 12, category: 'Admin', parentMenuKey: null },
  { menuKey: 'training_import', menuName: 'นำเข้าผลการอบรม (Stamp ผล)', path: '/admin/training-import', icon: 'fas fa-file-import', sortOrder: 13, category: 'Admin', parentMenuKey: null },
  { menuKey: 'attendance', menuName: 'ใบลงชื่อ & QR Check-in', path: '/admin/attendance', icon: 'fas fa-qrcode', sortOrder: 14, category: 'Admin', parentMenuKey: null },
  { menuKey: 'document_queue', menuName: 'คิวตรวจเอกสารแนบ', path: '/admin/documents', icon: 'fas fa-file-signature', sortOrder: 15, category: 'Admin', parentMenuKey: null },
  { menuKey: 'branch_radar', menuName: 'ตรวจสอบใบอนุญาต & ปฏิทินอบรม', path: '/admin/branch-radar', icon: 'fas fa-calendar-check', sortOrder: 16, category: 'Admin', parentMenuKey: null },
  { menuKey: 'data_tools', menuName: 'เคลียร์ผล 1/2 & ข้อมูลซ้ำ', path: '/admin/data-tools', icon: 'fas fa-tools', sortOrder: 17, category: 'Admin', parentMenuKey: null },
  { menuKey: 'oic_batch', menuName: 'ส่งออก & เทียบผล คปภ. (OIC)', path: '/admin/reports/oic-batch', icon: 'fas fa-file-export', sortOrder: 18, category: 'Admin', parentMenuKey: null },
  { menuKey: 'reports', menuName: 'รายงาน (Reports)', path: '/admin/reports', icon: 'fas fa-file-excel', sortOrder: 19, category: 'Admin', parentMenuKey: null },
  { menuKey: 'config', menuName: 'ตั้งค่าระบบ (System Config)', path: '/admin/config', icon: 'fas fa-cogs', sortOrder: 20, category: 'Admin', parentMenuKey: null },
  { menuKey: 'users', menuName: 'จัดการผู้ใช้งาน & กำหนดสิทธิ์', path: '/admin/users', icon: 'fas fa-user-cog', sortOrder: 21, category: 'Admin', parentMenuKey: 'config' },
  { menuKey: 'master_data', menuName: 'จัดการข้อมูล (Master Data)', path: '/admin/master-data', icon: 'fas fa-database', sortOrder: 22, category: 'Admin', parentMenuKey: 'config' },
  { menuKey: 'audit_logs', menuName: 'ประวัติการแก้ไข (Audit Logs)', path: '/admin/audit-logs', icon: 'fas fa-history', sortOrder: 23, category: 'Admin', parentMenuKey: 'config' },
  { menuKey: 'system_logs', menuName: 'บันทึกระบบ (System Logs)', path: '/admin/system-logs', icon: 'fas fa-terminal', sortOrder: 24, category: 'Admin', parentMenuKey: 'config' },
  { menuKey: 'registration_form', menuName: 'แบบฟอร์มลงทะเบียน', path: '/', icon: 'fas fa-edit', sortOrder: 25, category: 'Applicant', parentMenuKey: null },
  { menuKey: 'my_registrations', menuName: 'ประวัติการสมัครของผู้เข้าอบรม', path: '/my-registrations', icon: 'fas fa-id-card', sortOrder: 26, category: 'Applicant', parentMenuKey: null }
];

const EXPANDED_STORAGE_KEY = 'admin_sidebar_expanded_menus';

function isExternalUrl(path) {
  return Boolean(path && (path.startsWith('http://') || path.startsWith('https://')));
}

function isPathMatching(pathname, menuPath) {
  if (!menuPath || isExternalUrl(menuPath)) return false;
  if (menuPath === '/admin' || menuPath === '/') return pathname === menuPath;
  return pathname === menuPath || pathname.startsWith(`${menuPath}/`);
}

export default function AdminLayout() {
  const { user, canViewMenu, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menus, setMenus] = useState(DEFAULT_ADMIN_MENUS);

  const [expandedKeys, setExpandedKeys] = useState(() => {
    try {
      const saved = localStorage.getItem(EXPANDED_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return { config: true };
  });

  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify(expandedKeys));
    } catch {
      // ignore storage errors
    }
  }, [expandedKeys]);

  const fetchMenus = () => {
    fetch(`${API_BASE_URL}/roles/menus`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (Array.isArray(data) && data.length > 0) {
          setMenus(data);
        }
      })
      .catch(() => {
        // Fallback gracefully to DEFAULT_ADMIN_MENUS
      });
  };

  useEffect(() => {
    fetchMenus();
    const handleMenusUpdated = (ev) => {
      if (Array.isArray(ev?.detail) && ev.detail.length > 0) {
        setMenus(ev.detail);
      } else {
        fetchMenus();
      }
    };
    window.addEventListener('admin-menus-updated', handleMenusUpdated);
    return () => window.removeEventListener('admin-menus-updated', handleMenusUpdated);
  }, []);

  // Build 2-level hierarchy filtered by RBAC permissions
  const menuTree = useMemo(() => {
    const isSuperAdmin = String(user?.role || '').toLowerCase() === 'superadmin';
    const eligible = menus
      .filter(m => m.category !== 'DashboardBoard' && (isSuperAdmin || m.category === 'Admin'))
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.id ?? 0) - (b.id ?? 0));

    const parentKeySet = new Set(
      eligible
        .filter(m => !String(m.parentMenuKey || '').trim())
        .map(m => String(m.menuKey || '').toLowerCase())
    );

    const childrenByParent = new Map();
    const topLevelCandidates = [];

    for (const m of eligible) {
      const pKey = String(m.parentMenuKey || '').trim().toLowerCase();
      if (pKey && parentKeySet.has(pKey)) {
        if (canViewMenu(m.menuKey)) {
          if (!childrenByParent.has(pKey)) childrenByParent.set(pKey, []);
          childrenByParent.get(pKey).push(m);
        }
      } else {
        topLevelCandidates.push(m);
      }
    }

    const result = [];
    for (const parent of topLevelCandidates) {
      const pKey = String(parent.menuKey || '').toLowerCase();
      const visibleChildren = childrenByParent.get(pKey) || [];
      const selfVisible = canViewMenu(parent.menuKey);
      if (selfVisible || visibleChildren.length > 0) {
        result.push({
          ...parent,
          selfVisible,
          children: visibleChildren
        });
      }
    }
    return result;
  }, [menus, user, canViewMenu]);

  // Auto-expand any parent group whose child (or itself with children) matches the active URL
  useEffect(() => {
    const keysToExpand = [];
    for (const item of menuTree) {
      if (!item.children || item.children.length === 0) continue;
      const childActive = item.children.some(c => isPathMatching(location.pathname, c.path));
      const parentActive = isPathMatching(location.pathname, item.path);
      if (childActive || parentActive) {
        keysToExpand.push(String(item.menuKey || '').toLowerCase());
      }
    }
    if (keysToExpand.length > 0) {
      setExpandedKeys(prev => {
        let changed = false;
        const next = { ...prev };
        for (const k of keysToExpand) {
          if (!next[k]) {
            next[k] = true;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  }, [location.pathname, menuTree]);

  const toggleGroup = (menuKey) => {
    const k = String(menuKey || '').toLowerCase();
    setExpandedKeys(prev => ({ ...prev, [k]: !prev[k] }));
  };

  const navLinkClass = ({ isActive }) =>
    `flex items-center gap-3 px-4 py-3 border-l-4 transition-colors ${
      isActive
        ? 'bg-[#FCAF17] text-[#0033A2] border-[#2B375F] font-semibold'
        : 'text-white border-transparent hover:bg-white/10 hover:border-white/50'
    }`;

  const childNavLinkClass = ({ isActive }) =>
    `flex items-center gap-2.5 px-3 py-2 rounded-md text-[13.5px] transition-colors ${
      isActive
        ? 'bg-[#FCAF17] text-[#0033A2] font-semibold shadow-sm'
        : 'text-white/85 hover:text-white hover:bg-white/10'
    }`;

  const handleLogout = () => {
    logout();
    void navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-[#F6F7FA] font-sarabun">
      {/* Sidebar: Viriyah Blue (#0033A2) with Subtle Master Lotus Pattern (#005DB4) */}
      <aside className="w-[260px] viriyah-pattern-blue text-white flex flex-col shrink-0 shadow-xl z-20 min-h-screen relative border-r-2 border-[#2B375F]/20">
        <div className="p-4 border-b border-white/15 text-center flex flex-col items-center">
          {/* CI p.4: Solid white clearspace box around logo on Viriyah Blue */}
          <div className="bg-white rounded-[8px] px-3 py-2.5 mb-4 w-[86%] mx-auto flex items-center justify-center">
            <img src="/logo.jpg" alt="วิริยะประกันภัย" className="max-h-[42px] w-auto object-contain" />
          </div>
          <div className="flex flex-col items-center">
            <i className="fas fa-user-shield text-3xl text-[#FCAF17] mb-2"></i>
            <span className="font-heading font-bold text-lg">{user?.fullName || user?.username || 'ผู้ดูแลระบบ'}</span>
            <span className="text-xs bg-[#FCAF17] text-[#0033A2] font-bold px-2.5 py-0.5 rounded-full mt-1">
              {user?.role || 'Admin'}
            </span>
            {String(user?.role || '').toLowerCase() === 'branch.manager' && (
              <div className="mt-2 w-full bg-white/10 rounded-lg px-2 py-1.5 text-[11px] text-white/95 border border-white/20">
                <div className="text-[10px] text-[#FCAF17] font-semibold mb-0.5">
                  <i className="fas fa-building mr-1"></i>สาขาที่ได้รับสิทธิ์:
                </div>
                <div className="leading-snug break-words">
                  {Array.isArray(user?.allowedBranches) && user.allowedBranches.length > 0
                    ? user.allowedBranches.map(b => b.branchName).join(', ')
                    : 'ยังไม่ได้กำหนดสาขา'}
                </div>
              </div>
            )}
          </div>
        </div>

        <nav className="flex-1 py-4 flex flex-col gap-0.5 text-[15px]">
          {user?.role === 'Applicant' ? (
            <>
              <NavLink to="/admin/trainees" className={navLinkClass}>
                <i className="fas fa-history w-5 text-center"></i> ข้อมูลผู้สมัครของฉัน
              </NavLink>
              <NavLink to="/admin/profile" className={navLinkClass}>
                <i className="fas fa-id-card w-5 text-center"></i> ข้อมูลส่วนตัว
              </NavLink>
            </>
          ) : (
            menuTree.map(menu => {
              const hasChildren = menu.children && menu.children.length > 0;
              const pKey = String(menu.menuKey || '').toLowerCase();
              const isExpanded = !!expandedKeys[pKey];
              const isExternal = isExternalUrl(menu.path);

              if (!hasChildren) {
                if (isExternal) {
                  return (
                    <a
                      key={menu.menuKey}
                      href={menu.path}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 px-4 py-3 border-l-4 transition-colors text-white border-transparent hover:bg-white/10 hover:border-white/50"
                    >
                      <i className={`${menu.icon || 'fas fa-circle'} w-5 text-center`}></i>
                      <span className="flex-1">{menu.menuName}</span>
                      <i className="fas fa-arrow-up-right-from-square text-xs text-white/50"></i>
                    </a>
                  );
                }
                return (
                  <NavLink
                    key={menu.menuKey}
                    to={menu.path}
                    end={menu.path === '/admin' || menu.path === '/'}
                    className={navLinkClass}
                  >
                    <i className={`${menu.icon || 'fas fa-circle'} w-5 text-center ${menu.menuKey === 'training_import' ? 'text-[#FCAF17]' : ''}`}></i>
                    <span className="flex-1">{menu.menuName}</span>
                  </NavLink>
                );
              }

              const hasActiveChild = menu.children.some(c => isPathMatching(location.pathname, c.path));
              const isParentDirectActive = isPathMatching(location.pathname, menu.path);

              return (
                <div key={menu.menuKey} className="flex flex-col">
                  <div
                    className={`flex items-stretch border-l-4 transition-colors ${
                      isParentDirectActive
                        ? 'bg-[#FCAF17] text-[#0033A2] border-[#2B375F] font-semibold'
                        : hasActiveChild
                          ? 'bg-white/10 text-white border-[#FCAF17] font-semibold'
                          : 'text-white border-transparent hover:bg-white/10 hover:border-white/50'
                    }`}
                  >
                    {menu.selfVisible && menu.path ? (
                      isExternal ? (
                        <a
                          href={menu.path}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-w-0 flex items-center gap-3 pl-4 pr-2 py-3"
                        >
                          <i className={`${menu.icon || 'fas fa-circle'} w-5 text-center shrink-0`}></i>
                          <span className="flex-1 leading-snug">{menu.menuName}</span>
                        </a>
                      ) : (
                        <NavLink
                          to={menu.path}
                          end={menu.path === '/admin' || menu.path === '/'}
                          className="flex-1 min-w-0 flex items-center gap-3 pl-4 pr-2 py-3"
                        >
                          <i className={`${menu.icon || 'fas fa-circle'} w-5 text-center shrink-0`}></i>
                          <span className="flex-1 leading-snug">{menu.menuName}</span>
                        </NavLink>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleGroup(menu.menuKey)}
                        className="flex-1 min-w-0 flex items-center gap-3 pl-4 pr-2 py-3 text-left"
                      >
                        <i className={`${menu.icon || 'fas fa-circle'} w-5 text-center shrink-0`}></i>
                        <span className="flex-1 leading-snug">{menu.menuName}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleGroup(menu.menuKey)}
                      aria-expanded={isExpanded}
                      title={isExpanded ? 'ย่อเมนูย่อย' : 'ขยายเมนูย่อย'}
                      className={`px-3 flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isParentDirectActive
                          ? 'text-[#0033A2]/80 hover:text-[#0033A2] hover:bg-black/5'
                          : 'text-white/75 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        isParentDirectActive ? 'bg-[#0033A2]/15 text-[#0033A2]' : 'bg-white/15 text-white/90'
                      }`}>
                        {menu.children.length}
                      </span>
                      <i className={`fas fa-chevron-down text-[11px] transition-transform duration-200 ${isExpanded ? 'rotate-0' : '-rotate-90'}`}></i>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="bg-black/15 py-1.5 border-l-4 border-[#FCAF17]/60">
                      <div className="ml-4 mr-2 pl-2.5 border-l border-white/25 flex flex-col gap-0.5">
                        {menu.children.map(child => {
                          const childExternal = isExternalUrl(child.path);
                          if (childExternal) {
                            return (
                              <a
                                key={child.menuKey}
                                href={child.path}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-2.5 px-3 py-2 rounded-md text-[13.5px] text-white/85 hover:text-white hover:bg-white/10 transition-colors"
                              >
                                <i className={`${child.icon || 'fas fa-circle'} w-4 text-center text-xs shrink-0`}></i>
                                <span className="flex-1 leading-snug">{child.menuName}</span>
                                <i className="fas fa-arrow-up-right-from-square text-[10px] text-white/50"></i>
                              </a>
                            );
                          }
                          return (
                            <NavLink
                              key={child.menuKey}
                              to={child.path}
                              end={child.path === '/admin' || child.path === '/'}
                              className={childNavLinkClass}
                            >
                              <i className={`${child.icon || 'fas fa-circle'} w-4 text-center text-xs shrink-0 ${child.menuKey === 'training_import' ? 'text-[#FCAF17]' : ''}`}></i>
                              <span className="flex-1 leading-snug">{child.menuName}</span>
                            </NavLink>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </nav>

        <div className="p-4 border-t border-white/20 mt-auto">
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 border border-white/50 rounded hover:bg-white/10 hover:border-white transition text-white"
          >
            <i className="fas fa-sign-out-alt"></i> ออกจากระบบ
          </button>
        </div>
      </aside>

      {/* Main Content Area with Editorial White Corporate Top Bar */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-10 bg-white border-b border-[#EAEDF2] px-6 md:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-1.5 h-5 rounded-full bg-[#0033A2] shrink-0"></span>
            <span className="font-heading font-semibold text-[#0033A2] text-sm sm:text-base truncate">
              ระบบบริหารจัดการการอบรมตัวแทนและนายหน้า — บมจ. วิริยะประกันภัย
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <ViriyahSlogan variant="blue" className="hidden md:inline-block text-xs" />
            <div className="hidden sm:block">
              <ViriyahHotlineBadge size="sm" />
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-6 md:p-8 w-full">
          {String(user?.role || '').toLowerCase() === 'branch.manager' && (
            <BroadcastBanner audience="branch_manager" className="mb-5" />
          )}
          <ErrorBoundary name="Admin Main Page">
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
