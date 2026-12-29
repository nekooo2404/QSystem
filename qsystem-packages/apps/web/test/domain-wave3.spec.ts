import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_SEGMENTS,
  NOTIFICATION_FILTERS,
  QASSET_SEGMENTS,
  QFINANCE_SEGMENTS,
  QSUPPLY_SEGMENTS,
  SETTING_SEGMENTS,
  formatStockSummary,
  getAssetConditionTone,
  getInvoicePaymentTone,
  getNotificationPriorityTone,
  getStockHealthTone,
} from '../src/domain';

describe('Wave 3 Domain Layer (QSupply, QAsset, QFinance, System)', () => {
  it('handles QSupply segments, stock health tones, and summary formatting', () => {
    expect(QSUPPLY_SEGMENTS.map((s) => s.id)).toEqual([
      'inventory',
      'catalog',
      'movements',
      'suppliers',
    ]);
    expect(getStockHealthTone(0, 5)).toBe('danger');
    expect(getStockHealthTone(3, 5)).toBe('warning');
    expect(getStockHealthTone(25, 5)).toBe('success');
    expect(formatStockSummary(120, 0)).toBe('120 SKU · Tồn kho ổn định');
    expect(formatStockSummary(120, 4)).toBe('120 SKU · 4 cần nhập bổ sung');
  });

  it('handles QAsset segments and lifecycle condition tones', () => {
    expect(QASSET_SEGMENTS.map((s) => s.id)).toEqual([
      'registry',
      'assignments',
      'maintenance',
      'depreciation',
    ]);
    expect(getAssetConditionTone('IN_USE')).toBe('success');
    expect(getAssetConditionTone('MAINTENANCE')).toBe('warning');
    expect(getAssetConditionTone('BROKEN')).toBe('danger');
    expect(getAssetConditionTone('ARCHIVED')).toBe('neutral');
  });

  it('handles QFinance segments and invoice payment tones', () => {
    expect(QFINANCE_SEGMENTS.map((s) => s.id)).toEqual([
      'overview',
      'vouchers',
      'invoices',
      'reports',
    ]);
    expect(getInvoicePaymentTone('PAID')).toBe('success');
    expect(getInvoicePaymentTone('OVERDUE')).toBe('danger');
    expect(getInvoicePaymentTone('PARTIAL')).toBe('warning');
    expect(getInvoicePaymentTone('DRAFT')).toBe('neutral');
  });

  it('handles Account, Setting, and Notification segments & priority tones', () => {
    expect(ACCOUNT_SEGMENTS.map((s) => s.id)).toEqual(['profile', 'security', 'sessions']);
    expect(SETTING_SEGMENTS.map((s) => s.id)).toEqual(['appearance', 'notifications', 'workspace']);
    expect(NOTIFICATION_FILTERS.map((s) => s.id)).toEqual(['all', 'unread', 'mentions']);
    expect(getNotificationPriorityTone(true, 'SECURITY')).toBe('danger');
    expect(getNotificationPriorityTone(true, 'APPROVAL')).toBe('warning');
    expect(getNotificationPriorityTone(true, 'GENERAL')).toBe('info');
    expect(getNotificationPriorityTone(false, 'GENERAL')).toBe('neutral');
  });
});
