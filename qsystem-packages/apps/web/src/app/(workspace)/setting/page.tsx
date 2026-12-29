'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { NotificationsView } from '../../../components/notifications/NotificationsView';
import { LoadingSkeleton, PageHeader, SettingAppleHeader } from '../../../components/ui';
import { apiFetch } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import {
  useOptionalTheme,
  type TextScalePreference,
  type ThemePreference,
  type ThemePresetSlug,
} from '../../../lib/theme';
import { settingStyles } from './setting.styles';

type SettingSection = 'giao-dien' | 'bao-mat' | 'thong-bao';

const TEXT_SCALE_OPTIONS: ReadonlyArray<{
  id: TextScalePreference;
  label: string;
  sample: string;
  description: string;
}> = [
  { id: 'compact', label: 'Nhỏ (90%)', sample: 'Aa', description: 'Hiển thị nhiều thông tin hơn trên màn hình nhỏ' },
  { id: 'normal', label: 'Mặc định (100%)', sample: 'Aa', description: 'Tỷ lệ tiêu chuẩn, đồng bộ theo cỡ chữ hệ thống' },
  { id: 'large', label: 'Lớn (112,5%)', sample: 'Aa', description: 'Dễ đọc hơn khi làm việc lâu trên màn hình lớn' },
  { id: 'xlarge', label: 'Rất lớn (125%)', sample: 'Aa', description: 'Tối ưu khả năng đọc và hỗ trợ thị lực' },
];

