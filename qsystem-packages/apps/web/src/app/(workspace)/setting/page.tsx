'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { useSearchParams } from 'next/navigation';
import { KeyRound, Monitor, Moon, ShieldCheck, Sun } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { NotificationsView } from '../../../components/notifications/NotificationsView';
import { LoadingSkeleton, PageHeader } from '../../../components/ui';
import { apiFetch } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import {
  useOptionalTheme,
  type ThemePreference,
  type ThemePresetSlug,
} from '../../../lib/theme';
import { settingStyles } from './setting.styles';

type SettingSection = 'giao-dien' | 'bao-mat' | 'thong-bao';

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

  return (
    <section aria-label="Cài đặt" {...stylex.props(settingStyles.page)}>
      <PageHeader
        title="Cài đặt"
        subtitle="Quản lý giao diện hiển thị, bảo mật đăng nhập và thông báo"
      />

      <div {...stylex.props(settingStyles.stack)}>
        {showAppearance && themeCtx ? (
          <div id="giao-dien">
            <Card padding={5} xstyle={settingStyles.sectionCard}>
              <VStack gap={4}>
                <VStack gap={1}>
                  <Heading level={2}>Giao diện hiển thị</Heading>
                  <Text as="p" type="supporting" color="secondary">
                    Chọn chế độ màu hiển thị và chủ đề Astryx cho toàn bộ không gian làm việc.
                  </Text>
                </VStack>

                <div {...stylex.props(settingStyles.appearanceGroup)}>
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
