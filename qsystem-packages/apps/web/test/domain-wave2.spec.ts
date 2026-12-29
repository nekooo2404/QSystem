import { describe, expect, it } from 'vitest';
import {
  QCRM_SEGMENTS,
  QFLOW_SEGMENTS,
  QSOCIAL_SEGMENTS,
  getApprovalStatusTone,
  getDealStageTone,
} from '../src/domain';

describe('Wave 2 Domain Layer (QCRM, QSocial, QFlow)', () => {
  it('exposes canonical QCRM segments and maps deal stage tones', () => {
    expect(QCRM_SEGMENTS.map((s) => s.id)).toEqual([
      'overview',
      'leads',
      'deals',
      'customers',
      'activities',
    ]);
    expect(getDealStageTone('CLOSED_WON')).toBe('success');
    expect(getDealStageTone('CLOSED_LOST')).toBe('danger');
    expect(getDealStageTone('NEGOTIATION')).toBe('warning');
    expect(getDealStageTone('QUALIFIED')).toBe('info');
    expect(getDealStageTone('NEW')).toBe('neutral');
  });

  it('exposes canonical QSocial segments', () => {
    expect(QSOCIAL_SEGMENTS.map((s) => s.id)).toEqual([
      'feed',
      'groups',
      'events',
      'messages',
    ]);
  });

  it('exposes canonical QFlow segments and maps approval status tones', () => {
    expect(QFLOW_SEGMENTS.map((s) => s.id)).toEqual([
      'pending',
      'submitted',
      'completed',
      'templates',
    ]);
    expect(getApprovalStatusTone('APPROVED')).toBe('success');
    expect(getApprovalStatusTone('REJECTED')).toBe('danger');
    expect(getApprovalStatusTone('PENDING')).toBe('warning');
    expect(getApprovalStatusTone('DRAFT')).toBe('neutral');
  });
});
