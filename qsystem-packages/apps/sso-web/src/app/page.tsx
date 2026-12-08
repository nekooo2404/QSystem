'use client';

import * as React from 'react';
import { Text } from '@astryxdesign/core/Text';
import * as stylex from '@stylexjs/stylex';
import { ssoFetch, ssoPath, type SsoUserProfile } from '../lib/sso-api';
import { ssoStyles } from '../styles/sso.styles';

export default function HomePage() {
  React.useEffect(() => {
    ssoFetch<{ user: SsoUserProfile }>('/sso/account/me')
      .then(() => window.location.replace(ssoPath('/account')))
      .catch(() => window.location.replace(ssoPath('/login')));
  }, []);

  return (
    <main {...stylex.props(ssoStyles.pageCenter)}>
      <Text color="secondary">Đang kiểm tra phiên đăng nhập SSO…</Text>
    </main>
  );
}
