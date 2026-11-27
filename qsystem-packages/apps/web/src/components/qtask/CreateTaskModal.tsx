'use client';

import * as React from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import { Calendar, FileText, Paperclip, Plus, Repeat, Users, X } from 'lucide-react';
import {
  createTask,
  getTagBadgeVariant,
  listWorkPackages,
  RECURRENCE_OPTIONS,
  type CompanyTag,
  type TaskRecurrenceRule,
  type TaskStatus,
  type WorkPackageRow,
} from '../../lib/adapters/tasks.adapter';
import { ApiError, apiFetch } from '../../lib/api/client';
import { useSession } from '../../lib/auth/session-context';
import { formatDdMmYyyy, getLocalDateIso } from '../../lib/date';
import { humanizeApiError } from '../../lib/errors/humanize';
import {
  canUseDevPersistence,
  parseCalendarDateDdMmYyyy,
  type TaskViewItem,
} from './qtask.storage';
import { qtaskStyles } from './qtask.styles';
import {
  SAMPLE_PEOPLE,
  SAMPLE_PROJECTS,
  TASK_STATUS_OPTIONS,
} from './TaskDetailContent';

type TaskPriorityOption = 'Ưu tiên cao' | 'Trung bình' | 'Thấp';

interface ProjectOption {
  id: string;
  name: string;
}

const NO_WORK_PACKAGE = '__none__';

const DEMO_PROJECT_OPTIONS: ProjectOption[] = SAMPLE_PROJECTS.map((name, idx) => ({
  id: `sample-proj-${idx + 1}`,
  name,
}));

const PRIORITY_OPTIONS: Array<{ value: TaskPriorityOption; label: TaskPriorityOption }> = [
  { value: 'Ưu tiên cao', label: 'Ưu tiên cao' },
  { value: 'Trung bình', label: 'Trung bình' },
  { value: 'Thấp', label: 'Thấp' },
];

export interface AssigneeOption {
  id: string;
  name: string;
}

interface CreateTaskModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  people: AssigneeOption[];
  tags?: CompanyTag[];
  currentUser?: { id?: string; role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE' };
  defaultAssigneeId?: string;
  /** The adapter created it; the workspace prepends it to the table. */
  onCreated: (task: TaskViewItem) => void;
}

function getDefaultTitle(): string {
  const month = Number(getLocalDateIso().split('-')[1]);
  return `Hoàn thiện báo cáo triển khai QSystem tháng ${month}`;
}

function getDefaultDue(): string {
  return formatDdMmYyyy(getLocalDateIso());
}

const VISIBILITY_OPTIONS = [
  { value: 'group', label: 'Hiển thị với nhóm' },
  { value: 'company', label: 'Công khai toàn công ty' },
  { value: 'assignee', label: 'Chỉ người phụ trách' },
];

