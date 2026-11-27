'use client';

import * as React from 'react';
import { Camera, Settings, Trash2 } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { LoadingSkeleton, PageHeader, PageState, toast } from '../../../components/ui';
import { PersonalDataPrivacyCard } from '../../../components/account/PersonalDataPrivacyCard';
import { ApiError, apiFetch, invalidateApiCache } from '../../../lib/api/client';
import { prepareAvatarDataUrl } from '../../../lib/avatar';
import { useSession } from '../../../lib/auth/session-context';
import { humanizeApiError } from '../../../lib/errors/humanize';
import { accountStyles } from './account.styles';

function humanize(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function formatAccountRole(role?: string): string {
  if (role === 'MANAGER') return 'Quản lý';
  if (role === 'EMPLOYEE') return 'Nhân viên';
  return 'Quản trị viên';
}

function guardImeEnter(event: React.KeyboardEvent<HTMLFormElement>) {
  if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
    event.preventDefault();
  }
}

function AccountPageContent() {
  const { me: sessionMe, updateMe } = useSession();
  const [me, setMe] = React.useState<MeResponse | null>(sessionMe);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(!sessionMe);
  const [attempt, setAttempt] = React.useState(0);

  const [editingProfile, setEditingProfile] = React.useState(false);
  const [displayName, setDisplayName] = React.useState(sessionMe?.name ?? '');
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileError, setProfileError] = React.useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const [avatarError, setAvatarError] = React.useState<string | null>(null);

  const displayNameRef = React.useRef<HTMLInputElement>(null);
  const avatarInputRef = React.useRef<HTMLInputElement>(null);
  const avatarInputId = React.useId();
  const avatarHintId = React.useId();

  React.useEffect(() => {
    let active = true;
    if (sessionMe && attempt === 0) {
      setMe(sessionMe);
      setDisplayName(sessionMe.name);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);

    apiFetch<Partial<MeResponse>>('/api/me').then(
      (response) => {
        if (!active) return;
        const resolved: MeResponse = {
          id: response?.id ?? '',
          name: response?.name ?? '',
          email: response?.email ?? '',
          role: response?.role ?? 'EMPLOYEE',
          departmentId: response?.departmentId ?? null,
          departmentName: response?.departmentName ?? null,
          managedDepartmentIds: Array.isArray(response?.managedDepartmentIds)
            ? response.managedDepartmentIds
            : [],
          avatarUrl: response?.avatarUrl ?? null,
        };
        setMe(resolved);
        setDisplayName(resolved.name);
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        setLoadError(humanize(err));
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, sessionMe]);

  async function handleSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    if (!me || savingProfile) return;
    const trimmed = displayName.trim();
    if (!trimmed) {
      setProfileError('Vui lòng nhập họ và tên.');
      displayNameRef.current?.focus();
      return;
    }
    setProfileError(null);
    setSavingProfile(true);
    try {
      const updated = await apiFetch<{ name?: string }>('/api/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const resolvedName = updated?.name?.trim() || trimmed;
      const nextMe: MeResponse = { ...me, name: resolvedName };
      invalidateApiCache('/api/me');
      setMe(nextMe);
      updateMe(nextMe);
      setDisplayName(resolvedName);
      setEditingProfile(false);
      toast.success('Đã cập nhật thông tin cá nhân.');
    } catch (err) {
      const message = humanize(err);
      setProfileError(message);
      toast.error(message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveAvatar(nextAvatarUrl: string | null) {
    if (!me || uploadingAvatar) return;
    setUploadingAvatar(true);
    setAvatarError(null);
    try {
      const updated = await apiFetch<{ avatarUrl?: string | null }>('/api/me/avatar', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatarUrl: nextAvatarUrl }),
      });
      const resolvedUrl = updated?.avatarUrl ?? nextAvatarUrl;
      const nextMe: MeResponse = { ...me, avatarUrl: resolvedUrl };
      invalidateApiCache('/api/me');
      setMe(nextMe);
      updateMe(nextMe);
      toast.success(resolvedUrl ? 'Đã cập nhật ảnh đại diện.' : 'Đã gỡ ảnh đại diện.');
    } catch (err) {
      const message = err instanceof Error && !(err instanceof ApiError) ? err.message : humanize(err);
      setAvatarError(message);
      toast.error(message);
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleAvatarFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarError(null);
    try {
      const dataUrl = await prepareAvatarDataUrl(file);
      await saveAvatar(dataUrl);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không xử lý được tệp ảnh đã chọn.';
      setAvatarError(message);
      toast.error(message);
    }
  }

  if (!me) {
    return (
      <PageState
        state={loading ? 'loading' : 'error'}
        rows={3}
        errorDescription={loadError ?? undefined}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    );
  }

  const roleLabel = formatAccountRole(me.role);

  return (
    <section aria-label="Thông tin cá nhân" {...stylex.props(accountStyles.page)}>
      <PageHeader
        title="Thông tin cá nhân"
        subtitle="Quản lý hồ sơ cá nhân và ảnh đại diện của bạn"
      />

      <div {...stylex.props(accountStyles.stack)}>
        <div id="qa-profile">
              <Card padding={5} xstyle={accountStyles.sectionCard}>
                <VStack gap={4}>
                  <div {...stylex.props(accountStyles.profileIdentityRow)}>
                    <div {...stylex.props(accountStyles.profileIdentityMain)}>
                      <Avatar
                        name={me.name}
                        src={me.avatarUrl ?? undefined}
                        size="lg"
                        tooltip={false}
                      />
                      <div {...stylex.props(accountStyles.profileIdentityMeta)}>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Heading level={2}>{me.name}</Heading>
                          <Badge label={roleLabel} variant="warning" />
                        </HStack>
                        <Text
                          as="p"
                          type="supporting"
                          color="secondary"
                          xstyle={accountStyles.profileEmail}
                        >
                          {me.email}
                        </Text>
                        <div {...stylex.props(accountStyles.avatarStatusText)}>
                          <Text id={avatarHintId} as="p" type="supporting" color="secondary">
                            Ảnh đại diện: PNG, JPG, WebP hoặc GIF (tối đa 5 MB).
                          </Text>
                          {avatarError ? (
                            <Text as="p" role="alert" type="supporting" xstyle={accountStyles.avatarErrorText}>
                              {avatarError}
                            </Text>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div {...stylex.props(accountStyles.profileActions)}>
                      <label htmlFor={avatarInputId} {...stylex.props(accountStyles.visuallyHiddenInput)}>
                        Chọn ảnh đại diện
                      </label>
                      <input
                        ref={avatarInputRef}
                        id={avatarInputId}
                        name="avatar"
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        aria-describedby={avatarHintId}
                        disabled={uploadingAvatar}
                        onChange={(event) => void handleAvatarFileChange(event)}
                        {...stylex.props(accountStyles.visuallyHiddenInput)}
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        isLoading={uploadingAvatar}
                        isDisabled={uploadingAvatar}
                        label={me.avatarUrl ? 'Đổi ảnh đại diện' : 'Tải ảnh đại diện'}
                        aria-describedby={avatarHintId}
                        icon={<Camera size={14} strokeWidth={1.6} aria-hidden="true" />}
                        onClick={() => avatarInputRef.current?.click()}
                      />
                      {me.avatarUrl ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          isDisabled={uploadingAvatar}
                          label="Gỡ ảnh"
                          icon={<Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() => void saveAvatar(null)}
                        />
                      ) : null}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-expanded={editingProfile}
                        label={editingProfile ? 'Đóng' : 'Chỉnh sửa'}
                        icon={<Settings size={14} strokeWidth={1.6} aria-hidden="true" />}
                        onClick={() => {
                          if (editingProfile) {
                            setDisplayName(me.name);
                            setProfileError(null);
                          }
                          setEditingProfile((prev) => !prev);
                        }}
                      />
                    </div>
                  </div>

                  <Divider />

                    <form onSubmit={handleSaveProfile} onKeyDown={guardImeEnter} noValidate>
                      <div {...stylex.props(accountStyles.formGrid)}>
                        <TextInput
                          ref={displayNameRef}
                          id="qa-name"
                          htmlName="name"
                          label="Họ và tên"
                          autoComplete="name"
                          isReadOnly={!editingProfile}
                          value={editingProfile ? displayName : me.name}
                          status={
                            profileError ? { type: 'error', message: profileError } : undefined
                          }
                          onChange={(value) => {
                            setDisplayName(value);
                            if (profileError && value.trim()) setProfileError(null);
                          }}
                        />
                        <TextInput
                          id="qa-email"
                          htmlName="email"
                          type="email"
                          label="Email công việc"
                          autoComplete="email"
                          hasSpellCheck={false}
                          isReadOnly
                          value={me.email}
                        />
                        <TextInput
                          id="qa-role"
                          htmlName="role"
                          label="Vai trò"
                          isReadOnly
                          value={roleLabel}
                        />
                        <TextInput
                          id="qa-department"
                          htmlName="organization"
                          label="Phòng ban"
                          autoComplete="organization"
                          isReadOnly
                          value={me.departmentName?.trim() || 'Chưa phân phòng ban'}
                        />
                      </div>

                      {editingProfile ? (
                        <div {...stylex.props(accountStyles.formActions)}>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            isDisabled={savingProfile}
                            label="Hủy"
                            onClick={() => {
                              setDisplayName(me.name);
                              setProfileError(null);
                              setEditingProfile(false);
                            }}
                          />
                          <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            isLoading={savingProfile}
                            isDisabled={savingProfile}
                            label="Lưu thay đổi"
                          />
                        </div>
                      ) : null}
                    </form>
                  </VStack>
                </Card>
        </div>

        <div id="qa-privacy" style={{ paddingBottom: 72 }}>
          <PersonalDataPrivacyCard />
        </div>
      </div>
    </section>
  );
}

export default function AccountPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={3} label="Đang tải thông tin tài khoản" />}>
      <AccountPageContent />
    </React.Suspense>
  );
}
