export const DASHBOARD_SUBBOARD_ORDER = [
  'dashboard_branch_banner',
  'dashboard_shortcuts',
  'dashboard_license_expiry',
  'dashboard_trainee_inspector',
  'dashboard_kpi_cards',
  'dashboard_trend_chart',
  'dashboard_course_distribution',
  'dashboard_course_analytics',
  'dashboard_recent_registrations',
];

export const CORE_MENU_KEYS = [
  'dashboard', 'profile', 'trainees', 'training_import', 'attendance', 'document_queue',
  'branch_radar', 'data_tools', 'oic_batch', 'reports', 'users', 'config', 'master_data',
  'audit_logs', 'system_logs', 'registration_form', 'my_registrations',
  ...DASHBOARD_SUBBOARD_ORDER,
];

export function isDashboardSubBoard(item) {
  return item?.category === 'DashboardBoard' || String(item?.menuKey || '').startsWith('dashboard_');
}

/**
 * Builds a 2-level menu hierarchy matching the Left Sidebar ordering and indentation,
 * plus an ordered flat row list for tables (System Menus Management & Permissions Matrix).
 */
export function buildHierarchicalMenuRows(rawMenus, options = {}) {
  const { includeDashboardBoards = true } = options;
  const list = Array.isArray(rawMenus) ? rawMenus : [];

  const subBoards = list
    .filter(isDashboardSubBoard)
    .sort((a, b) => {
      const ia = DASHBOARD_SUBBOARD_ORDER.indexOf(a.menuKey);
      const ib = DASHBOARD_SUBBOARD_ORDER.indexOf(b.menuKey);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.id ?? 0) - (b.id ?? 0);
    });

  const sidebarMenus = list
    .filter(m => !isDashboardSubBoard(m))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.id ?? 0) - (b.id ?? 0));

  const rootKeySet = new Set(
    sidebarMenus
      .filter(m => !String(m.parentMenuKey || '').trim())
      .map(m => String(m.menuKey || '').toLowerCase())
  );

  const childrenMap = new Map();
  const roots = [];

  for (const m of sidebarMenus) {
    const pKey = String(m.parentMenuKey || '').trim().toLowerCase();
    if (pKey && rootKeySet.has(pKey)) {
      if (!childrenMap.has(pKey)) childrenMap.set(pKey, []);
      childrenMap.get(pKey).push({ ...m, parentMenuKey: pKey });
    } else {
      roots.push({ ...m, parentMenuKey: null, children: [] });
    }
  }

  const tree = roots.map(r => ({
    ...r,
    children: childrenMap.get(String(r.menuKey || '').toLowerCase()) || [],
  }));

  const rows = [];
  tree.forEach((root, rIdx) => {
    const rootNumber = rIdx + 1;
    rows.push({
      item: root,
      level: 0,
      isDashboardBoard: false,
      displayIndex: String(rootNumber),
      childCount: root.children.length,
      parentMenu: null,
      isLastChild: false,
    });

    root.children.forEach((child, cIdx) => {
      rows.push({
        item: child,
        level: 1,
        isDashboardBoard: false,
        displayIndex: `${rootNumber}.${cIdx + 1}`,
        childCount: 0,
        parentMenu: root,
        isLastChild: cIdx === root.children.length - 1,
      });
    });

    if (String(root.menuKey || '').toLowerCase() === 'dashboard' && includeDashboardBoards && subBoards.length > 0) {
      subBoards.forEach((board, bIdx) => {
        rows.push({
          item: board,
          level: 1,
          isDashboardBoard: true,
          displayIndex: `D.${bIdx + 1}`,
          childCount: 0,
          parentMenu: root,
          isLastChild: bIdx === subBoards.length - 1,
        });
      });
    }
  });

  return { tree, subBoards, rows };
}
