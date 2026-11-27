'use client';

import * as React from 'react';
import { useParams } from 'next/navigation';
import { SocialGroupView } from '../../../../../components/qsocial/SocialGroupView';
import { LoadingSkeleton } from '../../../../../components/ui';
import { useSession } from '../../../../../lib/auth/session-context';

export default function SocialGroupPage() {
  const params = useParams<{ id: string }>();
  const { me } = useSession();
  const groupId = typeof params?.id === 'string' ? params.id : '';

  if (!me || !groupId) {
    return <LoadingSkeleton rows={4} label="Đang tải thông tin nhóm" />;
  }

  return <SocialGroupView groupId={groupId} me={me} />;
}
