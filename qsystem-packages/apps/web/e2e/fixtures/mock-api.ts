import { test, type Page, type Route } from '@playwright/test';
import type { MeResponse, NotifyChannel, NotifyStatus, Role, SocialCategory } from '@qsystem/contracts';

export const MOCK_REFRESH_TOKEN = 'e2e-mock-refresh-token-qsystem-2026';

export type AvatarTone = 'plum' | 'indigo' | 'slate' | 'teal' | 'cyan';

export interface MockDepartment {
  id: string;
  name: string;
  sampleCount?: number;
}

export interface MockOrgUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  departmentId: string | null;
  reportsToId: string | null;
  jobTitle?: string;
  statusLabel?: 'Đang làm' | 'Nghỉ phép';
  avatarTone?: AvatarTone;
  employeeCode?: string;
}

export interface MockTagRow {
  id: string;
  name: string;
  color: 'blue' | 'green' | 'amber' | 'red' | 'purple' | 'neutral';
}

export interface MockChecklistRow {
  id: string;
  taskId: string;
  title: string;
  isDone: boolean;
  position: number;
  convertedTaskId?: string | null;
}

export interface MockDependencyEdge {
  id: string;
  taskId: string;
  dependsOnTaskId: string;
}

export interface MockTaskRow {
  id: string;
  code: string;
  title: string;
  assigneeId?: string | null;
  assigneeName: string;
  dueDate: string;
  departmentId?: string | null;
  status: 'Cần làm' | 'Đang làm' | 'Chờ duyệt' | 'Hoàn thành' | 'Quá hạn';
  version?: number;
  priority?: 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';
  project?: string | null;
  description?: string | null;
  parentTaskId?: string | null;
  progress?: number;
  checklistDone?: number;
  checklistTotal?: number;
  subtaskCount?: number;
  subtaskDoneCount?: number;
  blockedByCount?: number;
  tags?: MockTagRow[];
  recurrenceRule?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | null;
  recurrenceEndDate?: string | null;
}

export interface MockCustomerRow {
  id: string;
  code: string;
  name: string;
  email: string;
  industry: string;
  segment: 'enterprise' | 'individual';
  ownerInitials: string;
  ownerName: string;
  ownerTone: AvatarTone;
  stage: 'Mới' | 'Tiềm năng' | 'Đàm phán' | 'Đang chăm sóc';
  lastContact: string;
}

export interface MockSocialComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorRole: Role;
  content: string;
  createdAt: string;
}

export interface MockSocialPost {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: Role;
  departmentId: string | null;
  departmentName: string | null;
  category: SocialCategory;
  content: string;
  pinned: boolean;
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
  comments: MockSocialComment[];
  createdAt: string;
  updatedAt: string;
}

export interface MockFileRow {
  id: string;
  key: string;
  displayName?: string;
  mimeType?: string;
  size?: number;
  uploaderName?: string;
  createdAt?: string;
}

export interface MockNotificationRow {
  id: string;
  channel: NotifyChannel;
  recipient: string;
  recipientId: string | null;
  payload: { title?: string; body?: string; [k: string]: unknown } | null;
  status: NotifyStatus;
  attempts: number;
  readAt?: string | null;
  createdAt: string;
}

export interface MockSearchHit {
  id: string;
  title: string;
  [k: string]: unknown;
}

export interface MockLeaveRow {
  id: string;
  code: string;
  userId: string;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  type: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewerId: string | null;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  user?: { id: string; name: string; email: string; departmentId: string | null };
  reviewer?: { id: string; name: string } | null;
}

export interface MockApiState {
  authenticated: boolean;
  me: MeResponse;
  departments: MockDepartment[];
  users: MockOrgUser[];
  leaves: MockLeaveRow[];
  tasks: MockTaskRow[];
  tags: MockTagRow[];
  checklists: Record<string, MockChecklistRow[]>;
  dependencies: MockDependencyEdge[];
  customers: MockCustomerRow[];
  posts: MockSocialPost[];
  files: MockFileRow[];
  notifications: MockNotificationRow[];
  searchHits: MockSearchHit[];
  searchCalls: number;
  nextId: number;
}

export interface MockApiOptions {
  role?: Role;
  unauthenticated?: boolean;
  failLogin401?: boolean;
  failSearch503Once?: boolean;
  state?: MockApiState;
}

function isoDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildMePreset(role: Role = 'DIRECTOR'): MeResponse {
  if (role === 'EMPLOYEE') {
    return {
      id: 'u-emp-01',
      email: 'nam.le@qsystem.vn',
      name: 'Lê Hoàng Nam',
      role: 'EMPLOYEE',
      departmentId: 'dept-tech',
      managedDepartmentIds: [],
    };
  }
  if (role === 'MANAGER') {
    return {
      id: 'u-mgr-01',
      email: 'anh.tran@qsystem.vn',
      name: 'Trần Lan Anh',
      role: 'MANAGER',
      departmentId: 'dept-tech',
      managedDepartmentIds: ['dept-tech'],
    };
  }
  return {
    id: 'u-dir-01',
    email: 'khoi.nguyen@qsystem.vn',
    name: 'Nguyễn Minh Khôi',
    role: 'DIRECTOR',
    departmentId: 'dept-exec',
    managedDepartmentIds: ['dept-exec', 'dept-tech', 'dept-hr', 'dept-sales'],
  };
}

