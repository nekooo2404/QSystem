import { TASK_STATUSES } from '../../lib/adapters/tasks.adapter';

export interface AssigneeOption {
  id: string;
  name: string;
}

export const TASK_STATUS_OPTIONS = TASK_STATUSES.map((status) => ({
  value: status,
  label: status,
}));

export const SAMPLE_PEOPLE: AssigneeOption[] = [
  { id: 'la', name: 'Lan Anh' },
  { id: 'mk', name: 'Minh Khôi' },
  { id: 'da', name: 'Đức Anh' },
  { id: 'hm', name: 'Hà My' },
];

export const SAMPLE_PROJECTS = ['QSystem Core', 'QHRM Upgrade', 'QCRM V2', 'QSocial Workspace'];
