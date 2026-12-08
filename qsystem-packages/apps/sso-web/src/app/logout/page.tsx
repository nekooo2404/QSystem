'use client';

import * as React from 'react';
import { LogOut } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { ssoPath } from '../../lib/sso-api';
import { ssoStyles } from '../../styles/sso.styles';

export default function LogoutPage() {
  return (
    <main {...stylex.props(ssoStyles.pageCenter)}>
      <Card padding={6} elevation="low" xstyle={ssoStyles.authCard}>
        <VStack gap={4} width="100%">
          <LogOut size={28} strokeWidth={1.7} aria-hidden="true" />
          <Heading level={1}>Đã đăng xuất khỏi SSO</Heading>
          <Text color="secondary">
            Phiên đăng nhập tập trung và các ứng dụng liên kết của bạn đã được kết thúc an toàn.
          </Text>
          <Button
            variant="primary"
            width="100%"
            label="Đăng nhập lại"
            onClick={() => window.location.assign(ssoPath('/login'))}
          />
        </VStack>
      </Card>
    </main>
  );
}
