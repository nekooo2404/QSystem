'use client';

import * as React from 'react';
import {
  ArrowRight,
  Building2,
  GitBranch,
  List,
  Pencil,
  Plus,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector, type SelectorProps } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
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
import { DetailDrawer, EmptyState, KpiGrid, PageHeader, toast, useDesktopViewport } from '../ui';
import { ApiError, apiFetch } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { HrmOrgChart } from './HrmOrgChart';
import { qhrmStyles } from './qhrm.styles';
import type { Department, DirectoryRow, OrgUser } from './qhrm.types';

type SelectorOptionItem = SelectorProps['options'][number];
const NONE_SENTINEL = '__none__';

export interface QhrmDepartmentsProps {
  me: MeResponse;
  departments: Department[];
  users: OrgUser[];
  rows: DirectoryRow[];
  isSampleMode: boolean;
  departmentCountFor: (dept: Department) => number;
  onRefresh: () => void;
  onLocalDepartmentSaved?: (dept: Department, isNew: boolean) => void;
  onOpenDirectoryForDepartment: (departmentId: string) => void;
  onOpenEmployeeProfile: (userId: string) => void;
}

type DeptFilter = 'all' | 'managed' | 'unassigned';
type DeptViewMode = 'table' | 'chart';

export function QhrmDepartments({
  me,
  departments,
  users,
  rows,
  isSampleMode,
  departmentCountFor,
  onRefresh,
  onLocalDepartmentSaved,
  onOpenDirectoryForDepartment,
  onOpenEmployeeProfile,
}: QhrmDepartmentsProps) {
  const isDesktop = useDesktopViewport(1280);
  const [viewMode, setViewMode] = React.useState<DeptViewMode>('table');
  const [filterTab, setFilterTab] = React.useState<DeptFilter>('all');
  const [search, setSearch] = React.useState('');
  const [selectedDeptId, setSelectedDeptId] = React.useState<string | null>(null);

  // Create / Edit modal state
  const [modalMode, setModalMode] = React.useState<'create' | 'edit' | null>(null);
  const [editingDept, setEditingDept] = React.useState<Department | null>(null);
  const [formName, setFormName] = React.useState('');
  const [formManagerId, setFormManagerId] = React.useState<string>(NONE_SENTINEL);
  const [formParentId, setFormParentId] = React.useState<string>(NONE_SENTINEL);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const isDirector = me.role === 'DIRECTOR';
  const canEditDept = me.role === 'DIRECTOR' || me.role === 'MANAGER';

  const userById = React.useMemo(
    () => new Map(users.map((u) => [u.id, u])),
    [users],
  );
  const deptById = React.useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments],
  );

  const deptSummaries = React.useMemo(() => {
    const totalMembers = departments.reduce((acc, d) => acc + departmentCountFor(d), 0);
    return departments.map((dept) => {
      const members = rows.filter((r) => r.user.departmentId === dept.id);
      const headcount = departmentCountFor(dept);
      const activeCount = members.filter((r) => r.statusLabel === 'Đang làm').length;
      const leaveCount = members.filter((r) => r.statusLabel === 'Nghỉ phép').length;
      const explicitManager = dept.managerId ? userById.get(dept.managerId) ?? null : null;
      const inferredManager =
        explicitManager ??
        users.find((u) => u.departmentId === dept.id && (u.role === 'MANAGER' || u.role === 'DIRECTOR')) ??
        null;
      const parentDept = dept.parentId ? deptById.get(dept.parentId) ?? null : null;
      const sharePct = totalMembers > 0 ? Math.round((headcount / totalMembers) * 100) : 0;
      return {
        dept,
        members,
        headcount,
        activeCount,
        leaveCount,
        manager: inferredManager,
        hasExplicitManager: Boolean(inferredManager),
        parentDept,
        sharePct,
      };
    });
  }, [departments, rows, users, userById, deptById, departmentCountFor]);

  const totalHeadcount = React.useMemo(
    () => deptSummaries.reduce((acc, item) => acc + item.headcount, 0),
    [deptSummaries],
  );
  const unassignedStaffCount = React.useMemo(
    () => rows.filter((r) => !r.user.departmentId).length,
    [rows],
  );
  const managedDeptCount = React.useMemo(
    () => deptSummaries.filter((item) => item.hasExplicitManager).length,
    [deptSummaries],
  );
  const avgHeadcount = departments.length > 0 ? Math.round((totalHeadcount / departments.length) * 10) / 10 : 0;

  const filtered = React.useMemo(() => {
    const q = search.trim().toLocaleLowerCase('vi-VN');
    return deptSummaries.filter((item) => {
      if (filterTab === 'managed' && !item.hasExplicitManager) return false;
      if (filterTab === 'unassigned' && item.hasExplicitManager) return false;
      if (!q) return true;
      const hay = `${item.dept.name} ${item.manager?.name ?? ''} ${item.parentDept?.name ?? ''}`.toLocaleLowerCase('vi-VN');
      return hay.includes(q);
    });
  }, [deptSummaries, filterTab, search]);

  const selectedSummary = React.useMemo(
    () => (selectedDeptId ? deptSummaries.find((s) => s.dept.id === selectedDeptId) ?? null : null),
    [deptSummaries, selectedDeptId],
  );

  const managerOptions: SelectorOptionItem[] = React.useMemo(
    () => [
      { value: NONE_SENTINEL, label: 'Chưa phân công trưởng phòng' },
      ...users.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` })),
    ],
    [users],
  );

  const parentOptions: SelectorOptionItem[] = React.useMemo(
    () => [
      { value: NONE_SENTINEL, label: 'Trực thuộc Công ty (cấp cao nhất)' },
      ...departments
        .filter((d) => !editingDept || d.id !== editingDept.id)
        .map((d) => ({ value: d.id, label: d.name })),
    ],
    [departments, editingDept],
  );

  function openCreateModal() {
    setEditingDept(null);
    setFormName('');
    setFormManagerId(NONE_SENTINEL);
    setFormParentId(NONE_SENTINEL);
    setFormError(null);
    setModalMode('create');
  }

  function openEditModal(dept: Department) {
    setEditingDept(dept);
    setFormName(dept.name);
    setFormManagerId(dept.managerId ?? NONE_SENTINEL);
    setFormParentId(dept.parentId ?? NONE_SENTINEL);
    setFormError(null);
    setModalMode('edit');
  }

  async function handleSaveDepartment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = formName.trim();
    if (!trimmed) {
      setFormError('Vui lòng nhập tên phòng ban.');
      return;
    }
    setSaving(true);
    setFormError(null);

    const payload: { name: string; managerId?: string; parentId?: string } = {
      name: trimmed,
      ...(formManagerId !== NONE_SENTINEL ? { managerId: formManagerId } : {}),
      ...(formParentId !== NONE_SENTINEL ? { parentId: formParentId } : {}),
    };

    try {
      if (modalMode === 'create') {
        const created = await apiFetch<Department>('/api/org/departments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (onLocalDepartmentSaved) {
          onLocalDepartmentSaved(created, true);
        } else {
          onRefresh();
        }
        toast.success(`Đã tạo phòng ban ${created.name}`);
      } else if (modalMode === 'edit' && editingDept) {
        const updated = await apiFetch<Department>(`/api/org/departments/${editingDept.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (onLocalDepartmentSaved) {
          onLocalDepartmentSaved(updated, false);
        } else {
          onRefresh();
        }
        toast.success(`Đã cập nhật phòng ban ${updated.name}`);
      }
      setModalMode(null);
    } catch (err) {
      if (isSampleMode && modalMode === 'create') {
        const localDept: Department = {
          id: `dept-local-${Date.now()}`,
          name: trimmed,
          managerId: formManagerId !== NONE_SENTINEL ? formManagerId : null,
          parentId: formParentId !== NONE_SENTINEL ? formParentId : null,
          sampleCount: 0,
        };
        onLocalDepartmentSaved?.(localDept, true);
        toast.success(`Đã tạo phòng ban ${localDept.name}`);
        setModalMode(null);
        return;
      }
      const message =
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không lưu được thông tin phòng ban. Vui lòng thử lại.';
      setFormError(message);
    } finally {
      setSaving(false);
    }
  }

  function buildRowMenu(item: (typeof deptSummaries)[number]): DropdownMenuOption[] {
    return [
      {
        id: 'detail',
        label: 'Xem chi tiết đơn vị',
        onClick: () => setSelectedDeptId(item.dept.id),
      },
      {
        id: 'open-members',
        label: 'Xem nhân sự phòng này',
        onClick: () => onOpenDirectoryForDepartment(item.dept.id),
      },
      ...(canEditDept
        ? [
            { type: 'divider' as const },
            {
              id: 'edit',
              label: 'Chỉnh sửa phòng ban',
              onClick: () => openEditModal(item.dept),
            },
          ]
        : []),
    ];
  }

  const detailDrawerNode = (
    <DetailDrawer
      open={Boolean(selectedSummary)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setSelectedDeptId(null);
      }}
      title={selectedSummary?.dept.name ?? ''}
      subtitle={
        selectedSummary
          ? `${selectedSummary.headcount} nhân sự · ${selectedSummary.sharePct}% toàn công ty`
          : undefined
      }
      footer={
        selectedSummary ? (
          <HStack gap={2} hAlign="between" wrap="wrap">
            {canEditDept ? (
              <Button
                variant="secondary"
                size="sm"
                label="Chỉnh sửa"
                icon={<Pencil size={14} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => openEditModal(selectedSummary.dept)}
              />
            ) : null}
            <Button
              variant="primary"
              size="sm"
              label="Mở trong Danh bạ"
              endContent={<ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />}
              onClick={() => onOpenDirectoryForDepartment(selectedSummary.dept.id)}
            />
          </HStack>
        ) : null
      }
    >
      {selectedSummary ? (
        <VStack gap={4}>
          <MetadataList>
            <MetadataListItem label="Trưởng phòng">
              {selectedSummary.manager ? selectedSummary.manager.name : 'Chưa phân công'}
            </MetadataListItem>
            <MetadataListItem label="Đơn vị trực thuộc">
              {selectedSummary.parentDept ? selectedSummary.parentDept.name : 'Toàn công ty'}
            </MetadataListItem>
            <MetadataListItem label="Quy mô nhân sự">
              {`${selectedSummary.headcount} người (${selectedSummary.sharePct}%)`}
            </MetadataListItem>
            <MetadataListItem label="Trạng thái hôm nay">
              {`${selectedSummary.activeCount} đang làm · ${selectedSummary.leaveCount} nghỉ phép`}
            </MetadataListItem>
          </MetadataList>

          <VStack gap={1}>
            <Heading level={3}>Thành viên ({selectedSummary.members.length})</Heading>
            {selectedSummary.members.length === 0 ? (
              <Text type="supporting" color="secondary">
                Chưa có nhân sự nào được phân bổ vào phòng ban này.
              </Text>
            ) : (
              <div {...stylex.props(qhrmStyles.deptMemberList)}>
                {selectedSummary.members.map((member) => (
                  <button
                    key={member.user.id}
                    type="button"
                    {...stylex.props(qhrmStyles.deptMemberRow)}
                    onClick={() => onOpenEmployeeProfile(member.user.id)}
                  >
                    <HStack gap={2} vAlign="center">
                      <Avatar name={member.user.name} size="sm" tooltip={false} />
                      <VStack gap={0}>
                        <Text size="sm" weight="medium">
                          {member.user.name}
                        </Text>
                        <Text type="supporting" color="secondary">
                          {member.jobTitle}
                        </Text>
                      </VStack>
                    </HStack>
                    <Badge
                      variant={member.statusLabel === 'Đang làm' ? 'success' : 'warning'}
                      label={member.statusLabel}
                    />
                  </button>
                ))}
              </div>
            )}
          </VStack>
        </VStack>
      ) : null}
    </DetailDrawer>
  );

  return (
    <section aria-label="Phòng ban" {...stylex.props(qhrmStyles.page)}>
      <PageHeader
        title="Phòng ban"
        badge={isSampleMode ? { label: 'Dữ liệu mẫu', variant: 'warning' } : undefined}
        actions={
          <>
            <SegmentedControl
              value={viewMode}
              onChange={(next) => setViewMode(next as DeptViewMode)}
              label="Góc nhìn phòng ban"
              size="sm"
            >
              <SegmentedControlItem
                value="table"
                label="Danh sách"
                icon={<List size={15} strokeWidth={1.6} aria-hidden="true" />}
              />
              <SegmentedControlItem
                value="chart"
                label="Sơ đồ tổ chức"
                icon={<GitBranch size={15} strokeWidth={1.6} aria-hidden="true" />}
              />
            </SegmentedControl>
            {isDirector ? (
              <Button
                variant="primary"
                label="Thêm phòng ban"
                icon={<Plus size={16} strokeWidth={1.6} aria-hidden="true" />}
                onClick={openCreateModal}
              />
            ) : null}
          </>
        }
      />

      <KpiGrid
        ariaLabel="Chỉ số cơ cấu phòng ban"
        items={[
          {
            id: 'dept-count',
            label: 'Tổng phòng ban',
            value: departments.length,
            icon: <Building2 size={14} strokeWidth={1.7} />,
            tone: 'accent',
          },
          {
            id: 'managed-count',
            label: 'Đã có trưởng phòng',
            value: `${managedDeptCount}/${departments.length}`,
            note:
              departments.length > 0
                ? `${Math.round((managedDeptCount / departments.length) * 100)}% đơn vị`
                : undefined,
            icon: <UserCheck size={14} strokeWidth={1.7} />,
            tone: managedDeptCount === departments.length && departments.length > 0 ? 'success' : 'warning',
          },
          {
            id: 'assigned-staff',
            label: 'Nhân sự đã phân bổ',
            value: totalHeadcount,
            note:
              unassignedStaffCount > 0
                ? `${unassignedStaffCount} người chưa gán phòng`
                : 'Đã gán đủ phòng ban',
            icon: <Users size={14} strokeWidth={1.7} />,
            tone: unassignedStaffCount > 0 ? 'warning' : 'info',
          },
          {
            id: 'avg-size',
            label: 'Quy mô trung bình',
            value: `${avgHeadcount}`,
            note: 'Nhân sự / phòng ban',
            icon: <GitBranch size={14} strokeWidth={1.7} />,
            tone: 'neutral',
          },
        ]}
      />

      {viewMode === 'chart' ? (
        <HrmOrgChart onSelectUser={onOpenEmployeeProfile} />
      ) : (
        <div {...stylex.props(qhrmStyles.splitBody)}>
          <div {...stylex.props(qhrmStyles.splitMain)}>
            <Card padding={0} xstyle={qhrmStyles.sectionCard}>
              <div {...stylex.props(qhrmStyles.cardHeadBar)}>
                <TabList
                  value={filterTab}
                  onChange={(v) => setFilterTab(v as DeptFilter)}
                  size="sm"
                  aria-label="Lọc theo tình trạng quản lý"
                >
                  <Tab value="all" label="Tất cả" endContent={<Badge variant="neutral" label={String(departments.length)} />} />
                  <Tab value="managed" label="Có trưởng phòng" endContent={<Badge variant="neutral" label={String(managedDeptCount)} />} />
                  <Tab
                    value="unassigned"
                    label="Chưa có trưởng phòng"
                    endContent={<Badge variant="neutral" label={String(departments.length - managedDeptCount)} />}
                  />
                </TabList>

                <div {...stylex.props(qhrmStyles.flexGrowField)}>
                  <TextInput
                    type="search"
                    label="Tìm phòng ban hoặc trưởng phòng"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    placeholder="Tìm phòng ban, trưởng phòng..."
                    startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                    hasClear
                    value={search}
                    onChange={setSearch}
                  />
                </div>
              </div>

              {filtered.length === 0 ? (
                <div {...stylex.props(qhrmStyles.emptyPad)}>
                  <EmptyState
                    inline
                    icon={<Building2 size={20} strokeWidth={1.6} aria-hidden="true" />}
                    title="Không có phòng ban phù hợp"
                    description="Thử thay đổi bộ lọc hoặc tạo phòng ban mới để bắt đầu sắp xếp cơ cấu."
                  />
                </div>
              ) : (
                <div {...stylex.props(qhrmStyles.tableScroll)}>
                  <Table density="balanced" dividers="rows" hasHover>
                    <TableHeader>
                      <TableRow isHeaderRow>
                        <TableHeaderCell>Phòng ban</TableHeaderCell>
                        <TableHeaderCell>Trưởng phòng</TableHeaderCell>
                        <TableHeaderCell>Quy mô</TableHeaderCell>
                        <TableHeaderCell>Nhân lực hôm nay</TableHeaderCell>
                        <TableHeaderCell aria-label="Thao tác" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filtered.map((item) => {
                        const isSelected = selectedDeptId === item.dept.id;
                        return (
                          <TableRow
                            key={item.dept.id}
                            data-selected={isSelected ? 'true' : undefined}
                            xstyle={
                              isSelected
                                ? [qhrmStyles.clickableRow, qhrmStyles.selectedRow]
                                : [qhrmStyles.clickableRow]
                            }
                            onClick={() => setSelectedDeptId(item.dept.id)}
                          >
                            <TableCell>
                              <VStack gap={0.5}>
                                <Text size="sm" weight="semibold">
                                  {item.dept.name}
                                </Text>
                                {item.parentDept ? (
                                  <Text type="supporting" color="secondary">
                                    {`Trực thuộc ${item.parentDept.name}`}
                                  </Text>
                                ) : null}
                              </VStack>
                            </TableCell>
                            <TableCell>
                              {item.manager ? (
                                <HStack gap={2} vAlign="center">
                                  <Avatar name={item.manager.name} size="sm" tooltip={false} />
                                  <VStack gap={0}>
                                    <Text size="sm">{item.manager.name}</Text>
                                    <Text type="supporting" color="secondary">
                                      {item.manager.jobTitle ?? item.manager.email}
                                    </Text>
                                  </VStack>
                                </HStack>
                              ) : (
                                <Badge variant="warning" label="Chưa phân công" />
                              )}
                            </TableCell>
                            <TableCell>
                              <div {...stylex.props(qhrmStyles.deptShareWrap)}>
                                <HStack gap={2} hAlign="between" vAlign="center">
                                  <Text size="sm" weight="semibold" hasTabularNumbers>
                                    {`${item.headcount} người`}
                                  </Text>
                                  <Text type="supporting" color="secondary" hasTabularNumbers>
                                    {`${item.sharePct}%`}
                                  </Text>
                                </HStack>
                                <div {...stylex.props(qhrmStyles.deptShareTrack)} aria-hidden="true">
                                  <div
                                    {...stylex.props(qhrmStyles.deptShareFill)}
                                    style={{ transform: `scaleX(${item.sharePct / 100})` }}
                                  />
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <HStack gap={1.5} vAlign="center" wrap="wrap">
                                <Badge variant="success" label={`${item.activeCount} làm việc`} />
                                {item.leaveCount > 0 ? (
                                  <Badge variant="warning" label={`${item.leaveCount} nghỉ phép`} />
                                ) : null}
                              </HStack>
                            </TableCell>
                            <TableCell>
                              <div onClick={(e) => e.stopPropagation()}>
                                <MoreMenu
                                  label={`Thao tác ${item.dept.name}`}
                                  size="sm"
                                  variant="ghost"
                                  placement="below"
                                  alignment="end"
                                  items={buildRowMenu(item)}
                                />
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </div>
          {isDesktop ? detailDrawerNode : null}
        </div>
      )}

      {!isDesktop ? detailDrawerNode : null}

      <Dialog
        isOpen={modalMode !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !saving) setModalMode(null);
        }}
        width={520}
        padding={5}
        purpose="form"
      >
        <form onSubmit={(e) => void handleSaveDepartment(e)} noValidate {...stylex.props(qhrmStyles.formColumn)}>
          <Layout
            header={
              <DialogHeader
                title={modalMode === 'edit' ? 'Chỉnh sửa phòng ban' : 'Thêm phòng ban mới'}
                onOpenChange={(nextOpen) => {
                  if (!nextOpen && !saving) setModalMode(null);
                }}
                hasDivider
              />
            }
            content={
              <LayoutContent padding={5}>
                <VStack gap={4}>
                  {formError ? (
                    <div role="alert">
                      <Banner status="error" title="Không lưu được phòng ban" description={formError} />
                    </div>
                  ) : null}

                  <TextInput
                    id="dept-form-name"
                    label="Tên phòng ban"
                    isRequired
                    placeholder="Ví dụ: Phòng Kỹ thuật, Phòng Kinh doanh..."
                    value={formName}
                    onChange={setFormName}
                  />

                  {isDirector ? (
                    <Selector
                      id="dept-form-manager"
                      label="Trưởng phòng"
                      value={formManagerId}
                      onChange={(val) => setFormManagerId(val || NONE_SENTINEL)}
                      options={managerOptions}
                    />
                  ) : null}

                  <Selector
                    id="dept-form-parent"
                    label="Đơn vị trực thuộc"
                    value={formParentId}
                    onChange={(val) => setFormParentId(val || NONE_SENTINEL)}
                    options={parentOptions}
                  />
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter padding={4} hasDivider>
                <HStack gap={2} hAlign="end">
                  <Button
                    type="button"
                    variant="secondary"
                    label="Hủy"
                    isDisabled={saving}
                    onClick={() => setModalMode(null)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    label={saving ? 'Đang lưu...' : modalMode === 'edit' ? 'Lưu thay đổi' : 'Tạo phòng ban'}
                    isDisabled={saving}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </form>
      </Dialog>
    </section>
  );
}
