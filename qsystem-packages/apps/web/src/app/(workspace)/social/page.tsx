'use client';

import * as React from 'react';
import { MeResponseSchema, type MeResponse } from '@qsystem/contracts';
import { PageState } from '../../../components/ui';
import { QSocialWorkspace } from '../../../components/qsocial/QSocialWorkspace';
import { apiFetch } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';

export default function SocialPage() {
  const { me: sessionMe } = useSession();
  const [me, setMe] = React.useState<MeResponse | null>(sessionMe);
  const [failed, setFailed] = React.useState(false);

  const loadMe = React.useCallback(() => {
    setFailed(false);
    apiFetch('/api/me', { schema: MeResponseSchema }).then(
      (response) => {
        setMe(response);
      },
      () => {
        setFailed(true);
      },
    );
  }, []);

  React.useEffect(() => {
    if (sessionMe) {
      setMe(sessionMe);
      return;
    }
    loadMe();
  }, [sessionMe, loadMe]);

  if (failed) {
    return <PageState state="error" onRetry={loadMe} />;
  }
  if (!me) return <PageState state="loading" rows={6} loadingLabel="Đang tải bảng tin nội bộ" />;
  return <QSocialWorkspace me={me} />;
}