export function createMockApiState(options?: { role?: Role; unauthenticated?: boolean }): MockApiState {
  const role = options?.role ?? 'DIRECTOR';
  const me = buildMePreset(role);
  const today = isoDateOffset(0);
  const tomorrow = isoDateOffset(1);
  const nextWeek = isoDateOffset(5);
  const lastWeek = isoDateOffset(-4);

  const departments: MockDepartment[] = [
    { id: 'dept-exec', name: 'Ban điều hành', sampleCount: 1 },
    { id: 'dept-tech', name: 'Công nghệ', sampleCount: 3 },
    { id: 'dept-hr', name: 'Nhân sự', sampleCount: 1 },
    { id: 'dept-sales', name: 'Kinh doanh', sampleCount: 1 },
  ];

  const users: MockOrgUser[] = [
    {
      id: 'u-dir-01',
      email: 'khoi.nguyen@qsystem.vn',
      name: 'Nguyễn Minh Khôi',
      role: 'DIRECTOR',
      departmentId: 'dept-exec',
      reportsToId: null,
      jobTitle: 'Giám đốc điều hành',
      statusLabel: 'Đang làm',
      avatarTone: 'indigo',
      employeeCode: 'NV-001',
    },
    {
      id: 'u-mgr-01',
      email: 'anh.tran@qsystem.vn',
      name: 'Trần Lan Anh',
      role: 'MANAGER',
      departmentId: 'dept-tech',
      reportsToId: 'u-dir-01',
      jobTitle: 'Trưởng phòng Công nghệ',
      statusLabel: 'Đang làm',
      avatarTone: 'teal',
      employeeCode: 'NV-002',
    },
    {
      id: 'u-emp-01',
      email: 'nam.le@qsystem.vn',
      name: 'Lê Hoàng Nam',
      role: 'EMPLOYEE',
      departmentId: 'dept-tech',
      reportsToId: 'u-mgr-01',
      jobTitle: 'Kỹ sư hệ thống',
      statusLabel: 'Đang làm',
      avatarTone: 'slate',
      employeeCode: 'NV-003',
    },
    {
      id: 'u-hr-01',
      email: 'huong.pham@qsystem.vn',
      name: 'Phạm Thu Hương',
      role: 'MANAGER',
      departmentId: 'dept-hr',
      reportsToId: 'u-dir-01',
      jobTitle: 'Trưởng phòng Nhân sự',
      statusLabel: 'Đang làm',
      avatarTone: 'plum',
      employeeCode: 'NV-004',
    },
    {
      id: 'u-sales-01',
      email: 'tuan.vu@qsystem.vn',
      name: 'Vũ Quốc Tuấn',
      role: 'EMPLOYEE',
      departmentId: 'dept-sales',
      reportsToId: 'u-dir-01',
      jobTitle: 'Chuyên viên kinh doanh',
      statusLabel: 'Nghỉ phép',
      avatarTone: 'cyan',
      employeeCode: 'NV-005',
    },
  ];

  const tasks: MockTaskRow[] = [
    {
      id: 't-101',
      code: 'CV-1041',
      title: 'Rà soát quy trình vận hành quý IV',
      assigneeId: me.id,
      assigneeName: me.name,
      dueDate: today,
      departmentId: 'dept-exec',
      status: 'Đang làm',
      version: 1,
      priority: 'HIGH',
      project: 'Chuẩn hóa vận hành',
      description: 'Kiểm tra biểu mẫu bàn giao và tổng hợp báo cáo khối vận hành.',
    },
    {
      id: 't-102',
      code: 'CV-1042',
      title: 'Cập nhật phân quyền truy cập hệ thống',
      assigneeId: 'u-mgr-01',
      assigneeName: 'Trần Lan Anh',
      dueDate: tomorrow,
      departmentId: 'dept-tech',
      status: 'Chờ duyệt',
      version: 1,
      priority: 'URGENT',
      project: 'Hạ tầng bảo mật',
      description: 'Xác minh ma trận phân quyền phòng ban trước kỳ kiểm toán.',
    },
    {
      id: 't-103',
      code: 'CV-1043',
      title: 'Tổng hợp bảng công tháng hiện tại',
      assigneeId: 'u-hr-01',
      assigneeName: 'Phạm Thu Hương',
      dueDate: lastWeek,
      departmentId: 'dept-hr',
      status: 'Quá hạn',
      version: 1,
      priority: 'HIGH',
      project: 'Quản trị nhân sự',
      description: 'Đối chiếu dữ liệu chấm công và đơn xin nghỉ phép.',
    },
    {
      id: 't-104',
      code: 'CV-1044',
      title: 'Chuẩn bị tài liệu đào tạo hội nhập',
      assigneeId: me.id,
      assigneeName: me.name,
      dueDate: nextWeek,
      departmentId: 'dept-hr',
      status: 'Đang làm',
      version: 1,
      priority: 'NORMAL',
      project: 'Đào tạo nội bộ',
      description: 'Hoàn thiện bộ slide hướng dẫn công cụ nội bộ cho nhân sự mới.',
    },
    {
      id: 't-105',
      code: 'CV-1045',
      title: 'Kiểm thử sao lưu cơ sở dữ liệu định kỳ',
      assigneeId: me.id,
      assigneeName: me.name,
      dueDate: lastWeek,
      departmentId: 'dept-tech',
      status: 'Hoàn thành',
      version: 2,
      priority: 'LOW',
      project: 'Hạ tầng bảo mật',
      description: 'Hoàn tất diễn tập khôi phục dữ liệu trên môi trường dự phòng.',
    },
  ];

  const customers: MockCustomerRow[] = [
    {
      id: 'cust-1',
      code: 'KH-201',
      name: 'Công ty Cổ phần Công nghệ Ánh Dương',
      email: 'lienhe@anhduongtech.vn',
      industry: 'Phần mềm',
      segment: 'enterprise',
      ownerInitials: 'MK',
      ownerName: 'Nguyễn Minh Khôi',
      ownerTone: 'indigo',
      stage: 'Đàm phán',
      lastContact: today,
    },
    {
      id: 'cust-2',
      code: 'KH-202',
      name: 'Tập đoàn Logistics Đông Nam',
      email: 'hopdong@dongnamlog.vn',
      industry: 'Vận tải',
      segment: 'enterprise',
      ownerInitials: 'LA',
      ownerName: 'Trần Lan Anh',
      ownerTone: 'teal',
      stage: 'Tiềm năng',
      lastContact: lastWeek,
    },
    {
      id: 'cust-3',
      code: 'KH-203',
      name: 'Hoàng Gia Bảo',
      email: 'giabao.hoang@gmail.com',
      industry: 'Tư vấn',
      segment: 'individual',
      ownerInitials: 'QT',
      ownerName: 'Vũ Quốc Tuấn',
      ownerTone: 'cyan',
      stage: 'Đang chăm sóc',
      lastContact: today,
    },
    {
      id: 'cust-4',
      code: 'KH-204',
      name: 'Công ty TNHH Thực phẩm Xanh Việt',
      email: 'muahang@xanhvietfood.vn',
      industry: 'Bán lẻ',
      segment: 'enterprise',
      ownerInitials: 'MK',
      ownerName: 'Nguyễn Minh Khôi',
      ownerTone: 'plum',
      stage: 'Mới',
      lastContact: today,
    },
  ];

  const posts: MockSocialPost[] = [
    {
      id: 'post-1',
      authorId: 'u-dir-01',
      authorName: 'Nguyễn Minh Khôi',
      authorRole: 'DIRECTOR',
      departmentId: 'dept-exec',
      departmentName: 'Ban điều hành',
      category: 'ANNOUNCEMENT',
      content: 'Thông báo lịch rà soát mục tiêu vận hành quý IV cho toàn thể các phòng ban vào sáng thứ Năm.',
      pinned: true,
      likeCount: 4,
      likedByMe: false,
      commentCount: 1,
      comments: [
        {
          id: 'cmt-1',
          postId: 'post-1',
          authorId: 'u-mgr-01',
          authorName: 'Trần Lan Anh',
          authorRole: 'MANAGER',
          content: 'Khối Công nghệ đã sẵn sàng số liệu báo cáo.',
          createdAt: '2026-11-15T03:00:00Z',
        },
      ],
      createdAt: '2026-11-15T02:00:00Z',
      updatedAt: '2026-11-15T03:00:00Z',
    },
    {
      id: 'post-2',
      authorId: 'u-mgr-01',
      authorName: 'Trần Lan Anh',
      authorRole: 'MANAGER',
      departmentId: 'dept-tech',
      departmentName: 'Công nghệ',
      category: 'SHARING',
      content: 'Chia sẻ danh sách kiểm tra bảo mật trước khi phát hành phiên bản mới lên hệ thống.',
      pinned: false,
      likeCount: 2,
      likedByMe: true,
      commentCount: 0,
      comments: [],
      createdAt: '2026-11-14T08:00:00Z',
      updatedAt: '2026-11-14T08:00:00Z',
    },
    {
      id: 'post-3',
      authorId: 'u-hr-01',
      authorName: 'Phạm Thu Hương',
      authorRole: 'MANAGER',
      departmentId: 'dept-hr',
      departmentName: 'Nhân sự',
      category: 'KUDOS',
      content: 'Cảm ơn nhóm hạ tầng đã hỗ trợ xử lý kịp thời sự cố mạng nội bộ sáng nay.',
      pinned: false,
      likeCount: 3,
      likedByMe: false,
      commentCount: 0,
      comments: [],
      createdAt: '2026-11-13T09:00:00Z',
      updatedAt: '2026-11-13T09:00:00Z',
    },
  ];

  const files: MockFileRow[] = [
    {
      id: 'f-1',
      key: 'uploads/Hop-dong-dich-vu-2026.pdf',
      displayName: 'Hợp đồng dịch vụ 2026.pdf',
      mimeType: 'application/pdf',
      size: 245_760,
      uploaderName: 'Nguyễn Minh Khôi',
      createdAt: '2026-11-10T04:00:00Z',
    },
    {
      id: 'f-2',
      key: 'uploads/Bang-du-toan-quy-IV.xlsx',
      displayName: 'Bảng dự toán quý IV.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: 128_000,
      uploaderName: 'Phạm Thu Hương',
      createdAt: '2026-11-11T04:00:00Z',
    },
    {
      id: 'f-3',
      key: 'uploads/Quy-trinh-ban-giao.docx',
      displayName: 'Quy trình bàn giao.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 86_400,
      uploaderName: 'Trần Lan Anh',
      createdAt: '2026-11-12T04:00:00Z',
    },
    {
      id: 'f-4',
      key: 'uploads/Cau-hinh-tich-hop.json',
      displayName: 'Cấu hình tích hợp.json',
      mimeType: 'application/json',
      size: 14_336,
      uploaderName: 'Lê Hoàng Nam',
      createdAt: '2026-11-13T04:00:00Z',
    },
  ];

  const notifications: MockNotificationRow[] = [
    {
      id: 'n-1',
      channel: 'SOCKET',
      recipient: me.email,
      recipientId: me.id,
      payload: {
        title: 'Công việc của bạn sắp đến hạn xử lý hôm nay',
        body: 'CV-1041 · Rà soát quy trình vận hành quý IV cần hoàn thành trước 17:30.',
      },
      status: 'SENT',
      attempts: 1,
      readAt: null,
      createdAt: '2026-11-17T02:00:00Z',
    },
    {
      id: 'n-2',
      channel: 'EMAIL',
      recipient: me.email,
      recipientId: me.id,
      payload: {
        title: 'Yêu cầu phê duyệt phân quyền hệ thống',
        body: 'Trần Lan Anh đã gửi yêu cầu duyệt công việc CV-1042.',
      },
      status: 'SENT',
      attempts: 1,
      readAt: null,
      createdAt: '2026-11-16T07:30:00Z',
    },
    {
      id: 'n-3',
      channel: 'VIBER',
      recipient: me.email,
      recipientId: me.id,
      payload: {
        title: 'Cập nhật lịch họp giao ban đầu tuần',
        body: 'Phòng họp A1 lúc 09:00 ngày mai.',
      },
      status: 'SENT',
      attempts: 1,
      readAt: '2026-11-16T08:00:00Z',
      createdAt: '2026-11-15T10:00:00Z',
    },
  ];

  const searchHits: MockSearchHit[] = [
    { id: 'doc-1', title: 'Báo cáo tài chính quý IV', kind: 'Tài liệu', href: '/files' },
    { id: 'doc-2', title: 'Quy trình chấm công nội bộ', kind: 'Quy định', href: '/org?muc=cham-cong' },
    { id: 'doc-3', title: 'Kế hoạch triển khai khách hàng doanh nghiệp', kind: 'Kinh doanh', href: '/crm' },
  ];

  const leaves: MockLeaveRow[] = [
    {
      id: 'leave-seed-1',
      code: 'NP-101',
      userId: 'u-emp-01',
      fromDate: tomorrow,
      toDate: tomorrow,
      days: 1,
      reason: 'Khám sức khỏe định kỳ.',
      type: 'Phép năm',
      status: 'PENDING',
      reviewerId: null,
      rejectionReason: null,
      createdAt: '2026-11-18T08:00:00Z',
      reviewedAt: null,
      user: {
        id: 'u-emp-01',
        name: 'Lê Hoàng Nam',
        email: 'nam.le@qsystem.vn',
        departmentId: 'dept-tech',
      },
      reviewer: null,
    },
    {
      id: 'leave-seed-2',
      code: 'NP-102',
      userId: 'u-mgr-01',
      fromDate: nextWeek,
      toDate: nextWeek,
      days: 1,
      reason: 'Giải quyết việc gia đình.',
      type: 'Phép năm',
      status: 'PENDING',
      reviewerId: null,
      rejectionReason: null,
      createdAt: '2026-11-18T09:00:00Z',
      reviewedAt: null,
      user: {
        id: 'u-mgr-01',
        name: 'Trần Lan Anh',
        email: 'anh.tran@qsystem.vn',
        departmentId: 'dept-tech',
      },
      reviewer: null,
    },
  ];

  const tags: MockTagRow[] = [
    { id: 'tag-urgent', name: 'Khẩn', color: 'red' },
    { id: 'tag-client', name: 'Khách hàng', color: 'blue' },
  ];

  const checklists: Record<string, MockChecklistRow[]> = {
    't-101': [
      { id: 'chk-1', taskId: 't-101', title: 'Kiểm tra biểu mẫu bàn giao', isDone: true, position: 0, convertedTaskId: null },
      { id: 'chk-2', taskId: 't-101', title: 'Đối chiếu số liệu khối vận hành', isDone: false, position: 1, convertedTaskId: null },
    ],
  };

  const dependencies: MockDependencyEdge[] = [
    { id: 'dep-seed-1', taskId: 't-101', dependsOnTaskId: 't-102' },
  ];

  return {
    authenticated: !options?.unauthenticated,
    me,
    departments,
    users,
    leaves,
    tasks,
    tags,
    checklists,
    dependencies,
    customers,
    posts,
    files,
    notifications,
    searchHits,
    searchCalls: 0,
    nextId: 1,
  };
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'NV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

async function readJsonBody<T>(route: Route): Promise<T> {
  const raw = route.request().postData();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

export async function installApiMocks(page: Page, options: MockApiOptions = {}): Promise<MockApiState> {
  const state =
    options.state ??
    createMockApiState({
      role: options.role,
      unauthenticated: options.unauthenticated,
    });

  const baseUrl = test.info().project.use.baseURL || 'http://127.0.0.1:3100';

  if (options.unauthenticated) {
    await page.context().clearCookies();
  } else {
    await page.context().addCookies([
      {
        name: 'refresh_token',
        value: MOCK_REFRESH_TOKEN,
        url: baseUrl,
      },
    ]);
  }

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    const url = new URL(req.url());
    const pathname = url.pathname;

    if (pathname === '/api/notifications/stream' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        body: ': keepalive\n\n',
      });
      return;
    }

    if (pathname === '/api/me' && method === 'GET') {
      if (!state.authenticated) {
        await route.fulfill({
          status: 401,
          json: { code: 'UNAUTHORIZED', message: 'Phiên đăng nhập đã hết hạn.' },
        });
        return;
      }
      await route.fulfill({ status: 200, json: state.me });
      return;
    }

    if (pathname === '/api/me' && method === 'PATCH') {
      const body = await readJsonBody<{ name?: string }>(route);
      const nextName = typeof body.name === 'string' ? body.name.trim() : '';
      if (!nextName) {
        await route.fulfill({
          status: 400,
          json: { code: 'INVALID_INPUT', message: 'Vui lòng nhập họ và tên.' },
        });
        return;
      }
      state.me = { ...state.me, name: nextName };
      await route.fulfill({ status: 200, json: { name: nextName } });
      return;
    }

    if (pathname === '/api/me/password' && method === 'PATCH') {
      const body = await readJsonBody<{ oldPassword?: string; newPassword?: string }>(route);
      if (!body.oldPassword || !body.newPassword || body.newPassword.length < 8) {
        await route.fulfill({
          status: 400,
          json: { code: 'INVALID_INPUT', message: 'Mật khẩu mới cần ít nhất 8 ký tự.' },
        });
        return;
      }
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname === '/api/me/avatar' && method === 'PATCH') {
      const body = await readJsonBody<{ avatarUrl?: string | null }>(route);
      const nextAvatarUrl = body.avatarUrl ?? null;
      state.me = { ...state.me, avatarUrl: nextAvatarUrl };
      await route.fulfill({ status: 200, json: { avatarUrl: nextAvatarUrl } });
      return;
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      if (options.failLogin401) {
        await route.fulfill({
          status: 401,
          json: { code: 'INVALID_CREDENTIALS', message: 'Email hoặc mật khẩu không đúng.' },
        });
        return;
      }
      state.authenticated = true;
      await route.fulfill({
        status: 200,
        headers: {
          'Set-Cookie': `refresh_token=${MOCK_REFRESH_TOKEN}; Path=/; SameSite=Lax`,
        },
        json: { accessToken: 'e2e-access-token-2026' },
      });
      return;
    }

    if (pathname === '/api/auth/refresh' && method === 'POST') {
      if (!state.authenticated) {
        await route.fulfill({
          status: 401,
          json: { code: 'UNAUTHORIZED', message: 'Phiên đăng nhập đã hết hạn.' },
        });
        return;
      }
      await route.fulfill({ status: 200, json: { accessToken: 'e2e-access-token-2026' } });
      return;
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      state.authenticated = false;
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname === '/api/registry' && method === 'GET') {
      await route.fulfill({
        status: 200,
        json: [
          { id: 'qtask', name: 'QTask', description: 'Giao việc và theo dõi tiến độ' },
          { id: 'qhrm', name: 'QHRM', description: 'Nhân sự, phòng ban và chấm công' },
          { id: 'qcrm', name: 'QCRM', description: 'Khách hàng và cơ hội bán hàng' },
          { id: 'qsocial', name: 'QSocial', description: 'Tin tức và trao đổi nội bộ' },
        ],
      });
      return;
    }

    if (pathname === '/api/search' && method === 'GET') {
      state.searchCalls += 1;
      if (options.failSearch503Once && state.searchCalls === 1) {
        await route.fulfill({
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ tìm kiếm tạm gián đoạn.' },
        });
        return;
      }
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const limit = Number(url.searchParams.get('limit') || 20);
      const offset = Number(url.searchParams.get('offset') || 0);
      const filtered = q
        ? state.searchHits.filter((h) => h.title.toLowerCase().includes(q))
        : state.searchHits;
      await route.fulfill({
        status: 200,
        json: {
          hits: filtered.slice(offset, offset + limit),
          total: filtered.length,
          limit,
          offset,
        },
      });
      return;
    }

    if (pathname === '/api/org/work-packages' && method === 'GET') {
      await route.fulfill({ status: 200, json: [] });
      return;
    }

    if (pathname === '/api/org/projects' && method === 'GET') {
      await route.fulfill({
        status: 200,
        json: [
          {
            id: 'proj-core',
            name: 'QSystem Core',
            description: 'Nền tảng quản trị doanh nghiệp',
            workPackages: [],
            tasks: [],
          },
        ],
      });
      return;
    }

    if (pathname === '/api/org/projects' && method === 'POST') {
      const body = await readJsonBody<{ name?: string; description?: string }>(route);
      await route.fulfill({
        status: 201,
        json: {
          id: `proj-${state.nextId++}`,
          name: String(body.name || 'Dự án mới'),
          description: body.description ?? null,
          workPackages: [],
        },
      });
      return;
    }

    if (pathname === '/api/org/events' && method === 'GET') {
      await route.fulfill({ status: 200, json: [] });
      return;
    }

    if (pathname === '/api/org/events' && method === 'POST') {
      const body = await readJsonBody<{ title?: string; startsAt?: string; color?: string }>(route);
      await route.fulfill({
        status: 201,
        json: {
          id: `evt-${state.nextId++}`,
          title: String(body.title || 'Sự kiện'),
          startsAt: body.startsAt || new Date().toISOString(),
          color: body.color || 'blue',
        },
      });
      return;
    }

    if (pathname.startsWith('/api/org/events/') && method === 'DELETE') {
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname === '/api/org/analytics/overview' && method === 'GET') {
      await route.fulfill({
        status: 200,
        json: { totalTasks: state.tasks.length, completedTasks: 1, overdueTasks: 1, members: state.users.length },
      });
      return;
    }

    if (/^\/api\/org\/tasks\/[^/]+\/(comments|history|attachments)$/.test(pathname)) {
      if (method === 'GET') {
        await route.fulfill({ status: 200, json: [] });
        return;
      }
      if (method === 'POST') {
        const body = await readJsonBody<Record<string, unknown>>(route);
        await route.fulfill({
          status: 201,
          json: {
            id: `sub-${state.nextId++}`,
            ...body,
            createdAt: new Date().toISOString(),
            author: { name: state.me.name },
            actor: { name: state.me.name },
          },
        });
        return;
      }
    }

    if (pathname === '/api/org/leaves' && method === 'GET') {
      await route.fulfill({ status: 200, json: state.leaves });
      return;
    }

    if (pathname === '/api/org/leaves' && method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(route);
      const created: MockLeaveRow = {
        id: `leave-${state.nextId++}`,
        code: `NP-${100 + state.nextId}`,
        userId: state.me.id,
        fromDate: String(body.fromDate ?? isoDateOffset(1)),
        toDate: String(body.toDate ?? isoDateOffset(1)),
        days: Number(body.days ?? 1),
        reason: String(body.reason ?? ''),
        type: String(body.type ?? 'Phép năm'),
        status: 'PENDING',
        reviewerId: null,
        rejectionReason: null,
        createdAt: new Date().toISOString(),
        reviewedAt: null,
        user: {
          id: state.me.id,
          name: state.me.name,
          email: state.me.email,
          departmentId: state.me.departmentId,
        },
        reviewer: null,
      };
      state.leaves = [created, ...state.leaves];
      await route.fulfill({ status: 201, json: created });
      return;
    }

    if (pathname.startsWith('/api/org/leaves/') && method === 'PATCH') {
      const id = pathname.replace('/api/org/leaves/', '');
      const body = await readJsonBody<{ status?: 'APPROVED' | 'REJECTED'; rejectionReason?: string }>(route);
      state.leaves = state.leaves.map((item) =>
        item.id === id
          ? {
              ...item,
              status: body.status ?? item.status,
              rejectionReason: body.rejectionReason ?? item.rejectionReason,
              reviewerId: state.me.id,
              reviewer: { id: state.me.id, name: state.me.name },
              reviewedAt: new Date().toISOString(),
            }
          : item,
      );
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    const enrichTask = (task: MockTaskRow): MockTaskRow => {
      const items = state.checklists[task.id] ?? [];
      const checklistTotal = items.length;
      const checklistDone = items.filter((i) => i.isDone).length;
      const children = state.tasks.filter((t) => t.parentTaskId === task.id);
      const subtaskCount = children.length;
      const subtaskDoneCount = children.filter((t) => t.status === 'Hoàn thành').length;
      const blockedByEdges = state.dependencies.filter((d) => d.taskId === task.id);
      const blockedByCount = blockedByEdges.filter((d) => {
        const pre = state.tasks.find((t) => t.id === d.dependsOnTaskId);
        return pre && pre.status !== 'Hoàn thành';
      }).length;
      return {
        ...task,
        checklistTotal,
        checklistDone,
        progress: checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : (task.progress ?? 0),
        subtaskCount,
        subtaskDoneCount,
        blockedByCount,
        tags: task.tags ?? [],
      };
    };

    if (pathname === '/api/org/tags' && method === 'GET') {
      await route.fulfill({ status: 200, json: state.tags });
      return;
    }

    if (pathname === '/api/org/tags' && method === 'POST') {
      const body = await readJsonBody<{ name?: string; color?: MockTagRow['color'] }>(route);
      const tag: MockTagRow = {
        id: `tag-${state.nextId++}`,
        name: String(body.name ?? 'Nhãn mới').trim(),
        color: body.color ?? 'blue',
      };
      state.tags.push(tag);
      await route.fulfill({ status: 201, json: { ok: true, tag } });
      return;
    }

    const tagIdMatch = pathname.match(/^\/api\/org\/tags\/([^/]+)$/);
    if (tagIdMatch) {
      const tagId = decodeURIComponent(tagIdMatch[1]!);
      if (method === 'PATCH') {
        const body = await readJsonBody<{ name?: string; color?: MockTagRow['color'] }>(route);
        const found = state.tags.find((t) => t.id === tagId);
        if (!found) {
          await route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
          return;
        }
        if (body.name) found.name = body.name.trim();
        if (body.color) found.color = body.color;
        await route.fulfill({ status: 200, json: { ok: true, tag: found } });
        return;
      }
      if (method === 'DELETE') {
        state.tags = state.tags.filter((t) => t.id !== tagId);
        state.tasks = state.tasks.map((t) => ({
          ...t,
          tags: (t.tags ?? []).filter((tg) => tg.id !== tagId),
        }));
        await route.fulfill({ status: 200, json: { ok: true, id: tagId } });
        return;
      }
    }

    const checklistBaseMatch = pathname.match(/^\/api\/org\/tasks\/([^/]+)\/checklist$/);
    if (checklistBaseMatch) {
      const taskId = decodeURIComponent(checklistBaseMatch[1]!);
      if (method === 'GET') {
        await route.fulfill({ status: 200, json: state.checklists[taskId] ?? [] });
        return;
      }
      if (method === 'POST') {
        const body = await readJsonBody<{ title?: string; position?: number }>(route);
        const list = state.checklists[taskId] ?? [];
        const item: MockChecklistRow = {
          id: `chk-${state.nextId++}`,
          taskId,
          title: String(body.title ?? '').trim(),
          isDone: false,
          position: body.position ?? list.length,
          convertedTaskId: null,
        };
        state.checklists[taskId] = [...list, item];
        const done = state.checklists[taskId].filter((i) => i.isDone).length;
        const total = state.checklists[taskId].length;
        await route.fulfill({
          status: 201,
          json: { ok: true, item, checklistDone: done, checklistTotal: total, progress: Math.round((done / total) * 100) },
        });
        return;
      }
    }

    const checklistConvertMatch = pathname.match(/^\/api\/org\/tasks\/([^/]+)\/checklist\/([^/]+)\/convert$/);
    if (checklistConvertMatch && method === 'POST') {
      const taskId = decodeURIComponent(checklistConvertMatch[1]!);
      const itemId = decodeURIComponent(checklistConvertMatch[2]!);
      const body = await readJsonBody<{ assigneeId?: string; assigneeName?: string; dueDate?: string; priority?: MockTaskRow['priority'] }>(route);
      const list = state.checklists[taskId] ?? [];
      const item = list.find((i) => i.id === itemId);
      if (!item) {
        await route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
        return;
      }
      const seq = 2000 + state.nextId++;
      const subtask: MockTaskRow = {
        id: `t-sub-${seq}`,
        code: `CV-${seq}`,
        title: item.title,
        assigneeId: body.assigneeId ?? state.me.id,
        assigneeName: body.assigneeName ?? state.me.name,
        dueDate: body.dueDate ?? isoDateOffset(2),
        departmentId: state.me.departmentId,
        status: 'Cần làm',
        version: 1,
        priority: body.priority ?? 'NORMAL',
        parentTaskId: taskId,
      };
      state.tasks.unshift(subtask);
      item.convertedTaskId = subtask.id;
      item.isDone = true;
      const done = list.filter((i) => i.isDone).length;
      const total = list.length;
      await route.fulfill({
        status: 201,
        json: {
          ok: true,
          item,
          subtask: enrichTask(subtask),
          checklistDone: done,
          checklistTotal: total,
          progress: total > 0 ? Math.round((done / total) * 100) : 0,
        },
      });
      return;
    }

    const checklistItemMatch = pathname.match(/^\/api\/org\/tasks\/([^/]+)\/checklist\/([^/]+)$/);
    if (checklistItemMatch) {
      const taskId = decodeURIComponent(checklistItemMatch[1]!);
      const itemId = decodeURIComponent(checklistItemMatch[2]!);
      const list = state.checklists[taskId] ?? [];
      if (method === 'PATCH') {
        const body = await readJsonBody<{ isDone?: boolean; title?: string }>(route);
        const item = list.find((i) => i.id === itemId);
        if (!item) {
          await route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
          return;
        }
        if (typeof body.isDone === 'boolean') item.isDone = body.isDone;
        if (typeof body.title === 'string') item.title = body.title;
        const done = list.filter((i) => i.isDone).length;
        const total = list.length;
        await route.fulfill({
          status: 200,
          json: { ok: true, item, checklistDone: done, checklistTotal: total, progress: total > 0 ? Math.round((done / total) * 100) : 0 },
        });
        return;
      }
      if (method === 'DELETE') {
        state.checklists[taskId] = list.filter((i) => i.id !== itemId);
        const nextList = state.checklists[taskId];
        const done = nextList.filter((i) => i.isDone).length;
        const total = nextList.length;
        await route.fulfill({
          status: 200,
          json: { ok: true, id: itemId, checklistDone: done, checklistTotal: total, progress: total > 0 ? Math.round((done / total) * 100) : 0 },
        });
        return;
      }
    }

    const subtasksMatch = pathname.match(/^\/api\/org\/tasks\/([^/]+)\/subtasks$/);
    if (subtasksMatch && method === 'GET') {
      const taskId = decodeURIComponent(subtasksMatch[1]!);
      const subs = state.tasks.filter((t) => t.parentTaskId === taskId).map(enrichTask);
      await route.fulfill({ status: 200, json: subs });
      return;
    }

    const depsBaseMatch = pathname.match(/^\/api\/org\/tasks\/([^/]+)\/dependencies$/);
    if (depsBaseMatch) {
      const taskId = decodeURIComponent(depsBaseMatch[1]!);
      if (method === 'GET') {
        const blockedBy = state.dependencies
          .filter((d) => d.taskId === taskId)
          .map((d) => {
            const pre = state.tasks.find((t) => t.id === d.dependsOnTaskId);
            return {
              ...d,
              dependsOnTask: pre ? { id: pre.id, code: pre.code, title: pre.title, status: pre.status } : undefined,
            };
          });
        const blocking = state.dependencies
          .filter((d) => d.dependsOnTaskId === taskId)
          .map((d) => {
            const target = state.tasks.find((t) => t.id === d.taskId);
            return {
              ...d,
              task: target ? { id: target.id, code: target.code, title: target.title, status: target.status } : undefined,
            };
          });
        const activeBlockerCount = blockedBy.filter(
          (d) => d.dependsOnTask && d.dependsOnTask.status !== 'Hoàn thành',
        ).length;
        await route.fulfill({ status: 200, json: { blockedBy, blocking, activeBlockerCount } });
        return;
      }
      if (method === 'POST') {
        const body = await readJsonBody<{ dependsOnTaskId?: string }>(route);
        const dependsOnTaskId = String(body.dependsOnTaskId ?? '');
        const reverseExists = state.dependencies.some(
          (d) => d.taskId === dependsOnTaskId && d.dependsOnTaskId === taskId,
        );
        if (dependsOnTaskId === taskId || reverseExists) {
          await route.fulfill({ status: 409, json: { code: 'DEPENDENCY_CYCLE', message: 'Cycle' } });
          return;
        }
        const edge: MockDependencyEdge = { id: `dep-${state.nextId++}`, taskId, dependsOnTaskId };
        state.dependencies.push(edge);
        const pre = state.tasks.find((t) => t.id === dependsOnTaskId);
        await route.fulfill({
          status: 201,
          json: {
            ok: true,
            dependency: {
              ...edge,
              dependsOnTask: pre ? { id: pre.id, code: pre.code, title: pre.title, status: pre.status } : undefined,
            },
          },
        });
        return;
      }
    }

    const depDeleteMatch = pathname.match(/^\/api\/org\/tasks\/([^/]+)\/dependencies\/([^/]+)$/);
    if (depDeleteMatch && method === 'DELETE') {
      const taskId = decodeURIComponent(depDeleteMatch[1]!);
      const dependsOnTaskId = decodeURIComponent(depDeleteMatch[2]!);
      state.dependencies = state.dependencies.filter(
        (d) => !(d.taskId === taskId && d.dependsOnTaskId === dependsOnTaskId),
      );
      await route.fulfill({ status: 200, json: { ok: true, taskId, dependsOnTaskId } });
      return;
    }

    const taskTagsMatch = pathname.match(/^\/api\/org\/tasks\/([^/]+)\/tags$/);
    if (taskTagsMatch && method === 'PUT') {
      const taskId = decodeURIComponent(taskTagsMatch[1]!);
      const body = await readJsonBody<{ tagIds?: string[] }>(route);
      const found = state.tasks.find((t) => t.id === taskId);
      if (!found) {
        await route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
        return;
      }
      const ids = new Set(body.tagIds ?? []);
      found.tags = state.tags.filter((t) => ids.has(t.id));
      await route.fulfill({ status: 200, json: { ok: true, task: enrichTask(found) } });
      return;
    }

    if (pathname === '/api/org/tasks' && method === 'GET') {
      const status = url.searchParams.get('status');
      const departmentId = url.searchParams.get('departmentId');
      const assigneeId = url.searchParams.get('assigneeId');
      const tagId = url.searchParams.get('tagId');
      const blocked = url.searchParams.get('blocked');
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const pageNum = Math.max(1, Number(url.searchParams.get('page') || 1));
      const pageSize = Math.max(1, Number(url.searchParams.get('pageSize') || 50));

      let items = state.tasks.map(enrichTask);
      if (status) items = items.filter((t) => t.status === status);
      if (departmentId) items = items.filter((t) => t.departmentId === departmentId);
      if (assigneeId) items = items.filter((t) => t.assigneeId === assigneeId);
      if (tagId) items = items.filter((t) => (t.tags ?? []).some((tg) => tg.id === tagId));
      if (blocked === 'true') items = items.filter((t) => (t.blockedByCount ?? 0) > 0);
      if (q) {
        items = items.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.code.toLowerCase().includes(q) ||
            t.assigneeName.toLowerCase().includes(q),
        );
      }

      const start = (pageNum - 1) * pageSize;
      await route.fulfill({
        status: 200,
        json: {
          items: items.slice(start, start + pageSize),
          total: items.length,
          page: pageNum,
          pageSize,
        },
      });
      return;
    }

    if (pathname === '/api/org/tasks' && method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(route);
      const seq = 1050 + state.nextId++;
      const tagIds = Array.isArray(body.tagIds) ? (body.tagIds as string[]) : [];
      const newTask: MockTaskRow = {
        id: `t-${seq}`,
        code: `CV-${seq}`,
        title: String(body.title || body.what || 'Công việc mới'),
        assigneeId: typeof body.assigneeId === 'string' ? body.assigneeId : state.me.id,
        assigneeName: String(body.assigneeName || body.who || state.me.name),
        dueDate: String(body.dueDate || body.when || isoDateOffset(2)),
        departmentId: typeof body.departmentId === 'string' ? body.departmentId : state.me.departmentId,
        status: (body.status as MockTaskRow['status']) || 'Đang làm',
        version: 1,
        priority: (body.priority as MockTaskRow['priority']) || 'NORMAL',
        project: typeof body.project === 'string' ? body.project : null,
        description: typeof body.description === 'string' ? body.description : null,
        parentTaskId: typeof body.parentTaskId === 'string' ? body.parentTaskId : null,
        tags: state.tags.filter((t) => tagIds.includes(t.id)),
        recurrenceRule: (body.recurrenceRule as MockTaskRow['recurrenceRule']) ?? null,
        recurrenceEndDate: typeof body.recurrenceEndDate === 'string' ? body.recurrenceEndDate : null,
      };
      state.tasks.unshift(newTask);
      await route.fulfill({ status: 201, json: { ok: true, task: enrichTask(newTask) } });
      return;
    }

    if (pathname.startsWith('/api/org/tasks/') && method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/org/tasks/'.length));
      const body = await readJsonBody<{
        status?: MockTaskRow['status'];
        version?: number;
        recurrenceRule?: MockTaskRow['recurrenceRule'];
        recurrenceEndDate?: string | null;
      }>(route);
      const found = state.tasks.find((t) => t.id === id);
      if (!found) {
        await route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Không tìm thấy công việc.' } });
        return;
      }
      if (body.status) found.status = body.status;
      if (body.recurrenceRule !== undefined) found.recurrenceRule = body.recurrenceRule;
      if (body.recurrenceEndDate !== undefined) found.recurrenceEndDate = body.recurrenceEndDate;
      found.version = (found.version ?? 1) + 1;
      await route.fulfill({ status: 200, json: { ok: true, task: enrichTask(found) } });
      return;
    }

    if (pathname === '/api/org/departments' && method === 'GET') {
      await route.fulfill({ status: 200, json: state.departments });
      return;
    }

    if (pathname === '/api/org/departments' && method === 'POST') {
      const body = await readJsonBody<{ name?: string }>(route);
      const id = `dept-${state.nextId++}`;
      const dept: MockDepartment = {
        id,
        name: String(body.name || 'Phòng ban mới').trim(),
        sampleCount: 0,
      };
      state.departments.push(dept);
      await route.fulfill({ status: 201, json: dept });
      return;
    }

    if (pathname === '/api/org/users' && method === 'GET') {
      await route.fulfill({ status: 200, json: state.users });
      return;
    }

    if (pathname === '/api/org/users' && method === 'POST') {
      const body = await readJsonBody<Partial<MockOrgUser>>(route);
      const seq = state.nextId++;
      const created: MockOrgUser = {
        id: `u-new-${seq}`,
        email: String(body.email || `user${seq}@qsystem.vn`),
        name: String(body.name || 'Nhân sự mới'),
        role: (body.role as Role) || 'EMPLOYEE',
        departmentId: body.departmentId ?? null,
        reportsToId: body.reportsToId ?? null,
        jobTitle: body.jobTitle || 'Chuyên viên',
        statusLabel: 'Đang làm',
        avatarTone: 'indigo',
        employeeCode: `NV-${100 + seq}`,
      };
      state.users.unshift(created);
      await route.fulfill({ status: 201, json: created });
      return;
    }

    if (pathname === '/api/org/crm/customers' && method === 'GET') {
      await route.fulfill({ status: 200, json: { items: state.customers } });
      return;
    }

    if (pathname === '/api/org/crm/customers' && method === 'POST') {
      const body = await readJsonBody<Partial<MockCustomerRow>>(route);
      const seq = 200 + state.nextId++;
      const ownerName = String(body.ownerName || state.me.name);
      const customer: MockCustomerRow = {
        id: `cust-${seq}`,
        code: `KH-${seq}`,
        name: String(body.name || 'Khách hàng mới'),
        email: String(body.email || `contact${seq}@partner.vn`),
        industry: String(body.industry || 'Phần mềm'),
        segment: body.segment === 'individual' ? 'individual' : 'enterprise',
        ownerInitials: initialsOf(ownerName),
        ownerName,
        ownerTone: 'teal',
        stage: body.stage || 'Mới',
        lastContact: body.lastContact || isoDateOffset(0),
      };
      state.customers.unshift(customer);
      await route.fulfill({ status: 201, json: { customer } });
      return;
    }

    if (pathname.startsWith('/api/org/crm/customers/') && method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/org/crm/customers/'.length));
      const body = await readJsonBody<Partial<MockCustomerRow>>(route);
      const found = state.customers.find((c) => c.id === id);
      if (found) {
        if (body.stage) found.stage = body.stage;
        if (body.lastContact) found.lastContact = body.lastContact;
      }
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname.startsWith('/api/org/crm/customers/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/org/crm/customers/'.length));
      state.customers = state.customers.filter((c) => c.id !== id);
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname === '/api/social/saved' && method === 'GET') {
      await route.fulfill({ status: 200, json: [] });
      return;
    }

    if (pathname === '/api/social/hidden' && method === 'GET') {
      await route.fulfill({ status: 200, json: [] });
      return;
    }

    if (pathname.startsWith('/api/social/posts/') && (pathname.endsWith('/save') || pathname.endsWith('/hide')) && method === 'POST') {
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname === '/api/social/posts' && method === 'GET') {
      const category = url.searchParams.get('category');
      const departmentId = url.searchParams.get('departmentId');
      const authorId = url.searchParams.get('authorId');
      const pinnedOnly = url.searchParams.get('pinnedOnly') === 'true';
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();

      let items = [...state.posts];
      if (category) items = items.filter((p) => p.category === category);
      if (departmentId) items = items.filter((p) => p.departmentId === departmentId);
      if (authorId) items = items.filter((p) => p.authorId === authorId);
      if (pinnedOnly) items = items.filter((p) => p.pinned);
      if (q) items = items.filter((p) => p.content.toLowerCase().includes(q) || p.authorName.toLowerCase().includes(q));

      await route.fulfill({
        status: 200,
        json: { items, total: items.length, page: 1, pageSize: 20 },
      });
      return;
    }

    if (pathname === '/api/social/posts' && method === 'POST') {
      const body = await readJsonBody<{ content?: string; category?: SocialCategory; departmentId?: string | null; pinned?: boolean }>(route);
      const seq = state.nextId++;
      const dept = state.departments.find((d) => d.id === body.departmentId);
      const now = new Date().toISOString();
      const post: MockSocialPost = {
        id: `post-new-${seq}`,
        authorId: state.me.id,
        authorName: state.me.name,
        authorRole: state.me.role,
        departmentId: body.departmentId ?? state.me.departmentId,
        departmentName: dept?.name ?? 'Toàn công ty',
        category: body.category ?? 'SHARING',
        content: String(body.content || ''),
        pinned: Boolean(body.pinned),
        likeCount: 0,
        likedByMe: false,
        commentCount: 0,
        comments: [],
        createdAt: now,
        updatedAt: now,
      };
      state.posts.unshift(post);
      await route.fulfill({ status: 201, json: { ok: true, post } });
      return;
    }

    if (pathname.startsWith('/api/social/posts/') && pathname.endsWith('/like') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/social/posts/'.length, -'/like'.length));
      const post = state.posts.find((p) => p.id === id);
      if (!post) {
        await route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Không tìm thấy bài viết.' } });
        return;
      }
      post.likedByMe = !post.likedByMe;
      post.likeCount = Math.max(0, post.likeCount + (post.likedByMe ? 1 : -1));
      await route.fulfill({ status: 200, json: { ok: true, liked: post.likedByMe, post } });
      return;
    }

    if (pathname.startsWith('/api/social/posts/') && pathname.endsWith('/comments') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/social/posts/'.length, -'/comments'.length));
      const body = await readJsonBody<{ content?: string }>(route);
      const post = state.posts.find((p) => p.id === id);
      if (!post) {
        await route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Không tìm thấy bài viết.' } });
        return;
      }
      const comment: MockSocialComment = {
        id: `cmt-${state.nextId++}`,
        postId: post.id,
        authorId: state.me.id,
        authorName: state.me.name,
        authorRole: state.me.role,
        content: String(body.content || ''),
        createdAt: new Date().toISOString(),
      };
      post.comments.push(comment);
      post.commentCount = post.comments.length;
      post.updatedAt = comment.createdAt;
      await route.fulfill({ status: 201, json: { ok: true, comment, post } });
      return;
    }

    if (pathname.startsWith('/api/social/posts/') && method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/social/posts/'.length));
      const body = await readJsonBody<{ content?: string; category?: SocialCategory; pinned?: boolean }>(route);
      const post = state.posts.find((p) => p.id === id);
      if (!post) {
        await route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Không tìm thấy bài viết.' } });
        return;
      }
      if (body.content !== undefined) post.content = body.content;
      if (body.category !== undefined) post.category = body.category;
      if (body.pinned !== undefined) post.pinned = body.pinned;
      post.updatedAt = new Date().toISOString();
      await route.fulfill({ status: 200, json: { ok: true, post } });
      return;
    }

    if (pathname.startsWith('/api/social/posts/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/social/posts/'.length));
      state.posts = state.posts.filter((p) => p.id !== id);
      await route.fulfill({ status: 200, json: { ok: true, id } });
      return;
    }

    if (pathname === '/api/files' && method === 'GET') {
      await route.fulfill({ status: 200, json: state.files });
      return;
    }

    if (pathname === '/api/files/presign' && method === 'POST') {
      const body = await readJsonBody<{ key?: string; mimeType?: string; size?: number }>(route);
      const fileId = `f-up-${state.nextId++}`;
      const key = String(body.key || `uploads/tep-${fileId}.pdf`);
      state.files.unshift({
        id: fileId,
        key,
        displayName: key.split('/').pop() || key,
        mimeType: body.mimeType || 'application/octet-stream',
        size: body.size ?? 1024,
        uploaderName: state.me.name,
        createdAt: new Date().toISOString(),
      });
      await route.fulfill({
        status: 200,
        json: { fileId, uploadUrl: `/api/files/mock-upload/${fileId}` },
      });
      return;
    }

    if (pathname.startsWith('/api/files/mock-upload/') && method === 'PUT') {
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname.startsWith('/api/files/mock-download/') && method === 'GET') {
      await route.fulfill({ status: 200, contentType: 'text/plain', body: 'mock-file-content' });
      return;
    }

    if (pathname.startsWith('/api/files/') && method === 'GET') {
      const id = decodeURIComponent(pathname.slice('/api/files/'.length));
      await route.fulfill({ status: 200, json: { id, url: `/api/files/mock-download/${encodeURIComponent(id)}` } });
      return;
    }

    if (pathname.startsWith('/api/files/') && method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/files/'.length));
      const body = await readJsonBody<{ displayName?: string }>(route);
      const found = state.files.find((f) => f.id === id);
      if (found && body.displayName) {
        found.displayName = body.displayName;
      }
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname.startsWith('/api/files/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/files/'.length));
      state.files = state.files.filter((f) => f.id !== id);
      await route.fulfill({ status: 200, json: { ok: true } });
      return;
    }

    if (pathname === '/api/notifications' && method === 'GET') {
      await route.fulfill({ status: 200, json: state.notifications });
      return;
    }

    if (pathname === '/api/notifications/read-all' && method === 'POST') {
      const readAt = new Date().toISOString();
      let count = 0;
      for (const item of state.notifications) {
        if (!item.readAt) {
          item.readAt = readAt;
          count += 1;
        }
      }
      await route.fulfill({ status: 200, json: { ok: true, count, readAt } });
      return;
    }

    if (pathname.startsWith('/api/notifications/') && pathname.endsWith('/read') && method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/notifications/'.length, -'/read'.length));
      const item = state.notifications.find((n) => n.id === id);
      if (!item) {
        await route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Không tìm thấy thông báo.' } });
        return;
      }
      item.readAt = new Date().toISOString();
      await route.fulfill({ status: 200, json: item });
      return;
    }

    if (
      (pathname === '/api/social/chat/conversations' || pathname === '/api/v1/social/chat/conversations') &&
      method === 'GET'
    ) {
      await route.fulfill({ status: 200, json: { conversations: [] } });
      return;
    }

    if (
      (pathname === '/api/social/chat/friends-presence' || pathname === '/api/v1/social/chat/friends-presence') &&
      method === 'GET'
    ) {
      await route.fulfill({ status: 200, json: { friends: [] } });
      return;
    }

    if (
      (pathname === '/api/v1/auth/sso/providers' || pathname === '/api/auth/sso/providers') &&
      method === 'GET'
    ) {
      await route.fulfill({
        status: 200,
        json: { providers: [], mfa: { totpSupported: true, recoveryCodesSupported: true } },
      });
      return;
    }

    await route.fulfill({
      status: 404,
      json: { code: 'NOT_FOUND', message: `Unhandled mock API route: ${method} ${pathname}` },
    });
  });

  return state;
}
