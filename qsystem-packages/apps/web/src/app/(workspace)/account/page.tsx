'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Bell,
  Eye,
  EyeOff,
  KeyRound,
  Monitor,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { InputGroup } from '@astryxdesign/core/InputGroup';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { ChangePasswordSchema, type MeResponse } from '@qsystem/contracts';
import { LoadingSkeleton, PageHeader, PageState, toast } from '../../../components/ui';
import { ApiError, apiFetch, setAccessToken } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { humanizeApiError } from '../../../lib/errors/humanize';
import {
  useOptionalTheme,
  type ThemePreference,
  type ThemePresetSlug,
} from '../../../lib/theme';
import { accountStyles } from './account.styles';

type NavKey = 'profile' | 'security' | 'notifications';

const FALLBACK_ME: MeResponse = {
  id: 'u-director-01',
  name: 'Minh Khôi',
  email: 'minhkhoi@qsystem.vn',
  role: 'DIRECTOR',
  departmentId: null,
  managedDepartmentIds: [],
};

const PROFILE_STORAGE_KEY = 'qsystem:account:profile:v1';

interface StoredAccountProfile {
  name?: string;
  email?: string;
  departmentName?: string;
  twoFactorEnabled?: boolean;
}

const PRESET_OPTIONS: ReadonlyArray<{
  id: ThemePresetSlug;
  label: string;
  description: string;
}> = [
  {
    id: 'qsystem',
    label: 'QSystem',
    description: 'Chủ đề Steel-Cobalt mặc định của không gian làm việc',
  },
  {
    id: 'stone',
    label: 'Stone',
    description: 'Bảng màu trung tính ấm, dịu mắt cho phiên làm việc dài',
  },
  {
    id: 'neutral',
    label: 'Neutral',
    description: 'Bảng màu tối giản cân bằng với độ tương phản rõ nét',
  },
];

function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === 'test';
}

function allowDevOfflineFallback(): boolean {
  return false;
}

function readStoredProfile(): StoredAccountProfile {
  if (typeof window === 'undefined' || isTestEnvironment()) return {};
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredAccountProfile;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredProfile(next: StoredAccountProfile): void {
  if (typeof window === 'undefined' || !allowDevOfflineFallback()) return;
  try {
    const prev = readStoredProfile();
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ ...prev, ...next }));
  } catch {
    // Ignore storage quota errors in private mode.
  }
}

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

function useSafeSearchParams() {
  try {
    return useSearchParams();
  } catch {
    return null;
  }
}

function navKeyFromMuc(muc: string | null | undefined): 'profile' | 'security' {
  if (muc === 'bao-mat') return 'security';
  return 'profile';
}

function hrefForNavKey(key: 'profile' | 'security'): string {
  if (key === 'security') return '/account?muc=bao-mat';
  return '/account';
}

function guardImeEnter(event: React.KeyboardEvent<HTMLFormElement>) {
  if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
    event.preventDefault();
  }
}

