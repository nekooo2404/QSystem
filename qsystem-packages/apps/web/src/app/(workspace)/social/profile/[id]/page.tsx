'use client';

import * as React from 'react';
import { useParams } from 'next/navigation';
import { SocialProfileView } from '../../../../../components/qsocial/SocialProfileView';
import { LoadingSkeleton } from '../../../../../components/ui';
import { useSession } from '../../../../../lib/auth/session-context';

export default function SocialProfilePage() {
  const params = useParams<{ id: string }>();
  const { me } = useSession();
  const userId = typeof params?.id === 'string' ? params.id : '';

  if (!me || !userId) {
    return <LoadingSkeleton rows={4} label="Đang tải trang cá nhân" />;
  }

  return <SocialProfileView userId={userId} me={me} />;
}
