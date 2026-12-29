export interface NavRouteItem {
  key: string;
  href: string;
  label: string;
  badgeCount?: number;
}

export interface MobileTabSlots {
  primary: NavRouteItem[];
  overflow: NavRouteItem[];
  hasOverflow: boolean;
}

/**
 * Splits navigation items into Apple HIG thumb-zone slots (max 5 total).
 * When total routes exceed maxSlots, reserves the 5th slot for "More".
 */
export function buildMobileTabSlots(
  routes: readonly NavRouteItem[],
  maxSlots = 5,
): MobileTabSlots {
  const safeMax = Math.max(2, maxSlots);
  if (routes.length <= safeMax) {
    return {
      primary: [...routes],
      overflow: [],
      hasOverflow: false,
    };
  }
  const primaryCount = safeMax - 1;
  return {
    primary: routes.slice(0, primaryCount),
    overflow: routes.slice(primaryCount),
    hasOverflow: true,
  };
}

/**
 * Checks whether a pathname matches a navigation route accurately without
 * false positives on sibling prefixes (e.g. `/organization` vs `/org`).
 */
export function isRouteActive(pathname: string, href: string): boolean {
  const cleanPath = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  const cleanHref = href.split('?')[0].replace(/\/+$/, '') || '/';
  if (cleanHref === '/') {
    return cleanPath === '/';
  }
  return cleanPath === cleanHref || cleanPath.startsWith(`${cleanHref}/`);
}
