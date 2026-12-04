'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@astryxdesign/core/SegmentedControl';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  AlertTriangle,
  Bookmark,
  Check,
  CheckSquare,
  Clock,
  Columns3,
  Download,
  Eye,
  Flag,
  GitBranch,
  LayoutGrid,
  List,
  ListFilter,
  ListTodo,
  Plus,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConfirmDialog,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  WorkspaceSkeleton,
  toast,
} from '../ui';
import { CreateTaskModal } from './CreateTaskModal';
import { qtaskStyles } from './qtask.styles';
import { TaskDetailDrawer, type TaskViewItem } from './TaskDetailContent';
import { TaskSummaryStrip } from './TaskSummaryStrip';
import { TaskFilterPopover } from '../../features/task/components/TaskFilterPopover';
import { TaskListCollection } from '../../features/task/components/TaskListCollection';
import { useTaskWorkspace } from '../../features/task/hooks/useTaskWorkspace';
import {
  isOverdue,
  VIEWS,
  type QTaskWorkspaceProps,
  type ViewId,
} from '../../features/task/types/task-workspace.types';

export type { QTaskWorkspaceProps };

const MyTasksView = dynamic(
  () => import('./MyTasksView').then((mod) => mod.MyTasksView),
  { loading: () => <LoadingSkeleton rows={6} label="Đang tải công việc của tôi" /> },
);

const QTaskOverview = dynamic(
  () => import('./QTaskOverview').then((mod) => mod.QTaskOverview),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải tổng quan công việc" /> },
);

const TagManagementDialog = dynamic(
  () => import('./TagManagementDialog').then((mod) => mod.TagManagementDialog),
  { loading: () => null },
);

export function QTaskWorkspace({ initialView }: QTaskWorkspaceProps) {
  if (initialView === 'mine') {
    return <MyTasksView />;
  }
  return <AllTasksWorkspace initialView={initialView} />;
}

