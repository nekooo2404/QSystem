'use client';

import * as React from 'react';
import {
  MessageSquareMore,
  Moon,
  ShieldCheck,
  SquareCheck,
  Sun,
  Target,
  Users,
} from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { useTheme } from '../../lib/theme';
import { loginStyles } from '../../app/login/login.styles';

const MODULES = [
  { icon: SquareCheck, name: 'QTask', desc: 'Công việc & dự án' },
  { icon: Users, name: 'QHRM', desc: 'Nhân sự & tổ chức' },
  { icon: Target, name: 'QCRM', desc: 'Khách hàng & kinh doanh' },
  { icon: MessageSquareMore, name: 'QSocial', desc: 'Kết nối & chia sẻ nội bộ' },
];

export interface AuthShellProps {
  children: React.ReactNode;
}

/**
 * Shared two-column unauthenticated shell (theme-adaptive brand pane + theme bar + form slot)
 * used by `/login`, `/forget-password`, and `/reset-password`.
 */
export function AuthShell({ children }: AuthShellProps) {
  const { theme, setTheme } = useTheme();
  const [logoError, setLogoError] = React.useState(false);
  const coverSrc = theme === 'light' ? '/auth-cover-light.jpg' : '/auth-cover-dark.jpg';

  return (
    <main {...stylex.props(loginStyles.root)}>
      <section aria-label="Giới thiệu QSystem" {...stylex.props(loginStyles.brandPane)}>
        <img
          src={coverSrc}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          {...stylex.props(loginStyles.brandWaves)}
        />
        <div aria-hidden="true" {...stylex.props(loginStyles.brandScrim)} />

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

          <VStack gap={3}>
            <span {...stylex.props(loginStyles.brandEyebrow)}>
              Nền tảng vận hành doanh nghiệp
            </span>
            <h2 {...stylex.props(loginStyles.brandHeadline)}>
              Một không gian.
              <br />
              Vạn kết nối.
            </h2>
            <p {...stylex.props(loginStyles.brandLead)}>
              Kết nối công việc, con người và dữ liệu trong một nền tảng thống nhất dành cho doanh nghiệp.
            </p>
          </VStack>
        </div>

        <div {...stylex.props(loginStyles.brandFooterStack)}>
          <ul {...stylex.props(loginStyles.modulesList)}>
            {MODULES.map(({ icon: Icon, name, desc }) => (
              <li key={name} title={desc} {...stylex.props(loginStyles.moduleItem)}>
                <span aria-hidden="true" {...stylex.props(loginStyles.moduleTile)}>
                  <Icon size={14} strokeWidth={1.7} aria-hidden="true" />
                </span>
                <span {...stylex.props(loginStyles.moduleMeta)}>
                  <span {...stylex.props(loginStyles.moduleName)}>{name}</span>
                  <span {...stylex.props(loginStyles.moduleDesc)}>{desc}</span>
                </span>
              </li>
            ))}
          </ul>

          <div {...stylex.props(loginStyles.brandFootnote)}>
            <ShieldCheck size={15} strokeWidth={1.7} aria-hidden="true" />
            <span>Bảo mật phiên đăng nhập · Phân quyền theo vai trò</span>
          </div>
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
