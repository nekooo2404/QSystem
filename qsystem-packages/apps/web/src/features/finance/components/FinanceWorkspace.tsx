'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Building2,
  CheckCircle2,
  Landmark,
  Link2,
  Plus,
  Receipt,
  Search,
  Wallet,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  borderVars,
  colorVars,
  fontWeightVars,
  spacingVars,
  textSizeVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import type { CashAccountType, CashVoucherStatus, CashVoucherType } from '@qsystem/contracts';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, toast } from '../../../components/ui';
import { ApiError } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { humanizeApiError } from '../../../lib/errors/humanize';
import {
  ACCOUNT_TYPE_LABELS,
  approveCashVoucher,
  cancelCashVoucher,
  createCashAccount,
  createCashVoucher,
  formatFinanceVnd,
  linkFlowRequestToVoucher,
  linkPayrollPeriodToVoucher,
  linkPurchaseOrderToVoucher,
  linkSalesInvoiceToVoucher,
  listCashAccounts,
  listCashVouchers,
  listFinanceSources,
  postCashVoucher,
  VOUCHER_STATUS_LABELS,
  VOUCHER_TYPE_LABELS,
  type CashAccountDto,
  type CashAccountSummaryDto,
  type CashVoucherDto,
  type CashVoucherSummaryDto,
  type FinanceLinkableSourcesDto,
} from '../api/finance.api';

type FinanceTabId = 'overview' | 'vouchers' | 'accounts' | 'links';

const styles = stylex.create({
  page: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-5'],
    minWidth: 0,
    width: '100%',
  },
  card: {
    overflow: 'hidden',
  },
  toolbar: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-3'],
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-5'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
  },
  searchWrap: {
    width: '260px',
    maxWidth: '100%',
  },
  tableWrap: {
    width: '100%',
    overflowX: 'auto',
  },
  emptyPad: {
    paddingBlock: spacingVars['--spacing-8'],
    paddingInline: spacingVars['--spacing-5'],
  },
  codeText: {
    fontFamily: 'var(--font-family-code)',
    fontSize: textSizeVars['--font-size-xs'],
    color: colorVars['--color-text-secondary'],
  },
  amountText: {
    fontVariantNumeric: 'tabular-nums',
    fontWeight: fontWeightVars['--font-weight-medium'],
    whiteSpace: 'nowrap',
  },
});

function voucherStatusVariant(status: CashVoucherStatus): BadgeVariant {
  if (status === 'POSTED') return 'success';
  if (status === 'APPROVED') return 'info';
  if (status === 'CANCELLED') return 'error';
  return 'neutral';
}

function voucherTypeVariant(type: CashVoucherType): BadgeVariant {
  return type === 'RECEIPT' ? 'success' : 'warning';
}

function errMsg(err: unknown): string {
  if (err instanceof ApiError) return err.message || humanizeApiError(err.code, err.status);
  return 'Không thể xử lý yêu cầu sổ quỹ.';
}

function resolveTab(muc: string | null): FinanceTabId {
  if (muc === 'tong-quan') return 'overview';
  if (muc === 'tai-khoan') return 'accounts';
  if (muc === 'lien-thong') return 'links';
  return 'vouchers';
}

function formatDateVi(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}

const EMPTY_ACC_SUMMARY: CashAccountSummaryDto = {
  totalBalanceVnd: 0,
  cashBalanceVnd: 0,
  bankBalanceVnd: 0,
};

const EMPTY_VOUCHER_SUMMARY: CashVoucherSummaryDto = {
  postedReceiptsVnd: 0,
  postedPaymentsVnd: 0,
  netCashflowVnd: 0,
  pendingCount: 0,
};

const EMPTY_SOURCES: FinanceLinkableSourcesDto = {
  flowRequests: [],
  salesInvoices: [],
  purchaseOrders: [],
  payrollPeriods: [],
};

