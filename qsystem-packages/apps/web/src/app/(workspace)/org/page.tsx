'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import type { MeResponse } from '@qsystem/contracts';
import * as stylex from '@stylexjs/stylex';
import { apiFetch } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { ErrorState, LoadingSkeleton } from '../../../components/ui';
import { QhrmDirectory } from '../../../components/qhrm/QhrmDirectory';
import { qhrmStyles } from '../../../components/qhrm/qhrm.styles';

function OrgPageContent() {
  const router = useRouter();
  const { me: sessionMe } = useSession();
  const [me, setMe] = React.useState<MeResponse | null>(sessionMe);
  const [authError, setAuthError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (sessionMe) {
      setMe(sessionMe);
      return;
    }
    let active = true;

    apiFetch<Partial<MeResponse>>('/api/me').then(
      (response) => {
        if (!active) return;
        setMe({
          id: response.id ?? '',
          email: response.email ?? '',
          name: response.name ?? '',
          role: response.role ?? 'EMPLOYEE',
          departmentId: response.departmentId ?? null,
          departmentName: response.departmentName ?? null,
          managedDepartmentIds: Array.isArray(response.managedDepartmentIds)
            ? response.managedDepartmentIds
            : [],
          avatarUrl: response.avatarUrl ?? null,
        });
      },
      () => {
        if (!active) return;
        setAuthError('Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Đang chuyển tới trang đăng nhập…');
        router.replace('/login?next=%2Forg');
      },
    );
    return () => {
      active = false;
    };
  }, [router, sessionMe]);

  if (authError) {
    return (
      <section aria-label="Danh bạ nhân sự" {...stylex.props(qhrmStyles.page)}>
        <ErrorState title="Phiên đăng nhập hết hạn" description={authError} />
      </section>
    );
  }
  if (!me) {
    return (
      <section aria-label="Danh bạ nhân sự" {...stylex.props(qhrmStyles.page)}>
        <LoadingSkeleton rows={6} label="Đang tải danh bạ nhân sự" />
      </section>
    );
  }
  return <QhrmDirectory me={me} />;
}

export default function OrgPage() {
  return (
    <React.Suspense
      fallback={
        <section aria-label="Danh bạ nhân sự" {...stylex.props(qhrmStyles.page)}>
          <LoadingSkeleton rows={6} label="Đang tải danh bạ nhân sự" />
        </section>
      }
    >
      <OrgPageContent />
    </React.Suspense>
  );
}
