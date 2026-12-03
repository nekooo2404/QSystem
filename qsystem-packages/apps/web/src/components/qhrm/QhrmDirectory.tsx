'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Building2,
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { apiFetch, cachedApiFetch, invalidateApiCache } from '../../lib/api/client';
import { getCachedEntry } from '../../lib/api/cache';
import { formatRole } from '../../lib/adapters/notifications.adapter';
import { getLocalDateIso } from '../../lib/date';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, toast } from '../ui';
import { CreateUserModal } from './CreateUserModal';
import { RecordsPanel } from '../../features/hrm';
import { HrmEmployeeProfileDrawer } from './HrmEmployeeProfileDrawer';
import { HrmOrgChart } from './HrmOrgChart';

const QhrmAttendance = dynamic(
  () => import('./QhrmAttendance').then((mod) => mod.QhrmAttendance),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải bảng chấm công" /> },
);

const QhrmLeave = dynamic(
  () => import('./QhrmLeave').then((mod) => mod.QhrmLeave),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải đơn nghỉ phép" /> },
);

const QhrmOverview = dynamic(
  () => import('./QhrmOverview').then((mod) => mod.QhrmOverview),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải tổng quan nhân sự" /> },
);

const QhrmPayroll = dynamic(
  () => import('./QhrmPayroll').then((mod) => mod.QhrmPayroll),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải bảng lương" /> },
);

const QhrmRecruitment = dynamic(
  () => import('./QhrmRecruitment').then((mod) => mod.QhrmRecruitment),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải tuyển dụng & onboarding" /> },
);

const QhrmPerformance = dynamic(
  () => import('./QhrmPerformance').then((mod) => mod.QhrmPerformance),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải đánh giá hiệu suất & đào tạo" /> },
);

const QhrmAnalytics = dynamic(
  () => import('./QhrmAnalytics').then((mod) => mod.QhrmAnalytics),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải báo cáo nhân sự" /> },
);
import {
  ATTENDANCE_STORAGE_KEY,
  buildSeedAttendance,
  buildSeedLeaves,
  computeLeaveBalances,
  computeWorkedHours,
  createLeaveRequestEntry,
  ensureAttendanceSyncedWithUsers,
  enumerateIsoDates,
  formatDateTimeLabel,
  formatWorkedHours,
  LEAVES_STORAGE_KEY,
  loadStoredAttendance,
  loadStoredLeaves,
  recordCheckIn,
  recordCheckOut,
  resolveEmployeeCode,
  saveStoredAttendance,
  saveStoredLeaves,
  syncApprovedLeavesToAttendance,
} from './qhrm.storage';

const IS_TEST_ENV = typeof process !== 'undefined' && process.env.NODE_ENV === 'test';
import { qhrmStyles } from './qhrm.styles';
import type {
  AttendanceRecord,
  AttendanceStatus,
  AvatarTone,
  Department,
  DirectoryRow,
  EmploymentStatus,
  LeaveRequest,
  LeaveType,
  OrgUser,
} from './qhrm.types';

const PAGE_SIZE = 6;
const SAMPLE_TOTAL_USERS = 128;
const SAMPLE_ACTIVE_USERS = 121;
const SAMPLE_LEAVE_USERS = 7;

const ORG_USERS_KEY = 'qsystem:org:users:v1';
const ORG_DEPTS_KEY = 'qsystem:org:depts:v1';
const ORG_META_KEY = 'qsystem:org:meta:v1';

interface OrgMetaCache {
  extraCreatedCount: number;
  sampleActiveDelta: number;
  sampleLeaveDelta: number;
  extraDeptCounts: Record<string, number>;
}

const DEFAULT_META_CACHE: OrgMetaCache = {
  extraCreatedCount: 0,
  sampleActiveDelta: 0,
  sampleLeaveDelta: 0,
  extraDeptCounts: {},
};

function canUseOrgLocalFallback(): boolean {
  return false;
}

function readJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function persistOrgLocalState(
  departments: Department[] | null,
  users: OrgUser[] | null,
  meta: OrgMetaCache,
) {
  if (!canUseOrgLocalFallback() || typeof window === 'undefined') return;
  try {
    if (departments) window.localStorage.setItem(ORG_DEPTS_KEY, JSON.stringify(departments));
    if (users) window.localStorage.setItem(ORG_USERS_KEY, JSON.stringify(users));
    window.localStorage.setItem(ORG_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function useSafeRouter() {
  try {
    return useRouter();
  } catch {
    return null;
  }
}

function useSafePathname(): string | null {
  try {
    return usePathname();
  } catch {
    return null;
  }
}

function useSafeSearchParams() {
  try {
    return useSearchParams();
  } catch {
    return null;
  }
}

const SAMPLE_DEPARTMENTS: Department[] = [
  { id: 'd-bgd', name: 'Ban Giám đốc', sampleCount: 5 },
  { id: 'd-hr', name: 'Nhân sự', sampleCount: 16 },
  { id: 'd-sales', name: 'Kinh doanh', sampleCount: 32 },
  { id: 'd-tech', name: 'Công nghệ', sampleCount: 28 },
  { id: 'd-fin', name: 'Tài chính', sampleCount: 19 },
  { id: 'd-ops', name: 'Vận hành', sampleCount: 15 },
  { id: 'd-mkt', name: 'Marketing', sampleCount: 13 },
];

const SAMPLE_USERS: OrgUser[] = [
  {
    id: 'u-1',
    name: 'Minh Khôi',
    email: 'minh.khoi@qsystem.vn',
    role: 'DIRECTOR',
    jobTitle: 'Giám đốc điều hành',
    departmentId: 'd-bgd',
    reportsToId: null,
    statusLabel: 'Đang làm',
    avatarTone: 'plum',
  },
  {
    id: 'u-2',
    name: 'Lan Anh',
    email: 'lan.anh@qsystem.vn',
    role: 'MANAGER',
    jobTitle: 'Trưởng phòng nhân sự',
    departmentId: 'd-hr',
    reportsToId: 'u-1',
    statusLabel: 'Đang làm',
    avatarTone: 'indigo',
  },
  {
    id: 'u-3',
    name: 'Đức Anh',
    email: 'duc.anh@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Chuyên viên nhân sự',
    departmentId: 'd-hr',
    reportsToId: 'u-2',
    statusLabel: 'Đang làm',
    avatarTone: 'plum',
  },
  {
    id: 'u-4',
    name: 'Hà My',
    email: 'ha.my@qsystem.vn',
    role: 'MANAGER',
    jobTitle: 'Trưởng phòng kinh doanh',
    departmentId: 'd-sales',
    reportsToId: 'u-1',
    statusLabel: 'Đang làm',
    avatarTone: 'slate',
  },
  {
    id: 'u-5',
    name: 'Bảo Trâm',
    email: 'bao.tram@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Chuyên viên kinh doanh',
    departmentId: 'd-sales',
    reportsToId: 'u-4',
    statusLabel: 'Đang làm',
    avatarTone: 'teal',
  },
  {
    id: 'u-6',
    name: 'Quốc Huy',
    email: 'quoc.huy@qsystem.vn',
    role: 'MANAGER',
    jobTitle: 'Trưởng nhóm công nghệ',
    departmentId: 'd-tech',
    reportsToId: 'u-1',
    statusLabel: 'Đang làm',
    avatarTone: 'cyan',
  },
  {
    id: 'u-7',
    name: 'Thu Thảo',
    email: 'thu.thao@qsystem.vn',
    role: 'MANAGER',
    jobTitle: 'Trưởng phòng tài chính',
    departmentId: 'd-fin',
    reportsToId: 'u-1',
    statusLabel: 'Đang làm',
    avatarTone: 'indigo',
  },
  {
    id: 'u-8',
    name: 'Hoàng Nam',
    email: 'hoang.nam@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Kế toán tổng hợp',
    departmentId: 'd-fin',
    reportsToId: 'u-7',
    statusLabel: 'Đang làm',
    avatarTone: 'slate',
  },
  {
    id: 'u-9',
    name: 'Gia Bảo',
    email: 'gia.bao@qsystem.vn',
    role: 'MANAGER',
    jobTitle: 'Trưởng phòng vận hành',
    departmentId: 'd-ops',
    reportsToId: 'u-1',
    statusLabel: 'Đang làm',
    avatarTone: 'teal',
  },
  {
    id: 'u-10',
    name: 'Ngọc Diệp',
    email: 'ngoc.diep@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Điều phối vận hành',
    departmentId: 'd-ops',
    reportsToId: 'u-9',
    statusLabel: 'Nghỉ phép',
    avatarTone: 'plum',
  },
  {
    id: 'u-11',
    name: 'Thanh Tùng',
    email: 'thanh.tung@qsystem.vn',
    role: 'MANAGER',
    jobTitle: 'Trưởng phòng Marketing',
    departmentId: 'd-mkt',
    reportsToId: 'u-1',
    statusLabel: 'Đang làm',
    avatarTone: 'cyan',
  },
  {
    id: 'u-12',
    name: 'Phương Linh',
    email: 'phuong.linh@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Chuyên viên nội dung',
    departmentId: 'd-mkt',
    reportsToId: 'u-11',
    statusLabel: 'Đang làm',
    avatarTone: 'indigo',
  },
  {
    id: 'u-13',
    name: 'Tuấn Kiệt',
    email: 'tuan.kiet@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Kỹ sư hệ thống',
    departmentId: 'd-tech',
    reportsToId: 'u-6',
    statusLabel: 'Đang làm',
    avatarTone: 'teal',
  },
  {
    id: 'u-14',
    name: 'Khánh Vy',
    email: 'khanh.vy@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Kỹ sư giao diện',
    departmentId: 'd-tech',
    reportsToId: 'u-6',
    statusLabel: 'Đang làm',
    avatarTone: 'plum',
  },
  {
    id: 'u-15',
    name: 'Hải Đăng',
    email: 'hai.dang@qsystem.vn',
    role: 'DIRECTOR',
    jobTitle: 'Phó giám đốc vận hành',
    departmentId: 'd-bgd',
    reportsToId: 'u-1',
    statusLabel: 'Đang làm',
    avatarTone: 'slate',
  },
  {
    id: 'u-16',
    name: 'Thùy Linh',
    email: 'thuy.linh@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Chuyên viên tuyển dụng',
    departmentId: 'd-hr',
    reportsToId: 'u-2',
    statusLabel: 'Nghỉ phép',
    avatarTone: 'teal',
  },
  {
    id: 'u-17',
    name: 'Văn Long',
    email: 'van.long@qsystem.vn',
    role: 'EMPLOYEE',
    jobTitle: 'Chuyên viên kinh doanh',
    departmentId: 'd-sales',
    reportsToId: 'u-4',
    statusLabel: 'Nghỉ phép',
    avatarTone: 'indigo',
  },
];

type OrgMuc =
  | 'tong-quan'
  | 'phong-ban'
  | 'cham-cong'
  | 'nghi-phep'
  | 'bang-luong'
  | 'tuyen-dung'
  | 'hieu-suat'
  | 'bao-cao'
  | 'ho-so';

const MUC_META: Record<
  OrgMuc,
  { heading: string; sub: string; cardPrefix: string; badge: string }
> = {
  'tong-quan': {
    heading: 'Tổng quan nhân sự',
    sub: 'Chỉ số nguồn nhân lực và cơ cấu toàn công ty',
    cardPrefix: 'Tổng quan',
    badge: 'Tổng quan QHRM',
  },
  'phong-ban': {
    heading: 'Phòng ban',
    sub: 'Cơ cấu đơn vị và phân bổ nhân sự theo từng phòng ban',
    cardPrefix: 'Phòng ban',
    badge: 'Cơ cấu đơn vị',
  },
  'cham-cong': {
    heading: 'Chấm công',
    sub: 'Tình trạng hiện diện và làm việc trong ngày hôm nay',
    cardPrefix: 'Hiện diện hôm nay',
    badge: 'Đang làm việc',
  },
  'nghi-phep': {
    heading: 'Nghỉ phép',
    sub: 'Danh sách nhân sự đang nghỉ phép trong ngày',
    cardPrefix: 'Nghỉ phép',
    badge: 'Đang nghỉ phép',
  },
  'bang-luong': {
    heading: 'Bảng lương & Phiếu lương',
    sub: 'Quản lý bảng lương, BHXH/BHYT/BHTN và thuế TNCN lũy tiến 7 bậc theo Luật Việt Nam',
    cardPrefix: 'Bảng lương',
    badge: 'Kỳ lương tháng',
  },
  'tuyen-dung': {
    heading: 'Tuyển dụng & Onboarding',
    sub: 'Quản lý tin tuyển dụng, hồ sơ ứng viên, phỏng vấn và checklist hội nhập / bàn giao',
    cardPrefix: 'Tuyển dụng',
    badge: 'Tuyển dụng & Hội nhập',
  },
  'hieu-suat': {
    heading: 'Hiệu suất & Đào tạo',
    sub: 'Đánh giá hiệu suất KPI/OKR, phản hồi 360° và đào tạo nội bộ',
    cardPrefix: 'Hiệu suất',
    badge: 'KPI/OKR & Đào tạo',
  },
  'ho-so': { heading:'Hợp đồng & quyết định',sub:'Quy trình và cảnh báo',cardPrefix:'Hồ sơ',badge:'QHRM' },
  'bao-cao': {
    heading: 'Báo cáo & Phân tích HRM',
    sub: 'Dashboard chỉ số nhân sự tổng hợp và quản trị lưu trữ dữ liệu',
    cardPrefix: 'Báo cáo',
    badge: 'Báo cáo HRM',
  },
};

const TONE_CYCLE: AvatarTone[] = ['plum', 'indigo', 'slate', 'teal', 'cyan'];

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'QS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[parts.length - 2][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function toneForIndex(user: OrgUser, index: number): AvatarTone {
  return user.avatarTone ?? TONE_CYCLE[index % TONE_CYCLE.length];
}

function employmentStatusBadgeVariant(status: EmploymentStatus): BadgeVariant {
  if (status === 'Đang làm') return 'success';
  if (status === 'Nghỉ phép') return 'warning';
  return 'neutral';
}

function csvEscape(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function EmployeeDetailDialog({
  row,
  canManage,
  onClose,
  onToggleStatus,
  onCopyEmail,
}: {
  row: DirectoryRow | null;
  canManage: boolean;
  onClose: () => void;
  onToggleStatus: (userId: string) => void;
  onCopyEmail: (email: string) => void;
}) {
  return (
    <Dialog
      isOpen={Boolean(row)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      width={480}
      padding={5}
      purpose="info"
    >
      {row ? (
        <Layout
          header={
            <DialogHeader
              title="Hồ sơ nhân sự"
              subtitle="Thông tin chi tiết và trạng thái làm việc hiện tại"
              onOpenChange={(open) => {
                if (!open) onClose();
              }}
              hasDivider
            />
          }
          content={
            <LayoutContent padding={5}>
              <VStack gap={4}>
                <div {...stylex.props(qhrmStyles.detailHero)}>
                  <Avatar name={row.user.name} size={40} tooltip={false} />
                  <div {...stylex.props(qhrmStyles.detailHeroMeta)}>
                    <Text size="base" weight="semibold">
                      {row.user.name}
                    </Text>
                    <Text
                      type="supporting"
                      color="secondary"
                      xstyle={qhrmStyles.detailHeroMail}
                    >
                      {row.user.email}
                    </Text>
                  </div>
                </div>

                <MetadataList columns={2}>
                  <MetadataListItem label="Chức danh">{row.jobTitle}</MetadataListItem>
                  <MetadataListItem label="Phòng ban">{row.departmentName}</MetadataListItem>
                  <MetadataListItem label="Quản lý trực tiếp">{row.managerName}</MetadataListItem>
                  <MetadataListItem label="Vai trò truy cập">
                    {formatRole(row.user.role)}
                  </MetadataListItem>
                  <MetadataListItem label="Trạng thái">
                    <Badge
                      variant={employmentStatusBadgeVariant(row.statusLabel)}
                      label={row.statusLabel}
                    />
                  </MetadataListItem>
                </MetadataList>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <div {...stylex.props(qhrmStyles.modalFooterBar)}>
                <Button
                  variant="secondary"
                  label="Sao chép email"
                  onClick={() => onCopyEmail(row.user.email)}
                />
                {canManage ? (
                  <Button
                    variant="primary"
                    label={
                      row.statusLabel === 'Đang làm'
                        ? 'Chuyển sang Nghỉ phép'
                        : 'Chuyển sang Đang làm'
                    }
                    onClick={() => onToggleStatus(row.user.id)}
                  />
                ) : (
                  <Button variant="primary" label="Đóng" onClick={onClose} />
                )}
              </div>
            </LayoutFooter>
          }
        />
      ) : null}
    </Dialog>
  );
}

export function QhrmDirectory({ me }: { me: MeResponse }) {
  const router = useSafeRouter();
  const pathname = useSafePathname();
  const searchParams = useSafeSearchParams();

  const [departments, setDepartments] = React.useState<Department[] | null>(
    () => getCachedEntry<Department[]>('/api/org/departments') ?? null,
  );
  const [users, setUsers] = React.useState<OrgUser[] | null>(
    () => getCachedEntry<OrgUser[]>('/api/org/users') ?? null,
  );
  const [isSample, setIsSample] = React.useState(() => {
    return !(
      getCachedEntry<Department[]>('/api/org/departments') &&
      getCachedEntry<OrgUser[]>('/api/org/users')
    );
  });
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [extraCreatedCount, setExtraCreatedCount] = React.useState(0);
  const [sampleActiveDelta, setSampleActiveDelta] = React.useState(0);
  const [hrmProfileUserId, setHrmProfileUserId] = React.useState<string | null>(null);
  const [showOrgChart, setShowOrgChart] = React.useState(false);
  const [sampleLeaveDelta, setSampleLeaveDelta] = React.useState(0);
  const [extraDeptCounts, setExtraDeptCounts] = React.useState<Record<string, number>>({});

  const initialDeptParam = searchParams?.get('departmentId') ?? null;
  const [selectedId, setSelectedId] = React.useState<string | null>(initialDeptParam);
  React.useEffect(() => {
    const paramDept = searchParams?.get('departmentId') ?? null;
    if (paramDept) {
      setSelectedId(paramDept);
      setPage(1);
    }
  }, [searchParams]);
  const [search, setSearch] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [creating, setCreating] = React.useState(false);
  const [sortDeptDesc, setSortDeptDesc] = React.useState(false);
  const [addingDept, setAddingDept] = React.useState(false);
  const [newDeptName, setNewDeptName] = React.useState('');
  const [detailUserId, setDetailUserId] = React.useState<string | null>(null);
  const [leavesState, setLeavesState] = React.useState<LeaveRequest[] | null>(null);
  const [leavesReloadTick, setLeavesReloadTick] = React.useState(0);
  const [attendanceState, setAttendanceState] = React.useState<AttendanceRecord[] | null>(null);

  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const newDeptInputRef = React.useRef<HTMLInputElement>(null);

  const rawMuc = searchParams?.get('muc');
  const activeMuc: OrgMuc | null =
    rawMuc === 'tong-quan' ||
    rawMuc === 'phong-ban' ||
    rawMuc === 'cham-cong' ||
    rawMuc === 'nghi-phep' ||
    rawMuc === 'bang-luong' ||
    rawMuc === 'tuyen-dung' ||
    rawMuc === 'hieu-suat' ||
    rawMuc === 'ho-so' ||
    rawMuc === 'bao-cao'
      ? rawMuc
      : null;

  React.useEffect(() => {
    setPage(1);
  }, [activeMuc]);

  React.useEffect(() => {
    if (addingDept) {
      newDeptInputRef.current?.focus();
    }
  }, [addingDept]);

  const hydrateDevFallback = React.useCallback(() => {
    const storedDepts = readJsonStorage<Department[] | null>(ORG_DEPTS_KEY, null);
    const storedUsers = readJsonStorage<OrgUser[] | null>(ORG_USERS_KEY, null);
    const storedMeta = readJsonStorage<OrgMetaCache | null>(ORG_META_KEY, null);
    const nextDepts =
      Array.isArray(storedDepts) && storedDepts.length > 0 ? storedDepts : SAMPLE_DEPARTMENTS;
    const nextUsers = Array.isArray(storedUsers) && storedUsers.length > 0 ? storedUsers : SAMPLE_USERS;
    const nextMeta = storedMeta ?? DEFAULT_META_CACHE;
    setDepartments(nextDepts);
    setUsers(nextUsers);
    setExtraCreatedCount(nextMeta.extraCreatedCount ?? 0);
    setSampleActiveDelta(nextMeta.sampleActiveDelta ?? 0);
    setSampleLeaveDelta(nextMeta.sampleLeaveDelta ?? 0);
    setExtraDeptCounts(nextMeta.extraDeptCounts ?? {});
    setIsSample(true);
    setLoadError(null);
    persistOrgLocalState(nextDepts, nextUsers, nextMeta);
  }, []);

  const loadDirectory = React.useCallback(() => {
    let active = true;
    const allowLocal = canUseOrgLocalFallback();
    setLoadError(null);
    Promise.all([
      cachedApiFetch<Department[]>('/api/org/departments'),
      cachedApiFetch<OrgUser[]>('/api/org/users'),
    ]).then(
      ([departmentList, userList]) => {
        if (!active) return;
        if (allowLocal && (departmentList.length === 0 || userList.length === 0)) {
          hydrateDevFallback();
          return;
        }
        setDepartments(departmentList);
        setUsers(userList);
        setIsSample(false);
        setLoadError(null);
      },
      () => {
        if (!active) return;
        if (allowLocal) {
          hydrateDevFallback();
          return;
        }
        setDepartments([]);
        setUsers([]);
        setIsSample(false);
        setLoadError('Hệ thống đang gặp sự cố, không thể tải danh bạ nhân sự. Vui lòng thử lại.');
      },
    );
    return () => {
      active = false;
    };
  }, [hydrateDevFallback]);

  React.useEffect(() => {
    return loadDirectory();
  }, [loadDirectory]);

  const usersForStore = React.useMemo<OrgUser[]>(() => {
    if (!users || users.length === 0) return [];
    if (users.some((u) => u.id === me.id)) return users;
    return [
      ...users,
      {
        id: me.id,
        email: me.email,
        name: me.name,
        role: me.role,
        departmentId: me.departmentId,
        reportsToId: null,
      },
    ];
  }, [users, me.id, me.email, me.name, me.role, me.departmentId]);

  React.useEffect(() => {
    if (!departments || usersForStore.length === 0) return;
    if (IS_TEST_ENV) {
      const storedLeaves = loadStoredLeaves();
      const nextLeaves =
        storedLeaves && storedLeaves.length > 0
          ? storedLeaves
          : buildSeedLeaves(usersForStore, departments, me.id, isSample);
      if (!storedLeaves) {
        saveStoredLeaves(nextLeaves);
      }
      const storedAttendance = loadStoredAttendance();
      const baseAttendance =
        storedAttendance && storedAttendance.length > 0
          ? storedAttendance
          : buildSeedAttendance(usersForStore, departments, nextLeaves, me.id);
      const syncedAttendance = ensureAttendanceSyncedWithUsers(
        baseAttendance,
        usersForStore,
        departments,
        nextLeaves,
      );
      if (!storedAttendance || syncedAttendance.length !== storedAttendance.length) {
        saveStoredAttendance(syncedAttendance);
      }
      setLeavesState(nextLeaves);
      setAttendanceState(syncedAttendance);
      return;
    }
    setLeavesState([]);
    setAttendanceState([]);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(LEAVES_STORAGE_KEY);
      window.localStorage.removeItem(ATTENDANCE_STORAGE_KEY);
    }
  }, [departments, usersForStore, me.id, isSample]);

  React.useEffect(() => {
    if (IS_TEST_ENV || isSample || !departments) return;
    let active = true;
    void cachedApiFetch<
      Array<{
        id: string;
        code: string;
        userId: string;
        fromDate: string;
        toDate: string;
        days: number;
        reason: string;
        type: string;
        status: string;
        reviewerId: string | null;
        rejectionReason: string | null;
        createdAt: string;
        reviewedAt: string | null;
        user?: { id: string; name: string; email: string; departmentId: string | null };
        reviewer?: { id: string; name: string } | null;
      }>
    >('/api/org/leaves')
      .then((rows) => {
        if (!active) return;
        const byId = new Map(usersForStore.map((u) => [u.id, u]));
        const mapped: LeaveRequest[] = rows.map((row) => {
          const user = row.user ?? byId.get(row.userId);
          const dept = departments.find((d) => d.id === user?.departmentId);
          return {
            id: row.id,
            code: row.code,
            employeeId: row.userId,
            employeeCode: user?.id ? `NV-${user.id.slice(-4).toUpperCase()}` : 'NV-0001',
            employeeName: user?.name ?? 'Nhân viên',
            employeeEmail: user?.email ?? '',
            departmentId: user?.departmentId ?? null,
            departmentName: dept?.name ?? 'Toàn công ty',
            type: row.type as LeaveType,
            fromDate: row.fromDate,
            toDate: row.toDate,
            days: row.days,
            reason: row.reason,
            status:
              row.status === 'APPROVED'
                ? 'Đã duyệt'
                : row.status === 'REJECTED'
                  ? 'Từ chối'
                  : 'Chờ duyệt',
            approverId: row.reviewerId,
            approverName: row.reviewer?.name ?? 'Chưa phân công',
            createdAtLabel: formatDateTimeLabel(new Date(row.createdAt)),
            reviewedByName: row.reviewer?.name,
            reviewedAtLabel: row.reviewedAt ? formatDateTimeLabel(new Date(row.reviewedAt)) : undefined,
            rejectionReason: row.rejectionReason ?? undefined,
          };
        });
        setLeavesState(mapped);
      })
      .catch(() => {
        if (active && activeMuc === 'nghi-phep') {
          setLoadError('Không tải được dữ liệu nghỉ phép từ máy chủ.');
        }
      });
    return () => {
      active = false;
    };
  }, [activeMuc, departments, isSample, usersForStore, leavesReloadTick]);

  // Open CreateUserModal automatically when navigated via ?them-nhan-su=1
  const openParam = searchParams?.get('them-nhan-su') === '1';
  React.useEffect(() => {
    if (openParam && canManage) {
      setCreating(true);
    }
  }, [openParam, canManage]);

  function handleModalOpenChange(nextOpen: boolean) {
    setCreating(nextOpen);
    if (!nextOpen && openParam && pathname && router) {
      const nextParams = new URLSearchParams(searchParams?.toString() ?? '');
      nextParams.delete('them-nhan-su');
      const qs = nextParams.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  }

  if (loadError) {
    return (
      <section aria-label="Danh bạ nhân sự" {...stylex.props(qhrmStyles.page)}>
        <ErrorState
          title="Không tải được danh bạ nhân sự"
          description={loadError}
          onRetry={() => loadDirectory()}
        />
      </section>
    );
  }

  if (departments === null || users === null) {
    return (
      <section aria-label="Danh bạ nhân sự" {...stylex.props(qhrmStyles.page)}>
        <LoadingSkeleton rows={6} label="Đang tải danh bạ nhân sự" />
      </section>
    );
  }

  const deptById = new Map(departments.map((d) => [d.id, d]));
  const userById = new Map(users.map((u) => [u.id, u]));

  const allRows: DirectoryRow[] = users.map((user, index) => {
    const deptName = user.departmentId
      ? (deptById.get(user.departmentId)?.name ?? 'Toàn công ty')
      : 'Toàn công ty';
    const mgrName =
      user.reportsToName ??
      (user.reportsToId ? (userById.get(user.reportsToId)?.name ?? '—') : '—');
    const resolvedTitle =
      user.jobTitle?.trim() || (isSample ? formatRole(user.role) : 'Chưa có dữ liệu');
    const resolvedStatus: EmploymentStatus =
      user.statusLabel ?? (isSample ? 'Đang làm' : 'Chưa có dữ liệu');
    return {
      user,
      employeeCode: resolveEmployeeCode(user, index),
      initials: initialsOf(user.name),
      avatarTone: toneForIndex(user, index),
      jobTitle: resolvedTitle,
      departmentName: deptName,
      managerName: mgrName,
      statusLabel: resolvedStatus,
    };
  });

  const normalizedQuery = search.trim().toLowerCase();
  const filteredRows = allRows.filter((row) => {
    if (selectedId !== null && row.user.departmentId !== selectedId) return false;
    if (activeMuc === 'nghi-phep' && row.statusLabel !== 'Nghỉ phép') return false;
    if (activeMuc === 'cham-cong' && row.statusLabel !== 'Đang làm') return false;
    if (!normalizedQuery) return true;
    return (
      row.user.name.toLowerCase().includes(normalizedQuery) ||
      row.user.email.toLowerCase().includes(normalizedQuery) ||
      row.jobTitle.toLowerCase().includes(normalizedQuery) ||
      row.departmentName.toLowerCase().includes(normalizedQuery) ||
      row.managerName.toLowerCase().includes(normalizedQuery)
    );
  });

  const selectedDept = selectedId ? deptById.get(selectedId) : undefined;
  const selectedName =
    selectedId === null ? 'Toàn công ty' : (selectedDept?.name ?? 'Toàn công ty');

  const departmentCountFor = (dept: Department): number => {
    if (isSample && typeof dept.sampleCount === 'number') {
      return Math.max(0, dept.sampleCount + (extraDeptCounts[dept.id] ?? 0));
    }
    return users.filter((u) => u.departmentId === dept.id).length;
  };

  const orderedDepartments = sortDeptDesc
    ? departments.toSorted((a, b) => departmentCountFor(b) - departmentCountFor(a))
    : departments;

  const totalStaffStat = isSample ? Math.max(0, SAMPLE_TOTAL_USERS + extraCreatedCount) : users.length;
  const totalDeptStat = departments.length + (isSample ? 1 : 0);
  const activeStaffStat = isSample
    ? Math.max(0, SAMPLE_ACTIVE_USERS + sampleActiveDelta)
    : users.filter((u) => u.statusLabel === 'Đang làm').length;
  const leaveCountNum = isSample
    ? Math.max(0, SAMPLE_LEAVE_USERS + sampleLeaveDelta)
    : users.filter((u) => u.statusLabel === 'Nghỉ phép').length;
  const leaveStaffStat = leaveCountNum;
  const activePctLabel =
    totalStaffStat > 0
      ? `${((activeStaffStat / totalStaffStat) * 100).toFixed(1).replace('.', ',')}% tổng nhân sự`
      : '0% tổng nhân sự';

  const footerTotalCount = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(footerTotalCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows: DirectoryRow[] = filteredRows.slice(startIdx, startIdx + PAGE_SIZE);

  function selectDepartment(nextId: string | null) {
    setSelectedId(nextId);
    setPage(1);
  }

  function handleClearMuc() {
    if (!pathname || !router) return;
    const nextParams = new URLSearchParams(searchParams?.toString() ?? '');
    nextParams.delete('muc');
    const qs = nextParams.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  async function handleAddDepartment(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newDeptName.trim();
    if (!trimmed) return;
    const exists = departments?.some((d) => d.name.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      toast.info(`Phòng ban ${trimmed} đã tồn tại.`);
      return;
    }
    const meta: OrgMetaCache = {
      extraCreatedCount,
      sampleActiveDelta,
      sampleLeaveDelta,
      extraDeptCounts,
    };
    if (!isSample) {
      try {
        const created = await apiFetch<Department>('/api/org/departments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: trimmed }),
        });
        const nextDepts = [...(departments ?? []), created];
        invalidateApiCache('/api/org/departments');
        setDepartments(nextDepts);
        setNewDeptName('');
        setAddingDept(false);
        toast.success(`Đã thêm phòng ban ${trimmed}`);
        return;
      } catch {
        if (!canUseOrgLocalFallback()) {
          toast.error('Không thêm được phòng ban mới, vui lòng thử lại.');
          return;
        }
      }
    }
    const createdDept: Department = {
      id: `d-local-${Date.now()}`,
      name: trimmed,
      sampleCount: 0,
    };
    const nextDepts = [...(departments ?? []), createdDept];
    invalidateApiCache('/api/org/departments');
    setDepartments(nextDepts);
    persistOrgLocalState(nextDepts, users, meta);
    setNewDeptName('');
    setAddingDept(false);
    toast.success(`Đã thêm phòng ban ${trimmed}`);
  }

  function handleToggleStatus(userId: string) {
    const target = users?.find((u) => u.id === userId);
    if (!target) return;
    const currentStatus = target.statusLabel ?? 'Đang làm';
    const nextStatus: 'Đang làm' | 'Nghỉ phép' =
      currentStatus === 'Đang làm' ? 'Nghỉ phép' : 'Đang làm';

    const nextUsers = (users ?? []).map((u) =>
      u.id === userId ? { ...u, statusLabel: nextStatus } : u,
    );
    const nextActiveDelta = isSample
      ? sampleActiveDelta + (nextStatus === 'Nghỉ phép' ? -1 : 1)
      : sampleActiveDelta;
    const nextLeaveDelta = isSample
      ? sampleLeaveDelta + (nextStatus === 'Nghỉ phép' ? 1 : -1)
      : sampleLeaveDelta;

    setUsers(nextUsers);
    setSampleActiveDelta(nextActiveDelta);
    setSampleLeaveDelta(nextLeaveDelta);
    persistOrgLocalState(departments, nextUsers, {
      extraCreatedCount,
      sampleActiveDelta: nextActiveDelta,
      sampleLeaveDelta: nextLeaveDelta,
      extraDeptCounts,
    });
    toast.success(`${target.name} đã chuyển sang ${nextStatus}`);
  }

  function handleDeleteUser(userId: string) {
    const target = users?.find((u) => u.id === userId);
    if (!target) return;
    const currentStatus = target.statusLabel ?? 'Đang làm';

    const nextUsers = (users ?? []).filter((u) => u.id !== userId);
    const nextExtraCount = isSample ? extraCreatedCount - 1 : extraCreatedCount;
    const nextLeaveDelta =
      isSample && currentStatus === 'Nghỉ phép' ? sampleLeaveDelta - 1 : sampleLeaveDelta;
    const nextActiveDelta =
      isSample && currentStatus !== 'Nghỉ phép' ? sampleActiveDelta - 1 : sampleActiveDelta;
    const nextDeptCounts =
      isSample && target.departmentId
        ? {
            ...extraDeptCounts,
            [target.departmentId]: (extraDeptCounts[target.departmentId] ?? 0) - 1,
          }
        : extraDeptCounts;

    setUsers(nextUsers);
    setExtraCreatedCount(nextExtraCount);
    setSampleLeaveDelta(nextLeaveDelta);
    setSampleActiveDelta(nextActiveDelta);
    setExtraDeptCounts(nextDeptCounts);
    persistOrgLocalState(departments, nextUsers, {
      extraCreatedCount: nextExtraCount,
      sampleActiveDelta: nextActiveDelta,
      sampleLeaveDelta: nextLeaveDelta,
      extraDeptCounts: nextDeptCounts,
    });
    if (detailUserId === userId) setDetailUserId(null);
    toast.success(`Đã xóa ${target.name} khỏi danh sách`);
  }

  function handleExportCsv() {
    const header = ['Họ tên', 'Email', 'Chức danh', 'Phòng ban', 'Quản lý', 'Trạng thái'];
    const lines = [
      header.map(csvEscape).join(','),
      ...filteredRows.map((r) =>
        [r.user.name, r.user.email, r.jobTitle, r.departmentName, r.managerName, r.statusLabel]
          .map(csvEscape)
          .join(','),
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'danh-ba-nhan-su.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success('Đã xuất danh sách nhân sự.');
  }

  function handleCopyEmail(email: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(email).then(
        () => toast.success(`Đã sao chép ${email}`),
        () => toast.info(email),
      );
      return;
    }
    toast.info(email);
  }

  const managerOptions = users.map((u) => ({ id: u.id, name: u.name }));
  const resolvedLeaves: LeaveRequest[] = leavesState ?? [];
  const resolvedAttendance: AttendanceRecord[] = attendanceState ?? [];
  const leaveBalances = computeLeaveBalances(usersForStore, departments, resolvedLeaves);

  const currentMeIndex = Math.max(
    0,
    usersForStore.findIndex((u) => u.id === me.id),
  );
  const currentMeUser: OrgUser = usersForStore[currentMeIndex] ?? {
    id: me.id,
    email: me.email,
    name: me.name,
    role: me.role,
    departmentId: me.departmentId,
    reportsToId: null,
  };

  function handleCheckIn() {
    const { nextRecords, updated } = recordCheckIn(
      resolvedAttendance,
      currentMeUser,
      currentMeIndex,
      departments ?? [],
    );
    setAttendanceState(nextRecords);
    saveStoredAttendance(nextRecords);
    toast.success(`Đã chấm công vào ca lúc ${updated.checkIn}`);
  }

  function handleCheckOut() {
    const { nextRecords, updated } = recordCheckOut(
      resolvedAttendance,
      currentMeUser,
      currentMeIndex,
      departments ?? [],
    );
    setAttendanceState(nextRecords);
    saveStoredAttendance(nextRecords);
    toast.success(
      `Đã chấm công ra ca lúc ${updated.checkOut} · Tổng ${formatWorkedHours(updated.workedHours)}`,
    );
  }

  function handleUpdateAttendanceRecord(
    recordId: string,
    patch: {
      checkIn: string | null;
      checkOut: string | null;
      status: AttendanceStatus;
      note: string;
    },
  ) {
    const nextRecords = resolvedAttendance.map((rec) => {
      if (rec.id !== recordId) return rec;
      const workedHours = computeWorkedHours(patch.checkIn, patch.checkOut);
      return {
        ...rec,
        checkIn: patch.checkIn,
        checkOut: patch.checkOut,
        workedHours,
        status: patch.status,
        note: patch.note,
        logs: [
          ...rec.logs,
          {
            id: `log-adj-${Date.now()}`,
            time: formatDateTimeLabel(),
            action: canManage ? 'Điều chỉnh chấm công & ghi chú' : 'Cập nhật ghi chú',
            actor: me.name,
          },
        ],
      };
    });
    setAttendanceState(nextRecords);
    saveStoredAttendance(nextRecords);
  }

  async function handleCreateLeave(payload: {
    type: LeaveType;
    fromDate: string;
    toDate: string;
    days: number;
    reason: string;
    approverId: string | null;
    approverName: string;
  }) {
    if (!isSample && !IS_TEST_ENV) {
      try {
        await apiFetch('/api/org/leaves', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        toast.success('Đã gửi đơn nghỉ phép');
        invalidateApiCache('/api/org/leaves');
        setLeavesReloadTick((tick) => tick + 1);
        return;
      } catch {
        toast.error('Không kết nối được máy chủ. Đơn nghỉ phép chưa được lưu.');
        return;
      }
    }
    const created = createLeaveRequestEntry(resolvedLeaves, {
      user: currentMeUser,
      userIndex: currentMeIndex,
      departments: departments ?? [],
      ...payload,
    });
    const nextLeaves = [created, ...resolvedLeaves];
    setLeavesState(nextLeaves);
    saveStoredLeaves(nextLeaves);
    toast.success(`Đã gửi đơn nghỉ phép ${created.code}`);
  }

  async function handleApproveLeave(leaveId: string, reviewerName: string) {
    const target = resolvedLeaves.find((item) => item.id === leaveId);
    if (!target || target.status !== 'Chờ duyệt') return;
    if (!isSample && !IS_TEST_ENV) {
      try {
        await apiFetch(`/api/org/leaves/${leaveId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED' }),
        });
        toast.success(`Đã duyệt đơn ${target.code}`);
        invalidateApiCache('/api/org/leaves');
        setLeavesReloadTick((tick) => tick + 1);
        return;
      } catch {
        toast.error('Không kết nối được máy chủ. Thay đổi chưa được lưu.');
        return;
      }
    }
    const reviewedAtLabel = formatDateTimeLabel();
    const nextLeaves = resolvedLeaves.map((item) =>
      item.id === leaveId
        ? {
            ...item,
            status: 'Đã duyệt' as const,
            reviewedByName: reviewerName,
            reviewedAtLabel,
          }
        : item,
    );
    const nextAttendance = syncApprovedLeavesToAttendance(
      nextLeaves,
      resolvedAttendance,
      usersForStore,
      departments ?? [],
    );
    setLeavesState(nextLeaves);
    saveStoredLeaves(nextLeaves);
    setAttendanceState(nextAttendance);
    saveStoredAttendance(nextAttendance);

    const todayIso = getLocalDateIso();
    const coversToday = enumerateIsoDates(target.fromDate, target.toDate).includes(todayIso);
    if (isSample && coversToday && users) {
      const targetUser = users.find((u) => u.id === target.employeeId);
      if (targetUser && targetUser.statusLabel !== 'Nghỉ phép') {
        const nextUsers = users.map((u) =>
          u.id === target.employeeId ? { ...u, statusLabel: 'Nghỉ phép' as const } : u,
        );
        const nextActiveDelta = sampleActiveDelta - 1;
        const nextLeaveDelta = sampleLeaveDelta + 1;
        setUsers(nextUsers);
        setSampleActiveDelta(nextActiveDelta);
        setSampleLeaveDelta(nextLeaveDelta);
        persistOrgLocalState(departments, nextUsers, {
          extraCreatedCount,
          sampleActiveDelta: nextActiveDelta,
          sampleLeaveDelta: nextLeaveDelta,
          extraDeptCounts,
        });
      }
    }

    toast.success(`Đã duyệt đơn ${target.code} và cập nhật bảng chấm công`);
  }

  async function handleRejectLeave(leaveId: string, reviewerName: string, reason: string) {
    const target = resolvedLeaves.find((item) => item.id === leaveId);
    if (!target || target.status !== 'Chờ duyệt') return;
    if (!isSample && !IS_TEST_ENV) {
      try {
        await apiFetch(`/api/org/leaves/${leaveId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'REJECTED', rejectionReason: reason }),
        });
        toast.info(`Đã từ chối đơn ${target.code}`);
        invalidateApiCache('/api/org/leaves');
        setLeavesReloadTick((tick) => tick + 1);
        return;
      } catch {
        toast.error('Không kết nối được máy chủ. Thay đổi chưa được lưu.');
        return;
      }
    }
    const reviewedAtLabel = formatDateTimeLabel();
    const nextLeaves = resolvedLeaves.map((item) =>
      item.id === leaveId
        ? {
            ...item,
            status: 'Từ chối' as const,
            reviewedByName: reviewerName,
            reviewedAtLabel,
            rejectionReason: reason,
          }
        : item,
    );
    setLeavesState(nextLeaves);
    saveStoredLeaves(nextLeaves);
    toast.info(`Đã từ chối đơn ${target.code}`);
  }

  const createUserModalNode = canManage ? (
    <CreateUserModal
      open={creating}
      onOpenChange={handleModalOpenChange}
      me={me}
      departments={departments}
      managers={managerOptions}
      isSampleMode={isSample}
      onCreated={(created) => {
        const createdUser: OrgUser = {
          ...created,
          statusLabel: isSample ? 'Đang làm' : undefined,
        };
        const nextUsers = [createdUser, ...(users ?? []).filter((entry) => entry.id !== created.id)];
        const nextExtraCount = isSample ? extraCreatedCount + 1 : extraCreatedCount;
        const nextActiveDelta = isSample ? sampleActiveDelta + 1 : sampleActiveDelta;
        const nextDeptCounts =
          isSample && created.departmentId
            ? {
                ...extraDeptCounts,
                [created.departmentId]: (extraDeptCounts[created.departmentId] ?? 0) + 1,
              }
            : extraDeptCounts;

        invalidateApiCache('/api/org/users');
        setUsers(nextUsers);
        setExtraCreatedCount(nextExtraCount);
        setSampleActiveDelta(nextActiveDelta);
        setExtraDeptCounts(nextDeptCounts);
        persistOrgLocalState(departments, nextUsers, {
          extraCreatedCount: nextExtraCount,
          sampleActiveDelta: nextActiveDelta,
          sampleLeaveDelta,
          extraDeptCounts: nextDeptCounts,
        });
        setPage(1);
        toast.success(`Đã thêm nhân sự ${created.name}`);
      }}
    />
  ) : null;

  if (activeMuc === 'cham-cong') {
    return (
      <QhrmAttendance
        me={me}
        users={usersForStore}
        departments={departments}
        records={resolvedAttendance}
        onCheckIn={handleCheckIn}
        onCheckOut={handleCheckOut}
        onUpdateRecord={handleUpdateAttendanceRecord}
      />
    );
  }

  if (activeMuc === 'nghi-phep') {
    return (
      <QhrmLeave
        me={me}
        users={usersForStore}
        leaves={resolvedLeaves}
        balances={leaveBalances}
        isSampleMode={isSample}
        onCreateLeave={handleCreateLeave}
        onApproveLeave={handleApproveLeave}
        onRejectLeave={handleRejectLeave}
      />
    );
  }

  if (activeMuc === 'bang-luong') {
    return <QhrmPayroll me={me} />;
  }

  if (activeMuc === 'tuyen-dung') {
    return <QhrmRecruitment me={me} users={usersForStore} departments={departments} />;
  }

  if (activeMuc === 'hieu-suat') {
    return <QhrmPerformance me={me} users={usersForStore} />;
  }

  if (activeMuc === 'ho-so') return <><RecordsPanel me={me} departments={departments} onProfile={setHrmProfileUserId}/><HrmEmployeeProfileDrawer userId={hrmProfileUserId} me={me} onClose={()=>setHrmProfileUserId(null)}/></>;

  if (activeMuc === 'bao-cao') {
    return <QhrmAnalytics me={me} />;
  }

  if (activeMuc === 'tong-quan') {
    return (
      <>
        <QhrmOverview
          totalStaffStat={totalStaffStat}
          departments={departments}
          users={users}
          attendance={resolvedAttendance}
          leaves={resolvedLeaves}
          canManage={canManage}
          isSampleMode={isSample}
          extraDeptCounts={extraDeptCounts}
          onCreateUser={() => setCreating(true)}
        />
        {createUserModalNode}
      </>
    );
  }

  const activeMeta = activeMuc ? MUC_META[activeMuc] : null;
  const pageTitle = activeMeta ? activeMeta.heading : 'Danh bạ nhân sự';
  const pageSub = activeMeta
    ? activeMeta.sub
    : 'Thông tin nhân sự và cơ cấu tổ chức trong toàn công ty';
  const cardTitle = activeMeta
    ? `${activeMeta.cardPrefix} · ${selectedName}`
    : `Nhân sự · ${selectedName}`;
  const detailRow = detailUserId ? (allRows.find((r) => r.user.id === detailUserId) ?? null) : null;

  const deptMenuItems: DropdownMenuOption[] = [
    {
      id: 'all',
      label: 'Xem toàn công ty',
      onClick: () => selectDepartment(null),
    },
    ...(canManage
      ? [
          {
            id: 'add-dept',
            label: 'Thêm phòng ban mới',
            onClick: () => setAddingDept(true),
          },
        ]
      : []),
    {
      id: 'sort-dept',
      label: sortDeptDesc ? 'Thứ tự mặc định' : 'Sắp xếp theo số lượng',
      onClick: () => setSortDeptDesc((prev) => !prev),
    },
  ];

  function buildRowMenuItems(row: DirectoryRow): DropdownMenuOption[] {
    return [
      {
        id: 'detail',
        label: 'Xem thông tin nhanh',
        onClick: () => setDetailUserId(row.user.id),
      },
      {
        id: 'hrm-profile',
        label: 'Hồ sơ nhân sự (CCCD, HĐLĐ, Tài liệu)',
        onClick: () => setHrmProfileUserId(row.user.id),
      },
      {
        id: 'copy-email',
        label: 'Sao chép email',
        onClick: () => handleCopyEmail(row.user.email),
      },
      ...(canManage
        ? [
            { type: 'divider' as const },
            {
              id: 'toggle-status',
              label:
                row.statusLabel === 'Đang làm'
                  ? 'Chuyển sang Nghỉ phép'
                  : 'Chuyển sang Đang làm',
              onClick: () => handleToggleStatus(row.user.id),
            },
            {
              id: 'delete',
              label: 'Xóa khỏi danh sách',
              variant: 'destructive' as const,
              onClick: () => handleDeleteUser(row.user.id),
            },
          ]
        : []),
    ];
  }

  return (
    <section aria-label={pageTitle} {...stylex.props(qhrmStyles.page)}>
      <PageHeader
        title={pageTitle}
        subtitle={pageSub}
        badge={isSample ? { label: 'Dữ liệu mẫu', variant: 'warning' } : undefined}
        actions={
          <>
            <Button
              variant={showOrgChart ? 'primary' : 'secondary'}
              label={showOrgChart ? 'Danh bạ nhân sự' : 'Sơ đồ tổ chức'}
              icon={<Building2 size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => setShowOrgChart((v) => !v)}
            />
            <Button
              variant="secondary"
              label="Xuất danh sách"
              icon={<Download size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={handleExportCsv}
            />
            {canManage ? (
              <Button
                variant="primary"
                label="Thêm nhân sự"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => setCreating(true)}
              />
            ) : null}
          </>
        }
      />

      {showOrgChart ? (
        <HrmOrgChart onSelectUser={(uid) => setHrmProfileUserId(uid)} />
      ) : null}

      <KpiGrid
        ariaLabel="Thống kê nhân sự"
        items={[
          {
            id: 'total-staff',
            label: 'Tổng nhân sự',
            value: totalStaffStat,
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {totalDeptStat === 0
                  ? 'Trong toàn công ty'
                  : `Trên ${totalDeptStat} phòng ban hoạt động`}
              </Text>
            ),
            icon: <Users size={16} strokeWidth={1.6} />,
            tone: 'accent',
          },
          {
            id: 'total-depts',
            label: 'Phòng ban',
            value: totalDeptStat,
            note: totalDeptStat === 0 ? 'Chưa có phòng ban' : 'Cơ cấu đang hoạt động',
            icon: <Building2 size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
          {
            id: 'active-staff',
            label: 'Đang làm việc',
            value: activeStaffStat,
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {activePctLabel}
              </Text>
            ),
            icon: <CheckSquare size={16} strokeWidth={1.6} />,
            tone: 'success',
          },
          {
            id: 'leave-staff',
            label: 'Đang nghỉ phép',
            value: leaveStaffStat,
            note: 'Trong ngày hôm nay',
            icon: <Calendar size={16} strokeWidth={1.6} />,
            tone: leaveStaffStat > 0 ? 'warning' : 'neutral',
          },
        ]}
      />

      <div {...stylex.props(qhrmStyles.directoryGrid)}>
        <aside aria-label="Phòng ban" {...stylex.props(qhrmStyles.deptAside)}>
          <Card padding={4} xstyle={qhrmStyles.deptSidebar}>
            <div {...stylex.props(qhrmStyles.deptSidebarHead)}>
              <Heading level={2}>Phòng ban</Heading>
              <MoreMenu
                label="Tùy chọn phòng ban"
                size="sm"
                variant="ghost"
                placement="below"
                alignment="end"
                items={deptMenuItems}
              />
            </div>

            {addingDept ? (
              <form
                onSubmit={handleAddDepartment}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    (event.nativeEvent.isComposing || event.keyCode === 229)
                  ) {
                    event.preventDefault();
                  }
                }}
                {...stylex.props(qhrmStyles.deptAddForm)}
              >
                <TextInput
                  ref={newDeptInputRef}
                  label="Tên phòng ban mới"
                  isLabelHidden
                  size="sm"
                  width="100%"
                  value={newDeptName}
                  onChange={setNewDeptName}
                  placeholder="Tên phòng ban mới"
                />
                <div {...stylex.props(qhrmStyles.deptAddActions)}>
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Hủy"
                    onClick={() => {
                      setAddingDept(false);
                      setNewDeptName('');
                    }}
                  />
                  <Button type="submit" variant="primary" size="sm" label="Thêm" />
                </div>
              </form>
            ) : null}

            <ul {...stylex.props(qhrmStyles.deptList)}>
              <li {...stylex.props(qhrmStyles.deptListItem)}>
                <button
                  type="button"
                  aria-pressed={selectedId === null}
                  onClick={() => selectDepartment(null)}
                  {...stylex.props(
                    qhrmStyles.deptButton,
                    selectedId === null && qhrmStyles.deptButtonActive,
                  )}
                >
                  <span {...stylex.props(qhrmStyles.deptName)}>Toàn công ty</span>
                  <Text
                    type="supporting"
                    color="secondary"
                    hasTabularNumbers
                    xstyle={qhrmStyles.deptCount}
                  >
                    {totalStaffStat}
                  </Text>
                </button>
              </li>
              {orderedDepartments.map((department) => {
                const isSelected = selectedId === department.id;
                return (
                  <li key={department.id} {...stylex.props(qhrmStyles.deptListItem)}>
                    <button
                      type="button"
                      title={department.name}
                      aria-pressed={isSelected}
                      onClick={() => selectDepartment(department.id)}
                      {...stylex.props(
                        qhrmStyles.deptButton,
                        isSelected && qhrmStyles.deptButtonActive,
                      )}
                    >
                      <span {...stylex.props(qhrmStyles.deptName)}>{department.name}</span>
                      <Text
                        type="supporting"
                        color="secondary"
                        hasTabularNumbers
                        xstyle={qhrmStyles.deptCount}
                      >
                        {departmentCountFor(department)}
                      </Text>
                    </button>
                  </li>
                );
              })}
            </ul>

            {orderedDepartments.length === 0 ? (
              <div style={{ marginTop: 12 }}>
                <Text as="p" type="supporting" color="secondary">
                  Chưa tạo phòng ban.
                </Text>
              </div>
            ) : null}

            {canManage && !addingDept ? (
              <div style={{ marginTop: 12 }}>
                <Button
                  variant="secondary"
                  size="sm"
                  width="100%"
                  icon={<Plus size={14} strokeWidth={1.6} aria-hidden="true" />}
                  label="Thêm phòng ban"
                  onClick={() => setAddingDept(true)}
                />
              </div>
            ) : null}
          </Card>
        </aside>

        <Card padding={0} xstyle={qhrmStyles.sectionCard}>
          <div {...stylex.props(qhrmStyles.cardHeadBar)}>
            <div {...stylex.props(qhrmStyles.cardHeadMeta)}>
              <Heading level={2}>{cardTitle}</Heading>
              {activeMeta ? (
                <span {...stylex.props(qhrmStyles.contextPill)}>
                  <Text type="supporting" color="secondary" weight="medium">
                    {activeMeta.badge}
                  </Text>
                  <button
                    type="button"
                    onClick={handleClearMuc}
                    {...stylex.props(qhrmStyles.contextResetBtn)}
                  >
                    Xem tất cả
                  </button>
                </span>
              ) : null}
            </div>

            <div {...stylex.props(qhrmStyles.searchWrap)}>
              <TextInput
                type="search"
                label="Tìm nhân sự"
                isLabelHidden
                size="sm"
                width="100%"
                hasClear
                startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                value={search}
                onChange={(nextValue) => {
                  setSearch(nextValue);
                  setPage(1);
                }}
                placeholder="Tìm nhân sự"
              />
            </div>
          </div>

          {pageRows.length === 0 ? (
            <div {...stylex.props(qhrmStyles.emptyPad)}>
              <EmptyState
                inline
                icon={<Users size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Không tìm thấy nhân sự phù hợp"
                description="Thử chọn phòng ban khác hoặc xóa từ khóa tìm kiếm."
              />
            </div>
          ) : (
            <div {...stylex.props(qhrmStyles.tableScroll)}>
              <Table
                density="balanced"
                dividers="rows"
                hasHover
                aria-label={`Danh sách nhân sự — ${selectedName}`}
              >
                <TableHeader>
                  <TableRow isHeaderRow>
                    <TableHeaderCell>Nhân sự</TableHeaderCell>
                    <TableHeaderCell>Chức danh</TableHeaderCell>
                    <TableHeaderCell>Phòng ban</TableHeaderCell>
                    <TableHeaderCell>Quản lý</TableHeaderCell>
                    <TableHeaderCell>Trạng thái</TableHeaderCell>
                    <TableHeaderCell aria-label="Thao tác" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageRows.map((row) => (
                    <TableRow key={row.user.id}>
                      <TableCell>
                        <HStack gap={2} vAlign="center">
                          <Avatar name={row.user.name} size="sm" tooltip={false} />
                          <VStack gap={0.5}>
                            <Text size="sm" weight="medium">
                              {row.user.name}
                            </Text>
                            <Text type="supporting" color="secondary">
                              {row.user.email}
                            </Text>
                          </VStack>
                        </HStack>
                      </TableCell>
                      <TableCell>
                        <Text size="sm">{row.jobTitle}</Text>
                      </TableCell>
                      <TableCell>
                        <Text size="sm">{row.departmentName}</Text>
                      </TableCell>
                      <TableCell>
                        <Text size="sm">{row.managerName}</Text>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={employmentStatusBadgeVariant(row.statusLabel)}
                          label={row.statusLabel}
                        />
                      </TableCell>
                      <TableCell>
                        <MoreMenu
                          label={`Thao tác với ${row.user.name}`}
                          size="sm"
                          variant="ghost"
                          placement="below"
                          alignment="end"
                          items={buildRowMenuItems(row)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <div {...stylex.props(qhrmStyles.cardFootBar)}>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {`Hiển thị ${pageRows.length} trên ${footerTotalCount} nhân sự`}
            </Text>
            <HStack gap={2} vAlign="center" role="group" aria-label="Phân trang danh bạ">
              {safePage > 1 ? (
                <IconButton
                  variant="secondary"
                  size="sm"
                  label="Trang trước"
                  icon={<ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                />
              ) : null}
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`${safePage} / ${totalPages}`}
              </Text>
              {safePage < totalPages ? (
                <IconButton
                  variant="secondary"
                  size="sm"
                  label="Trang sau"
                  icon={<ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                />
              ) : null}
            </HStack>
          </div>
        </Card>
      </div>

      <EmployeeDetailDialog
        row={detailRow}
        canManage={canManage}
        onClose={() => setDetailUserId(null)}
        onToggleStatus={handleToggleStatus}
        onCopyEmail={handleCopyEmail}
      />

      {createUserModalNode}
      <HrmEmployeeProfileDrawer
        userId={hrmProfileUserId}
        me={me}
        onClose={() => setHrmProfileUserId(null)}
      />
    </section>
  );
}
