import { describe, expect, it } from 'vitest';
import {
  QTASK_VIEW_TABS,
  getTaskPriorityTone,
  getTaskStatusTone,
  resolveTaskViewTab,
} from '../src/domain/task-filters';

describe('domain/task-filters', () => {
  it('exposes the 4 canonical QTask Apple HIG tabs', () => {
    expect(QTASK_VIEW_TABS.map((t) => t.id)).toEqual([
      'all',
      'mine',
      'projects',
      'calendar',
    ]);
  });

  it('falls back to all when given an unknown tab id', () => {
    expect(resolveTaskViewTab('mine')).toBe('mine');
    expect(resolveTaskViewTab('unknown-tab')).toBe('all');
    expect(resolveTaskViewTab(null)).toBe('all');
  });

  it('maps task status and priority to semantic badge tones', () => {
    expect(getTaskStatusTone('DONE')).toBe('success');
    expect(getTaskStatusTone('IN_PROGRESS')).toBe('info');
    expect(getTaskStatusTone('BLOCKED')).toBe('danger');
    expect(getTaskStatusTone('TODO')).toBe('neutral');

    expect(getTaskPriorityTone('URGENT')).toBe('danger');
    expect(getTaskPriorityTone('HIGH')).toBe('warning');
    expect(getTaskPriorityTone('MEDIUM')).toBe('info');
    expect(getTaskPriorityTone('LOW')).toBe('neutral');
  });
});
