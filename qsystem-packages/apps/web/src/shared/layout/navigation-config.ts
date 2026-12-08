import {
  Award,
  Banknote,
  BarChart3,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarDays,
  Check,
  Clock,
  FileCheck2,
  FileText,
  Folder,
  GitBranch,
  HardDrive,
  Hash,
  Home,
  KeyRound,
  Landmark,
  LineChart,
  Link2,
  Megaphone,
  Newspaper,
  Package,
  Palette,
  Phone,
  Receipt,
  Search,
  Settings,
  ShoppingCart,
  SquareCheck,
  Target,
  Truck,
  User,
  UserRound,
  Calculator,
  type LucideIcon,
} from 'lucide-react';
import { APP_MODULES, type ModuleId } from '../../components/shell/AppLauncher';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** `pathname` or `pathname?muc` key that marks this entry as current. */
  match?: string;
  count?: number;
}

export interface ModuleDef {
  id: string;
  name: string;
  home: string;
  navLabel: string;
  nav: NavItem[];
}

export interface BusinessModuleDef extends ModuleDef {
  id: ModuleId;
}

export interface WorkspaceProfile {
  id: string;
  name: string;
  plan: string;
}

export const WORKSPACES: WorkspaceProfile[] = [
  { id: 'qts', name: 'QTS Workspace', plan: 'Gói doanh nghiệp' },
];

export const MODULE_NAV_BY_ID: Record<ModuleId, { navLabel: string; nav: NavItem[] }> = {
  qtask: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/?muc=tong-quan', icon: Home, match: '/?tong-quan' },
      { label: 'Tất cả công việc', href: '/', icon: SquareCheck, match: '/' },
      { label: 'Công việc của tôi', href: '/tasks', icon: Check, match: '/tasks' },
      { label: 'Luồng công việc', href: '/workflow', icon: GitBranch, match: '/workflow' },
      { label: 'Lịch biểu', href: '/calendar', icon: CalendarDays, match: '/calendar' },
      { label: 'Phân tích', href: '/analytics', icon: BarChart3, match: '/analytics' },
      { label: 'Dự án', href: '/projects', icon: Folder, match: '/projects' },
    ],
  },
  qhrm: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/org?muc=tong-quan', icon: Home, match: '/org?tong-quan' },
      { label: 'Hợp đồng & Quyết định', href: '/org?muc=ho-so', icon: FileText, match: '/org?ho-so' },
      { label: 'Danh bạ nhân sự', href: '/org', icon: UserRound, match: '/org' },
      { label: 'Phòng ban', href: '/org?muc=phong-ban', icon: Building2, match: '/org?phong-ban' },
      { label: 'Chấm công', href: '/org?muc=cham-cong', icon: Clock, match: '/org?cham-cong' },
      { label: 'Nghỉ phép', href: '/org?muc=nghi-phep', icon: CalendarCheck, match: '/org?nghi-phep' },
      { label: 'Bảng lương', href: '/org?muc=bang-luong', icon: Banknote, match: '/org?bang-luong' },
      { label: 'Tuyển dụng', href: '/org?muc=tuyen-dung', icon: Briefcase, match: '/org?tuyen-dung' },
      { label: 'Hiệu suất & Đào tạo', href: '/org?muc=hieu-suat', icon: Award, match: '/org?hieu-suat' },
      { label: 'Báo cáo HRM', href: '/org?muc=bao-cao', icon: BarChart3, match: '/org?bao-cao' },
    ],
  },
  qcrm: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/crm?muc=tong-quan', icon: Home, match: '/crm?tong-quan' },
      { label: 'Khách hàng', href: '/crm', icon: Building2, match: '/crm' },
      { label: 'Cơ hội bán hàng', href: '/crm?muc=co-hoi', icon: Target, match: '/crm?co-hoi' },
      { label: 'Bán hàng & Hóa đơn', href: '/crm?muc=ban-hang', icon: FileCheck2, match: '/crm?ban-hang' },
      { label: 'Chiến dịch Marketing', href: '/crm?muc=marketing', icon: Megaphone, match: '/crm?marketing' },
      { label: 'Liên hệ', href: '/crm?muc=lien-he', icon: Phone, match: '/crm?lien-he' },
      { label: 'Báo cáo', href: '/crm?muc=bao-cao', icon: LineChart, match: '/crm?bao-cao' },
    ],
  },
  qsocial: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Bảng tin', href: '/social', icon: Newspaper, match: '/social' },
      { label: 'Thông báo chung', href: '/social?muc=thong-bao', icon: Megaphone, match: '/social?thong-bao' },
      { label: 'Nhóm & chủ đề', href: '/social?muc=nhom', icon: Hash, match: '/social?nhom' },
      { label: 'Sự kiện', href: '/social?muc=su-kien', icon: CalendarDays, match: '/social?su-kien' },
      { label: 'Đã lưu', href: '/social?muc=da-luu', icon: Bookmark, match: '/social?da-luu' },
    ],
  },
  qflow: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/flow?muc=tong-quan', icon: Home, match: '/flow?tong-quan' },
      { label: 'Đơn của tôi', href: '/flow', icon: FileCheck2, match: '/flow' },
      { label: 'Chờ tôi duyệt', href: '/flow?muc=cho-duyet', icon: Check, match: '/flow?cho-duyet' },
      { label: 'Ủy quyền duyệt', href: '/flow?muc=uy-quyen', icon: UserRound, match: '/flow?uy-quyen' },
      { label: 'Cấu hình quy trình', href: '/flow?muc=quy-trinh', icon: GitBranch, match: '/flow?quy-trinh' },
    ],
  },
  qsupply: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/supply?muc=tong-quan', icon: Home, match: '/supply?tong-quan' },
      { label: 'Hàng hóa & Tồn kho', href: '/supply', icon: Package, match: '/supply' },
      { label: 'Xuất – Nhập – Tồn', href: '/supply?muc=xuat-nhap-ton', icon: Truck, match: '/supply?xuat-nhap-ton' },
      { label: 'Nhà cung cấp', href: '/supply?muc=nha-cung-cap', icon: Building2, match: '/supply?nha-cung-cap' },
      { label: 'Mua hàng (PO)', href: '/supply?muc=mua-hang', icon: ShoppingCart, match: '/supply?mua-hang' },
    ],
  },
  qasset: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/assets?muc=tong-quan', icon: Home, match: '/assets?tong-quan' },
      { label: 'Danh sách tài sản', href: '/assets', icon: HardDrive, match: '/assets' },
      { label: 'Khấu hao đường thẳng', href: '/assets?muc=khau-hao', icon: Calculator, match: '/assets?khau-hao' },
      { label: 'Đề xuất từ QFlow', href: '/assets?muc=lien-thong', icon: GitBranch, match: '/assets?lien-thong' },
    ],
  },
  qfinance: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/finance?muc=tong-quan', icon: Home, match: '/finance?tong-quan' },
      { label: 'Phiếu Thu / Chi', href: '/finance', icon: Receipt, match: '/finance' },
      { label: 'Sổ quỹ & Tài khoản', href: '/finance?muc=tai-khoan', icon: Landmark, match: '/finance?tai-khoan' },
      { label: 'Liên thông chứng từ', href: '/finance?muc=lien-thong', icon: Link2, match: '/finance?lien-thong' },
    ],
  },
};