const COLOR_MODE_OPTIONS: ReadonlyArray<{
  id: ThemePreference;
  label: string;
  thumbClass: string;
}> = [
  { id: 'light', label: 'Sáng', thumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-light' },
  { id: 'dark', label: 'Tối', thumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-dark' },
  { id: 'system', label: 'Theo hệ thống', thumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-system' },
];

const PRESET_OPTIONS: ReadonlyArray<{
  id: ThemePresetSlug;
  label: string;
  description: string;
  darkThumbClass: string;
  lightThumbClass: string;
}> = [
  {
    id: 'qsystem',
    label: 'QSystem',
    description: 'Apple Warm Editorial mặc định của không gian làm việc',
    darkThumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-dark',
    lightThumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-light',
  },
  {
    id: 'stone',
    label: 'Stone',
    description: 'Trung tính ấm dịu mắt cho phiên làm việc dài',
    darkThumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-stone',
    lightThumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-stone-light',
  },
  {
    id: 'neutral',
    label: 'Neutral',
    description: 'Tối giản cân bằng với độ tương phản rõ nét',
    darkThumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-neutral',
    lightThumbClass: 'sapphire-theme-thumb sapphire-theme-thumb-neutral-light',
  },
];

function ThemeThumbnail({ className }: { className: string }) {
  return (
    <span className={className} aria-hidden="true">
      <span className="sapphire-theme-thumb-side" />
      <span className="sapphire-theme-thumb-main">
        <span className="sapphire-theme-thumb-bar" />
        <span className="sapphire-theme-thumb-cards">
          <span className="sapphire-theme-thumb-box" />
          <span className="sapphire-theme-thumb-box" />
        </span>
      </span>
    </span>
  );
}

function useSafeSearchParams() {
  try {
    return useSearchParams();
  } catch {
    return null;
  }
}

function resolveSection(muc: string | null | undefined): SettingSection {
  if (muc === 'bao-mat' || muc === 'thong-bao') {
    return muc;
  }
  return 'giao-dien';
}

function SettingPageContent() {
  const searchParams = useSafeSearchParams();
  const activeSection = resolveSection(searchParams?.get('muc'));
  const { me: sessionMe } = useSession();
  const [email, setEmail] = React.useState(sessionMe?.email ?? '');
  const themeCtx = useOptionalTheme();
  const [twoFactorEnabled] = React.useState(false);

  React.useEffect(() => {
    if (sessionMe?.email) {
      setEmail(sessionMe.email);
      return;
    }
    let active = true;
    apiFetch<Partial<MeResponse>>('/api/me')
      .then((response) => {
        if (!active || !response?.email) return;
        setEmail(response.email);
      })
      .catch(() => {
        // Fallback smoothly without blocking workspace settings.
      });
    return () => {
      active = false;
    };
  }, [sessionMe?.email]);

  const changePasswordHref = email
    ? `/forget-password?email=${encodeURIComponent(email)}&from=setting`
    : '/forget-password?from=setting';

  const showAppearance = activeSection === 'giao-dien';
  const showSecurity = activeSection === 'bao-mat';
  const showNotifications = activeSection === 'thong-bao';

  const pageHeaderCopy = showSecurity
    ? {
        title: 'Bảo mật & đăng nhập',
        subtitle: 'Quản lý mật khẩu và các lớp bảo vệ tài khoản của bạn.',
      }
    : showNotifications
      ? {
          title: 'Cài đặt thông báo',
          subtitle: 'Kiểm soát hộp thư và các kênh nhận cập nhật từ từng phân hệ.',
        }
      : {
          title: 'Giao diện hiển thị',
          subtitle: 'Cá nhân hóa chế độ màu và chủ đề cho không gian làm việc.',
        };

  const router = useRouter();
  const activeSettingSegment = showNotifications
    ? 'notifications'
    : showSecurity
      ? 'workspace'
      : 'appearance';

  return (
    <section aria-label={pageHeaderCopy.title} {...stylex.props(settingStyles.page)}>
      <PageHeader
        title={pageHeaderCopy.title}
      />

      <SettingAppleHeader
        activeSegment={activeSettingSegment}
        onSegmentChange={(segment) => {
          if (segment === 'appearance') {
            router?.push('/setting?muc=giao-dien');
          } else if (segment === 'notifications') {
            router?.push('/setting?muc=thong-bao');
          } else {
            router?.push('/setting?muc=bao-mat');
          }
        }}
      />

      <div {...stylex.props(settingStyles.stack)}>
        {showAppearance && themeCtx ? (
          <div id="giao-dien" style={{ display: 'grid', gap: 16 }}>
            <Card padding={5} xstyle={settingStyles.sectionCard}>
              <VStack gap={4}>
                <VStack gap={1}>
                  <Heading level={2}>Chế độ màu</Heading>
                  <Text as="p" type="supporting" color="secondary">
                    Chọn chế độ phù hợp với môi trường làm việc.
                  </Text>
                </VStack>

                <div className="sapphire-theme-grid" role="radiogroup" aria-label="Chế độ màu">
                  {COLOR_MODE_OPTIONS.map((option) => {
                    const checked = themeCtx.preference === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        className="sapphire-theme-card"
                        onClick={() => themeCtx.setPreference(option.id)}
                      >
                        <ThemeThumbnail className={option.thumbClass} />
                        <Text as="span" size="sm" weight="semibold">
                          {option.label}
                        </Text>
                      </button>
                    );
                  })}
                </div>
              </VStack>
            </Card>

            <Card padding={5} xstyle={settingStyles.sectionCard}>
              <VStack gap={4}>
                <VStack gap={1}>
                  <Heading level={2}>Chủ đề Astryx</Heading>
                  <Text as="p" type="supporting" color="secondary">
                    Thay đổi bảng màu giao diện. Chế độ Sáng/Tối được giữ nguyên.
                  </Text>
                </VStack>

                <div className="sapphire-theme-grid" role="radiogroup" aria-label="Chủ đề Astryx">
                  {PRESET_OPTIONS.map((option) => {
                    const checked = themeCtx.preset === option.id;
                    const thumbClass =
                      themeCtx.theme === 'light' ? option.lightThumbClass : option.darkThumbClass;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        className="sapphire-theme-card"
                        onClick={() => themeCtx.setPreset(option.id)}
                      >
                        <ThemeThumbnail className={thumbClass} />
                        <div style={{ display: 'grid', gap: 2 }}>
                          <Text as="span" size="sm" weight="semibold">
                            {option.label}
                          </Text>
                          <Text as="span" type="supporting" color="secondary">
                            {option.description}
                          </Text>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </VStack>
            </Card>

            <Card padding={5} xstyle={settingStyles.sectionCard}>
              <VStack gap={4}>
                <VStack gap={1}>
                  <Heading level={2}>Cỡ chữ hiển thị</Heading>
                  <Text as="p" type="supporting" color="secondary">
                    Điều chỉnh tỷ lệ chữ phù hợp với mắt và kích thước màn hình. Hệ thống vẫn tôn trọng cài đặt cỡ chữ của hệ điều hành và phóng to trình duyệt.
                  </Text>
                </VStack>

                <div className="sapphire-theme-grid" role="radiogroup" aria-label="Cỡ chữ hiển thị">
                  {TEXT_SCALE_OPTIONS.map((option) => {
                    const checked = themeCtx.textScale === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        className="sapphire-theme-card"
                        onClick={() => themeCtx.setTextScale(option.id)}
                      >
                        <Text as="span" size="lg" weight="semibold">
                          {option.sample} · {option.label}
                        </Text>
                        <Text as="span" type="supporting" color="secondary">
                          {option.description}
                        </Text>
                      </button>
                    );
                  })}
                </div>
              </VStack>
            </Card>
          </div>
        ) : null}

        {showSecurity ? (
          <div id="bao-mat">
            <Card padding={5} xstyle={settingStyles.sectionCard}>
              <VStack gap={4}>
                <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                  <VStack gap={1}>
                    <Heading level={2}>Bảo mật & đăng nhập</Heading>
                    <Text as="p" type="supporting" color="secondary">
                      Quản lý mật khẩu và các lớp bảo vệ tài khoản của bạn.
                    </Text>
                  </VStack>
                  <Badge
                    label={twoFactorEnabled ? 'Bảo vệ tốt' : 'Cần bổ sung'}
                    variant={twoFactorEnabled ? 'success' : 'warning'}
                  />
                </HStack>

                <div {...stylex.props(settingStyles.secList)}>
                  <div {...stylex.props(settingStyles.secRow)}>
                    <span aria-hidden="true" {...stylex.props(settingStyles.secIcon)}>
                      <KeyRound size={17} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <div {...stylex.props(settingStyles.secMain)}>
                      <Text as="p" weight="semibold">
                        Mật khẩu
                      </Text>
                      <Text as="p" type="supporting" color="secondary">
                        Quản lý mật khẩu đăng nhập tài khoản
                      </Text>
                    </div>
                    <Button
                      as={NextLink}
                      href={changePasswordHref}
                      variant="secondary"
                      size="sm"
                      label="Đổi mật khẩu"
                    />
                  </div>

                  <div {...stylex.props(settingStyles.secRowLast)}>
                    <span aria-hidden="true" {...stylex.props(settingStyles.secIcon)}>
                      <ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <div {...stylex.props(settingStyles.secMain)}>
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
        ) : null}

        {showNotifications ? (
          <div id="thong-bao">
            <NotificationsView embedded />
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default function SettingPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={3} label="Đang tải cài đặt" />}>
      <SettingPageContent />
    </React.Suspense>
  );
}