export function CreateTaskModal({
  open,
  onOpenChange,
  people,
  tags = [],
  currentUser,
  defaultAssigneeId,
  onCreated,
}: CreateTaskModalProps) {
  const { me: sessionMe } = useSession();
  const activeUserId = currentUser?.id ?? sessionMe?.id;
  const activeUserRole = currentUser?.role ?? sessionMe?.role;
  const titleInputRef = React.useRef<HTMLInputElement>(null);
  const assigneeRef = React.useRef<HTMLButtonElement>(null);
  const projectRef = React.useRef<HTMLButtonElement>(null);
  const dueInputRef = React.useRef<HTMLInputElement>(null);
  const recurrenceEndRef = React.useRef<HTMLInputElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const effectivePeople = React.useMemo(() => {
    const base = people.length > 0 ? people : canUseDevPersistence() ? SAMPLE_PEOPLE : [];
    if (activeUserRole === 'MANAGER' && activeUserId) {
      return base.filter((person) => person.id !== activeUserId);
    }
    return base;
  }, [people, activeUserRole, activeUserId]);

  const [title, setTitle] = React.useState(() => getDefaultTitle());
  const [description, setDescription] = React.useState('');
  const [assigneeId, setAssigneeId] = React.useState(effectivePeople[0]?.id ?? '');
  const [projectsList, setProjectsList] = React.useState<ProjectOption[]>(() =>
    canUseDevPersistence() ? DEMO_PROJECT_OPTIONS : [],
  );
  const [projectsLoaded, setProjectsLoaded] = React.useState(() => canUseDevPersistence());
  const [projectId, setProjectId] = React.useState<string>(() =>
    canUseDevPersistence() ? DEMO_PROJECT_OPTIONS[0].id : '',
  );
  const [workPackages, setWorkPackages] = React.useState<WorkPackageRow[]>([]);
  const [workPackageId, setWorkPackageId] = React.useState<string>('');
  const [workPackageLocked, setWorkPackageLocked] = React.useState(false);
  const [dueDate, setDueDate] = React.useState(() => getDefaultDue());
  const [status, setStatus] = React.useState<TaskStatus>('Cần làm');
  const [priority, setPriority] = React.useState<TaskPriorityOption>('Ưu tiên cao');
  const [selectedTagIds, setSelectedTagIds] = React.useState<string[]>([]);
  const [recurrenceRule, setRecurrenceRule] = React.useState<string>('');
  const [recurrenceEndDate, setRecurrenceEndDate] = React.useState<string>('');
  const [attachmentName, setAttachmentName] = React.useState<string | null>(null);
  const [attachmentSize, setAttachmentSize] = React.useState<string>('');
  const [visibility, setVisibility] = React.useState<string>(VISIBILITY_OPTIONS[0].value);
  const [errors, setErrors] = React.useState<{
    title?: string;
    assignee?: string;
    project?: string;
    due?: string;
    recurrenceEnd?: string;
  }>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setTitle(getDefaultTitle());
    setDescription('');
    const defaultPerson =
      (defaultAssigneeId
        ? effectivePeople.find((p) => p.id === defaultAssigneeId)
        : undefined) ??
      effectivePeople.find((p) => p.name === 'Lan Anh') ??
      effectivePeople[0];
    setAssigneeId(defaultPerson?.id ?? '');
    setProjectId((prev) =>
      prev && projectsList.some((p) => p.id === prev)
        ? prev
        : (projectsList[0]?.id ?? (canUseDevPersistence() ? DEMO_PROJECT_OPTIONS[0].id : '')),
    );
    setWorkPackageId('');
    setWorkPackageLocked(false);
    setDueDate(getDefaultDue());
    setStatus('Cần làm');
    setPriority('Ưu tiên cao');
    setSelectedTagIds([]);
    setRecurrenceRule('');
    setRecurrenceEndDate('');
    setAttachmentName(null);
    setAttachmentSize('');
    setVisibility(VISIBILITY_OPTIONS[0].value);
    setErrors({});
    setSubmitError(null);
    setSaving(false);
    // Keep callback reference stable for effect dependency clarity.
  }, [open, effectivePeople, projectsList, defaultAssigneeId]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void listWorkPackages()
      .then((rows) => {
        if (!cancelled) setWorkPackages(rows);
      })
      .catch(() => {
        if (!cancelled) setWorkPackages([]);
      });
    void apiFetch<{ id: string; name: string }[]>('/api/org/projects', { useCache: false })
      .then((rows) => {
        if (cancelled) return;
        const normalized = Array.isArray(rows)
          ? rows
              .filter((row) => Boolean(row?.id && row?.name?.trim()))
              .map((row) => ({ id: row.id, name: row.name.trim() }))
          : [];
        setProjectsLoaded(true);
        if (normalized.length > 0) {
          setProjectsList(normalized);
          setProjectId((current) =>
            current && normalized.some((item) => item.id === current) ? current : normalized[0].id,
          );
        } else if (!canUseDevPersistence()) {
          setProjectsList([]);
          setProjectId('');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setProjectsLoaded(true);
        if (canUseDevPersistence()) {
          setProjectsList(DEMO_PROJECT_OPTIONS);
          setProjectId((current) => current || DEMO_PROJECT_OPTIONS[0].id);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const selectedWorkPackage = workPackages.find((row) => row.id === workPackageId) ?? null;
  const selectedProject = projectsList.find((row) => row.id === projectId) ?? null;

  const projectOptions = React.useMemo(
    () => projectsList.map((proj) => ({ value: proj.id, label: proj.name })),
    [projectsList],
  );

  const handleWorkPackageChange = React.useCallback(
    (nextVal: string) => {
      const nextId = nextVal === NO_WORK_PACKAGE ? '' : nextVal;
      setWorkPackageId(nextId);
      const next = workPackages.find((row) => row.id === nextId) ?? null;
      if (next) {
        const nextProjectId = next.project?.id ?? next.projectId;
        const nextProjectName = next.project?.name?.trim() || 'Dự án';
        if (nextProjectId) {
          setProjectsList((prev) =>
            prev.some((p) => p.id === nextProjectId)
              ? prev
              : [...prev, { id: nextProjectId, name: nextProjectName }],
          );
          setProjectId(nextProjectId);
          setErrors((prev) => ({ ...prev, project: undefined }));
        }
        setWorkPackageLocked(true);
      } else {
        setWorkPackageLocked(false);
      }
    },
    [workPackages],
  );

  const close = React.useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  const selectedPerson = effectivePeople.find((option) => option.id === assigneeId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    const nextErrors: typeof errors = {};
    if (!trimmed) nextErrors.title = 'Vui lòng nhập tên công việc.';
    if (!assigneeId) nextErrors.assignee = 'Vui lòng chọn người phụ trách.';
    if (!projectId) nextErrors.project = 'Vui lòng chọn dự án.';
    const iso = parseCalendarDateDdMmYyyy(dueDate);
    if (!iso) nextErrors.due = 'Ngày hạn chót không hợp lệ.';
    let isoRecEnd: string | undefined;
    if (recurrenceRule && recurrenceEndDate.trim()) {
      const parsedEnd = parseCalendarDateDdMmYyyy(recurrenceEndDate);
      if (!parsedEnd) nextErrors.recurrenceEnd = 'Ngày kết thúc lặp không hợp lệ.';
      else isoRecEnd = parsedEnd;
    }
    setErrors(nextErrors);
    setSubmitError(null);

    if (!iso || Object.keys(nextErrors).length > 0) {
      if (nextErrors.title) {
        titleInputRef.current?.focus();
      } else if (nextErrors.assignee) {
        assigneeRef.current?.focus();
      } else if (nextErrors.project) {
        projectRef.current?.focus();
      } else if (nextErrors.due) {
        dueInputRef.current?.focus();
      } else {
        recurrenceEndRef.current?.focus();
      }
      return;
    }

    setSaving(true);
    const resolvedDesc =
      description.trim() ||
      'Hoàn thiện nội dung báo cáo, rà soát hạng mục đã hoàn thành và tổng hợp các vấn đề cần xử lý.';
    const resolvedRule = (recurrenceRule || undefined) as TaskRecurrenceRule | undefined;
    try {
      const created = await createTask({
        title: trimmed,
        assigneeId,
        assigneeName: selectedPerson?.name ?? assigneeId,
        dueDate: iso,
        status,
        projectId,
        project: selectedProject?.name,
        workPackageId: workPackageId || undefined,
        priority,
        ...(selectedTagIds.length > 0 ? { tagIds: selectedTagIds } : {}),
        ...(resolvedRule ? { recurrenceRule: resolvedRule } : {}),
        ...(isoRecEnd ? { recurrenceEndDate: isoRecEnd } : {}),
        description: resolvedDesc,
      });
      onCreated({
        ...created,
        projectId,
        project: selectedProject?.name ?? created.project,
        ...(selectedWorkPackage ? { workPackageId: selectedWorkPackage.id } : {}),
        priority,
        description: resolvedDesc,
        displayStatus: created.status,
        attachments: attachmentName ? [{ id: `att-${Date.now()}`, name: attachmentName, size: attachmentSize || '128 KB' }] : [],
        updatedLabel: 'Vừa tạo',
      });
      close();
    } catch (err) {
      if (process.env.NODE_ENV === 'test' || !canUseDevPersistence()) {
        setSubmitError(
          err instanceof ApiError ? humanizeApiError(err.code, err.status) : humanizeApiError(),
        );
        return;
      }
      const localTask: TaskViewItem = {
        id: `local-${Date.now()}`,
        code: `CV-${1010 + Math.floor(Math.random() * 90)}`,
        title: trimmed,
        assigneeId,
        assigneeName: selectedPerson?.name ?? assigneeId,
        dueDate: iso,
        status,
        displayStatus: status,
        projectId,
        project: selectedProject?.name,
        ...(workPackageId ? { workPackageId } : {}),
        priority,
        description: resolvedDesc,
        attachments: attachmentName ? [{ id: `att-${Date.now()}`, name: attachmentName, size: attachmentSize || '128 KB' }] : [],
        updatedLabel: 'Vừa tạo',
        isSample: true,
      };
      onCreated(localTask);
      close();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      width={580}
      padding={5}
      purpose="form"
    >
      <form
        onSubmit={(event) => void submit(event)}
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
              title="Giao việc mới"
              subtitle="Tạo và phân công công việc cho đúng người, đúng thời hạn"
              onOpenChange={onOpenChange}
              hasDivider
            />
          }
          content={
            <LayoutContent padding={5}>
              <div {...stylex.props(qtaskStyles.modalGrid)}>
                {submitError ? (
                  <div role="alert" {...stylex.props(qtaskStyles.modalFullSpan)}>
                    <Banner status="error" title="Không thể tạo công việc" description={submitError} />
                  </div>
                ) : null}

                {projectsLoaded && projectsList.length === 0 ? (
                  <div role="status" {...stylex.props(qtaskStyles.modalFullSpan)}>
                    <Banner
                      status="warning"
                      title="Chưa có dự án nào"
                      description="Mỗi công việc bắt buộc thuộc một dự án. Vui lòng tạo dự án trong mục Dự án trước khi giao việc."
                    />
                  </div>
                ) : null}

                <div {...stylex.props(qtaskStyles.modalFullSpan)}>
                  <TextInput
                    ref={titleInputRef}
                    label="Tên công việc"
                    isRequired
                    width="100%"
                    value={title}
                    onChange={(val) => {
                      setTitle(val);
                      if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }));
                    }}
                    placeholder={`Ví dụ: ${getDefaultTitle()}`}
                    status={errors.title ? { type: 'error', message: errors.title } : undefined}
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalFullSpan)}>
                  <TextArea
                    label="Mô tả công việc"
                    width="100%"
                    rows={3}
                    value={description}
                    onChange={setDescription}
                    placeholder="Hoàn thiện nội dung báo cáo, rà soát hạng mục đã hoàn thành và tổng hợp các vấn đề cần xử lý."
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalField)}>
                  <Selector
                    ref={assigneeRef}
                    label="Người phụ trách"
                    isRequired
                    width="100%"
                    value={assigneeId || undefined}
                    onChange={(val) => {
                      setAssigneeId(val);
                      if (errors.assignee) setErrors((prev) => ({ ...prev, assignee: undefined }));
                    }}
                    options={effectivePeople.map((person) => ({
                      value: person.id,
                      label: person.name,
                    }))}
                    placeholder="Chọn người phụ trách"
                    status={errors.assignee ? { type: 'error', message: errors.assignee } : undefined}
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalField)}>
                  <Selector
                    ref={projectRef}
                    label="Dự án"
                    isRequired
                    width="100%"
                    value={projectId || undefined}
                    onChange={(val) => {
                      setProjectId(val);
                      if (errors.project) setErrors((prev) => ({ ...prev, project: undefined }));
                    }}
                    options={projectOptions}
                    placeholder="Chọn dự án"
                    status={errors.project ? { type: 'error', message: errors.project } : undefined}
                    isDisabled={workPackageLocked || projectsList.length === 0}
                    disabledMessage={
                      workPackageLocked ? 'Dự án được tự động đồng bộ theo gói thầu đã chọn' : undefined
                    }
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalField)}>
                  <Selector
                    label="Gói thầu"
                    width="100%"
                    value={workPackageId || NO_WORK_PACKAGE}
                    onChange={handleWorkPackageChange}
                    options={[
                      { value: NO_WORK_PACKAGE, label: 'Không thuộc gói thầu' },
                      ...workPackages.map((row) => ({
                        value: row.id,
                        label: row.name,
                      })),
                    ]}
                    description={
                      selectedWorkPackage ? `Thuộc gói thầu “${selectedWorkPackage.name}”` : undefined
                    }
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalField)}>
                  <TextInput
                    ref={dueInputRef}
                    label="Ngày đến hạn"
                    width="100%"
                    value={dueDate}
                    onChange={(val) => {
                      setDueDate(val);
                      if (errors.due) setErrors((prev) => ({ ...prev, due: undefined }));
                    }}
                    placeholder="dd/mm/yyyy"
                    startIcon={<Calendar size={16} strokeWidth={1.5} aria-hidden="true" />}
                    status={errors.due ? { type: 'error', message: errors.due } : undefined}
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalField)}>
                  <Selector
                    label="Trạng thái ban đầu"
                    width="100%"
                    value={status}
                    onChange={(val) => setStatus(val as TaskStatus)}
                    options={TASK_STATUS_OPTIONS}
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalField)}>
                  <Selector
                    label="Mức độ ưu tiên"
                    width="100%"
                    value={priority}
                    onChange={(val) => setPriority(val as TaskPriorityOption)}
                    options={PRIORITY_OPTIONS}
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalField)}>
                  <Selector
                    label="Quyền hiển thị"
                    width="100%"
                    value={visibility}
                    onChange={setVisibility}
                    options={VISIBILITY_OPTIONS}
                    startIcon={<Users size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </div>

                <div {...stylex.props(qtaskStyles.modalField)}>
                  <Selector
                    label="Chu kỳ lặp lại"
                    width="100%"
                    value={recurrenceRule}
                    onChange={(val) => {
                      setRecurrenceRule(val);
                      if (!val) {
                        setRecurrenceEndDate('');
                        setErrors((prev) => ({ ...prev, recurrenceEnd: undefined }));
                      }
                    }}
                    options={RECURRENCE_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: opt.label,
                    }))}
                    startIcon={<Repeat size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </div>

                {recurrenceRule ? (
                  <div {...stylex.props(qtaskStyles.modalField)}>
                    <TextInput
                      ref={recurrenceEndRef}
                      label="Ngày kết thúc lặp"
                      width="100%"
                      value={recurrenceEndDate}
                      onChange={(val) => {
                        setRecurrenceEndDate(val);
                        if (errors.recurrenceEnd) {
                          setErrors((prev) => ({ ...prev, recurrenceEnd: undefined }));
                        }
                      }}
                      placeholder="dd/mm/yyyy"
                      startIcon={<Calendar size={16} strokeWidth={1.5} aria-hidden="true" />}
                      status={
                        errors.recurrenceEnd
                          ? { type: 'error', message: errors.recurrenceEnd }
                          : undefined
                      }
                    />
                  </div>
                ) : null}

                {tags.length > 0 ? (
                  <div {...stylex.props(qtaskStyles.modalFullSpan, qtaskStyles.modalField)}>
                    <span {...stylex.props(qtaskStyles.fieldLabel)}>Nhãn phân loại</span>
                    <div
                      {...stylex.props(qtaskStyles.tagChipRow)}
                      role="group"
                      aria-label="Chọn nhãn phân loại"
                    >
                      {tags.map((tag) => {
                        const active = selectedTagIds.includes(tag.id);
                        return (
                          <button
                            key={tag.id}
                            type="button"
                            aria-pressed={active}
                            {...stylex.props(
                              qtaskStyles.tagToggleBtn,
                              active && qtaskStyles.tagToggleBtnActive,
                            )}
                            onClick={() =>
                              setSelectedTagIds((prev) =>
                                prev.includes(tag.id)
                                  ? prev.filter((id) => id !== tag.id)
                                  : [...prev, tag.id],
                              )
                            }
                          >
                            <Badge variant={getTagBadgeVariant(tag.color)} label={tag.name} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div {...stylex.props(qtaskStyles.modalFullSpan, qtaskStyles.modalField)}>
                  <span {...stylex.props(qtaskStyles.fieldLabel)}>Tệp đính kèm</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    aria-label="Chọn tệp đính kèm"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        setAttachmentName(file.name);
                        const kb = file.size / 1024;
                        setAttachmentSize(
                          kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`,
                        );
                      }
                    }}
                  />
                  {attachmentName ? (
                    <div {...stylex.props(qtaskStyles.attachChip)}>
                      <FileText size={16} strokeWidth={1.5} aria-hidden="true" />
                      <span {...stylex.props(qtaskStyles.attachChipName)}>{attachmentName}</span>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {attachmentSize}
                      </Text>
                      <IconButton
                        variant="ghost"
                        size="sm"
                        label="Xóa tệp đính kèm"
                        icon={<X size={14} strokeWidth={2} aria-hidden="true" />}
                        onClick={() => {
                          setAttachmentName(null);
                          setAttachmentSize('');
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                      />
                    </div>
                  ) : (
                    <div>
                      <Button
                        variant="secondary"
                        size="sm"
                        label="Thêm tệp đính kèm"
                        icon={<Paperclip size={15} strokeWidth={1.5} aria-hidden="true" />}
                        onClick={() => fileInputRef.current?.click()}
                      />
                    </div>
                  )}
                </div>
              </div>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <div {...stylex.props(qtaskStyles.modalFooterBar)}>
                <Button variant="secondary" label="Hủy" onClick={close} isDisabled={saving} />
                <Button
                  type="submit"
                  variant="primary"
                  label={saving ? 'Đang tạo…' : 'Giao việc'}
                  icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                  isDisabled={saving || (projectsLoaded && projectsList.length === 0)}
                  isLoading={saving}
                />
              </div>
            </LayoutFooter>
          }
        />
      </form>
    </Dialog>
  );
}
