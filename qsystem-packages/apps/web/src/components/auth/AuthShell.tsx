'use client';

import * as React from 'react';
import {
  Layers,
  MessageSquareMore,
  Moon,
  SquareCheck,
  Sun,
  Users,
} from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { useTheme } from '../../lib/theme';
import { loginStyles } from '../../app/login/login.styles';

const MODULES = [
  { icon: SquareCheck, name: 'QTask', desc: 'Quản lý công việc & dự án' },
  { icon: Users, name: 'QHRM', desc: 'Nhân sự & tổ chức' },
  { icon: Layers, name: 'QCRM', desc: 'Khách hàng & kinh doanh' },
  { icon: MessageSquareMore, name: 'QSocial', desc: 'Kết nối & chia sẻ nội bộ' },
];

export interface AuthShellProps {
  children: React.ReactNode;
}

/**
 * Shared two-column unauthenticated shell (brand pane + theme bar + centered card slot)
 * used by `/login`, `/forget-password`, and `/reset-password`.
 */
export function AuthShell({ children }: AuthShellProps) {
  const { theme, setTheme } = useTheme();
  const [logoError, setLogoError] = React.useState(false);

  return (
    <main {...stylex.props(loginStyles.root)}>
      <section aria-label="Giới thiệu QSystem" {...stylex.props(loginStyles.brandPane)}>
        <div {...stylex.props(loginStyles.brandContent)}>
          <div {...stylex.props(loginStyles.logoRow)}>
            <span
              role="img"
              aria-label="Logo QTS"
              data-fallback={logoError ? 'true' : undefined}
              {...stylex.props(loginStyles.logoMark, logoError && loginStyles.logoMarkFallback)}
            >
              {logoError ? (
                'Q'
              ) : (
                <img
                  src="/qts-logo.png"
                  alt=""
                  width={48}
                  height={48}
                  fetchPriority="high"
                  {...stylex.props(loginStyles.logoImg)}
                  onError={() => setLogoError(true)}
                />
              )}
            </span>
            <span {...stylex.props(loginStyles.logoWord)}>QSystem</span>
          </div>

          <VStack gap={2}>
            <Heading level={2} type="display-3">
              Không gian làm việc <span {...stylex.props(loginStyles.headlineAccent)}>thống nhất</span>
            </Heading>
            <Text as="p" color="secondary">
              Kết nối công việc, con người và dữ liệu trong một nền tảng duy nhất cho doanh nghiệp
            </Text>
          </VStack>

          <ul {...stylex.props(loginStyles.modulesList)}>
            {MODULES.map(({ icon: Icon, name, desc }) => (
              <li key={name} {...stylex.props(loginStyles.moduleItem)}>
                <span aria-hidden="true" {...stylex.props(loginStyles.moduleTile)}>
                  <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span {...stylex.props(loginStyles.moduleMeta)}>
                  <span {...stylex.props(loginStyles.moduleName)}>{name}</span>
                  <span {...stylex.props(loginStyles.moduleDesc)}>{desc}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div {...stylex.props(loginStyles.brandFootnote)}>
          <Text as="p" type="supporting" color="secondary">
            Nền tảng vận hành tập trung dành riêng cho doanh nghiệp QTS — bảo mật phiên, phân quyền rõ ràng theo vai trò.
          </Text>
        </div>
      </section>

      <div {...stylex.props(loginStyles.formPane)}>
        <div {...stylex.props(loginStyles.themeBar)}>
          <div role="group" aria-label="Chuyển giao diện" {...stylex.props(loginStyles.themeGroup)}>
            <Button
              type="button"
              size="sm"
              variant={theme === 'light' ? 'secondary' : 'ghost'}
              aria-pressed={theme === 'light'}
              label="Chuyển giao diện sáng"
              icon={<Sun size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => setTheme('light')}
            >
              Sáng
            </Button>
            <Button
              type="button"
              size="sm"
              variant={theme === 'dark' ? 'secondary' : 'ghost'}
              aria-pressed={theme === 'dark'}
              label="Chuyển giao diện tối"
              icon={<Moon size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => setTheme('dark')}
            >
              Tối
            </Button>
          </div>
        </div>

        <div {...stylex.props(loginStyles.formWrap)}>{children}</div>

        <span aria-hidden="true" />
      </div>
    </main>
  );
}
