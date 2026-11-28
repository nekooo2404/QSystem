'use client';

import * as React from 'react';
import Link from 'next/link';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { KpiGrid } from '../ui';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Banknote,
  BriefcaseBusiness,
  CalendarCheck,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  FileCheck2,
  FolderKanban,
  ListChecks,
  MessageCircle,
  Users,
} from 'lucide-react';
import { getHrmAnalyticsDashboard } from '../../lib/adapters/hrm.adapter';
import { apiFetch } from '../../lib/api/client';
import { formatDueDate, getPriorityBadgeVariant, type TaskViewItem } from './TaskDetailContent';
import { roleDashboardStyles } from './role-dashboard.styles';

type DashboardPersona = 'employee' | 'manager' | 'director' | 'hr' | 'sales';

interface CrmSummary {
  pipelineCents?: number;
  wonCents?: number;
  dealCount?: number;
}

interface HrmDashboardSummary {
  payroll?: {
    current?: {
      totalGrossVnd?: number;
      totalNetVnd?: number;
    } | null;
  };
  attendanceAndLeave?: {
    pendingLeaves?: number;
    approvedLeaves?: number;
  };
  recruitment?: {
    openJobs?: number;
    totalCandidates?: number;
    activeOnboardingPlans?: number;
  };
}

export interface RoleDashboardProps {
  tasks: TaskViewItem[];
  statTotal: number;
  statInProgress: number;
  statDone: number;
  statOverdue: string;
  completionPct: number;
  role?: string;
  departmentName?: string | null;
  onSelectTask: (task: TaskViewItem) => void;
  isOverdue: (task: TaskViewItem) => boolean;
}

interface PersonaConfig {
  persona: DashboardPersona;
  label: string;
  title: string;
  subtitle: string;
  badge: string;
  actions: Array<{ label: string; href: string; icon: React.ReactNode }>;
}

function resolvePersona(role?: string, departmentName?: string | null): DashboardPersona {
  const department = (departmentName ?? '').toLocaleLowerCase('vi-VN');
  if (department.includes('nhân sự') || department.includes('hr')) return 'hr';
  if (department.includes('kinh doanh') || department.includes('sales')) return 'sales';
  if (role === 'DIRECTOR') return 'director';
  if (role === 'MANAGER') return 'manager';
  return 'employee';
}

