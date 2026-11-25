'use client';

import * as React from 'react';
import { Eye, EyeOff, Plus, ShieldCheck } from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { InputGroup } from '@astryxdesign/core/InputGroup';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector, type SelectorProps } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse, Role } from '@qsystem/contracts';
import { ApiError, apiFetch } from '../../lib/api/client';
import { qhrmStyles } from './qhrm.styles';

type SelectorOptionItem = SelectorProps['options'][number];

const NONE_SENTINEL = '__none__';

export interface OrgDepartmentOption {
  id: string;
  name: string;
}

export interface OrgManagerOption {
  id: string;
  name: string;
}

export interface CreatedOrgUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  departmentId: string | null;
  reportsToId: string | null;
  jobTitle?: string;
  reportsToName?: string;
}

interface CreateUserModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  me: MeResponse;
  departments: OrgDepartmentOption[];
  managers?: OrgManagerOption[];
  isSampleMode?: boolean;
  onCreated: (user: CreatedOrgUser) => void;
}

function formatDepartmentOption(name: string): string {
  const trimmed = name.trim();
  if (/^(Phòng|Ban)\b/i.test(trimmed)) return trimmed;
  return `Phòng ${trimmed}`;
}

function CreateUserDialog({
  onOpenChange,
  me,
  departments,
  managers = [],
  isSampleMode = false,
  onCreated,
}: Omit<CreateUserModalProps, 'open'>) {
  const isManagerOnly = me.role === 'MANAGER';
  const availableDepts = isManagerOnly
    ? departments.filter((d) => me.managedDepartmentIds.includes(d.id))
    : departments;

  const defaultDept = React.useMemo(() => {
    if (isManagerOnly) return availableDepts[0]?.id ?? '';
    const tech = availableDepts.find((d) => /công nghệ/i.test(d.name));
    return tech?.id ?? '';
  }, [availableDepts, isManagerOnly]);

  const defaultManager = React.useMemo(() => {
    const quocHuy = managers.find((m) => /quốc huy/i.test(m.name));
    return quocHuy?.id ?? '';
  }, [managers]);

  const deptSelectOptions = React.useMemo<SelectorOptionItem[]>(() => {
    const base: SelectorOptionItem[] = !isManagerOnly
      ? [{ value: NONE_SENTINEL, label: 'Chưa xếp phòng ban' }]
      : [];
    return [
      ...base,
      ...availableDepts.map((dept) => ({
        value: dept.id,
        label: formatDepartmentOption(dept.name),
      })),
    ];
  }, [availableDepts, isManagerOnly]);

  const roleSelectOptions = React.useMemo<SelectorOptionItem[]>(() => {
    const items: SelectorOptionItem[] = [{ value: 'EMPLOYEE', label: 'Nhân viên' }];
    if (!isManagerOnly) {
      items.push(
        { value: 'MANAGER', label: 'Quản lý' },
        { value: 'DIRECTOR', label: 'Giám đốc' },
      );
    }
    return items;
  }, [isManagerOnly]);

  const managerSelectOptions = React.useMemo<SelectorOptionItem[]>(() => {
    return [
      { value: NONE_SENTINEL, label: 'Chưa chỉ định' },
      ...managers.map((manager) => ({
        value: manager.id,
        label: manager.name,
      })),
    ];
  }, [managers]);

  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [departmentId, setDepartmentId] = React.useState<string>(defaultDept);
  const [jobTitle, setJobTitle] = React.useState('');
  const [role, setRole] = React.useState<Role>('EMPLOYEE');
  const [reportsToId, setReportsToId] = React.useState<string>(defaultManager);
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [errors, setErrors] = React.useState<{
    name?: string;
    email?: string;
    password?: string;
    departmentId?: string;
    form?: string;
  }>({});
  const [saving, setSaving] = React.useState(false);

  const nameInputRef = React.useRef<HTMLInputElement>(null);
  const emailInputRef = React.useRef<HTMLInputElement>(null);
  const deptRef = React.useRef<HTMLButtonElement>(null);
  const passwordInputRef = React.useRef<HTMLInputElement>(null);

  const close = React.useCallback(() => {
    if (saving) return;
    onOpenChange(false);
  }, [onOpenChange, saving]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!name.trim()) nextErrors.name = 'Vui lòng nhập họ và tên.';
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Vui lòng nhập địa chỉ email hợp lệ.';
    }
    if (password.length < 8) {
      nextErrors.password = 'Mật khẩu tạm cần tối thiểu 8 ký tự.';
    }
    if (isManagerOnly && !departmentId) {
      nextErrors.departmentId = 'Vui lòng chọn phòng ban bạn quản lý.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.name) {
        nameInputRef.current?.focus();
      } else if (nextErrors.email) {
        emailInputRef.current?.focus();
      } else if (nextErrors.departmentId) {
        deptRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }

    setSaving(true);
    const trimmedTitle = jobTitle.trim();
    const canLocalFallback =
      process.env.NODE_ENV === 'development' ||
      (process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && process.env.NODE_ENV !== 'test');
    try {
      const created = await apiFetch<CreatedOrgUser>('/api/org/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          role: isManagerOnly ? 'EMPLOYEE' : role,
          ...(trimmedTitle ? { jobTitle: trimmedTitle } : {}),
          departmentId: departmentId || null,
          reportsToId: reportsToId || null,
        }),
      });
      const selectedManager = managers.find((m) => m.id === reportsToId);
      onCreated({
        ...created,
        departmentId: created.departmentId ?? (departmentId || null),
        reportsToId: created.reportsToId ?? (reportsToId || null),
        jobTitle: created.jobTitle ?? (trimmedTitle || undefined),
        reportsToName: selectedManager?.name,
      });
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'CONFLICT' || err.status === 409)) {
        setErrors({ form: 'Email này đã có trong hệ thống.' });
        return;
      }
      if (err instanceof ApiError && err.status === 400) {
        setErrors({ form: err.message || 'Thông tin chưa hợp lệ.' });
        return;
      }
      const isOfflineOrSample =
        canLocalFallback &&
        (isSampleMode ||
          !(err instanceof ApiError) ||
          err.status === 404 ||
          err.status >= 500);
      if (isOfflineOrSample) {
        const selectedManager = managers.find((m) => m.id === reportsToId);
        onCreated({
          id: `u-local-${Date.now()}`,
          name: name.trim(),
          email: email.trim(),
          role: isManagerOnly ? 'EMPLOYEE' : role,
          departmentId: departmentId || null,
          reportsToId: reportsToId || null,
          jobTitle: trimmedTitle || undefined,
          reportsToName: selectedManager?.name,
        });
        onOpenChange(false);
        return;
      }
      setErrors({ form: 'Không thêm được nhân sự, vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
          event.preventDefault();
        }
      }}
      noValidate
      {...stylex.props(qhrmStyles.formColumn)}
    >
      <Layout
        height="auto"
        header={
          <DialogHeader
            title="Thêm nhân sự mới"
            subtitle="Tạo hồ sơ và tài khoản làm việc cho thành viên mới"
            onOpenChange={(nextOpen) => {
              if (!nextOpen) close();
            }}
            hasDivider
          />
        }
        content={
          <LayoutContent padding={5}>
            <div {...stylex.props(qhrmStyles.modalGrid)}>
              {errors.form ? (
                <div role="alert" {...stylex.props(qhrmStyles.modalFullSpan)}>
                  <Banner status="error" title="Không thể thêm nhân sự" description={errors.form} />
                </div>
              ) : null}

              <div {...stylex.props(qhrmStyles.modalField)}>
                <TextInput
                  ref={nameInputRef}
                  id="hr-user-name"
                  htmlName="name"
                  label="Họ và tên"
                  isRequired
                  autoComplete="name"
                  width="100%"
                  value={name}
                  onChange={(val) => {
                    setName(val);
                    if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  placeholder="Nguyễn Minh An"
                  status={errors.name ? { type: 'error', message: errors.name } : undefined}
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalField)}>
                <TextInput
                  ref={emailInputRef}
                  id="hr-user-email"
                  htmlName="email"
                  type="email"
                  label="Email công việc"
                  isRequired
                  autoComplete="email"
                  hasSpellCheck={false}
                  width="100%"
                  value={email}
                  onChange={(val) => {
                    setEmail(val);
                    if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  placeholder="minhan@qsystem.vn"
                  status={errors.email ? { type: 'error', message: errors.email } : undefined}
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalField)}>
                <Selector
                  ref={deptRef}
                  id="hr-user-dept"
                  label="Phòng ban"
                  width="100%"
                  value={departmentId || (isManagerOnly ? undefined : NONE_SENTINEL)}
                  onChange={(next) => {
                    setDepartmentId(!next || next === NONE_SENTINEL ? '' : next);
                    if (errors.departmentId) {
                      setErrors((prev) => ({ ...prev, departmentId: undefined }));
                    }
                  }}
                  options={deptSelectOptions}
                  status={
                    errors.departmentId ? { type: 'error', message: errors.departmentId } : undefined
                  }
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalField)}>
                <TextInput
                  id="hr-user-title"
                  label="Chức danh"
                  width="100%"
                  value={jobTitle}
                  onChange={setJobTitle}
                  placeholder="Chuyên viên kỹ thuật"
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalField)}>
                <Selector
                  id="hr-user-role"
                  label="Vai trò truy cập"
                  width="100%"
                  value={isManagerOnly ? 'EMPLOYEE' : role}
                  onChange={(nextRole) => {
                    if (nextRole) setRole(nextRole as Role);
                  }}
                  options={roleSelectOptions}
                  isDisabled={saving || isManagerOnly}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalField)}>
                <Selector
                  id="hr-user-manager"
                  label="Quản lý trực tiếp"
                  width="100%"
                  value={reportsToId || NONE_SENTINEL}
                  onChange={(next) => setReportsToId(!next || next === NONE_SENTINEL ? '' : next)}
                  options={managerSelectOptions}
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalFullSpan)}>
                <InputGroup
                  label="Mật khẩu tạm"
                  isRequired
                  description="Người dùng sẽ được yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên."
                  isDisabled={saving}
                  status={errors.password ? { type: 'error', message: errors.password } : undefined}
                >
                  <TextInput
                    ref={passwordInputRef}
                    id="hr-user-password"
                    htmlName="newPassword"
                    label=""
                    isLabelHidden
                    isRequired
                    autoComplete="new-password"
                    type={showPassword ? 'text' : 'password'}
                    width="100%"
                    value={password}
                    onChange={(val) => {
                      setPassword(val);
                      if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                    }}
                    placeholder="••••••••••••"
                    status={errors.password ? { type: 'error' } : undefined}
                    isDisabled={saving}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    isIconOnly
                    aria-pressed={showPassword}
                    label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    icon={
                      showPassword ? (
                        <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <Eye size={16} strokeWidth={1.5} aria-hidden="true" />
                      )
                    }
                    onClick={() => setShowPassword((prev) => !prev)}
                    isDisabled={saving}
                  />
                </InputGroup>
              </div>

              <div {...stylex.props(qhrmStyles.modalFullSpan, qhrmStyles.infoCallout)}>
                <ShieldCheck size={16} strokeWidth={1.5} aria-hidden="true" />
                <Text type="supporting" color="secondary">
                  Tài khoản sẽ chỉ được cấp quyền theo vai trò và phòng ban được lựa chọn.
                </Text>
              </div>
            </div>
          </LayoutContent>
        }
        footer={
          <LayoutFooter padding={4} hasDivider>
            <div {...stylex.props(qhrmStyles.modalFooterBar)}>
              <Button variant="secondary" label="Hủy" onClick={close} isDisabled={saving} />
              <Button
                type="submit"
                variant="primary"
                label={saving ? 'Đang lưu…' : 'Tạo nhân sự'}
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                isDisabled={saving}
                isLoading={saving}
              />
            </div>
          </LayoutFooter>
        }
      />
    </form>
  );
}

export function CreateUserModal({
  open,
  onOpenChange,
  me,
  departments,
  managers = [],
  isSampleMode = false,
  onCreated,
}: CreateUserModalProps) {
  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      width={560}
      padding={0}
      purpose="form"
    >
      {open ? (
        <CreateUserDialog
          onOpenChange={onOpenChange}
          me={me}
          departments={departments}
          managers={managers}
          isSampleMode={isSampleMode}
          onCreated={onCreated}
        />
      ) : null}
    </Dialog>
  );
}
