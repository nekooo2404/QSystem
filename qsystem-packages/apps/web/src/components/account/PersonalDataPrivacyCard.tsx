'use client';

import * as React from 'react';
import { Download, RotateCcw, Shield, Trash2 } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { borderVars, colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { toast } from '../ui';
import {
  cancelHrmAccountDeletion,
  exportHrmPersonalData,
  getHrmPrivacyStatus,
  requestHrmAccountDeletion,
  type HrmPrivacyStatus,
} from '../../lib/adapters/hrm.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

const privacyStyles = stylex.create({
  headerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacingVars['--spacing-3'],
    flexWrap: 'wrap',
  },
  headerTitleGroup: {
    display: 'grid',
    gap: spacingVars['--spacing-1'],
    flex: 1,
    minWidth: '220px',
  },
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: spacingVars['--spacing-2'],
  },
  policyList: {
    display: 'grid',
    gap: spacingVars['--spacing-1-5'],
  },
  dangerCard: {
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border-error'],
  },
  formGrid: {
    display: 'grid',
    gap: spacingVars['--spacing-3'],
  },
});

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

export function PersonalDataPrivacyCard() {
  const [status, setStatus] = React.useState<HrmPrivacyStatus | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [reason, setReason] = React.useState('');

  const loadStatus = React.useCallback(() => {
    setLoading(true);
    setLoadFailed(false);
    void getHrmPrivacyStatus()
      .then((res) => {
        setStatus(res);
        setLoadFailed(false);
      })
      .catch(() => {
        setStatus(null);
        setLoadFailed(true);
      })
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  async function handleExport() {
    setExporting(true);
    try {
      const payload = await exportHrmPersonalData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `qsystem-du-lieu-ca-nhan-${today}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Đã tải xuống bản sao dữ liệu cá nhân (JSON)');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setExporting(false);
    }
  }

  async function handleRequestDeletion(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const updated = await requestHrmAccountDeletion(reason);
      setStatus(updated);
      setReason('');
      toast.success('Đã ghi nhận yêu cầu xóa tài khoản (thời gian chờ 30 ngày)');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelDeletion() {
    setSubmitting(true);
    try {
      const updated = await cancelHrmAccountDeletion();
      setStatus(updated);
      toast.success('Đã hủy yêu cầu xóa tài khoản');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <VStack gap={4}>
      <Card padding={5}>
        <VStack gap={4}>
          <div {...stylex.props(privacyStyles.headerRow)}>
            <div {...stylex.props(privacyStyles.headerTitleGroup)}>
              <div {...stylex.props(privacyStyles.titleRow)}>
                <Shield size={18} aria-hidden="true" />
                <Heading level={2}>Dữ liệu cá nhân & chính sách lưu trữ</Heading>
              </div>
              <Text as="p" size="sm" color="secondary">
                Bạn có quyền tải xuống toàn bộ dữ liệu cá nhân (hồ sơ HRM, hợp đồng, phiếu lương, bài viết, tin nhắn) theo chính sách lưu trữ của QSystem.
              </Text>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<Download size={14} aria-hidden="true" />}
              label={exporting ? 'Đang xuất dữ liệu...' : 'Tải xuống dữ liệu cá nhân (JSON)'}
              isDisabled={exporting}
              onClick={() => void handleExport()}
            />
          </div>

          <div {...stylex.props(privacyStyles.policyList)}>
            <Text as="p" size="sm" color="secondary">
              • Bài viết, ảnh, video khi xóa: ẩn ngay và giữ trong Thùng rác{' '}
              <Text as="span" size="sm" weight="semibold" color="primary">30 ngày</Text> (tối đa{' '}
              <Text as="span" size="sm" weight="semibold" color="primary">90 ngày</Text> để xóa hoàn toàn khỏi hệ thống chính).
            </Text>
            <Text as="p" size="sm" color="secondary">
              • Yêu cầu xóa tài khoản: có thời gian chờ{' '}
              <Text as="span" size="sm" weight="semibold" color="primary">30 ngày</Text> để bạn hủy bất kỳ lúc nào; mọi thao tác xuất/xóa đều được ghi nhận trong{' '}
              <Text as="span" size="sm" weight="semibold" color="primary">nhật ký kiểm tra</Text>.
            </Text>
          </div>
        </VStack>
      </Card>

      <Card padding={5} xstyle={privacyStyles.dangerCard}>
        <VStack gap={3}>
          {loading ? (
            <Text as="p" size="sm" color="secondary">
              Đang tải trạng thái quyền riêng tư...
            </Text>
          ) : loadFailed ? (
            <HStack justify="between" align="center" gap={3} wrap="wrap">
              <Text as="p" size="sm" color="secondary">
                Không kiểm tra được trạng thái quyền riêng tư từ máy chủ.
              </Text>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<RotateCcw size={14} aria-hidden="true" />}
                label="Tải lại trạng thái"
                onClick={loadStatus}
              />
            </HStack>
          ) : status?.legalHold ? (
            <VStack gap={1.5}>
              <HStack align="center" gap={2}>
                <Badge variant="error" label="Lưu giữ pháp lý" />
                <Heading level={2}>Tài khoản đang trong diện lưu giữ pháp lý</Heading>
              </HStack>
              <Text as="p" size="sm" color="secondary">
                {status.legalHoldReason ||
                  'Tài khoản hiện đang được bảo lưu theo quy định pháp lý / khiếu nại / an ninh, tạm thời không thể gửi yêu cầu xóa.'}
              </Text>
            </VStack>
          ) : status?.deletionScheduledFor ? (
            <VStack gap={3}>
              <HStack align="center" gap={2} wrap="wrap">
                <Badge variant="warning" label={`Chờ xóa · còn ${status.daysRemaining ?? 0} ngày`} />
                <Heading level={2}>
                  Tài khoản dự kiến xóa vào ngày {status.deletionScheduledFor.slice(0, 10)}
                </Heading>
              </HStack>
              <Text as="p" size="sm" color="secondary">
                {status.deletionReason
                  ? `Lý do: ${status.deletionReason}. `
                  : ''}
                Bạn có thể hủy yêu cầu bất kỳ lúc nào trước thời điểm trên để giữ nguyên toàn bộ dữ liệu.
              </Text>
              <div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  icon={<RotateCcw size={14} aria-hidden="true" />}
                  label={submitting ? 'Đang hủy...' : 'Hủy yêu cầu xóa tài khoản'}
                  isDisabled={submitting}
                  onClick={() => void handleCancelDeletion()}
                />
              </div>
            </VStack>
          ) : (
            <form onSubmit={(e) => void handleRequestDeletion(e)} {...stylex.props(privacyStyles.formGrid)}>
              <VStack gap={1}>
                <Heading level={2}>Yêu cầu xóa tài khoản (chờ 30 ngày)</Heading>
                <Text as="p" size="sm" color="secondary">
                  Sau khi gửi yêu cầu, tài khoản của bạn sẽ bước vào giai đoạn chờ 30 ngày và có thể hủy bất kỳ lúc nào trước khi hệ thống vô hiệu hóa.
                </Text>
              </VStack>
              <TextInput
                label="Lý do (không bắt buộc)"
                value={reason}
                onChange={setReason}
                placeholder="VD: Chuyển công tác / Không còn nhu cầu sử dụng"
              />
              <div>
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  icon={<Trash2 size={14} aria-hidden="true" />}
                  label={submitting ? 'Đang gửi yêu cầu...' : 'Gửi yêu cầu xóa tài khoản (chờ 30 ngày)'}
                  isDisabled={submitting}
                />
              </div>
            </form>
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