function AllTasksWorkspace({ initialView }: { initialView?: ViewId }) {
  const ws = useTaskWorkspace(initialView);
  const [saveFilterOpen, setSaveFilterOpen] = React.useState(false);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const [filterNameDraft, setFilterNameDraft] = React.useState('');
  const [filterNameError, setFilterNameError] = React.useState('');
  const [tableDensity, setTableDensity] = React.useState<'compact' | 'balanced' | 'spacious'>('balanced');

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem('qsystem:task:density');
      if (saved === 'compact' || saved === 'balanced' || saved === 'spacious') {
        setTableDensity(saved);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleDensityChange = React.useCallback((next: 'compact' | 'balanced' | 'spacious') => {
    setTableDensity(next);
    try {
      window.localStorage.setItem('qsystem:task:density', next);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const buildRowMenuItems = React.useCallback(
    (task: TaskViewItem): DropdownMenuOption[] => [
      {
        id: 'view',
        label: 'Xem chi tiết',
        icon: <Eye size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => ws.setSelectedId(task.id),
      },
      {
        id: 'toggle-done',
        label: task.status === 'Hoàn thành' ? 'Mở lại việc' : 'Hoàn thành',
        icon: <Check size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => {
          void ws.changeStatus(task, task.status === 'Hoàn thành' ? 'Đang làm' : 'Hoàn thành');
        },
      },
      {
        id: 'priority',
        label: 'Chuyển ưu tiên',
        icon: <Flag size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => ws.cyclePriority(task),
      },
      { type: 'divider' },
      {
        id: 'delete',
        label: 'Xóa',
        variant: 'destructive',
        icon: <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => ws.removeTask(task),
      },
    ],
    [ws],
  );

  const softGuardDialog = (
    <ConfirmDialog
      open={ws.softGuardPending !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) ws.setSoftGuardPending(null);
      }}
      title="Công việc đang bị chặn bởi đầu việc tiên quyết"
      description={
        ws.softGuardPending
          ? `Công việc ${ws.softGuardPending.task.code} vẫn còn ${ws.softGuardPending.task.blockedByCount ?? 0} đầu việc tiên quyết chưa hoàn thành. Bạn có chắc muốn chuyển sang "${ws.softGuardPending.nextStatus}" không?`
          : ''
      }
      confirmLabel={
        ws.softGuardPending ? `Vẫn chuyển sang ${ws.softGuardPending.nextStatus}` : 'Tiếp tục'
      }
      cancelLabel="Hủy"
      destructive={false}
      onConfirm={() => {
        const pending = ws.softGuardPending;
        ws.setSoftGuardPending(null);
        if (pending) {
          void ws.changeStatus(pending.task, pending.nextStatus, true);
        }
      }}
    />
  );

  const taskDetailDrawer = (
    <TaskDetailDrawer
      task={ws.selected}
      departmentName={
        ws.selected ? ws.departmentName(ws.selected.departmentId, ws.selected.departmentName) : 'Nhân sự'
      }
      pending={ws.selected ? ws.pendingIds.has(ws.selected.id) : false}
      onClose={() => ws.setSelectedId(null)}
      onStatusChange={(status) => {
        if (ws.selected) void ws.changeStatus(ws.selected, status);
      }}
      onComplete={() => {
        if (ws.selected) void ws.changeStatus(ws.selected, 'Hoàn thành');
      }}
      currentUserName={ws.me.name ?? ws.sessionMe?.name ?? 'Thành viên'}
      allTasks={ws.tasks}
      people={ws.people}
      tags={ws.tags}
      onSelectTask={(id) => ws.setSelectedId(id)}
      onTaskUpdated={(patch, taskId) => {
        const targetId = taskId ?? ws.selected?.id;
        if (targetId) ws.applyTaskStatsPatch(targetId, patch);
      }}
      onSubtaskCreated={ws.handleSubtaskCreated}
    />
  );

  const createTaskModal = ws.canAssignTasks ? (
    <CreateTaskModal
      open={ws.creating}
      onOpenChange={ws.closeModal}
      people={ws.people}
      tags={ws.tags}
      currentUser={{ id: ws.sessionMe?.id ?? ws.me.id, role: ws.effectiveRole }}
      onCreated={(task) => {
        ws.upsert(task);
        ws.setServerTotal((prev) => (prev !== null ? prev + 1 : prev));
        ws.refreshAnalyticsOverview();
        window.dispatchEvent(new CustomEvent('qsystem:task-created'));
        toast.success(`Đã giao việc ${task.code} cho ${task.assigneeName}`);
      }}
    />
  ) : null;

  if (ws.isOverview) {
    return (
      <>
        <div {...stylex.props(qtaskStyles.splitBody)}>
          <div {...stylex.props(qtaskStyles.splitMain)}>
            <QTaskOverview
              tasks={ws.tasks}
              statTotal={ws.statTotal}
              statInProgress={ws.statInProgress}
              statDone={ws.statDone}
              statOverdue={ws.statOverdue}
              completionPct={ws.completionPct}
              onCreateTask={ws.canAssignTasks ? () => ws.setCreating(true) : undefined}
              onSelectTask={(task) => ws.setSelectedId(task.id)}
              isOverdue={isOverdue}
              role={ws.effectiveRole}
              departmentName={ws.sessionMe?.departmentName}
              departmentType={ws.sessionMe?.departmentType}
              permissions={ws.sessionMe?.permissions}
            />
          </div>
          {taskDetailDrawer}
        </div>
        {createTaskModal}
        {softGuardDialog}
      </>
    );
  }

  const isOverdueView = ws.view === 'overdue';
  const pageTitle = isOverdueView ? 'Công việc quá hạn' : 'Tất cả công việc';
  const pageSubtitle = isOverdueView
    ? 'Danh sách việc đã quá hạn cần xử lý ưu tiên.'
    : 'Xem, tìm kiếm và cập nhật tiến độ công việc tại đây.';
  const overdueNum = Number(ws.statOverdue);
  const activeFilterCount =
    (ws.filters.status ? 1 : 0) +
    (ws.filters.project ? 1 : 0) +
    (ws.filters.assigneeId ? 1 : 0) +
    (ws.filters.tagId ? 1 : 0) +
    (ws.filters.blocked !== undefined ? 1 : 0);

  if (ws.initialLoading) {
    return (
      <section aria-label={pageTitle} {...stylex.props(qtaskStyles.page)}>
        <PageHeader title={pageTitle} subtitle={pageSubtitle} />
        <WorkspaceSkeleton
          kpiCount={4}
          tableTitle="Danh sách công việc"
          tableColumns={['Mã', 'Công việc', 'Dự án', 'Phụ trách', 'Thời hạn', 'Trạng thái']}
          rows={5}
          label="Đang tải danh sách công việc"
        />
      </section>
    );
  }

  return (
    <section aria-label={pageTitle} {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title={pageTitle}
        subtitle={pageSubtitle}
        badge={ws.usingSample ? { label: 'Dữ liệu mẫu', variant: 'warning' } : undefined}
        actions={
          <>
            {isOverdueView ? (
              <Button
                variant="secondary"
                label="Tất cả công việc"
                icon={<ListTodo size={16} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => ws.changeView('all')}
              />
            ) : null}
            <Link href="/workflow">
              <Button
                variant="secondary"
                label="Luồng công việc"
                icon={<GitBranch size={15} strokeWidth={1.6} aria-hidden="true" />}
              />
            </Link>
            {ws.canAssignTasks ? (
              <Button
                variant="primary"
                label="Giao việc"
                icon={<Plus size={16} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => {
                  ws.setFilterOpen(false);
                  setOptionsOpen(false);
                  ws.setCreating(true);
                }}
              />
            ) : null}
          </>
        }
      />

      <TaskSummaryStrip
        ariaLabel="Chỉ số công việc"
        items={[
          {
            id: 'total',
            label: 'Tổng công việc',
            value: ws.statTotal,
            note: 'Toàn bộ công việc',
            icon: <ListTodo size={16} strokeWidth={1.6} />,
            tone: 'accent',
          },
          {
            id: 'in-progress',
            label: 'Đang thực hiện',
            value: ws.statInProgress,
            note:
              ws.statInProgress === 0
                ? 'Chưa có việc đang xử lý'
                : `Chiếm ${ws.statTotal > 0 ? Math.round((ws.statInProgress / ws.statTotal) * 100) : 0}% tổng số`,
            icon: <Clock size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
          {
            id: 'done',
            label: 'Hoàn thành',
            value: ws.statDone,
            note: `Tỷ lệ hoàn thành ${ws.completionPct}%`,
            icon: <CheckSquare size={16} strokeWidth={1.6} />,
            tone: 'success',
          },
          {
            id: 'overdue',
            label: 'Quá hạn',
            value: ws.statOverdue,
            note: overdueNum > 0 ? 'Cần ưu tiên xử lý' : 'Không có việc quá hạn',
            icon: <AlertTriangle size={16} strokeWidth={1.6} />,
            tone: overdueNum > 0 ? 'error' : 'neutral',
          },
        ]}
      />

      {ws.loadError ? (
        <ErrorState
          title="Không tải được công việc"
          description={ws.loadError}
          onRetry={ws.retryLoad}
        />
      ) : null}

      <div {...stylex.props(qtaskStyles.splitBody)}>
        <div {...stylex.props(qtaskStyles.splitMain)}>
          <Card padding={0} xstyle={qtaskStyles.sectionCard}>
            <div {...stylex.props(qtaskStyles.cardHeadBar)}>
              <HStack gap={2} vAlign="center" wrap="wrap" xstyle={qtaskStyles.tabStripWrap}>
                <TabList
                  value={ws.view}
                  onChange={(nextView) => ws.changeView(nextView as ViewId)}
                  size="sm"
                  role="tablist"
                  aria-label="Phạm vi công việc"
                >
                  {VIEWS.map((tabItem) => (
                    <Tab
                      key={tabItem.id}
                      value={tabItem.id}
                      label={tabItem.label}
                      panelId={ws.viewPanelId}
                    />
                  ))}
                </TabList>
                <Badge variant="neutral" label={`${ws.totalCount} việc`} />
              </HStack>

              <HStack gap={2} vAlign="center" wrap="wrap">
                <SegmentedControl
                  value={ws.viewMode}
                  onChange={(next) => ws.setViewMode(next as 'table' | 'cards' | 'kanban')}
                  label="Chế độ hiển thị"
                  size="sm"
                >
                  <SegmentedControlItem
                    value="table"
                    label="Bảng"
                    icon={<List size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                  <SegmentedControlItem
                    value="cards"
                    label="Thẻ"
                    icon={<LayoutGrid size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                  <SegmentedControlItem
                    value="kanban"
                    label="Kanban"
                    icon={<Columns3 size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </SegmentedControl>

                {ws.canManageTags ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Quản lý nhãn"
                    icon={<Tag size={15} strokeWidth={1.5} aria-hidden="true" />}
                    onClick={() => {
                      ws.setFilterOpen(false);
                      setOptionsOpen(false);
                      ws.setTagDialogOpen(true);
                    }}
                  />
                ) : null}
              </HStack>
            </div>

            <div {...stylex.props(qtaskStyles.cardToolbar)}>
              <div {...stylex.props(qtaskStyles.toolbarSearch)}>
                <TextInput
                  type="search"
                  label="Tìm theo tên hoặc mã công việc"
                  isLabelHidden
                  placeholder="Tìm tên hoặc mã việc..."
                  startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                  hasClear
                  size="sm"
                  width="100%"
                  value={ws.query}
                  onChange={(nextQuery) => {
                    ws.setPage(1);
                    ws.setQuery(nextQuery);
                    ws.syncUrl({ q: nextQuery, page: 1 });
                  }}
                />
              </div>

              <HStack gap={2} vAlign="center" wrap="wrap">
                <Popover
                  isOpen={ws.filterOpen}
                  onOpenChange={(next) => {
                    if (next) setOptionsOpen(false);
                    ws.setFilterOpen(next);
                  }}
                  label="Bộ lọc bảng công việc"
                  placement="below"
                  alignment="end"
                  width={280}
                  hasLightDismiss={false}
                  content={
                    ws.filterOpen ? (
                      <TaskFilterPopover
                        filters={ws.filters}
                        projectOptions={ws.projectSelectOptions}
                        assigneeOptions={ws.assigneeSelectOptions}
                        tagOptions={ws.tagSelectOptions}
                        blockedOptions={ws.blockedSelectOptions}
                        onChangeFilters={(nextFilters) => {
                          ws.setPage(1);
                          ws.setFilters(nextFilters);
                          ws.syncUrl({ filters: nextFilters, page: 1 });
                        }}
                        onReset={() => {
                          ws.setFilters({});
                          ws.setPage(1);
                          ws.syncUrl({ filters: {}, page: 1 });
                          ws.setFilterOpen(false);
                        }}
                        onClose={() => ws.setFilterOpen(false)}
                      />
                    ) : null
                  }
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Lọc"
                    icon={<ListFilter size={15} strokeWidth={1.5} aria-hidden="true" />}
                    endContent={
                      activeFilterCount > 0 ? (
                        <Badge variant="info" label={activeFilterCount} />
                      ) : undefined
                    }
                  />
                </Popover>

                <Popover
                  isOpen={optionsOpen}
                  onOpenChange={(next) => {
                    if (next) ws.setFilterOpen(false);
                    setOptionsOpen(next);
                  }}
                  label="Tùy chọn hiển thị và báo cáo"
                  placement="below"
                  alignment="end"
                  width={290}
                  hasLightDismiss
                  content={
                    optionsOpen ? (
                      <VStack gap={3} xstyle={qtaskStyles.filterPanel}>
                        {ws.viewMode === 'table' ? (
                          <VStack gap={1}>
                            <Text size="sm" weight="semibold" color="secondary">
                              Độ rộng dòng bảng
                            </Text>
                            <SegmentedControl
                              label="Mật độ bảng công việc"
                              size="sm"
                              value={tableDensity}
                              onChange={(next) =>
                                handleDensityChange(next as 'compact' | 'balanced' | 'spacious')
                              }
                            >
                              <SegmentedControlItem value="compact" label="Gọn" />
                              <SegmentedControlItem value="balanced" label="Cân bằng" />
                              <SegmentedControlItem value="spacious" label="Thoáng" />
                            </SegmentedControl>
                          </VStack>
                        ) : null}

                        <VStack gap={2}>
                          <Text size="sm" weight="semibold" color="secondary">
                            Bộ lọc đã lưu
                          </Text>
                          <Button
                            variant="secondary"
                            size="sm"
                            label="Lưu bộ lọc hiện tại"
                            icon={<Bookmark size={15} strokeWidth={1.5} aria-hidden="true" />}
                            onClick={() => {
                              setOptionsOpen(false);
                              setFilterNameDraft('');
                              setFilterNameError('');
                              setSaveFilterOpen(true);
                            }}
                          />
                          {ws.savedFilters.length > 0 ? (
                            <VStack gap={1}>
                              {ws.savedFilters.map((entry) => (
                                <HStack key={entry.name} gap={1} vAlign="center" hAlign="between">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    label={entry.name}
                                    onClick={() => {
                                      ws.applySavedFilter(entry);
                                      setOptionsOpen(false);
                                    }}
                                  />
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    isIconOnly
                                    icon={<X size={13} aria-hidden="true" />}
                                    label={`Xóa bộ lọc ${entry.name}`}
                                    onClick={() => ws.removeSavedFilter(entry.name)}
                                  />
                                </HStack>
                              ))}
                            </VStack>
                          ) : null}
                        </VStack>

                        {!isOverdueView ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            label="Xuất báo cáo"
                            icon={<Download size={15} strokeWidth={1.5} aria-hidden="true" />}
                            onClick={() => {
                              setOptionsOpen(false);
                              ws.exportReport();
                            }}
                          />
                        ) : null}
                      </VStack>
                    ) : null
                  }
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Tùy chọn"
                    icon={<SlidersHorizontal size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </Popover>
              </HStack>
            </div>

            {ws.selectedIds.size > 0 ? (
              <HStack gap={2} vAlign="center" wrap="wrap" xstyle={qtaskStyles.bulkToolbar}>
                <Badge variant="info" label={`${ws.selectedIds.size} đã chọn`} />
                <Button
                  variant="secondary"
                  size="sm"
                  label="Chuyển đang làm"
                  icon={<Clock size={15} strokeWidth={1.5} aria-hidden="true" />}
                  onClick={() => void ws.bulkChangeStatus('Đang làm')}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  label="Đánh dấu hoàn thành"
                  icon={<CheckSquare size={15} strokeWidth={1.5} aria-hidden="true" />}
                  onClick={() => void ws.bulkChangeStatus('Hoàn thành')}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  label="Bỏ chọn"
                  icon={<X size={15} strokeWidth={1.5} aria-hidden="true" />}
                  onClick={ws.clearSelection}
                />
              </HStack>
            ) : null}

            <TaskListCollection
              viewPanelId={ws.viewPanelId}
              viewMode={ws.viewMode}
              isOverdueView={isOverdueView}
              tasks={ws.tasks}
              visible={ws.visible}
              paged={ws.paged}
              workPackages={ws.workPackages}
              selectedId={ws.selected?.id ?? null}
              pendingIds={ws.pendingIds}
              totalCount={ws.totalCount}
              safePage={ws.safePage}
              totalPages={ws.totalPages}
              departmentName={ws.departmentName}
              buildRowMenuItems={buildRowMenuItems}
              onSelectTask={(id) => ws.setSelectedId(id)}
              onMoveTask={ws.changeStatus}
              onDeleteTask={ws.removeTask}
              onChangeView={ws.changeView}
              onChangePage={(nextPage) => {
                ws.setPage(nextPage);
                ws.syncUrl({ page: nextPage });
              }}
              selectedIds={ws.selectedIds}
              onToggleTaskSelection={ws.toggleTaskSelection}
              onToggleAllVisible={ws.toggleAllVisible}
              tableDensity={tableDensity}
            />
          </Card>
        </div>

        {taskDetailDrawer}
      </div>

      {createTaskModal}

      <Dialog
        isOpen={saveFilterOpen}
        onOpenChange={setSaveFilterOpen}
        width={420}
        padding={5}
        purpose="form"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = filterNameDraft.trim();
            if (!trimmed) {
              setFilterNameError('Vui lòng nhập tên bộ lọc.');
              return;
            }
            ws.saveCurrentFilter(trimmed);
            setSaveFilterOpen(false);
            toast.success(`Đã lưu bộ lọc "${trimmed}"`);
          }}
        >
          <Layout
            header={
              <DialogHeader
                title="Lưu bộ lọc hiện tại"
                subtitle="Đặt tên ngắn gọn để mở nhanh bộ lọc này bất cứ lúc nào."
                onOpenChange={setSaveFilterOpen}
                hasDivider
              />
            }
            content={
              <LayoutContent padding={5}>
                <TextInput
                  label="Tên bộ lọc"
                  placeholder="Ví dụ: Việc ưu tiên cao tuần này"
                  value={filterNameDraft}
                  onChange={(val) => {
                    setFilterNameDraft(val);
                    if (filterNameError) setFilterNameError('');
                  }}
                  status={filterNameError ? { type: 'error', message: filterNameError } : undefined}
                  isRequired
                  width="100%"
                />
              </LayoutContent>
            }
            footer={
              <LayoutFooter>
                <HStack gap={2} hAlign="end">
                  <Button
                    type="button"
                    variant="secondary"
                    label="Hủy"
                    onClick={() => setSaveFilterOpen(false)}
                  />
                  <Button type="submit" variant="primary" label="Lưu bộ lọc" />
                </HStack>
              </LayoutFooter>
            }
          />
        </form>
      </Dialog>

      {ws.canManageTags ? (
        <TagManagementDialog
          open={ws.tagDialogOpen}
          onOpenChange={ws.setTagDialogOpen}
          tags={ws.tags}
          onTagsChanged={ws.setTags}
        />
      ) : null}

      {softGuardDialog}
    </section>
  );
}