export function FinanceWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me } = useSession();

  const canWrite = me?.role === 'DIRECTOR' || me?.role === 'ACCOUNTANT';
  const tab = resolveTab(searchParams.get('muc'));
  const panelId = React.useId();

  const [accounts, setAccounts] = React.useState<CashAccountDto[]>([]);
  const [accountSummary, setAccountSummary] = React.useState<CashAccountSummaryDto>(EMPTY_ACC_SUMMARY);
  const [vouchers, setVouchers] = React.useState<CashVoucherDto[]>([]);
  const [voucherSummary, setVoucherSummary] = React.useState<CashVoucherSummaryDto>(EMPTY_VOUCHER_SUMMARY);
  const [sources, setSources] = React.useState<FinanceLinkableSourcesDto>(EMPTY_SOURCES);
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  // Create Voucher modal
  const [voucherOpen, setVoucherOpen] = React.useState(false);
  const [vType, setVType] = React.useState<CashVoucherType>('RECEIPT');
  const [vAccountId, setVAccountId] = React.useState('');
  const [vAmount, setVAmount] = React.useState('');
  const [vCategory, setVCategory] = React.useState('Doanh thu bán hàng');
  const [vCounterparty, setVCounterparty] = React.useState('');
  const [vDescription, setVDescription] = React.useState('');
  const [vNotes, setVNotes] = React.useState('');
  const [savingVoucher, setSavingVoucher] = React.useState(false);

  // Create Account modal
  const [accOpen, setAccOpen] = React.useState(false);
  const [accName, setAccName] = React.useState('');
  const [accCode, setAccCode] = React.useState('');
  const [accType, setAccType] = React.useState<CashAccountType>('BANK');
  const [accBankName, setAccBankName] = React.useState('');
  const [accNumber, setAccNumber] = React.useState('');
  const [accOpening, setAccOpening] = React.useState('0');
  const [savingAcc, setSavingAcc] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [accRes, vRes, srcRes] = await Promise.all([
        listCashAccounts(),
        listCashVouchers(),
        listFinanceSources().catch(() => EMPTY_SOURCES),
      ]);
      setAccounts(accRes.items);
      setAccountSummary(accRes.summary);
      setVouchers(vRes.items);
      setVoucherSummary(vRes.summary);
      setSources(srcRes);
      setVAccountId((cur) => cur || accRes.items[0]?.id || '');
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function handleTabChange(next: string) {
    if (next === 'overview') router.push('/finance?muc=tong-quan');
    else if (next === 'accounts') router.push('/finance?muc=tai-khoan');
    else if (next === 'links') router.push('/finance?muc=lien-thong');
    else router.push('/finance');
  }

  async function handleCreateVoucher(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(vAmount.replace(/[^\d]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Vui lòng nhập số tiền hợp lệ lớn hơn 0.');
      return;
    }
    setSavingVoucher(true);
    try {
      const res = await createCashVoucher({
        type: vType,
        accountId: vAccountId || undefined,
        amountVnd: amt,
        category: vCategory.trim() || 'Khác',
        counterpartyName: vCounterparty.trim() || null,
        description: vDescription.trim(),
        notes: vNotes.trim() || null,
      });
      setVoucherOpen(false);
      setVAmount('');
      setVCounterparty('');
      setVDescription('');
      setVNotes('');
      toast.success(`Đã lập ${VOUCHER_TYPE_LABELS[res.voucher.type]} ${res.voucher.code}.`);
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingVoucher(false);
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setSavingAcc(true);
    try {
      const res = await createCashAccount({
        code: accCode.trim() || undefined,
        name: accName.trim(),
        type: accType,
        bankName: accBankName.trim() || null,
        accountNumber: accNumber.trim() || null,
        openingBalanceVnd: Number(accOpening.replace(/[^\d-]/g, '')) || 0,
      });
      setAccOpen(false);
      setAccName('');
      setAccCode('');
      setAccBankName('');
      setAccNumber('');
      setAccOpening('0');
      toast.success(`Đã thêm sổ quỹ ${res.account.code}.`);
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingAcc(false);
    }
  }

  async function handleAction(id: string, fn: () => Promise<unknown>, successMsg: string) {
    setBusyId(id);
    try {
      await fn();
      toast.success(successMsg);
      await loadAll();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyId(null);
    }
  }

  const totalLinkableCount =
    sources.flowRequests.length +
    sources.salesInvoices.length +
    sources.purchaseOrders.length +
    sources.payrollPeriods.length;

  const filteredVouchers = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return vouchers;
    return vouchers.filter(
      (v) =>
        v.code.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        (v.counterpartyName ?? '').toLowerCase().includes(q) ||
        (v.referenceCode ?? '').toLowerCase().includes(q),
    );
  }, [vouchers, search]);

  return (
    <section {...stylex.props(styles.page)} aria-label="Phân hệ Sổ quỹ QFinance">
      <PageHeader
        title="Sổ quỹ & Dòng tiền"
        actions={
          canWrite ? (
            <HStack gap={2} wrap="wrap">
              <Button
                variant="secondary"
                icon={<Landmark size={15} strokeWidth={1.7} aria-hidden="true" />}
                label="Thêm tài khoản quỹ"
                onClick={() => setAccOpen(true)}
              />
              <Button
                variant="primary"
                icon={<Plus size={15} strokeWidth={1.8} aria-hidden="true" />}
                label="Lập phiếu Thu / Chi"
                onClick={() => setVoucherOpen(true)}
              />
            </HStack>
          ) : undefined
        }
      />

      <TabList
        value={tab}
        onChange={(v) => handleTabChange(String(v))}
        size="sm"
        role="tablist"
        aria-label="Điều hướng phân hệ QFinance"
      >
        <Tab value="overview" label="Tổng quan" panelId={panelId} />
        <Tab
          value="vouchers"
          label="Phiếu Thu / Chi"
          endContent={<Badge variant="neutral" label={vouchers.length} />}
          panelId={panelId}
        />
        <Tab
          value="accounts"
          label="Sổ quỹ & Tài khoản"
          endContent={<Badge variant="neutral" label={accounts.length} />}
          panelId={panelId}
        />
        <Tab
          value="links"
          label="Liên thông chứng từ"
          endContent={<Badge variant="neutral" label={totalLinkableCount} />}
          panelId={panelId}
        />
      </TabList>

      {loadError ? (
        <ErrorState title="Không tải được phân hệ QFinance" description={loadError} onRetry={() => void loadAll()} />
      ) : loading ? (
        <LoadingSkeleton rows={5} label="Đang tải dữ liệu sổ quỹ" />
      ) : tab === 'overview' ? (
        <VStack gap={4}>
          <KpiGrid
            ariaLabel="Tổng quan sổ quỹ và dòng tiền"
            items={[
              {
                id: 'total-balance',
                label: 'Tổng số dư hiện tại',
                value: formatFinanceVnd(accountSummary.totalBalanceVnd),
                note: `Tiền mặt: ${formatFinanceVnd(accountSummary.cashBalanceVnd)} · Ngân hàng: ${formatFinanceVnd(accountSummary.bankBalanceVnd)}`,
                icon: <Wallet size={16} strokeWidth={1.6} aria-hidden="true" />,
              },
              {
                id: 'total-receipts',
                label: 'Tổng thu đã ghi sổ',
                value: formatFinanceVnd(voucherSummary.postedReceiptsVnd),
                note: 'Phiếu thu đã hạch toán vào quỹ',
                tone: 'success',
                icon: <ArrowDownLeft size={16} strokeWidth={1.6} aria-hidden="true" />,
              },
              {
                id: 'total-payments',
                label: 'Tổng chi đã ghi sổ',
                value: formatFinanceVnd(voucherSummary.postedPaymentsVnd),
                note: 'Phiếu chi đã hạch toán ra quỹ',
                tone: 'warning',
                icon: <ArrowUpRight size={16} strokeWidth={1.6} aria-hidden="true" />,
              },
              {
                id: 'net-cashflow',
                label: 'Dòng tiền thuần',
                value: formatFinanceVnd(voucherSummary.netCashflowVnd),
                note: `${voucherSummary.pendingCount} chứng từ chờ duyệt / ghi sổ`,
                icon: <Banknote size={16} strokeWidth={1.6} aria-hidden="true" />,
              },
            ]}
          />
          <Card padding={4} xstyle={styles.card}>
            <VStack gap={3}>
              <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                <Text weight="semibold">Chứng từ Thu / Chi gần đây</Text>
                <Button
                  size="sm"
                  variant="secondary"
                  label="Xem nhật ký Thu / Chi"
                  onClick={() => handleTabChange('vouchers')}
                />
              </HStack>
              {vouchers.length === 0 ? (
                <EmptyState inline title="Chưa có chứng từ thu chi nào" />
              ) : (
                <Table density="balanced" dividers="rows">
                  <TableHeader>
                    <TableRow isHeaderRow>
                      <TableHeaderCell>Mã phiếu</TableHeaderCell>
                      <TableHeaderCell>Diễn giải</TableHeaderCell>
                      <TableHeaderCell>Tài khoản</TableHeaderCell>
                      <TableHeaderCell>Số tiền</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {vouchers.slice(0, 5).map((v) => (
                      <TableRow key={v.id}>
                        <TableCell>
                          <Text size="sm" weight="semibold" hasTabularNumbers>
                            {v.code}
                          </Text>
                        </TableCell>
                        <TableCell>
                          <Text size="sm">{v.description}</Text>
                        </TableCell>
                        <TableCell>
                          <Text size="sm" color="secondary">
                            {v.accountName}
                          </Text>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={v.type === 'RECEIPT' ? 'success' : 'warning'}
                            label={`${v.type === 'RECEIPT' ? '+' : '-'}${formatFinanceVnd(v.amountVnd)}`}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </VStack>
          </Card>
        </VStack>
      ) : tab === 'vouchers' ? (
        <Card padding={0} xstyle={styles.card}>
          <div {...stylex.props(styles.toolbar)}>
            <Text weight="semibold">Nhật ký Phiếu thu & Phiếu chi</Text>
            <div {...stylex.props(styles.searchWrap)}>
              <TextInput
                type="search"
                label="Tìm mã chứng từ, diễn giải hoặc đối tượng"
                isLabelHidden
                size="sm"
                hasClear
                placeholder="Tìm mã phiếu, diễn giải, đối tượng..."
                startIcon={<Search size={14} strokeWidth={1.6} aria-hidden="true" />}
                value={search}
                onChange={setSearch}
                width="100%"
              />
            </div>
          </div>
          {filteredVouchers.length === 0 ? (
            <div {...stylex.props(styles.emptyPad)}>
              <EmptyState
                inline
                icon={<Receipt size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Chưa có chứng từ thu chi nào"
                description="Lập phiếu thu/chi thủ công hoặc sang mục Liên thông chứng từ để sinh phiếu 1 chạm từ QFlow, QCRM, QSupply và QHRM."
              />
            </div>
          ) : (
            <div {...stylex.props(styles.tableWrap)}>
              <Table aria-label="Bảng phiếu thu chi">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Mã phiếu</TableHeaderCell>
                    <TableHeaderCell>Loại</TableHeaderCell>
                    <TableHeaderCell>Diễn giải / Tham chiếu</TableHeaderCell>
                    <TableHeaderCell>Quỹ / Tài khoản</TableHeaderCell>
                    <TableHeaderCell>Số tiền</TableHeaderCell>
                    <TableHeaderCell>Trạng thái</TableHeaderCell>
                    <TableHeaderCell>Thao tác</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredVouchers.map((v) => (
                    <TableRow key={v.id}>
                      <TableCell>
                        <VStack gap={0.5}>
                          <span {...stylex.props(styles.codeText)}>{v.code}</span>
                          <Text type="supporting" color="secondary">{formatDateVi(v.voucherDate)}</Text>
                        </VStack>
                      </TableCell>
                      <TableCell>
                        <Badge variant={voucherTypeVariant(v.type)} label={VOUCHER_TYPE_LABELS[v.type]} />
                      </TableCell>
                      <TableCell>
                        <VStack gap={0.5}>
                          <Text weight="medium">{v.description}</Text>
                          <Text type="supporting" color="secondary">
                            {v.counterpartyName ? `${v.counterpartyName} · ` : ''}
                            {v.category}
                            {v.referenceCode ? ` · Ref: ${v.referenceCode}` : ''}
                          </Text>
                        </VStack>
                      </TableCell>
                      <TableCell>
                        <Text>{v.accountName}</Text>
                      </TableCell>
                      <TableCell>
                        <span {...stylex.props(styles.amountText)}>
                          {v.type === 'RECEIPT' ? '+' : '−'} {formatFinanceVnd(v.amountVnd)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={voucherStatusVariant(v.status)} label={VOUCHER_STATUS_LABELS[v.status]} />
                      </TableCell>
                      <TableCell>
                        {canWrite && (v.status === 'DRAFT' || v.status === 'APPROVED') ? (
                          <HStack gap={2} wrap="wrap">
                            {v.status === 'DRAFT' ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                label="Duyệt"
                                isLoading={busyId === v.id}
                                onClick={() =>
                                  void handleAction(
                                    v.id,
                                    () => approveCashVoucher(v.id),
                                    `Đã phê duyệt chứng từ ${v.code}.`,
                                  )
                                }
                              />
                            ) : null}
                            <Button
                              variant="primary"
                              size="sm"
                              icon={<CheckCircle2 size={13} strokeWidth={1.7} aria-hidden="true" />}
                              label="Ghi sổ"
                              isLoading={busyId === v.id}
                              onClick={() =>
                                void handleAction(
                                  v.id,
                                  () => postCashVoucher(v.id),
                                  `Đã ghi sổ ${v.code} và cập nhật số dư quỹ.`,
                                )
                              }
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              label="Hủy"
                              onClick={() =>
                                void handleAction(
                                  v.id,
                                  () => cancelCashVoucher(v.id),
                                  `Đã hủy chứng từ ${v.code}.`,
                                )
                              }
                            />
                          </HStack>
                        ) : (
                          <Text type="supporting" color="secondary">
                            {v.balanceAfterVnd != null ? `Số dư sau: ${formatFinanceVnd(v.balanceAfterVnd)}` : '—'}
                          </Text>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Card>
      ) : tab === 'accounts' ? (
        <Card padding={0} xstyle={styles.card}>
          <div {...stylex.props(styles.toolbar)}>
            <Text weight="semibold">Danh sách Quỹ tiền mặt & Tài khoản ngân hàng</Text>
          </div>
          <div {...stylex.props(styles.tableWrap)}>
            <Table aria-label="Danh sách tài khoản quỹ">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Mã quỹ</TableHeaderCell>
                  <TableHeaderCell>Tên quỹ / Tài khoản</TableHeaderCell>
                  <TableHeaderCell>Loại</TableHeaderCell>
                  <TableHeaderCell>Ngân hàng / Số TK</TableHeaderCell>
                  <TableHeaderCell>Số dư đầu kỳ</TableHeaderCell>
                  <TableHeaderCell>Số dư hiện tại</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map((acc) => (
                  <TableRow key={acc.id}>
                    <TableCell>
                      <span {...stylex.props(styles.codeText)}>{acc.code}</span>
                    </TableCell>
                    <TableCell>
                      <Text weight="medium">{acc.name}</Text>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={acc.type === 'BANK' ? 'info' : 'neutral'}
                        label={ACCOUNT_TYPE_LABELS[acc.type]}
                      />
                    </TableCell>
                    <TableCell>
                      <Text type="supporting" color="secondary">
                        {acc.bankName || acc.accountNumber
                          ? `${acc.bankName ?? ''} ${acc.accountNumber ? `· ${acc.accountNumber}` : ''}`
                          : '—'}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <span {...stylex.props(styles.amountText)}>{formatFinanceVnd(acc.openingBalanceVnd)}</span>
                    </TableCell>
                    <TableCell>
                      <span {...stylex.props(styles.amountText)}>{formatFinanceVnd(acc.currentBalanceVnd)}</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      ) : (
        <VStack gap={4}>
          {/* QFlow approved requests */}
          <Card padding={0} xstyle={styles.card}>
            <div {...stylex.props(styles.toolbar)}>
              <HStack gap={2}>
                <Link2 size={15} strokeWidth={1.7} aria-hidden="true" />
                <Text weight="semibold">Đề nghị thanh toán đã duyệt từ QFlow ({sources.flowRequests.length})</Text>
              </HStack>
            </div>
            {sources.flowRequests.length === 0 ? (
              <div {...stylex.props(styles.emptyPad)}>
                <Text type="supporting" color="secondary">Không có đề nghị QFlow chờ tạo phiếu chi.</Text>
              </div>
            ) : (
              <div {...stylex.props(styles.tableWrap)}>
                <Table aria-label="Đề nghị QFlow chờ lập phiếu chi">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Mã đơn</TableHeaderCell>
                      <TableHeaderCell>Nội dung</TableHeaderCell>
                      <TableHeaderCell>Người đề nghị</TableHeaderCell>
                      <TableHeaderCell>Số tiền</TableHeaderCell>
                      <TableHeaderCell>Thao tác</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sources.flowRequests.map((req) => (
                      <TableRow key={req.id}>
                        <TableCell><span {...stylex.props(styles.codeText)}>{req.code}</span></TableCell>
                        <TableCell><Text weight="medium">{req.title}</Text></TableCell>
                        <TableCell><Text>{req.requesterName}</Text></TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{formatFinanceVnd(req.amountVnd)}</span></TableCell>
                        <TableCell>
                          {canWrite ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              label="Tạo phiếu chi nháp"
                              isLoading={busyId === req.id}
                              onClick={() =>
                                void handleAction(
                                  req.id,
                                  () => linkFlowRequestToVoucher(req.id, { accountId: vAccountId || undefined }),
                                  `Đã tạo phiếu chi nháp từ đơn ${req.code}.`,
                                )
                              }
                            />
                          ) : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          {/* QCRM Sales Invoices */}
          <Card padding={0} xstyle={styles.card}>
            <div {...stylex.props(styles.toolbar)}>
              <HStack gap={2}>
                <Receipt size={15} strokeWidth={1.7} aria-hidden="true" />
                <Text weight="semibold">Hóa đơn bán hàng QCRM chờ thu tiền ({sources.salesInvoices.length})</Text>
              </HStack>
            </div>
            {sources.salesInvoices.length === 0 ? (
              <div {...stylex.props(styles.emptyPad)}>
                <Text type="supporting" color="secondary">Không có hóa đơn QCRM còn công nợ phải thu.</Text>
              </div>
            ) : (
              <div {...stylex.props(styles.tableWrap)}>
                <Table aria-label="Hóa đơn QCRM chờ thu tiền">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Mã hóa đơn</TableHeaderCell>
                      <TableHeaderCell>Khách hàng</TableHeaderCell>
                      <TableHeaderCell>Còn phải thu</TableHeaderCell>
                      <TableHeaderCell>Thao tác</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sources.salesInvoices.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell><span {...stylex.props(styles.codeText)}>{inv.code}</span></TableCell>
                        <TableCell><Text weight="medium">{inv.customerName}</Text></TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{formatFinanceVnd(inv.remainingVnd)}</span></TableCell>
                        <TableCell>
                          {canWrite ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              label="Thu tiền & ghi sổ"
                              isLoading={busyId === inv.id}
                              onClick={() =>
                                void handleAction(
                                  inv.id,
                                  () =>
                                    linkSalesInvoiceToVoucher(inv.id, {
                                      accountId: vAccountId || undefined,
                                      autoPost: true,
                                    }),
                                  `Đã lập và ghi sổ phiếu thu cho hóa đơn ${inv.code}.`,
                                )
                              }
                            />
                          ) : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          {/* QSupply Purchase Orders & QHRM Payroll */}
          <Card padding={0} xstyle={styles.card}>
            <div {...stylex.props(styles.toolbar)}>
              <HStack gap={2}>
                <Building2 size={15} strokeWidth={1.7} aria-hidden="true" />
                <Text weight="semibold">
                  Công nợ Đơn mua QSupply ({sources.purchaseOrders.length}) & Kỳ lương QHRM ({sources.payrollPeriods.length})
                </Text>
              </HStack>
            </div>
            {sources.purchaseOrders.length === 0 && sources.payrollPeriods.length === 0 ? (
              <div {...stylex.props(styles.emptyPad)}>
                <Text type="supporting" color="secondary">
                  Không có đơn mua hàng QSupply hoặc kỳ lương QHRM đã chốt chờ lập phiếu chi.
                </Text>
              </div>
            ) : (
              <div {...stylex.props(styles.tableWrap)}>
                <Table aria-label="Công nợ PO và Bảng lương chờ chi">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Nguồn</TableHeaderCell>
                      <TableHeaderCell>Mã / Kỳ</TableHeaderCell>
                      <TableHeaderCell>Đối tượng</TableHeaderCell>
                      <TableHeaderCell>Giá trị</TableHeaderCell>
                      <TableHeaderCell>Thao tác</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sources.purchaseOrders.map((po) => (
                      <TableRow key={po.id}>
                        <TableCell><Badge variant="neutral" label="QSupply PO" /></TableCell>
                        <TableCell><span {...stylex.props(styles.codeText)}>{po.code}</span></TableCell>
                        <TableCell><Text weight="medium">{po.supplierName}</Text></TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{formatFinanceVnd(po.totalVnd)}</span></TableCell>
                        <TableCell>
                          {canWrite ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              label="Tạo phiếu chi NCC"
                              isLoading={busyId === po.id}
                              onClick={() =>
                                void handleAction(
                                  po.id,
                                  () => linkPurchaseOrderToVoucher(po.id, { accountId: vAccountId || undefined }),
                                  `Đã tạo phiếu chi thanh toán PO ${po.code}.`,
                                )
                              }
                            />
                          ) : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                    {sources.payrollPeriods.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell><Badge variant="info" label="QHRM Lương" /></TableCell>
                        <TableCell><span {...stylex.props(styles.codeText)}>LUONG-{p.month}</span></TableCell>
                        <TableCell><Text weight="medium">Chi trả lương kỳ {p.month}</Text></TableCell>
                        <TableCell><span {...stylex.props(styles.amountText)}>{formatFinanceVnd(p.totalNetVnd)}</span></TableCell>
                        <TableCell>
                          {canWrite ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              label="Tạo phiếu chi lương"
                              isLoading={busyId === p.id}
                              onClick={() =>
                                void handleAction(
                                  p.id,
                                  () => linkPayrollPeriodToVoucher(p.id, { accountId: vAccountId || undefined }),
                                  `Đã tạo phiếu chi lương kỳ ${p.month}.`,
                                )
                              }
                            />
                          ) : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        </VStack>
      )}

      {/* Create Voucher Dialog */}
      <Dialog isOpen={voucherOpen} onOpenChange={setVoucherOpen} aria-label="Lập phiếu Thu / Chi mới">
        <form onSubmit={handleCreateVoucher}>
          <Layout>
            <DialogHeader title="Lập phiếu Thu / Chi mới" />
            <LayoutContent>
              <VStack gap={3}>
                <HStack gap={3}>
                  <Selector
                    label="Loại chứng từ"
                    width="100%"
                    value={vType}
                    options={[
                      { value: 'RECEIPT', label: 'Phiếu thu (Tiền vào)' },
                      { value: 'PAYMENT', label: 'Phiếu chi (Tiền ra)' },
                    ]}
                    onChange={(v) => setVType(v as CashVoucherType)}
                  />
                  <Selector
                    label="Quỹ / Tài khoản"
                    width="100%"
                    value={vAccountId}
                    options={accounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` }))}
                    onChange={(v) => setVAccountId(String(v))}
                  />
                </HStack>
                <HStack gap={3}>
                  <TextInput
                    label="Số tiền (VND)"
                    isRequired
                    width="100%"
                    placeholder="VD: 15000000"
                    value={vAmount}
                    onChange={setVAmount}
                  />
                  <TextInput
                    label="Khoản mục"
                    width="100%"
                    value={vCategory}
                    onChange={setVCategory}
                  />
                </HStack>
                <TextInput
                  label="Đối tượng nộp / nhận tiền"
                  width="100%"
                  placeholder="VD: Công ty TNHH Minh Phát"
                  value={vCounterparty}
                  onChange={setVCounterparty}
                />
                <TextInput
                  label="Nội dung diễn giải"
                  isRequired
                  width="100%"
                  placeholder="VD: Thu tiền hợp đồng dịch vụ tháng 12"
                  value={vDescription}
                  onChange={setVDescription}
                />
                <TextArea label="Ghi chú" width="100%" value={vNotes} onChange={setVNotes} />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Đóng" onClick={() => setVoucherOpen(false)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={savingVoucher ? 'Đang lưu...' : 'Lưu chứng từ nháp'}
                  isLoading={savingVoucher}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Create Account Dialog */}
      <Dialog isOpen={accOpen} onOpenChange={setAccOpen} aria-label="Thêm tài khoản / sổ quỹ">
        <form onSubmit={handleCreateAccount}>
          <Layout>
            <DialogHeader title="Thêm Quỹ tiền mặt / Tài khoản ngân hàng" />
            <LayoutContent>
              <VStack gap={3}>
                <HStack gap={3}>
                  <TextInput
                    label="Mã quỹ"
                    width="100%"
                    placeholder="VD: NH-TCB"
                    value={accCode}
                    onChange={setAccCode}
                  />
                  <Selector
                    label="Loại tài khoản"
                    width="100%"
                    value={accType}
                    options={[
                      { value: 'BANK', label: 'Tài khoản ngân hàng' },
                      { value: 'CASH', label: 'Quỹ tiền mặt' },
                    ]}
                    onChange={(v) => setAccType(v as CashAccountType)}
                  />
                </HStack>
                <TextInput
                  label="Tên quỹ / Tài khoản"
                  isRequired
                  width="100%"
                  placeholder="VD: Techcombank Thanh toán VND"
                  value={accName}
                  onChange={setAccName}
                />
                <HStack gap={3}>
                  <TextInput
                    label="Ngân hàng"
                    width="100%"
                    value={accBankName}
                    onChange={setAccBankName}
                  />
                  <TextInput
                    label="Số tài khoản"
                    width="100%"
                    value={accNumber}
                    onChange={setAccNumber}
                  />
                </HStack>
                <TextInput
                  label="Số dư đầu kỳ (VND)"
                  width="100%"
                  value={accOpening}
                  onChange={setAccOpening}
                />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button type="button" variant="secondary" label="Đóng" onClick={() => setAccOpen(false)} />
                <Button
                  type="submit"
                  variant="primary"
                  label={savingAcc ? 'Đang tạo...' : 'Tạo sổ quỹ'}
                  isLoading={savingAcc}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>
    </section>
  );
}