function getPersonaConfig(persona: DashboardPersona): PersonaConfig {
  const base = {
    employee: {
      label: 'Nhịp làm việc cá nhân',
      title: 'Hôm nay của bạn',
      subtitle: 'Tập trung vào việc quan trọng nhất, xử lý ngay tại đúng ngữ cảnh.',
      badge: 'Nhân viên',
      actions: [
        { label: 'Công việc của tôi', href: '/tasks', icon: <ListChecks size={16} aria-hidden="true" /> },
        { label: 'Chấm công', href: '/org?muc=cham-cong', icon: <Clock3 size={16} aria-hidden="true" /> },
        { label: 'Đăng ký nghỉ phép', href: '/org?muc=nghi-phep', icon: <CalendarCheck size={16} aria-hidden="true" /> },
        { label: 'Trao đổi với đồng nghiệp', href: '/social', icon: <MessageCircle size={16} aria-hidden="true" /> },
      ],
    },
    manager: {
      label: 'Nhịp điều hành phòng ban',
      title: 'Bảng điều hành phòng ban',
      subtitle: 'Ưu tiên các việc đang chờ quyết định, phân bổ lại nguồn lực và xử lý rủi ro.',
      badge: 'Trưởng phòng',
      actions: [
        { label: 'Việc chờ phê duyệt', href: '/?view=pending', icon: <FileCheck2 size={16} aria-hidden="true" /> },
        { label: 'Phân bổ nhân sự', href: '/org', icon: <Users size={16} aria-hidden="true" /> },
        { label: 'Tiến độ dự án', href: '/projects', icon: <FolderKanban size={16} aria-hidden="true" /> },
        { label: 'Cảnh báo quá hạn', href: '/?view=overdue', icon: <AlertTriangle size={16} aria-hidden="true" /> },
      ],
    },
    director: {
      label: 'Nhịp điều hành doanh nghiệp',
      title: 'Bức tranh toàn công ty',
      subtitle: 'Nắm hiệu suất, doanh thu, chi phí và rủi ro để ra quyết định trong cùng một workspace.',
      badge: 'Ban giám đốc',
      actions: [
        { label: 'Hiệu suất toàn công ty', href: '/analytics', icon: <BarChart3 size={16} aria-hidden="true" /> },
        { label: 'Doanh thu & pipeline', href: '/crm?muc=bao-cao', icon: <CircleDollarSign size={16} aria-hidden="true" /> },
        { label: 'Chi phí nhân sự', href: '/org?muc=bao-cao', icon: <Banknote size={16} aria-hidden="true" /> },
        { label: 'Rủi ro dự án', href: '/projects', icon: <AlertTriangle size={16} aria-hidden="true" /> },
      ],
    },
    hr: {
      label: 'Nhịp nghiệp vụ nhân sự',
      title: 'Bảng điều hành nhân sự',
      subtitle: 'Theo dõi hồ sơ, quy trình đang xử lý và các mốc nhân sự cần hành động tiếp theo.',
      badge: 'Nhân sự',
      actions: [
        { label: 'Hồ sơ nhân viên', href: '/org', icon: <Users size={16} aria-hidden="true" /> },
        { label: 'Quy trình tuyển dụng', href: '/org?muc=tuyen-dung', icon: <BriefcaseBusiness size={16} aria-hidden="true" /> },
        { label: 'Nghỉ phép chờ xử lý', href: '/org?muc=nghi-phep', icon: <CalendarCheck size={16} aria-hidden="true" /> },
        { label: 'Báo cáo nghiệp vụ', href: '/org?muc=bao-cao', icon: <BarChart3 size={16} aria-hidden="true" /> },
      ],
    },
    sales: {
      label: 'Nhịp nghiệp vụ kinh doanh',
      title: 'Bảng điều hành kinh doanh',
      subtitle: 'Ưu tiên cơ hội gần hạn, lịch chăm sóc và pipeline cần được cập nhật tiếp theo.',
      badge: 'Kinh doanh',
      actions: [
        { label: 'Pipeline', href: '/crm?muc=co-hoi', icon: <CircleDollarSign size={16} aria-hidden="true" /> },
        { label: 'Khách hàng', href: '/crm', icon: <Users size={16} aria-hidden="true" /> },
        { label: 'Liên hệ cần chăm sóc', href: '/crm?muc=lien-he', icon: <MessageCircle size={16} aria-hidden="true" /> },
        { label: 'Báo cáo kinh doanh', href: '/crm?muc=bao-cao', icon: <BarChart3 size={16} aria-hidden="true" /> },
      ],
    },
  } satisfies Record<DashboardPersona, Omit<PersonaConfig, 'persona'>>;
  return { persona, ...base[persona] };
}

function formatVnd(value?: number): string {
  if (!Number.isFinite(value)) return 'Chưa có dữ liệu';
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
    notation: Math.abs(value as number) >= 1_000_000_000 ? 'compact' : 'standard',
  }).format(value as number);
}

function getPriorityWeight(task: TaskViewItem): number {
  if (task.priority === 'Ưu tiên cao') return 3;
  if (task.priority === 'Trung bình') return 2;
  return 1;
}

function sortActionableTasks(tasks: TaskViewItem[], isOverdue: (task: TaskViewItem) => boolean) {
  return tasks
    .filter((task) => task.status !== 'Hoàn thành')
    .sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || getPriorityWeight(b) - getPriorityWeight(a))
    .slice(0, 5);
}

function TaskList({
  tasks,
  isOverdue,
  onSelectTask,
}: {
  tasks: TaskViewItem[];
  isOverdue: (task: TaskViewItem) => boolean;
  onSelectTask: (task: TaskViewItem) => void;
}) {
  if (tasks.length === 0) {
    return (
      <Text as="p" type="supporting" color="secondary" xstyle={roleDashboardStyles.empty}>
        Không có việc cần xử lý trong phạm vi hiện tại.
      </Text>
    );
  }

  return (
    <div {...stylex.props(roleDashboardStyles.panelList)}>
      {tasks.map((task) => (
        <button
          key={task.id}
          type="button"
          {...stylex.props(roleDashboardStyles.listButton)}
          onClick={() => onSelectTask(task)}
        >
          <span {...stylex.props(roleDashboardStyles.listCopy)}>
            <span {...stylex.props(roleDashboardStyles.listTitle)}>{task.title}</span>
            <Text as="span" type="supporting" color="secondary" xstyle={roleDashboardStyles.listMeta}>
              {`${task.code} · ${task.assigneeName} · ${formatDueDate(task.dueDate)}`}
            </Text>
          </span>
          <HStack gap={2} vAlign="center">
            <Badge
              variant={isOverdue(task) ? 'error' : getPriorityBadgeVariant(task.priority)}
              label={isOverdue(task) ? 'Quá hạn' : task.priority ?? 'Trung bình'}
            />
            <ArrowRight size={16} aria-hidden="true" />
          </HStack>
        </button>
      ))}
    </div>
  );
}

