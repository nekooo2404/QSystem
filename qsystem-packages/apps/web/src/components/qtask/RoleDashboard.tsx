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
  ListChecks,
  RefreshCw,
  Users,
} from 'lucide-react';
import { getHrmAnalyticsDashboard } from '../../lib/adapters/hrm.adapter';
import { getExecutiveDashboard, type ExecutiveDashboardSummary } from '../../lib/adapters/reporting.adapter';
import { apiFetch } from '../../lib/api/client';
import { formatDueDate, getPriorityBadgeVariant, type TaskViewItem } from './TaskDetailContent';
import { roleDashboardStyles } from './role-dashboard.styles';

import {
  formatVnd,
  getPersonaConfig,
  resolvePersona,
  sortActionableTasks,
  type CrmSummary,
  type HrmDashboardSummary,
  type RoleDashboardProps,
} from '../../features/task/types/dashboard-persona';

export type { RoleDashboardProps };

type WidgetStatus = 'idle' | 'loading' | 'ready' | 'error';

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
  departmentType,
  permissions,
  onSelectTask,
  isOverdue,
}: RoleDashboardProps) {
  const persona = resolvePersona({ role, departmentName, departmentType, permissions });
  const config = getPersonaConfig(persona);

  const needsCrm = persona === 'director' || persona === 'sales';
  const needsHrm = persona === 'director' || persona === 'hr';

  // Section 7.2: Track per-widget loading/error states independently — NEVER render 0 on API failure.
  const [crmSummary, setCrmSummary] = React.useState<CrmSummary | null>(null);
  const [crmStatus, setCrmStatus] = React.useState<WidgetStatus>(needsCrm ? 'loading' : 'idle');
  const [hrmSummary, setHrmSummary] = React.useState<HrmDashboardSummary | null>(null);
  const [hrmStatus, setHrmStatus] = React.useState<WidgetStatus>(needsHrm ? 'loading' : 'idle');
  const [executiveSummary, setExecutiveSummary] = React.useState<ExecutiveDashboardSummary | null>(null);
  const [executiveStatus, setExecutiveStatus] = React.useState<WidgetStatus>('loading');

  const loadExecutive = React.useCallback(async () => {
    setExecutiveStatus('loading');
    try {
      const data = await getExecutiveDashboard();
      if (
        !data ||
        !data.tasks ||
        typeof data.tasks.overdue !== 'number' ||
        !data.tasks.byStatus ||
        !Array.isArray(data.alerts) ||
        !Array.isArray(data.actions)
      ) {
        throw new Error('Executive dashboard payload is incomplete');
      }
      setExecutiveSummary(data);
      setExecutiveStatus('ready');
    } catch {
      setExecutiveSummary(null);
      setExecutiveStatus('error');
    }
  }, []);

  const loadCrm = React.useCallback(async () => {
    setCrmStatus('loading');
    try {
      const data = await apiFetch<CrmSummary>('/api/org/crm/summary');
      setCrmSummary(data);
      setCrmStatus('ready');
    } catch {
      setCrmSummary(null);
      setCrmStatus('error');
    }
  }, []);

  const loadHrm = React.useCallback(async () => {
    setHrmStatus('loading');
    try {
      const data = await getHrmAnalyticsDashboard();
      setHrmSummary(data);
      setHrmStatus('ready');
    } catch {
      setHrmSummary(null);
      setHrmStatus('error');
    }
  }, []);

  React.useEffect(() => {
    void loadExecutive();
    if (needsCrm) {
      void loadCrm();
    } else {
      setCrmStatus('idle');
    }
    if (needsHrm) {
      void loadHrm();
    } else {
      setHrmStatus('idle');
    }
  }, [needsCrm, needsHrm, loadCrm, loadHrm, loadExecutive]);

  // Section 7.1: Strictly separate authoritative aggregate counts from UI preview slices.
  const allActionable = sortActionableTasks(tasks, isOverdue);
  const allOverdueTasks = tasks.filter(isOverdue);
  const allApprovalTasks = tasks.filter((task) => task.status === 'Chờ duyệt');
  const allTeamLoad = Array.from(
    tasks.reduce((map, task) => {
      if (task.status === 'Hoàn thành') return map;
      map.set(task.assigneeName, (map.get(task.assigneeName) ?? 0) + 1);
      return map;
    }, new Map<string, number>()),
  ).sort((a, b) => b[1] - a[1]);

  // Authoritative totals for KPIs (prefer server-aggregated statOverdue when provided)
  const parsedStatOverdue = Number(statOverdue);
  const previewOverdueCount =
    Number.isFinite(parsedStatOverdue) && parsedStatOverdue >= allOverdueTasks.length
      ? parsedStatOverdue
      : allOverdueTasks.length;
  const totalOverdueCount = executiveStatus === 'ready' && executiveSummary?.tasks
    ? executiveSummary.tasks.overdue
    : previewOverdueCount;
  const totalApprovalCount = executiveStatus === 'ready' && executiveSummary?.tasks
    ? executiveSummary.tasks.byStatus['Chờ duyệt'] ?? 0
    : allApprovalTasks.length;
  const totalActiveAssigneesCount = allTeamLoad.length;

  // Bounded preview lists for UI cards
  const overduePreview = allOverdueTasks.slice(0, 5);
  const approvalPreview = allApprovalTasks.slice(0, 5);
  const teamLoadPreview = allTeamLoad.slice(0, 4);

  const crmMetricValue = (render: (s: CrmSummary) => string | number): string | number => {
    if (crmStatus === 'loading' || crmStatus === 'error' || !crmSummary) return '—';
    return render(crmSummary);
  };
  const crmMetricNote = (readyNote: string): string =>
    crmStatus === 'error'
      ? 'Chưa tải được dữ liệu'
      : crmStatus === 'loading'
        ? 'Đang tải dữ liệu...'
        : readyNote;

  const hrmMetricValue = (render: (s: HrmDashboardSummary) => string | number): string | number => {
    if (hrmStatus === 'loading' || hrmStatus === 'error' || !hrmSummary) return '—';
    return render(hrmSummary);
  };
  const hrmMetricNote = (readyNote: string): string =>
    hrmStatus === 'error'
      ? 'Chưa tải được dữ liệu'
      : hrmStatus === 'loading'
        ? 'Đang tải dữ liệu...'
        : readyNote;

  const kpis = persona === 'employee'
    ? [
        { id: 'today', label: 'Việc cần làm', value: allActionable.length, note: 'Ưu tiên trong ngày', icon: <ListChecks size={16} aria-hidden="true" />, tone: 'accent' as const },
        { id: 'in-progress', label: 'Đang thực hiện', value: statInProgress, note: 'Đang nằm trong tay bạn', icon: <Clock3 size={16} aria-hidden="true" />, tone: 'info' as const },
        { id: 'done', label: 'Đã hoàn thành', value: statDone, note: `${completionPct}% trong phạm vi hiện tại`, icon: <CheckCircle2 size={16} aria-hidden="true" />, tone: 'success' as const },
        { id: 'overdue', label: 'Quá hạn', value: totalOverdueCount, note: totalOverdueCount > 0 ? 'Cần xử lý trước' : 'Không có cảnh báo', icon: <AlertTriangle size={16} aria-hidden="true" />, tone: totalOverdueCount > 0 ? 'error' as const : 'neutral' as const },
      ]
    : persona === 'manager'
      ? [
          { id: 'approval', label: 'Chờ phê duyệt', value: totalApprovalCount, note: 'Quyết định đang chờ', icon: <FileCheck2 size={16} aria-hidden="true" />, tone: 'warning' as const },
          { id: 'team', label: 'Việc của nhóm', value: statTotal, note: `${totalActiveAssigneesCount} người đang có việc`, icon: <Users size={16} aria-hidden="true" />, tone: 'accent' as const },
          { id: 'progress', label: 'Hoàn thành', value: `${completionPct}%`, note: `${statDone} việc đã xong`, icon: <CheckCircle2 size={16} aria-hidden="true" />, tone: 'success' as const },
          { id: 'risk', label: 'Cảnh báo quá hạn', value: totalOverdueCount, note: totalOverdueCount > 0 ? 'Cần can thiệp' : 'Không có rủi ro', icon: <AlertTriangle size={16} aria-hidden="true" />, tone: totalOverdueCount > 0 ? 'error' as const : 'neutral' as const },
        ]
      : persona === 'sales'
        ? [
            { id: 'pipeline', label: 'Pipeline mở', value: crmMetricValue((s) => formatVnd(s.pipelineCents ? s.pipelineCents / 100 : 0)), note: crmMetricNote('Giá trị theo xác suất'), icon: <CircleDollarSign size={16} aria-hidden="true" />, tone: crmStatus === 'error' ? ('warning' as const) : ('accent' as const) },
            { id: 'deals', label: 'Cơ hội', value: crmMetricValue((s) => s.dealCount ?? 0), note: crmMetricNote('Theo dữ liệu CRM'), icon: <BriefcaseBusiness size={16} aria-hidden="true" />, tone: crmStatus === 'error' ? ('warning' as const) : ('info' as const) },
            { id: 'tasks', label: 'Việc cần làm', value: allActionable.length, note: 'Lịch chăm sóc và follow-up', icon: <ListChecks size={16} aria-hidden="true" />, tone: 'warning' as const },
            { id: 'overdue', label: 'Quá hạn', value: totalOverdueCount, note: totalOverdueCount > 0 ? 'Cần xử lý ngay' : 'Không có cảnh báo', icon: <AlertTriangle size={16} aria-hidden="true" />, tone: totalOverdueCount > 0 ? 'error' as const : 'neutral' as const },
          ]
        : persona === 'hr'
          ? [
              { id: 'profiles', label: 'Ứng viên', value: hrmMetricValue((s) => s.recruitment?.totalCandidates ?? 0), note: hrmMetricNote(`${hrmSummary?.recruitment?.openJobs ?? 0} vị trí đang mở`), icon: <Users size={16} aria-hidden="true" />, tone: hrmStatus === 'error' ? ('warning' as const) : ('accent' as const) },
              { id: 'leave', label: 'Nghỉ phép chờ xử lý', value: hrmMetricValue((s) => s.attendanceAndLeave?.pendingLeaves ?? 0), note: hrmMetricNote('Cần kiểm tra tiếp'), icon: <CalendarCheck size={16} aria-hidden="true" />, tone: 'warning' as const },
              { id: 'onboarding', label: 'Onboarding', value: hrmMetricValue((s) => s.recruitment?.activeOnboardingPlans ?? 0), note: hrmMetricNote('Quy trình đang chạy'), icon: <FileCheck2 size={16} aria-hidden="true" />, tone: hrmStatus === 'error' ? ('warning' as const) : ('info' as const) },
              { id: 'tasks', label: 'Việc nghiệp vụ', value: allActionable.length, note: 'Hồ sơ và quy trình', icon: <ListChecks size={16} aria-hidden="true" />, tone: 'success' as const },
            ]
          : [
              { id: 'performance', label: 'Hiệu suất', value: `${completionPct}%`, note: `${statDone}/${Math.max(1, statTotal)} việc hoàn thành`, icon: <BarChart3 size={16} aria-hidden="true" />, tone: 'accent' as const },
              { id: 'pipeline', label: 'Pipeline', value: crmMetricValue((s) => formatVnd(s.pipelineCents ? s.pipelineCents / 100 : 0)), note: crmMetricNote('Giá trị đang mở'), icon: <CircleDollarSign size={16} aria-hidden="true" />, tone: crmStatus === 'error' ? ('warning' as const) : ('info' as const) },
              { id: 'people-cost', label: 'Chi phí nhân sự', value: hrmMetricValue((s) => formatVnd(s.payroll?.current?.totalGrossVnd)), note: hrmMetricNote('Tổng gross kỳ hiện tại'), icon: <Banknote size={16} aria-hidden="true" />, tone: 'warning' as const },
              { id: 'risk', label: 'Rủi ro dự án', value: totalOverdueCount, note: totalOverdueCount > 0 ? 'Việc quá hạn cần xem' : 'Không có cảnh báo', icon: <AlertTriangle size={16} aria-hidden="true" />, tone: totalOverdueCount > 0 ? 'error' as const : 'neutral' as const },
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

  const listItems =
    persona === 'manager'
      ? approvalPreview
      : persona === 'director'
        ? overduePreview
        : allActionable.slice(0, 5);

  const failedWidgets: Array<{ id: string; label: string; onRetry: () => void }> = [];
  if (needsCrm && crmStatus === 'error') {
    failedWidgets.push({ id: 'crm', label: 'CRM / Doanh thu', onRetry: () => void loadCrm() });
  }
  if (needsHrm && hrmStatus === 'error') {
    failedWidgets.push({ id: 'hrm', label: 'Nhân sự & Bảng lương', onRetry: () => void loadHrm() });
  }
  if (executiveStatus === 'error') {
    failedWidgets.push({ id: 'executive', label: 'Tổng quan điều hành', onRetry: () => void loadExecutive() });
  }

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

      {failedWidgets.length > 0 ? (
        <div
          role="status"
          aria-live="polite"
          {...stylex.props(roleDashboardStyles.executiveItem)}
        >
          <HStack gap={2} vAlign="center">
            <AlertTriangle size={16} aria-hidden="true" />
            <Text size="sm">
              {`Chưa tải được dữ liệu: ${failedWidgets.map((w) => w.label).join(', ')}. Số liệu được ẩn (—) để tránh hiển thị sai 0.`}
            </Text>
          </HStack>
          <HStack gap={2} vAlign="center">
            {failedWidgets.map((w) => (
              <Button
                key={w.id}
                variant="secondary"
                size="sm"
                icon={<RefreshCw size={14} aria-hidden="true" />}
                label={`Thử lại ${w.label}`}
                onClick={w.onRetry}
              />
            ))}
          </HStack>
        </div>
      ) : null}

      {executiveStatus === 'ready' && executiveSummary ? (
        <div {...stylex.props(roleDashboardStyles.executiveGrid)} aria-label="Cảnh báo và hành động cần xử lý">
          <Card padding={5}>
            <VStack gap={0.5}>
              <Heading level={2}>Cảnh báo chủ động</Heading>
              <Text type="supporting" color="secondary">
                Dữ liệu tổng hợp từ backend · phạm vi {executiveSummary.scope === 'COMPANY' ? 'toàn công ty' : executiveSummary.scope === 'DEPARTMENT' ? 'phòng ban' : 'cá nhân'}.
              </Text>
            </VStack>
            <div {...stylex.props(roleDashboardStyles.executiveList)}>
              {executiveSummary.alerts.length === 0 ? (
                <Text type="supporting" color="secondary">Chưa có cảnh báo cần xử lý.</Text>
              ) : executiveSummary.alerts.map((alert) => (
                <Link key={alert.id} href={alert.href} {...stylex.props(roleDashboardStyles.executiveItemLink)}>
                  <div {...stylex.props(roleDashboardStyles.executiveItem)}>
                    <Text>{alert.label}</Text>
                    <Badge variant={alert.severity === 'error' ? 'error' : 'warning'} label={String(alert.count)} />
                  </div>
                </Link>
              ))}
            </div>
          </Card>
          <Card padding={5}>
            <VStack gap={0.5}>
              <Heading level={2}>Hành động cần xử lý</Heading>
              <Text type="supporting" color="secondary">Đi thẳng tới workspace tương ứng để xử lý.</Text>
            </VStack>
            <div {...stylex.props(roleDashboardStyles.executiveList)}>
              {executiveSummary.actions.map((action) => (
                <Link key={action.id} href={action.href} {...stylex.props(roleDashboardStyles.executiveItemLink)}>
                  <div {...stylex.props(roleDashboardStyles.executiveItem)}>
                    <Text>{action.label}</Text>
                    <Badge variant="info" label={String(action.count)} />
                  </div>
                </Link>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      {executiveStatus === 'ready' && executiveSummary?.departments && executiveSummary.departments.length > 0 ? (
        <Card padding={5} role="region" aria-label="Phân bổ theo phòng ban">
          <div {...stylex.props(roleDashboardStyles.panelHeader)}>
            <VStack gap={0.5} xstyle={roleDashboardStyles.panelHeading}>
              <Heading level={2}>Drill-down theo phòng ban</Heading>
              <Text type="supporting" color="secondary">
                Nhấn vào từng phòng ban để kiểm tra nhân sự, khối lượng và các công việc quá hạn.
              </Text>
            </VStack>
            <Button
              as={Link}
              href="/org"
              variant="secondary"
              size="sm"
              label="Xem toàn bộ cơ cấu"
              icon={<ArrowRight size={15} aria-hidden="true" />}
            />
          </div>
          <div {...stylex.props(roleDashboardStyles.executiveList)}>
            {executiveSummary.departments.map((dept) => (
              <Link key={dept.id} href={dept.href} {...stylex.props(roleDashboardStyles.executiveItemLink)}>
                <div {...stylex.props(roleDashboardStyles.executiveItem)}>
                  <VStack gap={0.5}>
                    <Text weight="medium">{dept.name}</Text>
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {`${dept.headcount} nhân sự · ${dept.activeTasks} việc đang mở · hoàn thành ${dept.completionRate}%`}
                    </Text>
                  </VStack>
                  <HStack gap={2} vAlign="center">
                    {dept.overdueTasks > 0 ? (
                      <Badge variant="error" label={`${dept.overdueTasks} quá hạn`} />
                    ) : (
                      <Badge variant="success" label="Đúng tiến độ" />
                    )}
                    <ArrowRight size={15} aria-hidden="true" />
                  </HStack>
                </div>
              </Link>
            ))}
          </div>
        </Card>
      ) : null}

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
                {persona === 'manager'
                  ? `Hiển thị ${teamLoadPreview.length}/${totalActiveAssigneesCount} thành viên theo số việc đang mở.`
                  : 'Tập trung vào tín hiệu có tác động lớn nhất.'}
              </Text>
            </VStack>
          </div>
          {persona === 'manager' ? (
            <div {...stylex.props(roleDashboardStyles.metricList)}>
              {teamLoadPreview.length === 0 ? (
                <Text as="p" type="supporting" color="secondary" xstyle={roleDashboardStyles.empty}>
                  Chưa có dữ liệu khối lượng nhóm.
                </Text>
              ) : (
                teamLoadPreview.map(([name, count]) => (
                  <div key={name} {...stylex.props(roleDashboardStyles.metricRow)}>
                    <Text xstyle={roleDashboardStyles.metricLabel}>{name}</Text>
                    <Text xstyle={roleDashboardStyles.metricValue}>{count}</Text>
                    <ProgressBar
                      value={count}
                      max={Math.max(1, teamLoadPreview[0][1])}
                      label={`Khối lượng của ${name}`}
                      isLabelHidden
                      variant="accent"
                    />
                  </div>
                ))
              )}
            </div>
          ) : (
            <TaskList
              tasks={overduePreview.length > 0 ? overduePreview.slice(0, 3) : allActionable.slice(0, 3)}
              isOverdue={isOverdue}
              onSelectTask={onSelectTask}
            />
          )}
        </Card>
      </div>
    </section>
  );
}
