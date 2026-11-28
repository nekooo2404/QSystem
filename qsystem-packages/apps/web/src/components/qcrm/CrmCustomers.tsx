'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { LoadingSkeleton } from '../ui';
import { cachedApiFetch } from '../../lib/api/client';
import { getCachedEntry } from '../../lib/api/cache';
import {
  buildSampleCustomers,
  canUseCrmApiFallback,
  canUseCrmLocalStore,
  DEFAULT_CRM_OWNERS,
  loadStoredContacts,
  loadStoredOpportunities,
  persistStoredContacts,
  persistStoredCustomers,
  persistStoredOpportunities,
  readStoredCustomers,
  type ContactRow,
  type CrmMuc,
  type CustomerRow,
  type OpportunityRow,
} from './crm.storage';
import { CrmCustomersView } from './CrmCustomersView';
import {
  addCrmContactInteraction,
  createCrmContact,
  createCrmOpportunity,
  deleteCrmContact,
  deleteCrmOpportunity,
  listCrmContacts,
  listCrmOpportunities,
  updateCrmContact,
  updateCrmOpportunity,
} from '../../lib/adapters/crm.adapter';
import { toast } from '../ui';

const CrmOverviewView = dynamic(
  () => import('./CrmOverviewView').then((mod) => mod.CrmOverviewView),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải tổng quan QCRM" /> },
);

const CrmOpportunitiesView = dynamic(
  () => import('./CrmOpportunitiesView').then((mod) => mod.CrmOpportunitiesView),
  { loading: () => <LoadingSkeleton rows={6} label="Đang tải cơ hội bán hàng" /> },
);

const CrmContactsView = dynamic(
  () => import('./CrmContactsView').then((mod) => mod.CrmContactsView),
  { loading: () => <LoadingSkeleton rows={6} label="Đang tải danh sách liên hệ" /> },
);

const CrmReportsView = dynamic(
  () => import('./CrmReportsView').then((mod) => mod.CrmReportsView),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải báo cáo kinh doanh" /> },
);

function useSafeSearchParams() {
  try {
    return useSearchParams();
  } catch {
    return null;
  }
}