export const MODULES: BusinessModuleDef[] = APP_MODULES.map((entry) => ({
  id: entry.id,
  name: entry.name,
  home: entry.home,
  ...MODULE_NAV_BY_ID[entry.id],
}));

export const SYSTEM_NAV: ModuleDef = {
  id: 'system',
  name: 'QSystem',
  home: '/files',
  navLabel: 'Điều hướng',
  nav: [
    { label: 'Tài liệu', href: '/files', icon: FileText, match: '/files' },
    { label: 'Thông báo', href: '/notifications', icon: Bell, match: '/notifications' },
  ],
};

export const ACCOUNT_NAV: ModuleDef = {
  id: 'account',
  name: 'Tài khoản',
  home: '/account',
  navLabel: 'Điều hướng',
  nav: [
    { label: 'Thông tin cá nhân', href: '/account', icon: User, match: '/account' },
  ],
};

export const SETTING_NAV: ModuleDef = {
  id: 'setting',
  name: 'Cài đặt',
  home: '/setting',
  navLabel: 'Điều hướng',
  nav: [
    { label: 'Giao diện hiển thị', href: '/setting', icon: Palette, match: '/setting' },
    { label: 'Bảo mật & đăng nhập', href: '/setting?muc=bao-mat', icon: KeyRound, match: '/setting?bao-mat' },
    { label: 'Thông báo', href: '/setting?muc=thong-bao', icon: Bell, match: '/setting?thong-bao' },
  ],
};

export const SHORTCUTS: NavItem[] = [
  { label: 'Tài liệu', href: '/files', icon: FileText, match: '/files' },
  { label: 'Thông báo', href: '/notifications', icon: Bell, match: '/notifications' },
];

export const PAGE_TITLES: Record<string, [string, string]> = {
  '/files': ['QSystem', 'Tài liệu'],
  '/notifications': ['QSystem', 'Thông báo'],
  '/account': ['QSystem', 'Thông tin cá nhân'],
};

export function normalizePathname(pathname: string): string {
  if (!pathname) return '/';
  if (pathname !== '/' && pathname.endsWith('/')) return pathname.slice(0, -1);
  return pathname;
}

export function matchesRoute(pathname: string, base: string): boolean {
  const cleanBase = normalizePathname(base.split('?')[0] ?? '/');
  if (cleanBase === '/') return pathname === '/';
  return pathname === cleanBase || pathname.startsWith(`${cleanBase}/`);
}

export function activeModule(pathname: string): BusinessModuleDef | null {
  const clean = normalizePathname(pathname);
  if (
    matchesRoute(clean, '/') ||
    matchesRoute(clean, '/tasks') ||
    matchesRoute(clean, '/workflow') ||
    matchesRoute(clean, '/calendar') ||
    matchesRoute(clean, '/analytics') ||
    matchesRoute(clean, '/projects')
  ) {
    return MODULES[0];
  }
  return MODULES.find((entry) => entry.id !== 'qtask' && matchesRoute(clean, entry.home)) ?? null;
}

export function resolvePageTitle(pathname: string): [string, string] | undefined {
  for (const [route, title] of Object.entries(PAGE_TITLES)) {
    if (matchesRoute(pathname, route)) return title;
  }
  return undefined;
}

