'use client';

import * as React from 'react';
import type { MeResponse } from '@qsystem/contracts';
import { setCacheSessionScope } from '../api/cache';

export interface SessionContextValue {
  me: MeResponse | null;
  updateMe: (me: MeResponse | null) => void;
}

const SessionContext = React.createContext<SessionContextValue>({
  me: null,
  updateMe: () => {},
});

export function SessionProvider({
  me,
  children,
}: {
  me: MeResponse | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const [currentMe, setCurrentMe] = React.useState<MeResponse | null>(me);

  // Keep query cache isolated per authenticated user session
  setCacheSessionScope(currentMe?.id ?? null);

  const handleUpdateMe = React.useCallback((next: MeResponse | null) => {
    setCacheSessionScope(next?.id ?? null);
    setCurrentMe(next);
  }, []);

  React.useEffect(() => {
    setCacheSessionScope(me?.id ?? null);
    setCurrentMe(me);
  }, [me]);

  const value = React.useMemo<SessionContextValue>(
    () => ({
      me: currentMe,
      updateMe: handleUpdateMe,
    }),
    [currentMe, handleUpdateMe],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  return React.useContext(SessionContext);
}