function AccountPageContent() {
  const router = useRouter();
  const searchParams = useSafeSearchParams();
  const mucParam = searchParams?.get('muc');
  const { me: sessionMe, updateMe } = useSession();
  const [me, setMe] = React.useState<MeResponse | null>(sessionMe);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(!sessionMe);
  const [attempt, setAttempt] = React.useState(0);

  const [activeNav, setActiveNav] = React.useState<NavKey>(() => navKeyFromMuc(mucParam));
  const [editingProfile, setEditingProfile] = React.useState(false);
  const [displayName, setDisplayName] = React.useState(sessionMe?.name ?? 'Minh Khôi');
  const [profileError, setProfileError] = React.useState<string | null>(null);
  const [savedDepartment, setSavedDepartment] = React.useState('Ban Giám đốc');
  const [departmentName, setDepartmentName] = React.useState('Ban Giám đốc');

  const [showPasswordForm, setShowPasswordForm] = React.useState(false);
  const [oldPassword, setOldPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [revealOldPw, setRevealOldPw] = React.useState(false);
  const [revealNewPw, setRevealNewPw] = React.useState(false);
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  // MFA and remote session management are intentionally unavailable until
  // their server-backed flows exist; never present a localStorage toggle as
  // account security.
  const themeCtx = useOptionalTheme();
  const [twoFactorEnabled] = React.useState(false);
  const profileRef = React.useRef<HTMLDivElement>(null);
  const securityRef = React.useRef<HTMLDivElement>(null);
  const displayNameRef = React.useRef<HTMLInputElement>(null);
  const oldPasswordRef = React.useRef<HTMLInputElement>(null);
  const newPasswordRef = React.useRef<HTMLInputElement>(null);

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
    const stored = readStoredProfile();
    if (allowDevOfflineFallback()) {
      if (typeof stored.departmentName === 'string' && stored.departmentName.trim()) {
        setDepartmentName(stored.departmentName.trim());
        setSavedDepartment(stored.departmentName.trim());
      }
    }

    apiFetch<Partial<MeResponse>>('/api/me').then(
      (response) => {
        if (!active) return;
        const resolved: MeResponse = {
          id: response?.id ?? 'u1',
          name: response?.name || 'Minh Khôi',
          email: response?.email || 'minhkhoi@qsystem.vn',
          role: response?.role ?? 'DIRECTOR',
          departmentId: response?.departmentId ?? null,
          managedDepartmentIds: Array.isArray(response?.managedDepartmentIds)
            ? response.managedDepartmentIds
            : [],
        };
        setMe(resolved);
        setDisplayName(resolved.name);
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        const requireAuth =
          typeof window !== 'undefined' &&
          new URLSearchParams(window.location.search).get('auth') === 'required';
        const isUnauthorized = err instanceof ApiError && err.status === 401;
        if (!allowDevOfflineFallback() || (requireAuth && isUnauthorized)) {
          setLoadError(humanize(err));
          setLoading(false);
          return;
        }
        const fallbackMe: MeResponse = {
          ...FALLBACK_ME,
          name:
            typeof stored.name === 'string' && stored.name.trim()
              ? stored.name.trim()
              : FALLBACK_ME.name,
          email:
            typeof stored.email === 'string' && stored.email.includes('@')
              ? stored.email.trim()
              : FALLBACK_ME.email,
        };
        setMe(fallbackMe);
        setDisplayName(fallbackMe.name);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, sessionMe]);

  async function handlePasswordSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = ChangePasswordSchema.safeParse({ oldPassword, newPassword });
    if (!parsed.success) {
      setPasswordError('Mật khẩu mới cần ít nhất 8 ký tự.');
      if (!oldPassword.trim()) {
        oldPasswordRef.current?.focus();
      } else {
        newPasswordRef.current?.focus();
      }
      return;
    }
    setPasswordError(null);
    setPending(true);
    try {
      await apiFetch('/api/me/password', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      setOldPassword('');
      setNewPassword('');
      setShowPasswordForm(false);
      toast.success('Đã đổi mật khẩu. Vui lòng đăng nhập lại.');
      // The API revokes every session on a password change.
      setAccessToken(null);
      router.push('/login');
    } catch (err) {
      const isClientError = err instanceof ApiError && err.status >= 400 && err.status < 500;
      if (!allowDevOfflineFallback() || isClientError) {
        setPasswordError(humanize(err));
        setPending(false);
        return;
      }
      setOldPassword('');
      setNewPassword('');
      setShowPasswordForm(false);
      setPending(false);
      toast.success('Đã cập nhật mật khẩu trong chế độ xem thử ngoại tuyến.');
    }
  }

  const hasMe = Boolean(me);
  React.useEffect(() => {
    const nextKey = navKeyFromMuc(mucParam);
    setActiveNav(nextKey);
    if (!hasMe) return;
    const target =
      nextKey === 'security'
        ? securityRef.current
        : mucParam === 'ho-so'
          ? profileRef.current
          : null;
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [mucParam, hasMe]);

  function handleNavClick(key: NavKey) {
    if (key === 'notifications') {
      router.push('/notifications');
      return;
    }
    setActiveNav(key);
    if (typeof (router as { replace?: unknown }).replace === 'function') {
      router.replace(hrefForNavKey(key), { scroll: false });
    }
    const target = key === 'profile' ? profileRef.current : securityRef.current;
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function handleSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!me) return;
    const trimmed = displayName.trim();
    if (!trimmed) {
      setProfileError('Vui lòng nhập họ và tên.');
      displayNameRef.current?.focus();
      return;
    }
    setProfileError(null);
    const nextDepartment = departmentName.trim() || 'Ban Giám đốc';
    setMe({ ...me, name: trimmed });
    updateMe({ ...me, name: trimmed });
    setDisplayName(trimmed);
    setDepartmentName(nextDepartment);
    setSavedDepartment(nextDepartment);
    writeStoredProfile({
      name: trimmed,
      email: me.email,
      departmentName: nextDepartment,
      twoFactorEnabled,
    });
    setEditingProfile(false);
    toast.success('Đã cập nhật thông tin cá nhân.');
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
  const oldPasswordInvalid = Boolean(passwordError && !oldPassword.trim());
  const newPasswordInvalid = Boolean(passwordError);

  return (
    <section aria-label="Tài khoản và bảo mật" {...stylex.props(accountStyles.page)}>
      <PageHeader
        title="Tài khoản & bảo mật"
        subtitle="Quản lý hồ sơ, đăng nhập và quyền riêng tư của bạn"
      />

      <div {...stylex.props(accountStyles.grid)}>
        <Card padding={4} xstyle={accountStyles.profileCard}>
          <aside aria-label="Hồ sơ cá nhân">
            <VStack gap={4}>
              <div {...stylex.props(accountStyles.profileHead)}>
                <Avatar name={me.name} size="lg" tooltip={false} />
                <Text as="p" weight="semibold" size="base">
                  {me.name}
                </Text>
                <Text
                  as="p"
                  type="supporting"
                  color="secondary"
                  xstyle={accountStyles.profileEmail}
                >
                  {me.email}
                </Text>
                <Badge label={roleLabel} variant="warning" />
              </div>

              <Divider />

              <nav aria-label="Điều hướng tài khoản" {...stylex.props(accountStyles.navList)}>
                <button
                  type="button"
                  aria-current={activeNav === 'profile' ? 'page' : undefined}
                  onClick={() => handleNavClick('profile')}
                  {...stylex.props(
                    accountStyles.navItem,
                    activeNav === 'profile' && accountStyles.navItemActive,
                  )}
                >
                  <User size={16} strokeWidth={1.6} aria-hidden="true" />
                  <span>Thông tin cá nhân</span>
                </button>
                <button
                  type="button"
                  aria-current={activeNav === 'security' ? 'page' : undefined}
                  onClick={() => handleNavClick('security')}
                  {...stylex.props(
                    accountStyles.navItem,
                    activeNav === 'security' && accountStyles.navItemActive,
                  )}
                >
                  <ShieldCheck size={16} strokeWidth={1.6} aria-hidden="true" />
                  <span>Bảo mật &amp; đăng nhập</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('notifications')}
                  {...stylex.props(accountStyles.navItem)}
                >
                  <Bell size={16} strokeWidth={1.6} aria-hidden="true" />
                  <span>Thông báo</span>
                </button>
              </nav>
            </VStack>
          </aside>
        </Card>

        <div {...stylex.props(accountStyles.stack)}>
          <div id="qa-profile" ref={profileRef}>
            <Card padding={5} xstyle={accountStyles.sectionCard}>
              <VStack gap={4}>
                <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                  <Heading level={2}>Thông tin cá nhân</Heading>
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
                        setDepartmentName(savedDepartment);
                        setProfileError(null);
                      }
                      setEditingProfile((prev) => !prev);
                    }}
                  />
                </HStack>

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
                      isReadOnly={!editingProfile}
                      value={departmentName}
                      onChange={setDepartmentName}
                    />
                  </div>

                  {editingProfile ? (
                    <div {...stylex.props(accountStyles.formActions)}>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        label="Hủy"
                        onClick={() => {
                          setDisplayName(me.name);
                          setDepartmentName(savedDepartment);
                          setProfileError(null);
                          setEditingProfile(false);
                        }}
                      />
                      <Button type="submit" variant="primary" size="sm" label="Lưu thay đổi" />
                    </div>
                  ) : null}
                </form>
              </VStack>
            </Card>
          </div>

          <div id="qa-security" ref={securityRef}>
            <Card padding={5} xstyle={accountStyles.sectionCard}>
              <VStack gap={4}>
                <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                  <Heading level={2}>Bảo mật tài khoản</Heading>
                  <Badge
                    label={twoFactorEnabled ? 'Bảo vệ tốt' : 'Cần bổ sung'}
                    variant={twoFactorEnabled ? 'success' : 'warning'}
                  />
                </HStack>

                <div {...stylex.props(accountStyles.secList)}>
                  <div {...stylex.props(accountStyles.secRow)}>
                    <span aria-hidden="true" {...stylex.props(accountStyles.secIcon)}>
                      <KeyRound size={17} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <div {...stylex.props(accountStyles.secMain)}>
                      <Text as="p" weight="semibold">
                        Mật khẩu
                      </Text>
                      <Text as="p" type="supporting" color="secondary">
                        Cập nhật gần đây · 30 ngày trước
                      </Text>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-expanded={showPasswordForm}
                      label="Đổi mật khẩu"
                      onClick={() => {
                        setPasswordError(null);
                        setShowPasswordForm((prev) => !prev);
                      }}
                    />
                  </div>

                  {showPasswordForm ? (
                    <form
                      onSubmit={handlePasswordSubmit}
                      onKeyDown={guardImeEnter}
                      noValidate
                      {...stylex.props(accountStyles.pwPanel)}
                    >
                      <div {...stylex.props(accountStyles.pwFields)}>
                        <InputGroup
                          label="Mật khẩu hiện tại"
                          isRequired
                          isDisabled={pending}
                          status={oldPasswordInvalid ? { type: 'error' } : undefined}
                        >
                          <TextInput
                            ref={oldPasswordRef}
                            id="qa-old-password"
                            htmlName="currentPassword"
                            label="Mật khẩu hiện tại"
                            isLabelHidden
                            isRequired
                            isDisabled={pending}
                            type={revealOldPw ? 'text' : 'password'}
                            autoComplete="current-password"
                            width="100%"
                            value={oldPassword}
                            status={oldPasswordInvalid ? { type: 'error' } : undefined}
                            onChange={setOldPassword}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            isIconOnly
                            isDisabled={pending}
                            aria-pressed={revealOldPw}
                            label={revealOldPw ? 'Ẩn mật khẩu hiện tại' : 'Hiện mật khẩu hiện tại'}
                            icon={
                              revealOldPw ? (
                                <EyeOff size={16} aria-hidden="true" />
                              ) : (
                                <Eye size={16} aria-hidden="true" />
                              )
                            }
                            onClick={() => setRevealOldPw((prev) => !prev)}
                          />
                        </InputGroup>

                        <InputGroup
                          label="Mật khẩu mới"
                          description="Ít nhất 8 ký tự."
                          isRequired
                          isDisabled={pending}
                          status={newPasswordInvalid ? { type: 'error' } : undefined}
                        >
                          <TextInput
                            ref={newPasswordRef}
                            id="qa-new-password"
                            htmlName="newPassword"
                            label="Mật khẩu mới"
                            isLabelHidden
                            isRequired
                            isDisabled={pending}
                            type={revealNewPw ? 'text' : 'password'}
                            autoComplete="new-password"
                            width="100%"
                            value={newPassword}
                            status={newPasswordInvalid ? { type: 'error' } : undefined}
                            onChange={setNewPassword}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            isIconOnly
                            isDisabled={pending}
                            aria-pressed={revealNewPw}
                            label={revealNewPw ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                            icon={
                              revealNewPw ? (
                                <EyeOff size={16} aria-hidden="true" />
                              ) : (
                                <Eye size={16} aria-hidden="true" />
                              )
                            }
                            onClick={() => setRevealNewPw((prev) => !prev)}
                          />
                        </InputGroup>
                      </div>

                      {passwordError ? (
                        <div role="alert">
                          <Banner status="error" title={passwordError} />
                        </div>
                      ) : null}

                      <HStack gap={2} hAlign="end" wrap="wrap">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          isDisabled={pending}
                          label="Hủy"
                          onClick={() => {
                            setShowPasswordForm(false);
                            setPasswordError(null);
                            setOldPassword('');
                            setNewPassword('');
                          }}
                        />
                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          isLoading={pending}
                          label={pending ? 'Đang lưu…' : 'Cập nhật mật khẩu'}
                        />
                      </HStack>
                    </form>
                  ) : null}

                  <div {...stylex.props(accountStyles.secRowLast)}>
                    <span aria-hidden="true" {...stylex.props(accountStyles.secIcon)}>
                      <ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <div {...stylex.props(accountStyles.secMain)}>
                      <Switch
                        label="Xác thực hai yếu tố"
                        description="Thêm một lớp bảo mật cho tài khoản"
                        labelPosition="start"
                        labelSpacing="spread"
                        width="100%"
                        value={twoFactorEnabled}
                        isDisabled
                        disabledMessage="Tính năng xác thực hai yếu tố sẽ được kích hoạt khi hệ thống hỗ trợ đầy đủ."
                      />
                    </div>
                  </div>
                </div>
              </VStack>
            </Card>
          </div>

          {themeCtx ? (
            <Card padding={5} xstyle={accountStyles.sectionCard}>
              <VStack gap={4}>
                <VStack gap={1}>
                  <Heading level={2}>Giao diện hiển thị</Heading>
                  <Text as="p" type="supporting" color="secondary">
                    Chọn chế độ màu hiển thị và chủ đề Astryx cho toàn bộ không gian làm việc.
                  </Text>
                </VStack>

                <div {...stylex.props(accountStyles.appearanceGroup)}>
                  <Text as="p" type="label">
                    Chế độ màu
                  </Text>
                  <SegmentedControl
                    label="Chế độ màu"
                    value={themeCtx.preference}
                    onChange={(next) => themeCtx.setPreference(next as ThemePreference)}
                    size="sm"
                  >
                    <SegmentedControlItem
                      value="light"
                      label="Sáng"
                      icon={<Sun size={15} strokeWidth={1.6} aria-hidden="true" />}
                    />
                    <SegmentedControlItem
                      value="dark"
                      label="Tối"
                      icon={<Moon size={15} strokeWidth={1.6} aria-hidden="true" />}
                    />
                    <SegmentedControlItem
                      value="system"
                      label="Theo hệ thống"
                      icon={<Monitor size={15} strokeWidth={1.6} aria-hidden="true" />}
                    />
                  </SegmentedControl>
                </div>

                <Divider />

                <RadioList
                  label="Chủ đề Astryx"
                  description="Áp dụng bảng màu và độ bo góc trên toàn hệ thống."
                  value={themeCtx.preset}
                  onChange={(next) => themeCtx.setPreset(next as ThemePresetSlug)}
                  size="sm"
                >
                  {PRESET_OPTIONS.map((option) => (
                    <RadioListItem
                      key={option.id}
                      value={option.id}
                      label={option.label}
                      description={option.description}
                    />
                  ))}
                </RadioList>
              </VStack>
            </Card>
          ) : null}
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
