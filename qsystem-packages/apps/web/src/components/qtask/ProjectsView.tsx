'use client';

import * as React from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { AvatarGroup } from '@astryxdesign/core/AvatarGroup';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Folder,
  FolderKanban,
  LayoutGrid,
  List,
  ListFilter,
  ListTodo,
  Plus,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { ApiError, apiFetch, invalidateApiCache } from '../../lib/api/client';
import { addLocalDaysIso, formatDdMmYyyy } from '../../lib/date';
import { humanizeApiError } from '../../lib/errors/humanize';
import { EmptyState, ErrorState, KpiGrid, PageHeader, WorkspaceSkeleton, toast } from '../ui';
import {
  canUseDevPersistence,
  loadStoredProjects,
  saveStoredProjects,
  type StoredProjectAccent,
  type StoredProjectItem,
  type StoredProjectTab,
} from './qtask.storage';
import { ProjectOperationsPanel, WorkloadPanel } from '../../features/task';
import { qtaskStyles } from './qtask.styles';

type ProjectTab = StoredProjectTab;
type ProjectAccent = StoredProjectAccent;
type ProjectItem = StoredProjectItem;

const FILTER_ALL = '__all__';

const STAGE_FILTER_OPTIONS = [
  { value: FILTER_ALL, label: 'Tất cả giai đoạn' },
  { value: 'Đang triển khai', label: 'Đang triển khai' },
  { value: 'Đang phát triển', label: 'Đang phát triển' },
  { value: 'Sắp hoàn thành', label: 'Sắp hoàn thành' },
  { value: 'Hoàn thành', label: 'Hoàn thành' },
  { value: 'Đã lưu trữ', label: 'Đã lưu trữ' },
];

const ACCENT_OPTIONS: Array<{ value: ProjectAccent; label: string }> = [
  { value: 'amber', label: 'Hổ phách' },
  { value: 'blue', label: 'Xanh dương' },
  { value: 'green', label: 'Xanh lá' },
  { value: 'purple', label: 'Tím' },
];

const ACCENT_STYLE_MAP = {
  amber: qtaskStyles.accentAmber,
  blue: qtaskStyles.accentBlue,
  green: qtaskStyles.accentGreen,
  purple: qtaskStyles.accentPurple,
} as const;

function toAstryxBadgeVariant(variant: ProjectItem['badgeVariant']): BadgeVariant {
  if (variant === 'green') return 'success';
  if (variant === 'amber') return 'warning';
  return 'info';
}

function toProgressVariant(accent: ProjectAccent, progress: number) {
  if (progress >= 85 || accent === 'green') return 'success' as const;
  if (accent === 'amber') return 'warning' as const;
  return 'accent' as const;
}

function formatDdMmOffset(offsetDays: number): string {
  return formatDdMmYyyy(addLocalDaysIso(offsetDays)).slice(0, 5);
}

