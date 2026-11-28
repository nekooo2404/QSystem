import { apiFetch } from '../api/client';
import type {
  ContactChannel,
  ContactRoleType,
  ContactRow,
  OpportunityRow,
  OpportunityStage,
} from '../../components/qcrm/crm.storage';

interface CollectionResponse<T> {
  items?: T[];
  total?: number;
}

function collection<T>(response: CollectionResponse<T> | T[]): T[] {
  return Array.isArray(response) ? response : response.items ?? [];
}

export async function listCrmOpportunities(query?: string): Promise<OpportunityRow[]> {
  const suffix = query ? `?${query}` : '';
  return collection(
    await apiFetch<CollectionResponse<OpportunityRow> | OpportunityRow[]>(
      `/api/org/crm/opportunities${suffix}`,
    ),
  );
}

export async function createCrmOpportunity(
  opportunity: OpportunityRow,
): Promise<OpportunityRow> {
  const response = await apiFetch<{ opportunity: OpportunityRow }>('/api/org/crm/opportunities', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: opportunity.code,
      name: opportunity.name,
      customerId: opportunity.customerId,
      amountVnd: opportunity.amountVnd,
      expectedCloseIso: opportunity.expectedCloseIso,
      stage: opportunity.stage,
      probability: opportunity.probability,
      notes: opportunity.notes,
    }),
  });
  return response.opportunity;
}

export async function updateCrmOpportunity(
  id: string,
  patch: Partial<OpportunityRow>,
): Promise<OpportunityRow> {
  const response = await apiFetch<{ opportunity: OpportunityRow }>(
    `/api/org/crm/opportunities/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  );
  return response.opportunity;
}

export async function deleteCrmOpportunity(id: string): Promise<void> {
  await apiFetch(`/api/org/crm/opportunities/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function listCrmContacts(query?: string): Promise<ContactRow[]> {
  const suffix = query ? `?${query}` : '';
  return collection(
    await apiFetch<CollectionResponse<ContactRow> | ContactRow[]>(`/api/org/crm/contacts${suffix}`),
  );
}

export async function createCrmContact(contact: ContactRow): Promise<ContactRow> {
  const firstInteraction = contact.interactions[contact.interactions.length - 1];
  const response = await apiFetch<{ contact: ContactRow }>('/api/org/crm/contacts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: contact.fullName,
      jobTitle: contact.jobTitle,
      customerId: contact.customerId,
      phone: contact.phone,
      email: contact.email,
      contactRole: contact.contactRole,
      channel: contact.channel,
      lastInteractionIso: contact.lastInteractionIso,
      initialNote: firstInteraction?.note ?? '',
    }),
  });
  return response.contact;
}

export async function updateCrmContact(
  id: string,
  patch: Partial<ContactRow>,
): Promise<ContactRow> {
  const response = await apiFetch<{ contact: ContactRow }>(
    `/api/org/crm/contacts/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  );
  return response.contact;
}

export async function addCrmContactInteraction(
  id: string,
  payload: { dateIso: string; channel: ContactChannel; note: string },
): Promise<ContactRow> {
  const response = await apiFetch<{ contact: ContactRow }>(
    `/api/org/crm/contacts/${encodeURIComponent(id)}/interactions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return response.contact;
}

export async function deleteCrmContact(id: string): Promise<void> {
  await apiFetch(`/api/org/crm/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export type { ContactChannel, ContactRoleType, OpportunityStage };