export function RoleDashboard({
  tasks,
  statTotal,
  statInProgress,
  statDone,
  statOverdue,
  completionPct,
  role,
  departmentName,
  onSelectTask,
  isOverdue,
}: RoleDashboardProps) {
  const persona = resolvePersona(role, departmentName);
  const config = getPersonaConfig(persona);
  const [crmSummary, setCrmSummary] = React.useState<CrmSummary | null>(null);
  const [hrmSummary, setHrmSummary] = React.useState<HrmDashboardSummary | null>(null);
  const [summaryPending, setSummaryPending] = React.useState(persona === 'director' || persona === 'hr' || persona === 'sales');

  React.useEffect(() => {
    const needsCrm = persona === 'director' || persona === 'sales';
    const needsHrm = persona === 'director' || persona === 'hr';
    if (!needsCrm && !needsHrm) {
      setSummaryPending(false);
      return;
    }

    let active = true;
    setSummaryPending(true);
    const requests: Array<Promise<unknown>> = [];
    if (needsCrm) requests.push(apiFetch<CrmSummary>('/api/org/crm/summary'));
    if (needsHrm) requests.push(getHrmAnalyticsDashboard());

    void Promise.allSettled(requests).then((results) => {
      if (!active) return;
      let resultIndex = 0;
      if (needsCrm) {
        const result = results[resultIndex++];
        if (result?.status === 'fulfilled') setCrmSummary(result.value as CrmSummary);
      }
      if (needsHrm) {
        const result = results[resultIndex++];
        if (result?.status === 'fulfilled') setHrmSummary(result.value as HrmDashboardSummary);
      }
      setSummaryPending(false);
    });

    return () => {
      active = false;
    };
  }, [persona]);

  const actionable = sortActionableTasks(tasks, isOverdue);
  const overdueTasks = tasks.filter(isOverdue).slice(0, 5);
  const approvalTasks = tasks.filter((task) => task.status === 'Chờ duyệt').slice(0, 5);
  const teamLoad = Array.from(
    tasks.reduce((map, task) => {
      if (task.status === 'Hoàn thành') return map;
      map.set(task.assigneeName, (map.get(task.assigneeName) ?? 0) + 1);
      return map;
    }, new Map<string, number>()),
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  const kpis = persona === 'employee'
    ? [
        { id: 'today', label: 'Việc cần làm', value: actionable.length, note: 'Ưu tiên trong ngày', icon: <ListChecks size={16} aria-hidden="true" />, tone: 'accent' as const },
        { id: 'in-progress', label: 'Đang thực hiện', value: statInProgress, note: 'Đang nằm trong tay bạn', icon: <Clock3 size={16} aria-hidden="true" />, tone: 'info' as const },
        { id: 'done', label: 'Đã hoàn thành', value: statDone, note: `${completionPct}% trong phạm vi hiện tại`, icon: <CheckCircle2 size={16} aria-hidden="true" />, tone: 'success' as const },
        { id: 'overdue', label: 'Quá hạn', value: Number(statOverdue) || 0, note: Number(statOverdue) > 0 ? 'Cần xử lý trước' : 'Không có cảnh báo', icon: <AlertTriangle size={16} aria-hidden="true" />, tone: Number(statOverdue) > 0 ? 'error' as const : 'neutral' as const },
      ]
    : persona === 'manager'
      ? [
          { id: 'approval', label: 'Chờ phê duyệt', value: approvalTasks.length, note: 'Quyết định đang chờ', icon: <FileCheck2 size={16} aria-hidden="true" />, tone: 'warning' as const },
          { id: 'team', label: 'Việc của nhóm', value: statTotal, note: `${teamLoad.length} người đang có việc`, icon: <Users size={16} aria-hidden="true" />, tone: 'accent' as const },
          { id: 'progress', label: 'Hoàn thành', value: `${completionPct}%`, note: `${statDone} việc đã xong`, icon: <CheckCircle2 size={16} aria-hidden="true" />, tone: 'success' as const },
          { id: 'risk', label: 'Cảnh báo quá hạn', value: overdueTasks.length, note: overdueTasks.length > 0 ? 'Cần can thiệp' : 'Không có rủi ro', icon: <AlertTriangle size={16} aria-hidden="true" />, tone: overdueTasks.length > 0 ? 'error' as const : 'neutral' as const },
        ]
      : persona === 'sales'
        ? [
            { id: 'pipeline', label: 'Pipeline mở', value: summaryPending ? '—' : formatVnd(crmSummary?.pipelineCents ? crmSummary.pipelineCents / 100 : undefined), note: 'Giá trị theo xác suất', icon: <CircleDollarSign size={16} aria-hidden="true" />, tone: 'accent' as const },
            { id: 'deals', label: 'Cơ hội', value: summaryPending ? '—' : crmSummary?.dealCount ?? 0, note: 'Theo dữ liệu CRM', icon: <BriefcaseBusiness size={16} aria-hidden="true" />, tone: 'info' as const },
            { id: 'tasks', label: 'Việc cần làm', value: actionable.length, note: 'Lịch chăm sóc và follow-up', icon: <ListChecks size={16} aria-hidden="true" />, tone: 'warning' as const },
            { id: 'overdue', label: 'Quá hạn', value: overdueTasks.length, note: overdueTasks.length > 0 ? 'Cần xử lý ngay' : 'Không có cảnh báo', icon: <AlertTriangle size={16} aria-hidden="true" />, tone: overdueTasks.length > 0 ? 'error' as const : 'neutral' as const },
          ]
        : persona === 'hr'
          ? [
              { id: 'profiles', label: 'Ứng viên', value: summaryPending ? '—' : hrmSummary?.recruitment?.totalCandidates ?? 0, note: `${hrmSummary?.recruitment?.openJobs ?? 0} vị trí đang mở`, icon: <Users size={16} aria-hidden="true" />, tone: 'accent' as const },
              { id: 'leave', label: 'Nghỉ phép chờ xử lý', value: summaryPending ? '—' : hrmSummary?.attendanceAndLeave?.pendingLeaves ?? 0, note: 'Cần kiểm tra tiếp', icon: <CalendarCheck size={16} aria-hidden="true" />, tone: 'warning' as const },
              { id: 'onboarding', label: 'Onboarding', value: summaryPending ? '—' : hrmSummary?.recruitment?.activeOnboardingPlans ?? 0, note: 'Quy trình đang chạy', icon: <FileCheck2 size={16} aria-hidden="true" />, tone: 'info' as const },
              { id: 'tasks', label: 'Việc nghiệp vụ', value: actionable.length, note: 'Hồ sơ và quy trình', icon: <ListChecks size={16} aria-hidden="true" />, tone: 'success' as const },
            ]
          : [
              { id: 'performance', label: 'Hiệu suất', value: `${completionPct}%`, note: `${statDone}/${Math.max(1, statTotal)} việc hoàn thành`, icon: <BarChart3 size={16} aria-hidden="true" />, tone: 'accent' as const },
              { id: 'pipeline', label: 'Pipeline', value: summaryPending ? '—' : formatVnd(crmSummary?.pipelineCents ? crmSummary.pipelineCents / 100 : undefined), note: 'Giá trị đang mở', icon: <CircleDollarSign size={16} aria-hidden="true" />, tone: 'info' as const },
              { id: 'people-cost', label: 'Chi phí nhân sự', value: summaryPending ? '—' : formatVnd(hrmSummary?.payroll?.current?.totalGrossVnd), note: 'Tổng gross kỳ hiện tại', icon: <Banknote size={16} aria-hidden="true" />, tone: 'warning' as const },
              { id: 'risk', label: 'Rủi ro dự án', value: overdueTasks.length, note: overdueTasks.length > 0 ? 'Việc quá hạn cần xem' : 'Không có cảnh báo', icon: <AlertTriangle size={16} aria-hidden="true" />, tone: overdueTasks.length > 0 ? 'error' as const : 'neutral' as const },
            ];

  const listTitle = persona === 'employee'
    ? 'Việc cần làm ngay'
    : persona === 'manager'
      ? 'Quyết định cần xử lý'
      : persona === 'sales'
        ? 'Hoạt động cần tiếp nối'
        : persona === 'hr'
          ? 'Quy trình cần tiếp nối'
          : 'Tín hiệu cần xem';

  const listItems = persona === 'manager' ? approvalTasks : persona === 'director' ? overdueTasks : actionable;

  return (
    <section aria-label={`Bảng điều hành ${config.badge}`} {...stylex.props(roleDashboardStyles.page)}>
      <Card padding={5} xstyle={roleDashboardStyles.hero}>
        <div {...stylex.props(roleDashboardStyles.heroHeader)}>
          <VStack gap={1} xstyle={roleDashboardStyles.heroCopy}>
            <Text as="p" xstyle={roleDashboardStyles.heroKicker}>{config.label}</Text>
            <Heading level={2} xstyle={roleDashboardStyles.heroTitle}>{config.title}</Heading>
            <Text as="p" type="supporting" color="secondary" xstyle={roleDashboardStyles.heroSubtitle}>
              {config.subtitle}
            </Text>
          </VStack>
          <Badge variant="info" label={config.badge} xstyle={roleDashboardStyles.heroBadge} />
        </div>
        <div {...stylex.props(roleDashboardStyles.actionGrid)}>
          {config.actions.map((action) => (
            <Button
              key={action.href}
              as={Link}
              href={action.href}
              variant="secondary"
              size="sm"
              icon={action.icon}
              label={action.label}
              xstyle={roleDashboardStyles.actionButton}
            />
          ))}
        </div>
      </Card>

      <KpiGrid ariaLabel={`Chỉ số ${config.badge}`} items={kpis} />

      <div {...stylex.props(roleDashboardStyles.contentGrid)}>
        <Card padding={5} xstyle={roleDashboardStyles.panel}>
          <div {...stylex.props(roleDashboardStyles.panelHeader)}>
            <VStack gap={0.5} xstyle={roleDashboardStyles.panelHeading}>
              <Heading level={2}>{listTitle}</Heading>
              <Text type="supporting" color="secondary">
                Chọn một dòng để mở chi tiết mà không rời khỏi danh sách.
              </Text>
            </VStack>
            <Button
              as={Link}
              href={persona === 'manager' ? '/?view=pending' : persona === 'director' ? '/projects' : '/tasks'}
              variant="secondary"
              size="sm"
              label="Mở danh sách"
              icon={<ArrowRight size={15} aria-hidden="true" />}
            />
          </div>
          <TaskList tasks={listItems} isOverdue={isOverdue} onSelectTask={onSelectTask} />
        </Card>

        <Card padding={5} xstyle={roleDashboardStyles.panel}>
          <div {...stylex.props(roleDashboardStyles.panelHeader)}>
            <VStack gap={0.5} xstyle={roleDashboardStyles.panelHeading}>
              <Heading level={2}>{persona === 'manager' ? 'Khối lượng nhóm' : 'Việc quan trọng nhất'}</Heading>
              <Text type="supporting" color="secondary">
                {persona === 'manager' ? 'Sắp xếp nguồn lực theo số việc đang mở.' : 'Tập trung vào tín hiệu có tác động lớn nhất.'}
              </Text>
            </VStack>
          </div>
          {persona === 'manager' ? (
            <div {...stylex.props(roleDashboardStyles.metricList)}>
              {teamLoad.length === 0 ? (
                <Text as="p" type="supporting" color="secondary" xstyle={roleDashboardStyles.empty}>
                  Chưa có dữ liệu khối lượng nhóm.
                </Text>
              ) : (
                teamLoad.map(([name, count]) => (
                  <div key={name} {...stylex.props(roleDashboardStyles.metricRow)}>
                    <Text xstyle={roleDashboardStyles.metricLabel}>{name}</Text>
                    <Text xstyle={roleDashboardStyles.metricValue}>{count}</Text>
                    <ProgressBar
                      value={count}
                      max={Math.max(1, teamLoad[0][1])}
                      label={`Khối lượng của ${name}`}
                      isLabelHidden
                      variant="accent"
                    />
                  </div>
                ))
              )}
            </div>
          ) : (
            <TaskList tasks={overdueTasks.length > 0 ? overdueTasks.slice(0, 3) : actionable.slice(0, 3)} isOverdue={isOverdue} onSelectTask={onSelectTask} />
          )}
        </Card>
      </div>
    </section>
  );
}