function toMemberInitials(name?: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getSampleProjectsList(): ProjectItem[] {
  return [
    {
      id: 'proj-core',
      name: 'QSystem Core',
      description: 'Nền tảng quản trị doanh nghiệp',
      accent: 'amber',
      statusLabel: 'Đang triển khai',
      badgeVariant: 'blue',
      progress: 82,
      doneTasks: 12,
      totalTasks: 16,
      members: ['MK', 'LA'],
      category: 'active',
      milestones: [
        { id: 'ms-core-1', title: 'Kiến trúc đa phân hệ & phân quyền', due: formatDdMmOffset(-12), done: true },
        { id: 'ms-core-2', title: 'Đồng bộ thông báo thời gian thực', due: formatDdMmOffset(-3), done: true },
        { id: 'ms-core-3', title: 'Kiểm thử tải & nghiệm thu hệ thống', due: formatDdMmOffset(8), done: false },
      ],
    },
    {
      id: 'proj-qhrm',
      name: 'QHRM Upgrade',
      description: 'Nâng cấp quản trị nhân sự',
      accent: 'blue',
      statusLabel: 'Đang triển khai',
      badgeVariant: 'blue',
      progress: 65,
      doneTasks: 18,
      totalTasks: 28,
      members: ['MK', 'LA'],
      category: 'active',
      milestones: [
        { id: 'ms-qhrm-1', title: 'Chuẩn hóa hồ sơ & hợp đồng nhân sự', due: formatDdMmOffset(-9), done: true },
        { id: 'ms-qhrm-2', title: 'Quy trình duyệt nghỉ phép đa cấp', due: formatDdMmOffset(1), done: true },
        { id: 'ms-qhrm-3', title: 'Bảng công tự động & xuất bảng lương', due: formatDdMmOffset(11), done: false },
      ],
    },
    {
      id: 'proj-qcrm',
      name: 'QCRM V2',
      description: 'Khách hàng và cơ hội bán hàng',
      accent: 'green',
      statusLabel: 'Đang phát triển',
      badgeVariant: 'amber',
      progress: 34,
      doneTasks: 7,
      totalTasks: 21,
      members: ['MK', 'LA'],
      category: 'active',
      milestones: [
        { id: 'ms-qcrm-1', title: 'Nhập dữ liệu khách hàng doanh nghiệp', due: formatDdMmOffset(-7), done: true },
        { id: 'ms-qcrm-2', title: 'Phễu cơ hội & dự báo doanh thu', due: formatDdMmOffset(5), done: false },
        { id: 'ms-qcrm-3', title: 'Lịch sử chăm sóc & nhắc hẹn tự động', due: formatDdMmOffset(13), done: false },
      ],
    },
    {
      id: 'proj-qsocial',
      name: 'QSocial Workspace',
      description: 'Truyền thông nội bộ',
      accent: 'blue',
      statusLabel: 'Sắp hoàn thành',
      badgeVariant: 'green',
      progress: 93,
      doneTasks: 25,
      totalTasks: 27,
      members: ['MK', 'LA'],
      category: 'active',
      milestones: [
        { id: 'ms-qsocial-1', title: 'Bảng tin phòng ban & ghim thông báo', due: formatDdMmOffset(-15), done: true },
        { id: 'ms-qsocial-2', title: 'Bình chọn nhanh & phản hồi bài viết', due: formatDdMmOffset(-5), done: true },
        { id: 'ms-qsocial-3', title: 'Bàn giao hướng dẫn quản trị viên', due: formatDdMmOffset(3), done: false },
      ],
    },
  ];
}

const PROJECT_TABS: { id: ProjectTab; label: string }[] = [
  { id: 'all', label: 'Tất cả dự án' },
  { id: 'active', label: 'Đang thực hiện' },
  { id: 'done', label: 'Hoàn thành' },
  { id: 'archived', label: 'Lưu trữ' },
];

export function ProjectsView() {
  const [skeletonLoading, setSkeletonLoading] = React.useState(process.env.NODE_ENV !== 'test');
  React.useEffect(() => {
    const timer = window.setTimeout(() => setSkeletonLoading(false), 240);
    return () => window.clearTimeout(timer);
  }, []);

  const projectsAvailable = process.env.NODE_ENV === 'test' || canUseDevPersistence();
  const baseSampleProjects = React.useMemo(
    () => (projectsAvailable ? getSampleProjectsList() : []),
    [projectsAvailable],
  );
  const [projects, setProjects] = React.useState<ProjectItem[]>(() => baseSampleProjects);
  const [tab, setTab] = React.useState<ProjectTab>('all');
  const [layout, setLayout] = React.useState<'grid' | 'list'>('list');
  const [showWorkload, setShowWorkload] = React.useState(false);
  const [filterOpen, setFilterOpen] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [selectedProjId, setSelectedProjId] = React.useState<string | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  const [newName, setNewName] = React.useState('');
  const [newDesc, setNewDesc] = React.useState('');
  const [newAccent, setNewAccent] = React.useState<ProjectAccent>('amber');
  const [formError, setFormError] = React.useState('');
  const projNameRef = React.useRef<HTMLInputElement>(null);
  const projPanelId = React.useId();

  React.useEffect(() => {
    if (!canUseDevPersistence()) return;
    const stored = loadStoredProjects();
    if (stored) {
      setProjects(stored);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    apiFetch<
      {
        id: string;
        name: string;
        description: string | null;
        archived?: boolean;
        milestones?: ProjectItem['milestones'];
        workPackages?: { status: string; progress: number }[];
        tasks?: { id: string; status: string; assigneeName?: string | null; dueDate?: string }[];
      }[]
    >('/api/org/projects', { useCache: true })
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        if (rows.length === 0) {
          setLoadError(null);
          if (!canUseDevPersistence()) setProjects([]);
          return;
        }
        setLoadError(null);
        setProjects(
          rows.map((row) => {
            const taskRows = Array.isArray(row.tasks) ? row.tasks : null;
            const pkgs = Array.isArray(row.workPackages) ? row.workPackages : [];
            const totalTasks = taskRows ? taskRows.length : pkgs.length;
            const doneTasks = taskRows
              ? taskRows.filter((t) => t.status === 'Hoàn thành').length
              : pkgs.filter((pkg) => pkg.status === 'COMPLETED').length;
            const progress = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);
            const category: ProjectItem['category'] =
              row.archived ? 'archived' : totalTasks > 0 && progress >= 100 ? 'done' : 'active';
            const statusLabel =
              row.archived ? 'Đã lưu trữ' : totalTasks > 0 && progress >= 100
                ? 'Hoàn thành'
                : progress >= 85
                  ? 'Sắp hoàn thành'
                  : totalTasks > 0
                    ? 'Đang triển khai'
                    : 'Chưa bắt đầu';
            const badgeVariant: ProjectItem['badgeVariant'] =
              taskRows?.some(t => t.status !== 'Hoàn thành' && t.dueDate && t.dueDate < addLocalDaysIso(0)) ? 'amber' : totalTasks > 0 && progress >= 85 ? 'green' : 'blue';
            const memberInitials = taskRows
              ? Array.from(
                  new Set(taskRows.map((t) => toMemberInitials(t.assigneeName)).filter(Boolean)),
                ).slice(0, 4)
              : [];
            return {
              id: row.id,
              name: row.name,
              description: row.description || 'Dự án trong không gian làm việc QSystem',
              accent: 'blue' as ProjectAccent,
              statusLabel,
              badgeVariant,
              progress,
              doneTasks,
              totalTasks,
              members: memberInitials,
              category,
              milestones: row.milestones ?? [],
            } satisfies ProjectItem;
          }),
        );
      })
      .catch(() => {
        if (!active) return;
        if (!canUseDevPersistence()) {
          setLoadError('Không kết nối được máy chủ. Không thể tải danh sách dự án.');
          setProjects([]);
        }
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  const commitProjects = React.useCallback((updater: (prev: ProjectItem[]) => ProjectItem[]) => {
    setProjects((prev) => {
      const next = updater(prev);
      saveStoredProjects(next);
      return next;
    });
  }, []);

  const closeCreateModal = React.useCallback(() => {
    setCreating(false);
    setNewName('');
    setNewDesc('');
    setNewAccent('amber');
    setFormError('');
  }, []);

  const selectedProject = projects.find((proj) => proj.id === selectedProjId) ?? null;
  const closeDetailModal = React.useCallback(() => setSelectedProjId(null), []);

  function bumpProjectProgress(proj: ProjectItem) {
    const nextProgress = Math.min(100, proj.progress + 10);
    const nextDoneTasks = Math.min(
      proj.totalTasks,
      Math.round((nextProgress / 100) * proj.totalTasks),
    );
    const finished = nextProgress >= 100;
    commitProjects((prev) =>
      prev.map((item) =>
        item.id === proj.id
          ? {
              ...item,
              progress: nextProgress,
              doneTasks: nextDoneTasks,
              category: finished ? 'done' : item.category,
              statusLabel: finished
                ? 'Hoàn thành'
                : nextProgress >= 85
                  ? 'Sắp hoàn thành'
                  : item.statusLabel,
              badgeVariant: finished || nextProgress >= 85 ? 'green' : item.badgeVariant,
            }
          : item,
      ),
    );
    toast.success(`Đã cập nhật tiến độ ${proj.name} lên ${nextProgress}%`);
  }

  function toggleProjectComplete(proj: ProjectItem) {
    const markDone = proj.category !== 'done';
    commitProjects((prev) =>
      prev.map((item) =>
        item.id === proj.id
          ? {
              ...item,
              category: markDone ? 'done' : 'active',
              progress: markDone ? 100 : Math.min(item.progress, 90),
              doneTasks: markDone ? item.totalTasks : Math.max(1, item.totalTasks - 2),
              statusLabel: markDone ? 'Hoàn thành' : 'Đang triển khai',
              badgeVariant: markDone ? 'green' : 'blue',
            }
          : item,
      ),
    );
    toast.success(
      markDone ? `Đã hoàn thành dự án ${proj.name}` : `Đã mở lại dự án ${proj.name}`,
    );
  }

  function toggleProjectArchive(proj: ProjectItem) {
    const archive = proj.category !== 'archived';
    commitProjects((prev) =>
      prev.map((item) =>
        item.id === proj.id
          ? {
              ...item,
              category: archive ? 'archived' : 'active',
              statusLabel: archive
                ? 'Đã lưu trữ'
                : item.progress >= 100
                  ? 'Sắp hoàn thành'
                  : 'Đang triển khai',
              badgeVariant: archive ? 'amber' : item.progress >= 85 ? 'green' : 'blue',
            }
          : item,
      ),
    );
    toast.success(
      archive ? `Đã lưu trữ dự án ${proj.name}` : `Đã khôi phục dự án ${proj.name}`,
    );
  }

  function toggleMilestone(projId: string, milestoneId: string) {
    commitProjects((prev) =>
      prev.map((item) =>
        item.id === projId
          ? {
              ...item,
              milestones: item.milestones.map((ms) =>
                ms.id === milestoneId ? { ...ms, done: !ms.done } : ms,
              ),
            }
          : item,
      ),
    );
  }

  const visible = projects.filter((proj) => {
    if (tab === 'active' && proj.category !== 'active') return false;
    if (tab === 'done' && proj.category !== 'done' && proj.progress < 100) return false;
    if (tab === 'archived' && proj.category !== 'archived') return false;
    if (statusFilter && proj.statusLabel !== statusFilter) return false;
    return true;
  });

  const baseActiveCount = projectsAvailable
    ? baseSampleProjects.filter((p) => p.category === 'active').length
    : 0;
  const baseAtRiskCount = projectsAvailable
    ? baseSampleProjects.filter((p) => p.badgeVariant === 'amber' && p.category === 'active').length
    : 0;
  const baseTotalTasks = projectsAvailable
    ? baseSampleProjects.reduce((sum, p) => sum + p.totalTasks, 0)
    : 0;
  const baseDoneTasks = projectsAvailable
    ? baseSampleProjects.reduce((sum, p) => sum + p.doneTasks, 0)
    : 0;

  const nonArchivedCount = projects.filter((p) => p.category !== 'archived').length;
  const activeCount = projects.filter((p) => p.category === 'active').length;
  const currentAtRiskCount = projects.filter(
    (p) => p.badgeVariant === 'amber' && p.category === 'active',
  ).length;
  const currentTotalTasks = projects.reduce((sum, p) => sum + p.totalTasks, 0);
  const currentDoneTasks = projects.reduce((sum, p) => sum + p.doneTasks, 0);

  const activePortfolioCount = projectsAvailable ? Math.max(0, 4 + nonArchivedCount) : nonArchivedCount;
  const attentionCount = projectsAvailable
    ? Math.max(0, 2 + (currentAtRiskCount - baseAtRiskCount))
    : currentAtRiskCount;
  const onTrackCount = Math.max(0, activePortfolioCount - attentionCount);
  const onTrackPct =
    activePortfolioCount === 0 ? 0 : Math.round((onTrackCount / activePortfolioCount) * 100);
  const portfolioTotalTasks = projectsAvailable
    ? Math.max(0, 128 + (currentTotalTasks - baseTotalTasks))
    : currentTotalTasks;
  const portfolioDoneTasks = projectsAvailable
    ? Math.max(0, 93 + (currentDoneTasks - baseDoneTasks))
    : currentDoneTasks;
  const activeNoteCount = projectsAvailable
    ? Math.max(0, 4 + (activeCount - baseActiveCount))
    : activeCount;

  async function handleCreateProject(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setFormError('Vui lòng nhập tên dự án.');
      projNameRef.current?.focus();
      return;
    }
    if (process.env.NODE_ENV !== 'test') {
      try {
        const saved = await apiFetch<{ id: string; name: string; description: string | null }>(
          '/api/org/projects',
          {
            method: 'POST',
            body: JSON.stringify({ name: trimmed, description: newDesc.trim() || undefined }),
            headers: { 'Content-Type': 'application/json' },
          },
        );
        invalidateApiCache('/api/org/projects');
        const created: ProjectItem = {
          id: saved.id,
          name: saved.name,
          description: saved.description || 'Dự án mới trong không gian làm việc QSystem',
          accent: newAccent,
          statusLabel: 'Chưa bắt đầu',
          badgeVariant: 'blue',
          progress: 0,
          doneTasks: 0,
          totalTasks: 0,
          members: [],
          category: 'active',
          milestones: [],
        };
        setProjects((prev) => [created, ...prev]);
        toast.success(`Đã tạo dự án ${created.name}`);
        closeCreateModal();
        return;
      } catch (err) {
        if (!canUseDevPersistence()) {
          toast.error(
            err instanceof ApiError
              ? humanizeApiError(err.code, err.status)
              : 'Không kết nối được máy chủ. Dự án chưa được lưu.',
          );
          return;
        }
      }
    }
    const created: ProjectItem = {
      id: `proj-${Date.now()}`,
      name: trimmed,
      description: newDesc.trim() || 'Dự án mới trong không gian làm việc QSystem',
      accent: newAccent,
      statusLabel: 'Đang triển khai',
      badgeVariant: 'blue',
      progress: 0,
      doneTasks: 0,
      totalTasks: 8,
      members: ['MK', 'LA'],
      category: 'active',
      milestones: [
        { id: `ms-${Date.now()}-1`, title: 'Khởi tạo phạm vi & nhóm phụ trách', due: 'Tuần 1', done: true },
        { id: `ms-${Date.now()}-2`, title: 'Triển khai các hạng mục trọng tâm', due: 'Tuần 2', done: false },
        { id: `ms-${Date.now()}-3`, title: 'Nghiệm thu và bàn giao nội bộ', due: 'Tuần 3', done: false },
      ],
    };
    commitProjects((prev) => [created, ...prev]);
    toast.success(`Đã tạo dự án ${created.name}`);
    closeCreateModal();
  }

  if (showWorkload) return <WorkloadPanel onBack={() => setShowWorkload(false)} />;

  if (skeletonLoading) {
    return (
      <section aria-label="Dự án" {...stylex.props(qtaskStyles.page)}>
        <PageHeader
          title="Dự án"
          subtitle="Tổng quan danh mục dự án, tiến độ và nhóm phụ trách"
        />
        <WorkspaceSkeleton
          kpiCount={4}
          tableTitle="Danh sách dự án"
          tableColumns={['Dự án', 'Giai đoạn', 'Tiến độ', 'Đầu việc']}
          rows={4}
          label="Đang tải danh sách dự án"
        />
      </section>
    );
  }

  if (loadError && projects.length === 0) {
    return (
      <section aria-label="Dự án" {...stylex.props(qtaskStyles.page)}>
        <ErrorState
          title="Không tải được dự án"
          description={loadError}
          onRetry={() => setReloadTick((tick) => tick + 1)}
        />
      </section>
    );
  }

  const filterPopoverContent = (
    <div role="region" aria-label="Bộ lọc dự án" {...stylex.props(qtaskStyles.filterPanel)}>
      <Selector
        label="Giai đoạn"
        size="sm"
        width="100%"
        value={statusFilter || FILTER_ALL}
        options={STAGE_FILTER_OPTIONS}
        onChange={(value) => setStatusFilter(value === FILTER_ALL ? '' : value)}
      />
      <div {...stylex.props(qtaskStyles.filterActions)}>
        <Button
          variant="ghost"
          size="sm"
          label="Đặt lại"
          onClick={() => {
            setStatusFilter('');
            setFilterOpen(false);
          }}
        />
        <Button variant="secondary" size="sm" label="Đóng" onClick={() => setFilterOpen(false)} />
      </div>
    </div>
  );

  return (
    <section aria-label="Dự án" {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title="Dự án"
        subtitle="Tổng quan danh mục dự án, tiến độ và nhóm phụ trách"
        actions={
          <>
            <Button variant="secondary" label="Phân bổ công việc" onClick={() => setShowWorkload(true)} />
            <Popover
              isOpen={filterOpen}
              onOpenChange={setFilterOpen}
              label="Bộ lọc dự án"
              placement="below"
              alignment="end"
              width={260}
              hasLightDismiss={false}
              content={filterOpen ? filterPopoverContent : null}
            >
              <Button
                variant="secondary"
                label="Bộ lọc"
                icon={<ListFilter size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
            </Popover>

            <Button
              variant="primary"
              label="Tạo dự án"
              icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => {
                setFilterOpen(false);
                setCreating(true);
              }}
            />
          </>
        }
      />

      <KpiGrid
        ariaLabel="Chỉ số danh mục dự án"
        items={[
          {
            id: 'active-portfolio',
            label: 'Dự án hoạt động',
            value: activePortfolioCount,
            note: `${activeNoteCount} đang thực hiện`,
            icon: <FolderKanban size={16} strokeWidth={1.6} />,
            tone: 'accent',
          },
          {
            id: 'on-track',
            label: 'Đúng tiến độ',
            value: onTrackCount,
            note: `${onTrackPct}% danh mục`,
            icon: <CheckCircle2 size={16} strokeWidth={1.6} />,
            tone: 'success',
          },
          {
            id: 'attention',
            label: 'Cần chú ý',
            value: attentionCount,
            note: attentionCount > 0 ? 'Có rủi ro trễ hạn' : 'Không có rủi ro trễ hạn',
            icon: <AlertTriangle size={16} strokeWidth={1.6} />,
            tone: attentionCount > 0 ? 'warning' : 'neutral',
          },
          {
            id: 'portfolio-tasks',
            label: 'Công việc dự án',
            value: portfolioTotalTasks,
            note: `Đã hoàn thành ${portfolioDoneTasks}`,
            icon: <ListTodo size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
        ]}
      />

      <div {...stylex.props(qtaskStyles.projToolbar)}>
        <TabList
          value={tab}
          onChange={(nextTab) => setTab(nextTab as ProjectTab)}
          size="sm"
          hasDivider
          role="tablist"
          aria-label="Phân loại dự án"
        >
          {PROJECT_TABS.map((item) => (
            <Tab key={item.id} value={item.id} label={item.label} panelId={projPanelId} />
          ))}
        </TabList>

        <Button
          variant="secondary"
          size="sm"
          label={layout === 'grid' ? 'Lưới' : 'Danh sách'}
          icon={
            layout === 'grid' ? (
              <LayoutGrid size={15} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <List size={15} strokeWidth={1.5} aria-hidden="true" />
            )
          }
          onClick={() => setLayout((cur) => (cur === 'grid' ? 'list' : 'grid'))}
        />
      </div>

      {visible.length === 0 ? (
        <div id={projPanelId} role="tabpanel">
          <EmptyState
            icon={<FolderKanban size={20} strokeWidth={1.6} aria-hidden="true" />}
            title="Chưa có dự án nào trong nhóm này"
            description="Tạo dự án mới để theo dõi tiến độ đầu việc và nhóm phụ trách."
            action={
              <Button
                variant="primary"
                label="Tạo dự án"
                icon={<Plus size={16} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => {
                  setFilterOpen(false);
                  setCreating(true);
                }}
              />
            }
          />
        </div>
      ) : (
        <div
          id={projPanelId}
          role="tabpanel"
          data-layout={layout}
          {...stylex.props(layout === 'grid' ? qtaskStyles.projGrid : qtaskStyles.projGridList)}
        >
          {visible.map((proj) => (
            <Card
              key={proj.id}
              padding={5}
              xstyle={[qtaskStyles.sectionCard, qtaskStyles.clickableCard]}
              onClick={() => setSelectedProjId(proj.id)}
            >
              <div {...stylex.props(qtaskStyles.projCardBody)}>
                <HStack gap={2} hAlign="between" vAlign="center">
                  <span
                    {...stylex.props(qtaskStyles.projectTile, ACCENT_STYLE_MAP[proj.accent])}
                    aria-hidden="true"
                  >
                    <Folder size={16} strokeWidth={1.5} />
                  </span>
                  <Badge variant={toAstryxBadgeVariant(proj.badgeVariant)} label={proj.statusLabel} />
                </HStack>

                <VStack gap={1}>
                  <Heading level={2}>
                    <button
                      type="button"
                      {...stylex.props(qtaskStyles.tableTitleBtn)}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedProjId(proj.id);
                      }}
                    >
                      {proj.name}
                    </button>
                  </Heading>
                  <Text as="p" type="supporting" color="secondary">
                    {proj.description}
                  </Text>
                </VStack>

                <ProgressBar
                  label={`Tiến độ ${proj.name}`}
                  value={proj.progress}
                  max={100}
                  hasValueLabel
                  variant={toProgressVariant(proj.accent, proj.progress)}
                />

                <HStack
                  gap={2}
                  hAlign="between"
                  vAlign="center"
                  xstyle={qtaskStyles.dividerTopBlock}
                >
                  {proj.members.length > 0 ? (
                    <AvatarGroup size="sm" aria-label="Thành viên tham gia">
                      {proj.members.map((memberCode) => (
                        <Avatar key={memberCode} name={memberCode} tooltip={false} />
                      ))}
                    </AvatarGroup>
                  ) : (
                    <Text type="supporting" color="secondary">
                      Chưa phân công
                    </Text>
                  )}
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {`${proj.doneTasks}/${proj.totalTasks} đầu việc`}
                  </Text>
                </HStack>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        isOpen={creating}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeCreateModal();
        }}
        width={520}
        padding={5}
        purpose="form"
      >
        <form
          onSubmit={handleCreateProject}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
              event.preventDefault();
            }
          }}
          noValidate
          {...stylex.props(qtaskStyles.formColumn)}
        >
          <Layout
            header={
              <DialogHeader
                title="Tạo dự án mới"
                subtitle="Khởi tạo dự án và theo dõi tiến độ đầu việc theo nhóm phụ trách"
                onOpenChange={(nextOpen) => {
                  if (!nextOpen) closeCreateModal();
                }}
                hasDivider
              />
            }
            content={
              <LayoutContent padding={5}>
                <VStack gap={4}>
                  <TextInput
                    ref={projNameRef}
                    label="Tên dự án"
                    isRequired
                    width="100%"
                    value={newName}
                    onChange={(value) => {
                      setNewName(value);
                      if (formError) setFormError('');
                    }}
                    placeholder="Ví dụ: QTask Mobile App"
                    status={formError ? { type: 'error', message: formError } : undefined}
                  />

                  <TextInput
                    label="Mô tả ngắn"
                    width="100%"
                    value={newDesc}
                    onChange={setNewDesc}
                    placeholder="Mục tiêu và phạm vi triển khai dự án"
                  />

                  <Selector
                    label="Màu nhận diện"
                    width="100%"
                    value={newAccent}
                    onChange={(value) => setNewAccent(value as ProjectAccent)}
                    options={ACCENT_OPTIONS}
                  />
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <div {...stylex.props(qtaskStyles.modalFooterBar)}>
                  <Button variant="secondary" label="Hủy" onClick={closeCreateModal} />
                  <Button
                    type="submit"
                    variant="primary"
                    label="Tạo dự án"
                    icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </div>
              </LayoutFooter>
            }
          />
        </form>
      </Dialog>

      <Dialog
        isOpen={selectedProject !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeDetailModal();
        }}
        width={projectsAvailable ? 560 : 1100}
        padding={5}
        purpose="info"
      >
        {selectedProject && !projectsAvailable ? (
          <Layout header={<DialogHeader title={selectedProject.name} subtitle={selectedProject.description} onOpenChange={next => { if (!next) closeDetailModal(); }} hasDivider />} content={<LayoutContent padding={4}><ProjectOperationsPanel id={selectedProject.id} onChanged={() => setReloadTick(tick => tick+1)} /></LayoutContent>} />
        ) : selectedProject ? (
          <Layout
            header={
              <DialogHeader
                title={selectedProject.name}
                subtitle={selectedProject.description}
                onOpenChange={(nextOpen) => {
                  if (!nextOpen) closeDetailModal();
                }}
                hasDivider
              />
            }
            content={
              <LayoutContent padding={5}>
                <VStack gap={4}>
                  <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                    <Badge
                      variant={toAstryxBadgeVariant(selectedProject.badgeVariant)}
                      label={selectedProject.statusLabel}
                    />
                    <HStack gap={2} vAlign="center">
                      <AvatarGroup size="sm" aria-label="Thành viên tham gia">
                        {selectedProject.members.map((memberCode) => (
                          <Avatar key={memberCode} name={memberCode} tooltip={false} />
                        ))}
                      </AvatarGroup>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {`${selectedProject.doneTasks}/${selectedProject.totalTasks} đầu việc`}
                      </Text>
                    </HStack>
                  </HStack>

                  <ProgressBar
                    label={`Tiến độ ${selectedProject.name}`}
                    value={selectedProject.progress}
                    max={100}
                    hasValueLabel
                    variant={toProgressVariant(selectedProject.accent, selectedProject.progress)}
                  />

                  <VStack gap={2}>
                    <Text type="label" weight="semibold">
                      Cột mốc chính
                    </Text>
                    {selectedProject.milestones.length > 0 ? (
                      <ul {...stylex.props(qtaskStyles.milestoneList)}>
                        {selectedProject.milestones.map((ms) => (
                          <li key={ms.id} {...stylex.props(qtaskStyles.milestoneItem)}>
                            <button
                              type="button"
                              {...stylex.props(
                                qtaskStyles.milestoneToggle,
                                ms.done && qtaskStyles.milestoneDone,
                              )}
                              data-done={ms.done ? 'true' : 'false'}
                              aria-pressed={ms.done}
                              onClick={() => toggleMilestone(selectedProject.id, ms.id)}
                            >
                              <CheckCircle2
                                size={16}
                                strokeWidth={1.5}
                                {...stylex.props(
                                  ms.done
                                    ? qtaskStyles.milestoneIconDone
                                    : qtaskStyles.milestoneIconPending,
                                )}
                                aria-hidden="true"
                              />
                              <span>{ms.title}</span>
                            </button>
                            <Text type="code" size="sm" color="secondary" hasTabularNumbers>
                              {ms.due}
                            </Text>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Text type="supporting" color="secondary">
                        Chưa có cột mốc nào được thiết lập
                      </Text>
                    )}
                  </VStack>
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <div {...stylex.props(qtaskStyles.projModalActions)}>
                  <HStack gap={2} wrap="wrap">
                    <Button
                      variant="secondary"
                      size="sm"
                      label="+10% tiến độ"
                      icon={<TrendingUp size={15} strokeWidth={1.5} aria-hidden="true" />}
                      isDisabled={selectedProject.progress >= 100}
                      onClick={() => bumpProjectProgress(selectedProject)}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      label={selectedProject.category === 'done' ? 'Mở lại' : 'Hoàn thành'}
                      icon={
                        selectedProject.category === 'done' ? (
                          <RotateCcw size={15} strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <Check size={15} strokeWidth={1.5} aria-hidden="true" />
                        )
                      }
                      onClick={() => toggleProjectComplete(selectedProject)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      label={selectedProject.category === 'archived' ? 'Khôi phục' : 'Lưu trữ'}
                      icon={<Archive size={15} strokeWidth={1.5} aria-hidden="true" />}
                      onClick={() => toggleProjectArchive(selectedProject)}
                    />
                  </HStack>
                  <Button variant="secondary" label="Đóng" onClick={closeDetailModal} />
                </div>
              </LayoutFooter>
            }
          />
        ) : null}
      </Dialog>
    </section>
  );
}