export function CrmWorkspace() {
  const searchParams = useSafeSearchParams();
  const rawMuc = searchParams?.get('muc');
  const activeMuc: CrmMuc =
    rawMuc === 'tong-quan' ||
    rawMuc === 'co-hoi' ||
    rawMuc === 'lien-he' ||
    rawMuc === 'bao-cao'
      ? rawMuc
      : 'khach-hang';
  const initialQuery = searchParams?.get('q') ?? '';

  const [customers, setCustomers] = React.useState<CustomerRow[] | null>(() => {
    const cached = getCachedEntry<{ items?: CustomerRow[] } | CustomerRow[]>(
      '/api/org/crm/customers',
    );
    if (cached) {
      return Array.isArray(cached) ? cached : (cached.items ?? null);
    }
    if (canUseCrmApiFallback()) {
      return readStoredCustomers() ?? buildSampleCustomers();
    }
    return null;
  });
  const [isDemoFallback, setIsDemoFallback] = React.useState<boolean>(() => {
    const cached = getCachedEntry<{ items?: CustomerRow[] } | CustomerRow[]>(
      '/api/org/crm/customers',
    );
    return !cached;
  });
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [opportunities, setOpportunities] = React.useState<OpportunityRow[]>(() =>
    canUseCrmLocalStore() ? loadStoredOpportunities() : [],
  );
  const [contacts, setContacts] = React.useState<ContactRow[]>(() =>
    canUseCrmLocalStore() ? loadStoredContacts() : [],
  );
  const [apiUsers, setApiUsers] = React.useState<string[]>([]);

  const hydrateDevCrm = React.useCallback(() => {
    const stored = readStoredCustomers();
    const initial = stored ?? buildSampleCustomers();
    setCustomers(initial);
    setIsDemoFallback(true);
    setLoadError(null);
    persistStoredCustomers(initial);
  }, []);

  const loadCustomers = React.useCallback(() => {
    let active = true;
    const allowLocal = canUseCrmApiFallback();
    setLoadError(null);

    cachedApiFetch<{ items?: CustomerRow[] } | CustomerRow[]>('/api/org/crm/customers').then(
      (res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : (res.items ?? []);
        if (allowLocal && list.length === 0) {
          hydrateDevCrm();
          return;
        }
        setCustomers(list);
        setIsDemoFallback(false);
        setLoadError(null);
      },
      () => {
        if (!active) return;
        if (allowLocal) {
          hydrateDevCrm();
          return;
        }
        setCustomers([]);
        setIsDemoFallback(false);
        setLoadError('Không thể tải danh sách khách hàng. Vui lòng thử lại.');
      },
    );

    cachedApiFetch<Array<{ name?: string }>>('/api/org/users').then(
      (rows) => {
        if (!active || !Array.isArray(rows)) return;
        const names = rows
          .map((row) => (typeof row.name === 'string' ? row.name.trim() : ''))
          .filter(Boolean);
        if (names.length > 0) setApiUsers(names);
      },
      () => {
        // Ignore optional user directory error
      },
    );

    return () => {
      active = false;
    };
  }, [hydrateDevCrm]);

  React.useEffect(() => {
    return loadCustomers();
  }, [loadCustomers]);

  React.useEffect(() => {
    if (canUseCrmLocalStore()) return undefined;
    let active = true;
    void Promise.all([listCrmOpportunities(), listCrmContacts()]).then(
      ([nextOpportunities, nextContacts]) => {
        if (!active) return;
        setOpportunities(nextOpportunities);
        setContacts(nextContacts);
      },
      () => {
        if (!active) return;
        setOpportunities([]);
        setContacts([]);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  // API-first: an empty or failed backend response renders as empty/loading,
  // never as fabricated sample customers (demo mode hydrates elsewhere).
  const effectiveCustomers = customers ?? [];

  const ownerNames = React.useMemo(() => {
    const set = new Set<string>(DEFAULT_CRM_OWNERS.map((o) => o.name));
    for (const u of apiUsers) set.add(u);
    for (const c of effectiveCustomers) {
      if (c.ownerName) set.add(c.ownerName);
    }
    return Array.from(set);
  }, [apiUsers, effectiveCustomers]);

  const handleUpdateCustomers = React.useCallback((next: CustomerRow[]) => {
    setCustomers(next);
    persistStoredCustomers(next);
  }, []);

  const handleUpdateOpportunities = React.useCallback((next: OpportunityRow[]) => {
    const previous = opportunities;
    setOpportunities(next);
    if (canUseCrmLocalStore()) {
      persistStoredOpportunities(next);
      return;
    }
    const created = next.find((item) => !previous.some((old) => old.id === item.id));
    const removed = previous.find((item) => !next.some((current) => current.id === item.id));
    const changed = next.find((item) => {
      const old = previous.find((entry) => entry.id === item.id);
      return old && JSON.stringify(old) !== JSON.stringify(item);
    });
    void (async () => {
      try {
        if (created) {
          const saved = await createCrmOpportunity(created);
          setOpportunities((current) => current.map((item) => (item.id === created.id ? saved : item)));
        } else if (removed) {
          await deleteCrmOpportunity(removed.id);
        } else if (changed) {
          const saved = await updateCrmOpportunity(changed.id, changed);
          setOpportunities((current) => current.map((item) => (item.id === saved.id ? saved : item)));
        }
      } catch {
        setOpportunities(previous);
        toast.error('Không thể đồng bộ cơ hội với máy chủ. Dữ liệu đã được khôi phục.');
      }
    })();
  }, [opportunities]);

  const handleUpdateContacts = React.useCallback((next: ContactRow[]) => {
    const previous = contacts;
    setContacts(next);
    if (canUseCrmLocalStore()) {
      persistStoredContacts(next);
      return;
    }
    const created = next.find((item) => !previous.some((old) => old.id === item.id));
    const removed = previous.find((item) => !next.some((current) => current.id === item.id));
    const changed = next.find((item) => {
      const old = previous.find((entry) => entry.id === item.id);
      return old && JSON.stringify(old) !== JSON.stringify(item);
    });
    void (async () => {
      try {
        if (created) {
          const saved = await createCrmContact(created);
          setContacts((current) => current.map((item) => (item.id === created.id ? saved : item)));
        } else if (removed) {
          await deleteCrmContact(removed.id);
        } else if (changed) {
          const old = previous.find((item) => item.id === changed.id);
          const addedInteraction = old
            ? changed.interactions.find(
                (interaction) => !old.interactions.some((previous) => previous.id === interaction.id),
              ) ?? null
            : null;
          const saved = addedInteraction
            ? await addCrmContactInteraction(changed.id, {
                dateIso: addedInteraction.dateIso,
                channel: addedInteraction.channel,
                note: addedInteraction.note,
              })
            : await updateCrmContact(changed.id, changed);
          setContacts((current) => current.map((item) => (item.id === saved.id ? saved : item)));
        }
      } catch {
        setContacts(previous);
        toast.error('Không thể đồng bộ liên hệ với máy chủ. Dữ liệu đã được khôi phục.');
      }
    })();
  }, [contacts]);

  if (activeMuc === 'tong-quan') {
    return (
      <CrmOverviewView
        customers={effectiveCustomers}
        opportunities={opportunities}
        contacts={contacts}
      />
    );
  }

  if (activeMuc === 'co-hoi') {
    return (
      <CrmOpportunitiesView
        opportunities={opportunities}
        customers={effectiveCustomers}
        ownerNames={ownerNames}
        onUpdateOpportunities={handleUpdateOpportunities}
      />
    );
  }

  if (activeMuc === 'lien-he') {
    return (
      <CrmContactsView
        contacts={contacts}
        customers={effectiveCustomers}
        ownerNames={ownerNames}
        onUpdateContacts={handleUpdateContacts}
      />
    );
  }

  if (activeMuc === 'bao-cao') {
    return (
      <CrmReportsView
        customers={effectiveCustomers}
        opportunities={opportunities}
        contacts={contacts}
        ownerNames={ownerNames}
      />
    );
  }

  return (
    <CrmCustomersView
      customers={customers}
      opportunities={opportunities}
      contacts={contacts}
      ownerNames={ownerNames}
      isDemoFallback={isDemoFallback}
      loadError={loadError}
      initialSearch={initialQuery}
      onRetry={loadCustomers}
      onUpdateCustomers={handleUpdateCustomers}
    />
  );
}

/** Backward-compatible named export used by `app/(workspace)/crm/page.tsx`. */
export function CrmCustomers() {
  return <CrmWorkspace />;
}
